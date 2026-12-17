import io
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

from app.core.config import settings
from app.core.exceptions import ExcelProcessingError
from app.core.security import get_current_user
from app.db.database import (
    clear_pharmacy_stock_snapshot,
    create_sister_group,
    get_sister_group_info,
    join_sister_group,
    leave_sister_group,
    match_sibling_stock_for_items,
    replace_pharmacy_stock_snapshot,
    search_sister_group_stock,
)
from app.schemas.sister import (
    CreateSisterGroupRequest,
    ExportSisterStockRequest,
    JoinSisterGroupRequest,
    MatchSisterStockRequest,
    MatchSisterStockResponse,
    SisterGroupStatusResponse,
    SisterStockSearchResponse,
    SyncStockResponse,
)
from app.services.excel_exporter import build_export_filename
from app.services.excel_parser import _clean_barcode, _clean_product_name, _parse_stock_value, _score_columns
import pandas as pd

router = APIRouter(prefix="/sister", tags=["Kardeş Eczaneler"], dependencies=[Depends(get_current_user)])


def _extract_stock_snapshot_from_excel(file_bytes: bytes, filename: str) -> list:
    if not file_bytes:
        raise ExcelProcessingError("Yüklenen dosya boş görünüyor.")
    lower_name = filename.lower()
    if lower_name.endswith(".xlsx"):
        engine = "openpyxl"
    elif lower_name.endswith(".xls"):
        engine = "xlrd"
    else:
        raise ExcelProcessingError("Desteklenmeyen dosya formatı. Lütfen .xlsx veya .xls dosyası yükleyin.")

    try:
        raw_df = pd.read_excel(io.BytesIO(file_bytes), sheet_name=0, header=None, engine=engine)
    except Exception as exc:
        raise ExcelProcessingError("Excel dosyası okunamadı.") from exc

    if raw_df.empty:
        raise ExcelProcessingError("Excel dosyasında veri bulunamadı.")

    best_row_idx = -1
    best_cols = (None, None, None, 0)
    for row_idx in range(min(20, len(raw_df))):
        b_idx, n_idx, s_idx, score = _score_columns(raw_df.iloc[row_idx].tolist())
        if n_idx is not None and s_idx is not None and score > best_cols[3]:
            best_row_idx = row_idx
            best_cols = (b_idx, n_idx, s_idx, score)

    barcode_idx, name_idx, stock_idx, _ = best_cols
    if best_row_idx == -1 or name_idx is None or stock_idx is None:
        raise ExcelProcessingError("Excel dosyasında 'Ürün Adı' ve 'Stok Miktarı' sütunları tespit edilemedi.")

    items = []
    for _, row in raw_df.iloc[best_row_idx + 1 :].iterrows():
        name = _clean_product_name(row.iloc[name_idx])
        barcode = _clean_barcode(row.iloc[barcode_idx]) if barcode_idx is not None else ""
        stock_val = _parse_stock_value(row.iloc[stock_idx])
        if not name or stock_val is None:
            continue
        if name.strip().lower() in {"toplam", "genel toplam", "ara toplam"} and not barcode:
            continue
        items.append({"barcode": barcode if barcode else "-", "product_name": name, "stock": stock_val})

    if not items:
        raise ExcelProcessingError("Excel dosyasında paylaşılabilir geçerli ürün kaydı bulunamadı.")
    return items


@router.get("/group", response_model=SisterGroupStatusResponse)
def get_group_status(current_user: dict = Depends(get_current_user)):
    info = get_sister_group_info(current_user["pharmacy_id"])
    return SisterGroupStatusResponse(in_group=bool(info), group=info)


@router.post("/group", response_model=SisterGroupStatusResponse)
def create_group(payload: CreateSisterGroupRequest, current_user: dict = Depends(get_current_user)):
    try:
        info = create_sister_group(current_user["pharmacy_id"], payload.name)
        return SisterGroupStatusResponse(in_group=True, group=info)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/group/join", response_model=SisterGroupStatusResponse)
