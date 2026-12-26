import math
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.exceptions import ExcelProcessingError
from app.core.security import get_current_user
from app.db.database import (
    delete_pharmacy_sales_history,
    get_annual_sales_summary,
    get_pharmacy_sales_history_meta,
    save_pharmacy_sales_history,
)
from app.services.sales_history_parser import parse_dated_sales_files

router = APIRouter(
    prefix="/history",
    tags=["Yıllık Satış Hafızası"],
    dependencies=[Depends(get_current_user)],
)


def _validate_excel(filename: str) -> None:
    if not filename.lower().endswith(settings.ALLOWED_EXTENSIONS):
        raise HTTPException(
            status_code=400,
            detail="Desteklenmeyen dosya formatı. Lütfen .xlsx, .xls veya .pdf dosyası yükleyin.",
        )


@router.get("/status")
def get_history_status(current_user: dict = Depends(get_current_user)):
    """Eczanenin 1-2 yıllık tarihli satış hafızası kurulum durumunu döndürür."""
    pharmacy_id = current_user["pharmacy_id"]
    meta = get_pharmacy_sales_history_meta(pharmacy_id)
    meta["required_for_user"] = current_user.get("role") != "admin"
    return meta


@router.post("/upload")
async def upload_sales_history(
    year1_file: UploadFile = File(...),
    year2_file: Optional[UploadFile] = File(None),
    replace: bool = Form(False),
    require_one_year: bool = Form(True),
    current_user: dict = Depends(get_current_user),
):
    """
    1. yıl (zorunlu) ve isteğe bağlı 2. yıl tarihli ürün hareketi (satış)
    Excel raporlarını ayrıştırıp veritabanında kalıcı olarak saklar.
    """
    files_to_parse: List[tuple] = []
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024

    f1_name = year1_file.filename or "yil_1.xlsx"
    _validate_excel(f1_name)
    f1_bytes = await year1_file.read()
    if len(f1_bytes) > max_bytes:
        raise HTTPException(
            status_code=400,
            detail=f"'{f1_name}' boyutu çok büyük. Maksimum {settings.MAX_UPLOAD_SIZE_MB} MB izin verilir.",
        )
    files_to_parse.append((f1_bytes, f1_name))

    if year2_file and year2_file.filename:
        f2_name = year2_file.filename
        _validate_excel(f2_name)
        f2_bytes = await year2_file.read()
        if len(f2_bytes) > max_bytes:
            raise HTTPException(
                status_code=400,
                detail=f"'{f2_name}' boyutu çok büyük. Maksimum {settings.MAX_UPLOAD_SIZE_MB} MB izin verilir.",
            )
        if f2_bytes:
            files_to_parse.append((f2_bytes, f2_name))

    pharmacy_id = current_user["pharmacy_id"]
    existing_meta = get_pharmacy_sales_history_meta(pharmacy_id)
    # Mevcut 1 yıllık veri zaten yüklüyse yeni eklenen 2. yıl dosyasını birleştir (esneklik)
    effective_require = bool(require_one_year) and (replace or not existing_meta.get("is_ready"))

    try:
        parsed = parse_dated_sales_files(files_to_parse, require_one_year=effective_require)
    except ExcelProcessingError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    saved_meta = save_pharmacy_sales_history(
        pharmacy_id=pharmacy_id,
        rows=parsed["rows"],
        meta=parsed["meta"],
        replace=replace,
    )
    return {
        "message": (
            f"Satış hafızası güncellendi: {saved_meta['months_count']} ay, "
            f"{saved_meta['unique_products']} ürün, {saved_meta['total_units']:g} kutu kaydedildi."
        ),
        "meta": saved_meta,
        "warnings": parsed["warnings"],
    }


