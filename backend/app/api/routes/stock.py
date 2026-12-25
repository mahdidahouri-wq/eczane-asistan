import json
from typing import List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.security import get_current_user
from app.core.exceptions import ExcelProcessingError
from app.db.database import (
    add_ignored_product,
    apply_daily_sales_to_memories,
    clear_pharmacy_stock_memory,
    delete_hike_simulation,
    get_pharmacy_stock_memory_meta,
    lookup_barcode_full,
    replace_pharmacy_stock_snapshot,
    upsert_stock_memory_meta,
    get_hike_history_source,
    get_preseason_history_source,
    get_dead_stock_source,
    get_hike_simulation,
    save_hike_simulation,
    dismiss_threshold_suggestion,
    get_ignored_item_keys,
    delete_seasonal_analysis,
    get_annual_sales_velocity_map,
    get_saved_monthly_sales_map,
    get_seasonal_analysis,
    save_seasonal_analysis,
    add_out_of_stock_item,
    list_ignored_products,
    list_out_of_stock_items,
    remove_out_of_stock_item,
    list_threshold_suggestions,
    make_product_item_key,
    record_daily_stock_history,
    remove_ignored_product,
    set_custom_min_threshold,
)
from app.schemas.stock import (
    DutyPrepResponse,
    ExportDutyPrepRequest,
    ExportHikeSimulationRequest,
    ExportOrderRequest,
    ExportRunoutRequest,
    ExportSeasonalRequest,
    SeasonalResponse,
    ExportSalesAnalysisRequest,
    HikeSimulationResponse,
    ProductItem,
    RunoutResponse,
    SalesMergeResponse,
    StandaloneSalesResponse,
    StockAnalysisResponse,
)
from app.services.duty_analyzer import analyze_duty_preparation
from app.services.excel_exporter import (
    build_export_filename,
    generate_dead_stock_excel,
    generate_duty_prep_excel,
    generate_hike_simulation_excel,
    generate_order_excel,
    generate_runout_excel,
    generate_sales_analysis_excel,
)
from app.services.excel_parser import parse_stock_excel
from app.services.price_hike_simulator import simulate_price_hike_stock
from app.services.preseason_investment import analyze_preseason_investment
from app.services.dead_stock_analyzer import analyze_dead_stock
from app.services.seasonal_analyzer import analyze_seasonal_sales
from app.services.runout_analyzer import analyze_runout_countdown
from app.services.sales_analyzer import analyze_and_merge_sales, analyze_standalone_sales

router = APIRouter(prefix="/stock", tags=["Stok ve Sipariş"], dependencies=[Depends(get_current_user)])


def _validate_excel_filename(filename: str):
    if not filename.lower().endswith(settings.ALLOWED_EXTENSIONS):
        raise HTTPException(
            status_code=400,
            detail="Desteklenmeyen dosya formatı. Lütfen .xlsx, .xls veya .pdf dosyası yükleyin.",
        )


