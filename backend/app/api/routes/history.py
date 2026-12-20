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
            detail="Desteklenmeyen dosya formatı. Lütfen .xlsx veya .xls uzantılı Excel dosyası yükleyin.",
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