@router.get("/analysis")
def get_history_analysis(
    season: str = Query("all"),
    q: str = Query(""),
    ratio_threshold: float = Query(1.5, ge=1.1, le=10.0),
    limit: int = Query(300, ge=1, le=2000),
    current_user: dict = Depends(get_current_user),
):
    """Kayıtlı 1-2 yıllık tarihli satış verisinden mevsimsel ve aylık ürün analizini döndürür."""
    pharmacy_id = current_user["pharmacy_id"]
    return get_annual_sales_summary(
        pharmacy_id=pharmacy_id,
        season_filter=season,
        query=q,
        ratio_threshold=ratio_threshold,
        limit=limit,
    )


class HikeFromMemoryRequest(BaseModel):
    budget_tl: float = Field(100000.0, gt=0)
    expected_hike_pct: float = Field(25.0, gt=0, le=200)
    max_stock_days: int = Field(45, ge=7, le=180)
    default_unit_cost: float = Field(120.0, gt=0)
    min_monthly_sales: float = Field(3.0, ge=0)
    target_season: Optional[str] = Field(None)  # None = yıllık ortalama, winter/spring/summer/autumn


@router.post("/hike-from-memory")
def simulate_hike_from_memory(
    payload: HikeFromMemoryRequest,
    current_user: dict = Depends(get_current_user),
):
    """
    Excel yeniden yüklemeden doğrudan eczanenin 1-2 yıllık satış hafızasından
    (istenirse seçili mevsime göre ağırlıklandırarak) zam bütçe simülasyonu yapar.
    """
    pharmacy_id = current_user["pharmacy_id"]
    data = get_annual_sales_summary(pharmacy_id=pharmacy_id, season_filter="all", query="", limit=2000)
    items = data.get("items") or []
    if not items:
        raise HTTPException(
            status_code=400,
            detail="Kayıtlı yıllık satış hafızası bulunamadı. Lütfen önce Satış Hafızası yükleyin.",
        )

    season_field_map = {
        "winter": "winter_avg",
        "spring": "spring_avg",
        "summer": "summer_avg",
        "autumn": "autumn_avg",
    }
    vel_field = season_field_map.get((payload.target_season or "").lower(), "monthly_avg")

    candidates = []
    for it in items:
        m_sales = float(it.get(vel_field) or 0.0)
        if m_sales < payload.min_monthly_sales:
            continue
        daily_vel = m_sales / 30.0
        max_qty = max(1, math.floor(daily_vel * payload.max_stock_days))
        est_cost = payload.default_unit_cost
        candidates.append(
            {
                "barcode": it["barcode"],
                "product_name": it["product_name"],
                "monthly_sales": round(m_sales, 2),
                "season_tag": it["season_tag"],
                "peak_month": it["peak_month"],
                "recommended_qty": max_qty,
                "unit_cost": est_cost,
                "total_cost": round(max_qty * est_cost, 2),
                "estimated_gain": round(max_qty * est_cost * (payload.expected_hike_pct / 100.0), 2),
            }
        )

    candidates.sort(key=lambda x: (-x["monthly_sales"], x["product_name"].casefold()))

    remaining = float(payload.budget_tl)
    selected = []
    total_spent = 0.0
    total_gain = 0.0
    for c in candidates:
        if remaining < c["unit_cost"]:
            break
        affordable = int(remaining // c["unit_cost"])
        qty = min(c["recommended_qty"], affordable)
        if qty <= 0:
            continue
        cost = round(qty * c["unit_cost"], 2)
        gain = round(cost * (payload.expected_hike_pct / 100.0), 2)
        remaining -= cost
        total_spent += cost
        total_gain += gain
        selected.append({**c, "recommended_qty": qty, "total_cost": cost, "estimated_gain": gain})

    return {
        "source": "annual_memory",
        "target_season": payload.target_season or "annual",
        "budget_tl": payload.budget_tl,
        "spent_tl": round(total_spent, 2),
        "remaining_tl": round(remaining, 2),
        "estimated_total_gain_tl": round(total_gain, 2),
        "selected_count": len(selected),
        "items": selected,
    }


@router.delete("/reset")
def reset_sales_history(current_user: dict = Depends(get_current_user)):
    """Eczanenin kayıtlı yıllık satış hafızasını temizler."""
    pharmacy_id = current_user["pharmacy_id"]
    delete_pharmacy_sales_history(pharmacy_id)
    return {"message": "Yıllık satış hafızası sıfırlandı."}


@router.get("/seasonal-plan")
def get_seasonal_plan_from_memory(
    months: str = Query("12,1,2"),
    safety_multiplier: float = Query(1.0, ge=0.5, le=3.0),
    q: str = Query(""),
    limit: int = Query(300, ge=1, le=2000),
    current_user: dict = Depends(get_current_user),
):
    """
    Kayıtlı 1-2 yıllık Satış Hafızası verisinden, eczacının seçtiği aylara göre
    (ör. 12,1,2 veya 6,7,8 veya tekil/karma aylar) geriye dönük satış ve
    sipariş önerisi üretir.
    """
    selected_months = []
    for part in (months or "").split(","):
        part = part.strip()
        if not part:
            continue
        try:
            m = int(part)
            if 1 <= m <= 12 and m not in selected_months:
                selected_months.append(m)
        except ValueError:
            continue
    if not selected_months:
        raise HTTPException(status_code=400, detail="En az 1 ay seçmelisiniz (1-12).")

    selected_months.sort()
    pharmacy_id = current_user["pharmacy_id"]
    data = get_annual_sales_summary(
        pharmacy_id=pharmacy_id,
        season_filter="all",
        query=q,
        limit=2000,
    )
    meta = data.get("meta") or {}
    all_items = data.get("items") or []
    if not all_items:
        return {
            "meta": meta,
            "selected_months": selected_months,
            "safety_multiplier": safety_multiplier,
            "summary": {
                "product_count": 0,
                "total_expected_units": 0.0,
                "total_recommended_units": 0,
            },
            "items": [],
        }

    plan_items = []
    total_expected = 0.0
    total_recommended = 0
    for it in all_items:
        profile = it.get("monthly_profile") or {}
        selected_sum = sum(float(profile.get(str(m), 0.0) or 0.0) for m in selected_months)
        if selected_sum <= 0:
            continue
        selected_monthly_avg = selected_sum / len(selected_months)
        recommended_qty = int(math.ceil(selected_sum * safety_multiplier))
        annual_avg = float(it.get("monthly_avg") or 0.0)
        lift_ratio = round(selected_monthly_avg / max(annual_avg, 0.25), 2)

        total_expected += selected_sum
        total_recommended += recommended_qty
        plan_items.append(
            {
                "barcode": it["barcode"],
                "product_name": it["product_name"],
                "season_tag": it["season_tag"],
                "peak_month": it["peak_month"],
                "annual_monthly_avg": round(annual_avg, 2),
                "selected_months_expected": round(selected_sum, 1),
                "selected_monthly_avg": round(selected_monthly_avg, 2),
                "recommended_qty": recommended_qty,
                "lift_ratio": lift_ratio,
            }
        )

    plan_items.sort(key=lambda x: (-x["recommended_qty"], -x["selected_months_expected"], x["product_name"].casefold()))

    return {
        "meta": meta,
        "selected_months": selected_months,
        "safety_multiplier": safety_multiplier,
        "summary": {
            "product_count": len(plan_items),
            "total_expected_units": round(total_expected, 1),
            "total_recommended_units": int(total_recommended),
        },
        "items": plan_items[:limit],
    }


@router.post("/mf-analyze")
async def mf_analyze_product(
    query: str = Form(""),
    target_mode: str = Form("monthly"),
    target_months: str = Form("12,1,2"),
    excel_period: str = Form("auto"),
    buy_qty: int = Form(10),
    free_qty: int = Form(2),
    current_stock: str = Form(""),
    file: Optional[UploadFile] = File(None),
    current_user: dict = Depends(get_current_user),
):
    """
    Ürün bazlı MF (Mal Fazlası) analiz modülü.
    - Ürün bazlı Excel yüklenirse (aylık, mevsimlik veya yıllık) öncelikle onu işler.
    - Excel yüklenmezse Satış Hafızası verisinden ilgili ilacın mevsimsel hareketini alır.
    - Aylık, Yıllık veya Özel (eczacının seçtiği aylar) stok hedefine göre depo MF seti önerir.
    """
    from app.services.barcode_catalog import normalize_product_name, resolve_product_info
    from app.services.sales_analyzer import _parse_sales_rows
    from app.services.sales_history_parser import MONTH_SHORT_TR, SEASON_LABELS, month_to_season, parse_dated_sales_files
    from app.db.database import get_connection

    if buy_qty < 1:
        raise HTTPException(status_code=400, detail="MF koşulunda 'Alınan' adet en az 1 olmalıdır.")
    if free_qty < 0:
        raise HTTPException(status_code=400, detail="MF koşulunda 'Bedelsiz' adet negatif olamaz.")

    mode = (target_mode or "monthly").strip().lower()
    if mode not in ("monthly", "annual", "custom"):
        mode = "monthly"

    selected_months = []
    for part in (target_months or "").split(","):
        part = part.strip()
        if not part:
            continue
        try:
            m = int(part)
            if 1 <= m <= 12 and m not in selected_months:
                selected_months.append(m)
        except ValueError:
            continue
    selected_months.sort()
    if mode == "custom" and not selected_months:
        raise HTTPException(status_code=400, detail="Özel stok hedefi için en az 1 ay seçmelisiniz.")

    q_raw = (query or "").strip()
    q_norm = normalize_product_name(q_raw)
    pharmacy_id = current_user["pharmacy_id"]
    warnings = []
    source = "memory"
    source_label = "Satış Hafızası (1–2 Yıllık)"
    candidates = []
    selected_item = None

    has_file = file is not None and bool(getattr(file, "filename", ""))
    if has_file:
        file_bytes = await file.read()
        filename = file.filename or "mf_rapor.xlsx"
        # 1) Önce tarihli satış Excel'i olarak okumayı dene (aylık / mevsimlik / yıllık)
        dated_parsed = None
        try:
            dated_parsed = parse_dated_sales_files([(file_bytes, filename)], require_one_year=False)
        except Exception:
            dated_parsed = None

        if dated_parsed and dated_parsed.get("rows"):
            source = "excel_dated"
            months_covered = max(1, int(dated_parsed["meta"].get("months_count") or 1))
            source_label = f"Yüklenen Excel ({filename} • {months_covered} aylık tarihli veri)"
            by_key = {}
            cal_seen = {m: set() for m in range(1, 13)}
            all_yms = set()
            for (ik, ym, bc, pn, season, qty) in dated_parsed["rows"]:
                all_yms.add(ym)
                try:
                    cm = int(ym.split("-")[1])
                except Exception:
                    cm = 1
                if 1 <= cm <= 12:
                    cal_seen[cm].add(ym)
                if ik not in by_key:
                    r_bc, r_pn = resolve_product_info(pn, bc)
                    by_key[ik] = {
                        "barcode": r_bc or "-",
                        "product_name": r_pn or pn,
                        "month_totals": {m: 0.0 for m in range(1, 13)},
                        "total_sold": 0.0,
                    }
                by_key[ik]["month_totals"][cm] += float(qty or 0.0)
                by_key[ik]["total_sold"] += float(qty or 0.0)

            total_m_denom = max(1, len(all_yms))
            cal_denoms = {m: max(1, len(ms)) for m, ms in cal_seen.items()}
            items_list = []
            for entry in by_key.values():
                profile = {
                    str(m): (round(entry["month_totals"][m] / cal_denoms[m], 2) if cal_seen[m] else 0.0)
                    for m in range(1, 13)
                }
                avg_m = round(entry["total_sold"] / total_m_denom, 2)
                peak_m = max(range(1, 13), key=lambda m: profile[str(m)])
                season_tag = SEASON_LABELS.get(month_to_season(peak_m), "Dengeli")
                items_list.append(
                    {
                        "barcode": entry["barcode"],
                        "product_name": entry["product_name"],
                        "monthly_avg": avg_m,
                        "total_sold": round(entry["total_sold"], 1),
                        "peak_month": MONTH_SHORT_TR.get(peak_m, str(peak_m)),
                        "season_tag": season_tag,
                        "monthly_profile": profile,
                        "months_with_data": sorted(m for m in range(1, 13) if cal_seen[m]),
                    }
                )
            items_list.sort(key=lambda x: (-x["total_sold"], x["product_name"].casefold()))
            if q_norm:
                matched = [
                    it for it in items_list
                    if q_norm in normalize_product_name(it["product_name"])
                    or q_raw.lower() in (it["barcode"] or "").lower()
                ]
                candidates = matched[:20]
            else:
                candidates = items_list[:20]
            if not candidates:
                raise HTTPException(
                    status_code=404,
                    detail=f"Yüklenen Excel'de '{q_raw}' ile eşleşen ürün bulunamadı.",
                )
            selected_item = candidates[0]
        else:
            # 2) Tarihsiz düz satış raporu olarak oku
            try:
                aggregated, _, _, _ = _parse_sales_rows(file_bytes, filename)
            except ExcelProcessingError as exc:
                raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
            except Exception as exc:
                raise HTTPException(status_code=400, detail=f"Excel okunamadı: {exc}") from exc

            ep = (excel_period or "auto").strip().lower()
            period_months = 12 if ep == "annual" else (3 if ep == "seasonal" else 1)
            period_name = "Yıllık (12 ay)" if ep == "annual" else ("Mevsimlik (3 ay)" if ep == "seasonal" else "Aylık (1 ay)")
            source = "excel_undated"
            source_label = f"Yüklenen Excel ({filename} • Tarihsiz, {period_name} varsayımı)"
            if ep == "auto":
                warnings.append("Yüklenen Excel'de tarih sütunu bulunamadı; dönem 1 aylık (aylık satış) olarak kabul edildi. Dosya mevsimlik veya yıllıksa 'Excel Dönemi' seçeneğini güncelleyin.")

            items_list = []
            for entry in aggregated.values():
                r_bc, r_pn = resolve_product_info(entry["product_name"], entry["barcode"])
                total_sold = float(entry["total_sold"] or 0.0)
                avg_m = round(total_sold / period_months, 2)
                profile = {str(m): avg_m for m in range(1, 13)}
                items_list.append(
                    {
                        "barcode": r_bc or "-",
                        "product_name": r_pn or entry["product_name"],
                        "monthly_avg": avg_m,
                        "total_sold": round(total_sold, 1),
                        "peak_month": "-",
                        "season_tag": "Düz Ortalama",
                        "monthly_profile": profile,
                        "months_with_data": list(range(1, 13)),
                    }
                )
            items_list.sort(key=lambda x: (-x["total_sold"], x["product_name"].casefold()))
            if q_norm:
                matched = [
                    it for it in items_list
                    if q_norm in normalize_product_name(it["product_name"])
                    or q_raw.lower() in (it["barcode"] or "").lower()
                ]
                candidates = matched[:20]
            else:
                candidates = items_list[:20]
            if not candidates:
                raise HTTPException(
                    status_code=404,
                    detail=f"Yüklenen Excel'de '{q_raw}' ile eşleşen ürün bulunamadı.",
                )
            selected_item = candidates[0]
    else:
        if not q_raw:
            raise HTTPException(
                status_code=400,
                detail="Satış Hafızası'ndan analiz için lütfen bir ilaç adı veya barkod girin ya da ürün bazlı Excel yükleyin.",
            )
        data = get_annual_sales_summary(
            pharmacy_id=pharmacy_id,
            season_filter="all",
            query=q_raw,
            limit=25,
        )
        found = data.get("items") or []
        if not found:
            raise HTTPException(
                status_code=404,
                detail=f"Satış Hafızası'nda '{q_raw}' ile eşleşen ürün bulunamadı. İlaç adını kontrol edin veya bu ürün için Excel yükleyin.",
            )
        for it in found:
            candidates.append(
                {
                    "barcode": it["barcode"],
                    "product_name": it["product_name"],
                    "monthly_avg": float(it.get("monthly_avg") or 0.0),
                    "total_sold": float(it.get("total_sold") or 0.0),
                    "peak_month": it.get("peak_month") or "-",
                    "season_tag": it.get("season_tag") or "Dengeli",
                    "monthly_profile": it.get("monthly_profile") or {str(m): 0.0 for m in range(1, 13)},
                    "months_with_data": list(range(1, 13)),
                }
            )
        # Barkod tam eşleşmesi varsa onu öne al
        exact_bc = [c for c in candidates if (c["barcode"] or "").lower() == q_raw.lower()]
        selected_item = exact_bc[0] if exact_bc else candidates[0]

    # Mevcut stok otomatik okuma (kullanıcı boş bıraktıysa günlük snapshot'tan al)
    auto_stock_used = False
    cur_stock = 0.0
    cs_str = (current_stock or "").strip().replace(",", ".")
    if cs_str != "":
        try:
            cur_stock = max(0.0, float(cs_str))
        except ValueError:
            raise HTTPException(status_code=400, detail="Mevcut stok geçerli bir sayı olmalıdır.")
    else:
        bc_val = (selected_item["barcode"] or "").strip()
        pname_val = (selected_item["product_name"] or "").strip()
        with get_connection() as conn:
            snap = None
            if bc_val and bc_val != "-":
                snap = conn.execute(
                    "SELECT stock FROM pharmacy_stock_snapshot WHERE pharmacy_id = ? AND LOWER(barcode) = LOWER(?) ORDER BY (CASE WHEN stock != 0 THEN 0 ELSE 1 END) LIMIT 1",
                    (pharmacy_id, bc_val),
                ).fetchone()
            if (not snap or snap["stock"] is None) and pname_val:
                snap = conn.execute(
                    "SELECT stock FROM pharmacy_stock_snapshot WHERE pharmacy_id = ? AND LOWER(product_name) = LOWER(?) ORDER BY (CASE WHEN stock != 0 THEN 0 ELSE 1 END) LIMIT 1",
                    (pharmacy_id, pname_val),
                ).fetchone()
            if snap and snap["stock"] is not None:
                cur_stock = max(0.0, float(snap["stock"]))
                auto_stock_used = True

    profile = selected_item["monthly_profile"]
    annual_monthly_avg = float(selected_item["monthly_avg"] or 0.0)

    if mode == "monthly":
        expected_demand = annual_monthly_avg
        target_label = "Aylık (1 Ay)"
        target_months_display = []
        cover_daily_rate = max(annual_monthly_avg / 30.0, 0.0)
    elif mode == "annual":
        profile_sum = sum(float(profile.get(str(m), 0.0) or 0.0) for m in range(1, 13))
        expected_demand = profile_sum if (source in ("memory", "excel_dated") and profile_sum > 0 and len(selected_item["months_with_data"]) >= 10) else annual_monthly_avg * 12.0
        target_label = "Yıllık (12 Ay)"
        target_months_display = list(range(1, 13))
        cover_daily_rate = max(expected_demand / 365.0, 0.0)
    else:
        # Özel ay seçimi
        if source == "excel_undated":
            expected_demand = annual_monthly_avg * len(selected_months)
        else:
            expected_demand = 0.0
            for m in selected_months:
                val = float(profile.get(str(m), 0.0) or 0.0)
                if val <= 0 and m not in selected_item["months_with_data"]:
                    val = annual_monthly_avg
                    warnings.append(f"{MONTH_SHORT_TR.get(m, str(m))} ayı için Excel'de veri yok; aylık ortalama ({annual_monthly_avg:.1f}) kullanıldı.")
                expected_demand += val
        target_label = "Özel: " + ", ".join(MONTH_SHORT_TR.get(m, str(m)) for m in selected_months)
        target_months_display = selected_months
        days_in_target = max(30, len(selected_months) * 30)
        cover_daily_rate = max(expected_demand / days_in_target, 0.0)

    expected_demand = round(expected_demand, 1)
    net_needed = max(0.0, round(expected_demand - cur_stock, 1))
    bundle_total = buy_qty + free_qty
    mf_label = f"{buy_qty}+{free_qty}" if free_qty > 0 else f"{buy_qty} (MF yok)"
    effective_discount_pct = round((free_qty / bundle_total) * 100.0, 2) if bundle_total > 0 else 0.0

    bundle_count = int(math.ceil(net_needed / bundle_total)) if net_needed > 0 else 0
    paid_units = bundle_count * buy_qty
    free_units = bundle_count * free_qty
    total_received = bundle_count * bundle_total
    ending_stock = round(cur_stock + total_received, 1)
    excess_units = round(max(0.0, ending_stock - expected_demand), 1)

    if cover_daily_rate > 0:
        days_of_cover = round(ending_stock / cover_daily_rate, 1)
        months_of_cover = round(days_of_cover / 30.0, 1)
    else:
        days_of_cover = None
        months_of_cover = None

    if net_needed <= 0:
        status_note = f"Mevcut stok ({cur_stock:g}) hedef dönem talebini ({expected_demand:g}) zaten karşılıyor; ek depo alımı önerilmiyor."
    elif bundle_count == 1 and excess_units > max(expected_demand * 0.5, 5):
        status_note = f"Tek MF seti ({total_received} kutu) hedef talebin belirgin üzerinde stok bırakıyor ({excess_units:g} kutu fazla). Daha küçük depo şartı değerlendirilebilir."
    else:
        status_note = f"Hedefi yakalamak için {bundle_count} set {mf_label} alımı önerilir ({paid_units} ücretli + {free_units} MF bedelsiz = {total_received} kutu)."

    return {
        "source": source,
        "source_label": source_label,
        "auto_stock_used": auto_stock_used,
        "product": {
            "barcode": selected_item["barcode"],
            "product_name": selected_item["product_name"],
            "season_tag": selected_item["season_tag"],
            "peak_month": selected_item["peak_month"],
            "annual_monthly_avg": round(annual_monthly_avg, 2),
            "total_sold": round(float(selected_item["total_sold"] or 0.0), 1),
            "monthly_profile": profile,
        },
        "candidates": [
            {
                "barcode": c["barcode"],
                "product_name": c["product_name"],
                "monthly_avg": c["monthly_avg"],
                "total_sold": c["total_sold"],
                "season_tag": c["season_tag"],
            }
            for c in candidates
        ],
        "plan": {
            "target_mode": mode,
            "target_months": target_months_display,
            "target_label": target_label,
            "expected_demand": expected_demand,
            "current_stock": round(cur_stock, 1),
            "net_needed": net_needed,
            "buy_qty": buy_qty,
            "free_qty": free_qty,
            "mf_label": mf_label,
            "bundle_total": bundle_total,
            "bundle_count": bundle_count,
            "paid_units": paid_units,
            "free_units": free_units,
            "total_received": total_received,
            "effective_discount_pct": effective_discount_pct,
            "ending_stock": ending_stock,
            "excess_units": excess_units,
            "days_of_cover": days_of_cover,
            "months_of_cover": months_of_cover,
            "status_note": status_note,
        },
        "warnings": warnings,
    }