@router.post("/analyze", response_model=StockAnalysisResponse)
async def analyze_stock_file(
    file: UploadFile = File(...),
    low_stock_threshold: int = Form(3),
    min_monthly_sales: float = Form(0.0),
    current_user: dict = Depends(get_current_user),
):
    """Yüklenen Excel (.xlsx / .xls) dosyasını analiz eder; sıfır, azalan ve negatif stokları döndürür."""
    if low_stock_threshold < 1 or low_stock_threshold > 100:
        raise HTTPException(status_code=400, detail="Kritik stok eşiği 1 ile 100 arasında olmalıdır.")
    filename = file.filename or "dosya"
    _validate_excel_filename(filename)

    content = await file.read()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=400,
            detail=f"Dosya boyutu çok büyük. Maksimum izin verilen boyut {settings.MAX_UPLOAD_SIZE_MB} MB'dır.",
        )

    try:
        result = parse_stock_excel(content, filename, low_stock_threshold=low_stock_threshold)
    except ExcelProcessingError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    pharmacy_id = current_user["pharmacy_id"]
    try:
        ignored_keys = get_ignored_item_keys(pharmacy_id)
        if ignored_keys:
            filtered_zero = [
                item for item in result.order_list
                if make_product_item_key(item.barcode, item.product_name) not in ignored_keys
            ]
            filtered_low = [
                item for item in result.low_stock_items
                if make_product_item_key(item.barcode, item.product_name) not in ignored_keys
            ]
            hidden_count = (len(result.order_list) - len(filtered_zero)) + (len(result.low_stock_items) - len(filtered_low))
            result.order_list = filtered_zero
            result.low_stock_items = filtered_low
            result.summary.zero_stock_count = len(filtered_zero)
            result.summary.low_stock_count = len(filtered_low)
            if hidden_count > 0:
                result.warnings.append(f"{hidden_count} ürün 'Bir Daha Önerme' listenizde olduğu için gizlendi.")

        if min_monthly_sales > 0:
            sales_map = get_annual_sales_velocity_map(pharmacy_id) or get_saved_monthly_sales_map(pharmacy_id)
            if sales_map:
                kept_low = []
                skipped_slow_low = 0
                for item in result.low_stock_items:
                    ik = make_product_item_key(item.barcode, item.product_name)
                    bc = (item.barcode or "").strip().lower()
                    m_sales = sales_map.get(ik)
                    if m_sales is None and bc and bc != "-":
                        m_sales = sales_map.get(f"b:{bc}")
                    if m_sales is not None and m_sales < min_monthly_sales:
                        skipped_slow_low += 1
                    else:
                        kept_low.append(item)
                result.low_stock_items = kept_low
                result.summary.low_stock_count = len(kept_low)
                if skipped_slow_low > 0:
                    result.warnings.append(
                        f"Aylık satışı {min_monthly_sales:g} kutunun altında olan {skipped_slow_low} yavaş/tek-kutu ürün azalan stok listesinden gizlendi."
                    )
            else:
                result.warnings.append(
                    "Kayıtlı aylık satış hızı bulunamadı; filtreyi kullanmak için 'Kardeş Eczaneler' veya aylık satış raporu üzerinden satış verisi kaydedin."
                )

        record_daily_stock_history(pharmacy_id, result.order_list, result.low_stock_items)
        # Günlük stok raporu yüklendiğinde Stok Hafızası'nı otomatik güncelle
        try:
            from app.api.routes.sister import _extract_stock_snapshot_from_excel
            snap_items = _extract_stock_snapshot_from_excel(content, filename, period_days=30)
            if snap_items:
                snap_res = replace_pharmacy_stock_snapshot(pharmacy_id, snap_items)
                total_pos_units = sum(max(0.0, float(x.get("stock") or 0.0)) for x in snap_items)
                upsert_stock_memory_meta(
                    pharmacy_id=pharmacy_id,
                    unique_products=snap_res["shared_count"],
                    total_units=total_pos_units,
                    last_filename=filename,
                    last_source="daily_stock_report",
                )
                result.warnings.append(
                    f"Stok Hafızası bu raporla otomatik güncellendi ({snap_res['shared_count']} ürün)."
                )
        except Exception:
            pass
    except Exception:
        pass
    return result


@router.post("/analyze-sales", response_model=StandaloneSalesResponse)
async def analyze_sales_file(
    file: UploadFile = File(...),
    period_days: int = Form(7),
    target_days: int = Form(7),
    auto_update_memory: bool = Form(True),
    current_user: dict = Depends(get_current_user),
):
    """Bağımsız haftalık, aylık veya 90 günlük satış raporunu analiz eder ve istenirse hafızayı otomatik günceller."""
    filename = file.filename or "satis_raporu"
    _validate_excel_filename(filename)

    if period_days not in (7, 30, 90):
        raise HTTPException(status_code=400, detail="Satış dönemi 7, 30 veya 90 gün olmalıdır.")
    if target_days < 1 or target_days > 90:
        raise HTTPException(status_code=400, detail="Hedef stok günü 1 ile 90 arasında olmalıdır.")

    content = await file.read()
    try:
        res = analyze_standalone_sales(
            file_bytes=content,
            filename=filename,
            period_days=period_days,
            target_days=target_days,
        )
    except ExcelProcessingError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    if auto_update_memory and res.items:
        try:
            sales_payload = [
                {
                    "barcode": it.barcode,
                    "product_name": it.product_name,
                    "qty_sold": float(it.total_sold or 0.0),
                }
                for it in res.items
                if float(it.total_sold or 0.0) > 0
            ]
            if sales_payload:
                apply_daily_sales_to_memories(current_user["pharmacy_id"], sales_payload, filename=filename)
        except Exception:
            pass
    return res