def join_group(payload: JoinSisterGroupRequest, current_user: dict = Depends(get_current_user)):
    try:
        info = join_sister_group(current_user["pharmacy_id"], payload.invite_code)
        return SisterGroupStatusResponse(in_group=True, group=info)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/group/leave")
def leave_group(current_user: dict = Depends(get_current_user)):
    left = leave_sister_group(current_user["pharmacy_id"])
    if not left:
        raise HTTPException(status_code=404, detail="Üye olduğunuz bir kardeş eczane grubu bulunamadı.")
    return {"message": "Kardeş eczane grubundan ayrıldınız."}


@router.post("/stock/sync", response_model=SyncStockResponse)
async def sync_stock_excel(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user),
):
    """Yüklenen stok Excel'inden yalnızca Barkod, Ürün Adı ve Mevcut Stok bilgisini grupla paylaşır."""
    filename = file.filename or "stok.xlsx"
    if not filename.lower().endswith(settings.ALLOWED_EXTENSIONS):
        raise HTTPException(
            status_code=400,
            detail="Desteklenmeyen dosya formatı. Lütfen .xlsx veya .xls dosyası yükleyin.",
        )

    content = await file.read()
    try:
        items = _extract_stock_snapshot_from_excel(content, filename)
    except ExcelProcessingError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    res = replace_pharmacy_stock_snapshot(current_user["pharmacy_id"], items)
    return SyncStockResponse(
        shared_count=res["shared_count"],
        updated_at=res["updated_at"],
        message=f"{res['shared_count']} ürünün stok adedi kardeş eczane grubunuzla paylaşıldı.",
    )


@router.delete("/stock")
def delete_shared_stock(current_user: dict = Depends(get_current_user)):
    removed = clear_pharmacy_stock_snapshot(current_user["pharmacy_id"])
    return {"removed_count": removed, "message": "Paylaştığınız stok kayıtları temizlendi."}


@router.get("/stock/search", response_model=SisterStockSearchResponse)
def search_group_stock(
    q: str = Query("", max_length=100),
    limit: int = Query(200, ge=1, le=1000),
    current_user: dict = Depends(get_current_user),
):
    res = search_sister_group_stock(current_user["pharmacy_id"], query=q, limit=limit)
    return SisterStockSearchResponse(**res)


@router.post("/stock/match", response_model=MatchSisterStockResponse)
def match_sibling_stock(
    payload: MatchSisterStockRequest,
    current_user: dict = Depends(get_current_user),
):
    res = match_sibling_stock_for_items(
        current_user["pharmacy_id"],
        [item.model_dump() for item in payload.items],
    )
    return MatchSisterStockResponse(**res)


@router.post("/stock/export")
def export_sister_stock(payload: ExportSisterStockRequest):
    """Birleştirilmiş kardeş eczane grup stoğunu Excel (.xlsx) olarak indirir."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Grup Ortak Stok"

    headers = ["Barkod", "Ürün Adı", "Toplam Grup Stoğu", "Stoklu Eczane Sayısı", "Eczane Dağılımı"]
    ws.append(headers)

    header_fill = PatternFill(start_color="0F294A", end_color="0F294A", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    for item in payload.items:
        dist = ", ".join(f"{m.pharmacy_name}: {int(m.stock) if m.stock.is_integer() else m.stock}" for m in item.members)
        total_val = int(item.total_stock) if float(item.total_stock).is_integer() else item.total_stock
        ws.append([item.barcode, item.product_name, total_val, item.positive_member_count, dist])

    widths = [18, 42, 18, 20, 48]
    for idx, width in enumerate(widths, start=1):
        ws.column_dimensions[chr(64 + idx)].width = width

    buf = io.BytesIO()
    wb.save(buf)
    filename = build_export_filename("kardes_eczane_ortak_stok")
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