@router.post("/simulate-hike", response_model=HikeSimulationResponse)
async def simulate_hike(
    file: Optional[UploadFile] = File(None),
    period_days: int = Form(90),
    budget_tl: float = Form(100000.0),
    expected_hike_pct: float = Form(25.0),
    max_stock_days: int = Form(45),
    default_unit_cost: float = Form(120.0),
    strategy: str = Form("velocity"),
    min_monthly_sales: float = Form(3.0),
    excluded_items: str = Form("[]"),
    target_months: str = Form("[]"),
    current_user: dict = Depends(get_current_user),
):
    """
    İlaç zammı öncesi bütçeyi en hızlı dönen ürünlere dağıtarak akıllı stok planı oluşturur.
    - Dosya yüklenirse yüklenen Excel / PDF raporunu kullanır.
    - Dosya yüklenmezse yıllık satış hafızasını (pharmacy_monthly_sales) kullanır.
    - target_months verilirse (ör. [1, 2, 3]) o ayların hareketine göre mal alımı önerir.
    """
    if budget_tl <= 0:
        raise HTTPException(status_code=400, detail="Bütçe tutarı 0'dan büyük olmalıdır.")
    if expected_hike_pct <= 0 or expected_hike_pct > 200:
        raise HTTPException(status_code=400, detail="Beklenen zam oranı %1 ile %200 arasında olmalıdır.")

    content: Optional[bytes] = None
    filename = "Yıllık Satış Hafızası"
    if file is not None and file.filename:
        filename = file.filename
        _validate_excel_filename(filename)
        content = await file.read()

    try:
        clean_strategy = "profit" if strategy == "profit" else "velocity"
        try:
            parsed_excluded = json.loads(excluded_items) if excluded_items else []
            if not isinstance(parsed_excluded, list):
                parsed_excluded = []
        except Exception:
            parsed_excluded = []
        clean_excluded = [str(x).strip() for x in parsed_excluded if str(x).strip()]

        try:
            parsed_months = json.loads(target_months) if target_months else []
            if not isinstance(parsed_months, list):
                parsed_months = []
        except Exception:
            parsed_months = []
        clean_months = sorted({int(m) for m in parsed_months if str(m).isdigit() and 1 <= int(m) <= 12})

        history_source = None
        if content is None or clean_months:
            history_source = get_hike_history_source(current_user["pharmacy_id"], clean_months)
        else:
            # Dosya yüklendiğinde stok sütunu yoksa snapshot'tan doldurabilmek için hafif stok bilgisi de alınabilir
            history_source = get_hike_history_source(current_user["pharmacy_id"], None)

        sim_result = simulate_price_hike_stock(
            file_bytes=content,
            filename=filename,
            period_days=period_days,
            budget_tl=budget_tl,
            expected_hike_pct=expected_hike_pct,
            max_stock_days=max_stock_days,
            default_unit_cost=default_unit_cost,
            strategy=clean_strategy,
            min_monthly_sales=max(0.0, float(min_monthly_sales)),
            excluded_keys=clean_excluded,
            target_months=clean_months,
            history_source=history_source,
        )
        try:
            saved_payload = {
                "params": {
                    "period_days": period_days,
                    "budget_tl": budget_tl,
                    "expected_hike_pct": expected_hike_pct,
                    "max_stock_days": max_stock_days,
                    "default_unit_cost": default_unit_cost,
                    "strategy": clean_strategy,
                    "min_monthly_sales": max(0.0, float(min_monthly_sales)),
                    "excluded_items": clean_excluded,
                    "target_months": clean_months,
                    "data_source": sim_result.summary.data_source,
                },
                "result": sim_result.model_dump(),
            }
            save_hike_simulation(current_user["pharmacy_id"], json.dumps(saved_payload, ensure_ascii=False))
        except Exception:
            pass
        return sim_result
    except ExcelProcessingError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/analyze-duty", response_model=DutyPrepResponse)
async def analyze_duty(
    day1_file: UploadFile = File(...),
    day2_file: Optional[UploadFile] = File(None),
    stock_file: Optional[UploadFile] = File(None),
    safety_multiplier: float = Form(1.2),
):
    """Bilge Eczanem'de 00:00 sonrası bölünen 2 günlük nöbet raporlarını birleştirip nöbet stoğu önerir."""
    d1_name = day1_file.filename or "nobet_gun1.xlsx"
    _validate_excel_filename(d1_name)
    d1_bytes = await day1_file.read()

    d2_bytes: Optional[bytes] = None
    d2_name: Optional[str] = None
    if day2_file is not None and day2_file.filename:
        d2_name = day2_file.filename
        _validate_excel_filename(d2_name)
        d2_bytes = await day2_file.read()

    st_bytes: Optional[bytes] = None
    st_name: Optional[str] = None
    if stock_file is not None and stock_file.filename:
        st_name = stock_file.filename
        _validate_excel_filename(st_name)
        st_bytes = await stock_file.read()

    try:
        return analyze_duty_preparation(
            day1_bytes=d1_bytes,
            day1_filename=d1_name,
            day2_bytes=d2_bytes,
            day2_filename=d2_name,
            stock_bytes=st_bytes,
            stock_filename=st_name,
            safety_multiplier=safety_multiplier,
        )
    except ExcelProcessingError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/analyze-runout", response_model=RunoutResponse)
async def analyze_runout(
    stock_file: UploadFile = File(...),
    sales_file: UploadFile = File(...),
    period_days: int = Form(30),
    alert_threshold_days: int = Form(5),
    target_days: int = Form(14),
):
    """Mevcut stok ile satış hızını birleştirip ürünlerin kaç gün içinde tükeneceğini hesaplar."""
    st_name = stock_file.filename or "stok.xlsx"
    sa_name = sales_file.filename or "satis.xlsx"
    _validate_excel_filename(st_name)
    _validate_excel_filename(sa_name)

    st_bytes = await stock_file.read()
    sa_bytes = await sales_file.read()
    try:
        return analyze_runout_countdown(
            stock_bytes=st_bytes,
            stock_filename=st_name,
            sales_bytes=sa_bytes,
            sales_filename=sa_name,
            period_days=period_days,
            alert_threshold_days=alert_threshold_days,
            target_days=target_days,
        )
    except ExcelProcessingError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/merge-sales", response_model=SalesMergeResponse)
async def merge_sales_report(
    file: UploadFile = File(...),
    order_list_json: str = Form(...),
    period_days: int = Form(7),
    target_days: int = Form(7),
    auto_update_memory: bool = Form(True),
    current_user: dict = Depends(get_current_user),
):
    """7/30/90 günlük satış raporunu okuyup sıfır stoklu sipariş listesine otomatik sipariş adedi ekler."""
    filename = file.filename or "satis_raporu"
    _validate_excel_filename(filename)

    if period_days not in (7, 30, 90):
        raise HTTPException(status_code=400, detail="Satış dönemi 7, 30 veya 90 gün olmalıdır.")
    if target_days < 1 or target_days > 90:
        raise HTTPException(status_code=400, detail="Hedef stok günü 1 ile 90 arasında olmalıdır.")

    try:
        raw_items = json.loads(order_list_json)
        order_list: List[ProductItem] = [ProductItem(**item) for item in raw_items]
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Sipariş listesi verisi okunamadı.") from exc

    content = await file.read()
    try:
        res = analyze_and_merge_sales(
            file_bytes=content,
            filename=filename,
            order_list=order_list,
            period_days=period_days,
            target_days=target_days,
        )
    except ExcelProcessingError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    if auto_update_memory:
        try:
            from app.services.sales_analyzer import _parse_sales_rows
            aggregated, _, _, _ = _parse_sales_rows(content, filename)
            sales_payload = [
                {
                    "barcode": v.get("barcode") or "-",
                    "product_name": v.get("product_name") or "",
                    "qty_sold": float(v.get("total_sold") or 0.0),
                }
                for v in aggregated.values()
                if float(v.get("total_sold") or 0.0) > 0
            ]
            if sales_payload:
                apply_daily_sales_to_memories(current_user["pharmacy_id"], sales_payload, filename=filename)
        except Exception:
            pass
    return res


@router.post("/export")
async def export_order_excel(payload: ExportOrderRequest):
    excel_bytes = generate_order_excel(payload.items)
    filename = build_export_filename("eczane_siparis_listesi")
    return Response(
        content=excel_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/export-sales")
async def export_sales_excel(payload: ExportSalesAnalysisRequest):
    excel_bytes = generate_sales_analysis_excel(payload.items)
    filename = build_export_filename("eczane_satis_analizi")
    return Response(
        content=excel_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/export-hike")
async def export_hike_excel(payload: ExportHikeSimulationRequest):
    excel_bytes = generate_hike_simulation_excel(payload.items)
    filename = build_export_filename("eczane_zam_oncesi_stok_plani")
    return Response(
        content=excel_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/export-duty")
async def export_duty_excel(payload: ExportDutyPrepRequest):
    excel_bytes = generate_duty_prep_excel(payload.items)
    filename = build_export_filename("eczane_nobet_hazirlik_listesi")
    return Response(
        content=excel_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/export-runout")
async def export_runout_excel(payload: ExportRunoutRequest):
    excel_bytes = generate_runout_excel(payload.items)
    filename = build_export_filename("eczane_bitmeden_yakala")
    return Response(
        content=excel_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


class IgnoreProductRequest(BaseModel):
    barcode: str = "-"
    product_name: str = Field(..., min_length=1, max_length=250)


class ApplyThresholdRequest(BaseModel):
    item_key: str = Field(..., min_length=2)
    threshold: int = Field(..., ge=1, le=100)


class DismissThresholdRequest(BaseModel):
    item_key: str = Field(..., min_length=2)


@router.get("/ignored")
def get_ignored_products(current_user: dict = Depends(get_current_user)):
    items = list_ignored_products(current_user["pharmacy_id"])
    return {"items": items, "count": len(items)}


@router.post("/ignored")
def hide_product(payload: IgnoreProductRequest, current_user: dict = Depends(get_current_user)):
    try:
        saved = add_ignored_product(current_user["pharmacy_id"], payload.barcode, payload.product_name)
        return {"item": saved, "message": f"'{saved['product_name']}' gizleme listesine eklendi."}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/ignored")
def restore_product(item_key: str = Query(..., min_length=2), current_user: dict = Depends(get_current_user)):
    removed = remove_ignored_product(current_user["pharmacy_id"], item_key)
    if not removed:
        raise HTTPException(status_code=404, detail="Gizlenen ürün bulunamadı.")
    return {"message": "Ürün gizleme listesinden çıkarıldı."}


@router.get("/out-of-stock")
def get_out_of_stock_list(current_user: dict = Depends(get_current_user)):
    items = list_out_of_stock_items(current_user["pharmacy_id"])
    return {"items": items, "count": len(items)}


@router.post("/out-of-stock")
def create_out_of_stock_item(payload: IgnoreProductRequest, current_user: dict = Depends(get_current_user)):
    try:
        saved = add_out_of_stock_item(current_user["pharmacy_id"], payload.barcode, payload.product_name)
        return {"item": saved, "message": f"'{saved['product_name']}' Yok Listesine eklendi."}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/out-of-stock")
def delete_out_of_stock_item(item_key: str = Query(..., min_length=2), current_user: dict = Depends(get_current_user)):
    removed = remove_out_of_stock_item(current_user["pharmacy_id"], item_key)
    if not removed:
        raise HTTPException(status_code=404, detail="Ürün Yok Listesinde bulunamadı.")
    return {"message": "Ürün Yok Listesinden çıkarıldı."}


@router.get("/threshold-suggestions")
def get_threshold_suggestions(
    default_threshold: int = Query(3, ge=1, le=100),
    current_user: dict = Depends(get_current_user),
):
    items = list_threshold_suggestions(current_user["pharmacy_id"], default_threshold=default_threshold)
    return {"items": items, "count": len(items)}


@router.post("/threshold-suggestions/apply")
def apply_threshold_suggestion(payload: ApplyThresholdRequest, current_user: dict = Depends(get_current_user)):
    updated = set_custom_min_threshold(current_user["pharmacy_id"], payload.item_key, payload.threshold)
    if not updated:
        raise HTTPException(status_code=404, detail="Ürün geçmiş kaydı bulunamadı.")
    return {"message": f"Minimum stok eşiği {payload.threshold} kutu olarak kaydedildi."}


@router.post("/threshold-suggestions/dismiss")
def dismiss_suggestion(payload: DismissThresholdRequest, current_user: dict = Depends(get_current_user)):
    dismissed = dismiss_threshold_suggestion(current_user["pharmacy_id"], payload.item_key)
    if not dismissed:
        raise HTTPException(status_code=404, detail="Ürün geçmiş kaydı bulunamadı.")
    return {"message": "Eşik önerisi yoksayıldı."}


@router.get("/hike-simulation/latest")
def get_latest_hike_simulation(current_user: dict = Depends(get_current_user)):
    saved = get_hike_simulation(current_user["pharmacy_id"])
    if not saved:
        return {"found": False, "params": None, "result": None, "updated_at": None}
    try:
        parsed = json.loads(saved["payload_json"])
    except Exception:
        return {"found": False, "params": None, "result": None, "updated_at": None}
    return {
        "found": True,
        "params": parsed.get("params"),
        "result": parsed.get("result"),
        "updated_at": saved["updated_at"],
    }


@router.delete("/hike-simulation/latest")
def clear_latest_hike_simulation(current_user: dict = Depends(get_current_user)):
    delete_hike_simulation(current_user["pharmacy_id"])
    return {"message": "Kayıtlı zam simülasyonu verileri temizlendi."}


@router.post("/analyze-seasonal", response_model=SeasonalResponse)
async def analyze_seasonal(
    winter_file: Optional[UploadFile] = File(None),
    spring_file: Optional[UploadFile] = File(None),
    summer_file: Optional[UploadFile] = File(None),
    autumn_file: Optional[UploadFile] = File(None),
    target_season: str = Form("winter"),
    target_days: int = Form(30),
    safety_multiplier: float = Form(1.0),
    current_user: dict = Depends(get_current_user),
):
    """4 mevsim (en az 2 mevsim) satış Excel dosyalarını karşılaştırıp veritabanına kaydeder."""
    season_files = {}
    for key, upload in (
        ("winter", winter_file),
        ("spring", spring_file),
        ("summer", summer_file),
        ("autumn", autumn_file),
    ):
        if upload is not None and upload.filename:
            _validate_excel_filename(upload.filename)
            season_files[key] = (await upload.read(), upload.filename)

    try:
        res = analyze_seasonal_sales(
            season_files=season_files,
            target_season=target_season,
            target_days=max(7, min(120, int(target_days))),
            safety_multiplier=max(0.5, min(2.0, float(safety_multiplier))),
        )
    except ExcelProcessingError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    try:
        payload = {
            "params": {
                "target_season": res.summary.target_season,
                "target_days": res.summary.target_days,
                "safety_multiplier": res.summary.safety_multiplier,
            },
            "result": res.model_dump(),
        }
        save_seasonal_analysis(current_user["pharmacy_id"], json.dumps(payload, ensure_ascii=False))
    except Exception:
        pass
    return res


@router.get("/seasonal/latest")
async def get_latest_seasonal(current_user: dict = Depends(get_current_user)):
    """Kayıtlı son mevsimsel analizi döndürür."""
    row = get_seasonal_analysis(current_user["pharmacy_id"])
    if not row:
        return {"found": False, "params": None, "result": None, "updated_at": None}
    try:
        parsed = json.loads(row["payload_json"])
    except Exception:
        return {"found": False, "params": None, "result": None, "updated_at": None}
    return {
        "found": True,
        "params": parsed.get("params"),
        "result": parsed.get("result"),
        "updated_at": row["updated_at"],
    }


@router.delete("/seasonal/latest")
async def remove_latest_seasonal(current_user: dict = Depends(get_current_user)):
    """Kayıtlı mevsimsel analizi siler."""
    delete_seasonal_analysis(current_user["pharmacy_id"])
    return {"message": "Kayıtlı mevsimsel analiz temizlendi."}


@router.post("/export-seasonal")
async def export_seasonal_excel(payload: ExportSeasonalRequest):
    """Mevsimsel analiz sonucunu .xlsx olarak indirir."""
    import io
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    wb = Workbook()
    ws = wb.active
    ws.title = "Mevsimsel Analiz"
    headers = [
        "Barkod",
        "Ürün Adı",
        "Kış / Ay",
        "İlkbahar / Ay",
        "Yaz / Ay",
        "Sonbahar / Ay",
        "Yıllık Ort. / Ay",
        "Mevsim Etiketi",
        "Dalgalanma (x)",
        "Hedef Öneri (Kutu)",
    ]
    ws.append(headers)
    fill = PatternFill(start_color="1E3A5F", end_color="1E3A5F", fill_type="solid")
    font = Font(color="FFFFFF", bold=True)
    for col in range(1, len(headers) + 1):
        c = ws.cell(row=1, column=col)
        c.fill = fill
        c.font = font
        c.alignment = Alignment(horizontal="center", vertical="center")
    for it in payload.items:
        ws.append([
            it.barcode,
            it.product_name,
            it.winter_monthly,
            it.spring_monthly,
            it.summer_monthly,
            it.autumn_monthly,
            it.annual_monthly_avg,
            it.season_tag,
            it.seasonality_ratio,
            it.recommended_qty,
        ])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="eczane_mevsimsel_analiz.xlsx"'},
    )

@router.post("/preseason-investment")
async def preseason_investment_opportunities(
    file: Optional[UploadFile] = File(None),
    season: str = Form("winter"),
    budget_tl: float = Form(150000.0),
    expected_hike_pct: float = Form(20.0),
    coverage_days: int = Form(90),
    default_unit_cost: float = Form(120.0),
    min_monthly_sales: float = Form(3.0),
    min_peak_ratio: float = Form(1.25),
    current_user: dict = Depends(get_current_user),
):
    """
    Sezon Öncesi Yatırım Fırsatları.
    - Dosya yüklenirse dosyadan hesaplar.
    - Dosya yüklenmezse yıllık satış hafızasını kullanır ve güncel stoğu Kardeş Eczaneler verisinden çeker.
    """
    try:
        if file is not None and file.filename:
            _validate_excel_filename(file.filename)
            content = await file.read()
            max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
            if len(content) > max_bytes:
                raise HTTPException(
                    status_code=400,
                    detail=f"Dosya boyutu çok büyük. Maksimum {settings.MAX_UPLOAD_SIZE_MB} MB izin verilir.",
                )
            return analyze_preseason_investment(
                season=season,
                file_bytes=content,
                filename=file.filename,
                budget_tl=budget_tl,
                expected_hike_pct=expected_hike_pct,
                coverage_days=coverage_days,
                default_unit_cost=default_unit_cost,
                min_monthly_sales=min_monthly_sales,
                min_peak_ratio=min_peak_ratio,
            )

        history_source = get_preseason_history_source(current_user["pharmacy_id"])
        return analyze_preseason_investment(
            season=season,
            file_bytes=None,
            filename="Yıllık Satış Hafızası",
            budget_tl=budget_tl,
            expected_hike_pct=expected_hike_pct,
            coverage_days=coverage_days,
            default_unit_cost=default_unit_cost,
            min_monthly_sales=min_monthly_sales,
            min_peak_ratio=min_peak_ratio,
            history_source=history_source,
        )
    except HTTPException:
        raise
    except (ValueError, ExcelProcessingError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

class ExportDeadStockRequest(BaseModel):
    items: List[dict]


@router.post("/dead-stock")
async def dead_stock_analysis(
    file: Optional[UploadFile] = File(None),
    inactive_days: int = Form(180),
    slow_cover_days: int = Form(180),
    default_unit_cost: float = Form(120.0),
    alt_annual_rate_pct: float = Form(40.0),
    current_user: dict = Depends(get_current_user),
):
    """
    Hareketsiz Stok (Ölü Sermaye) analizi.
    - Dosya yüklenirse stok ve satışı dosyadan okur.
    - Dosya yüklenmezse güncel stoğu Kardeş Eczaneler verisinden, satışı yıllık hafızadan alır.
    """
    try:
        if file is not None and file.filename:
            _validate_excel_filename(file.filename)
            content = await file.read()
            max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
            if len(content) > max_bytes:
                raise HTTPException(
                    status_code=400,
                    detail=f"Dosya boyutu çok büyük. Maksimum {settings.MAX_UPLOAD_SIZE_MB} MB izin verilir.",
                )
            return analyze_dead_stock(
                file_bytes=content,
                filename=file.filename,
                inactive_days=inactive_days,
                slow_cover_days=slow_cover_days,
                default_unit_cost=default_unit_cost,
                alt_annual_rate_pct=alt_annual_rate_pct,
            )

        source_data = get_dead_stock_source(current_user["pharmacy_id"])
        return analyze_dead_stock(
            file_bytes=None,
            filename="Yıllık Satış Hafızası + Kardeş Stok",
            inactive_days=inactive_days,
            slow_cover_days=slow_cover_days,
            default_unit_cost=default_unit_cost,
            alt_annual_rate_pct=alt_annual_rate_pct,
            source_data=source_data,
        )
    except HTTPException:
        raise
    except (ValueError, ExcelProcessingError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/export-dead-stock")
async def export_dead_stock_excel(payload: ExportDeadStockRequest):
    excel_bytes = generate_dead_stock_excel(payload.items)
    filename = build_export_filename("hareketsiz_stok")
    return Response(
        content=excel_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )



@router.get("/memory/status")
def get_stock_memory_status(current_user: dict = Depends(get_current_user)):
    """Eczanenin güncel Stok Hafızası durumunu döndürür."""
    return get_pharmacy_stock_memory_meta(current_user["pharmacy_id"])


@router.post("/memory/upload")
async def upload_stock_memory(
    file: UploadFile = File(...),
    period_days: int = Form(30),
    current_user: dict = Depends(get_current_user),
):
    """
    Güncel stok raporunu (.xlsx / .xls / .pdf) Stok Hafızası olarak kaydeder.
    Hareketsiz Stok, Hızlı Barkod Arama, Kardeş Eczaneler, Zam ve Sezon Öncesi
    modülleri doğrudan bu hafızadan beslenir.
    """
    filename = file.filename or "guncel_stok.xlsx"
    _validate_excel_filename(filename)
    if period_days < 1 or period_days > 365:
        raise HTTPException(status_code=400, detail="Rapor dönemi 1 ile 365 gün arasında olmalıdır.")

    content = await file.read()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=400,
            detail=f"Dosya boyutu çok büyük. Maksimum izin verilen boyut {settings.MAX_UPLOAD_SIZE_MB} MB'dır.",
        )

    from app.api.routes.sister import _extract_stock_snapshot_from_excel
    try:
        items = _extract_stock_snapshot_from_excel(content, filename, period_days=period_days)
    except ExcelProcessingError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    pharmacy_id = current_user["pharmacy_id"]
    snap_res = replace_pharmacy_stock_snapshot(pharmacy_id, items)
    total_pos_units = sum(max(0.0, float(x.get("stock") or 0.0)) for x in items)
    meta = upsert_stock_memory_meta(
        pharmacy_id=pharmacy_id,
        unique_products=snap_res["shared_count"],
        total_units=total_pos_units,
        last_filename=filename,
        last_source="stock_report",
    )
    return {
        "message": (
            f"Stok Hafızası güncellendi: {meta['unique_products']} ürün, "
            f"{meta['total_units']:g} kutu kaydedildi."
        ),
        "meta": meta,
    }


@router.delete("/memory/reset")
def reset_stock_memory(current_user: dict = Depends(get_current_user)):
    """Eczanenin kayıtlı Stok Hafızasını temizler."""
    removed = clear_pharmacy_stock_memory(current_user["pharmacy_id"])
    return {"removed_count": removed, "message": "Stok Hafızası temizlendi."}


@router.get("/barcode-lookup")
def unified_barcode_lookup(
    q: str = Query(..., min_length=1, max_length=120),
    current_user: dict = Depends(get_current_user),
):
    """
    Hızlı Barkod Arama: Tek istekte Stok Hafızası, Satış Hafızası ve
    Kardeş Eczaneler grubundaki eşleşmeleri döndürür.
    """
    return lookup_barcode_full(current_user["pharmacy_id"], q)
