import io
from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
import pandas as pd

from app.core.config import settings
from app.core.exceptions import ExcelProcessingError
from app.core.security import get_current_user
from app.db.database import (
    add_sister_group_note,
    delete_sister_group_note,
    get_unread_sister_note_counts,
    list_sister_group_notes,
    mark_sister_group_notes_read,
    clear_pharmacy_stock_snapshot,
    create_sister_group,
    join_sister_group,
    leave_sister_group,
    list_sister_groups,
    match_sibling_stock_for_items,
    replace_pharmacy_stock_snapshot,
    search_sister_group_stock,
)
from app.schemas.sister import (
    CreateSisterGroupRequest,
    ExportJointOrderRequest,
    ExportSisterStockRequest,
    JoinSisterGroupRequest,
    MatchSisterStockRequest,
    MatchSisterStockResponse,
    SisterGroupStatusResponse,
    SisterStockSearchResponse,
    SyncStockResponse,
)
from app.services.excel_exporter import build_export_filename
from app.services.barcode_catalog import resolve_product_info
from app.services.excel_parser import (
    _clean_barcode,
    _clean_product_name,
    _normalize_header,
    _parse_stock_value,
    _score_columns,
)
from app.services.sales_analyzer import (
    SALES_EXCLUDE_KEYWORDS,
    SALES_QTY_EXACT,
    SALES_QTY_PARTIAL,
)

router = APIRouter(prefix="/sister", tags=["Kardeş Eczaneler"], dependencies=[Depends(get_current_user)])


def _detect_sales_col(row_values: list, stock_idx: Optional[int]) -> Optional[int]:
    best_idx: Optional[int] = None
    best_score = 0
    for idx, raw in enumerate(row_values):
        if idx == stock_idx:
            continue
        norm = _normalize_header(raw)
        if not norm or any(ex in norm for ex in SALES_EXCLUDE_KEYWORDS):
            continue
        if norm in SALES_QTY_EXACT:
            score = 12 if ("satis" in norm or "satilan" in norm or "sat." in str(raw).lower()) else 10
            if score > best_score:
                best_idx, best_score = idx, score
        elif any(p in norm for p in SALES_QTY_PARTIAL) and 6 > best_score:
            best_idx, best_score = idx, 6
    return best_idx


def _extract_stock_snapshot_from_excel(file_bytes: bytes, filename: str, period_days: int = 30) -> list:
    if not file_bytes:
        raise ExcelProcessingError("Yüklenen dosya boş görünüyor.")
    lower_name = filename.lower()
    from app.services.spreadsheet_reader import read_table_file
    raw_df = read_table_file(file_bytes, filename)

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

    header_values = raw_df.iloc[best_row_idx].tolist()
    sales_idx = _detect_sales_col(header_values, stock_idx)
    monthly_factor = 30.0 / float(max(1, period_days))

    items = []
    for _, row in raw_df.iloc[best_row_idx + 1 :].iterrows():
        name = _clean_product_name(row.iloc[name_idx])
        barcode = _clean_barcode(row.iloc[barcode_idx]) if barcode_idx is not None else ""
        barcode, name = resolve_product_info(name, barcode)
        stock_val = _parse_stock_value(row.iloc[stock_idx])
        if not name or stock_val is None:
            continue
        if name.strip().lower() in {"toplam", "genel toplam", "ara toplam"} and not barcode:
            continue

        monthly_avg = None
        if sales_idx is not None:
            sold_val = _parse_stock_value(row.iloc[sales_idx])
            if sold_val is not None and sold_val >= 0:
                monthly_avg = round(sold_val * monthly_factor, 2)

        items.append(
            {
                "barcode": barcode if barcode else "-",
                "product_name": name,
                "stock": stock_val,
                "monthly_avg_sales": monthly_avg,
            }
        )

    if not items:
        raise ExcelProcessingError("Excel dosyasında paylaşılabilir geçerli ürün kaydı bulunamadı.")
    return items


@router.get("/group", response_model=SisterGroupStatusResponse)
def get_group_status(current_user: dict = Depends(get_current_user)):
    groups = list_sister_groups(current_user["pharmacy_id"])
    return SisterGroupStatusResponse(
        in_group=len(groups) > 0,
        group=groups[0] if groups else None,
        groups=groups,
    )


@router.post("/group", response_model=SisterGroupStatusResponse)
def create_group(payload: CreateSisterGroupRequest, current_user: dict = Depends(get_current_user)):
    try:
        created = create_sister_group(current_user["pharmacy_id"], payload.name)
        groups = list_sister_groups(current_user["pharmacy_id"])
        return SisterGroupStatusResponse(in_group=True, group=created, groups=groups)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/group/join", response_model=SisterGroupStatusResponse)
def join_group(payload: JoinSisterGroupRequest, current_user: dict = Depends(get_current_user)):
    try:
        joined = join_sister_group(current_user["pharmacy_id"], payload.invite_code)
        groups = list_sister_groups(current_user["pharmacy_id"])
        return SisterGroupStatusResponse(in_group=True, group=joined, groups=groups)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/group/leave")
def leave_group(
    group_id: Optional[str] = Query(None),
    current_user: dict = Depends(get_current_user),
):
    left = leave_sister_group(current_user["pharmacy_id"], group_id=group_id)
    if not left:
        raise HTTPException(status_code=404, detail="Üye olduğunuz ilgili kardeş eczane grubu bulunamadı.")
    return {"message": "Seçili kardeş eczane grubundan ayrıldınız."}


@router.post("/stock/sync", response_model=SyncStockResponse)
async def sync_stock_excel(
    file: UploadFile = File(...),
    period_days: int = Form(30),
    current_user: dict = Depends(get_current_user),
):
    """Stok (ve varsa Sat.Adet) Excel'inden yalnızca stok adedi ve aylık ortalama çıkışı paylaşır."""
    filename = file.filename or "stok.xlsx"
    if not filename.lower().endswith(settings.ALLOWED_EXTENSIONS):
        raise HTTPException(
            status_code=400,
            detail="Desteklenmeyen dosya formatı. Lütfen .xlsx, .xls veya .pdf dosyası yükleyin.",
        )
    if period_days < 1 or period_days > 365:
        raise HTTPException(status_code=400, detail="Rapor dönemi 1 ile 365 gün arasında olmalıdır.")

    content = await file.read()
    try:
        items = _extract_stock_snapshot_from_excel(content, filename, period_days=period_days)
    except ExcelProcessingError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    res = replace_pharmacy_stock_snapshot(current_user["pharmacy_id"], items)
    if res["sales_count"] > 0:
        msg = (
            f"{res['shared_count']} ürünün stoğu ve {res['sales_count']} ürünün aylık ortalama çıkışı "
            f"({period_days} günlük rapor) gruplarınızla paylaşıldı."
        )
    else:
        msg = f"{res['shared_count']} ürünün stok adedi kardeş eczane gruplarınızla paylaşıldı."
    return SyncStockResponse(
        shared_count=res["shared_count"],
        sales_count=res["sales_count"],
        updated_at=res["updated_at"],
        message=msg,
    )


@router.delete("/stock")
def delete_shared_stock(current_user: dict = Depends(get_current_user)):
    removed = clear_pharmacy_stock_snapshot(current_user["pharmacy_id"])
    return {"removed_count": removed, "message": "Paylaştığınız stok ve hareket kayıtları temizlendi."}


@router.get("/stock/search", response_model=SisterStockSearchResponse)
def search_group_stock(
    q: str = Query("", max_length=100),
    group_id: Optional[str] = Query(None),
    limit: int = Query(200, ge=1, le=1000),
    current_user: dict = Depends(get_current_user),
):
    res = search_sister_group_stock(
        current_user["pharmacy_id"],
        query=q,
        group_id=group_id,
        limit=limit,
    )
    return SisterStockSearchResponse(**res)


@router.post("/stock/match", response_model=MatchSisterStockResponse)
def match_sibling_stock(
    payload: MatchSisterStockRequest,
    current_user: dict = Depends(get_current_user),
):
    res = match_sibling_stock_for_items(
        current_user["pharmacy_id"],
        [item.model_dump() for item in payload.items],
        include_self=payload.include_self,
    )
    return MatchSisterStockResponse(**res)


@router.post("/stock/export")
def export_sister_stock(payload: ExportSisterStockRequest):
    """Birleştirilmiş kardeş eczane grup stoğunu ve aylık çıkış özetini Excel (.xlsx) olarak indirir."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Grup Ortak Stok"

    headers = [
        "Barkod",
        "Ürün Adı",
        "Toplam Grup Stoğu",
        "Grup Aylık Çıkışı",
        "Tahmini Yeterlilik (Gün)",
        "Stoklu Eczane Sayısı",
        "Eczane Dağılımı",
    ]
    ws.append(headers)

    header_fill = PatternFill(start_color="0F294A", end_color="0F294A", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    for item in payload.items:
        dist_parts = []
        for m in item.members:
            qty_txt = int(m.stock) if float(m.stock).is_integer() else m.stock
            if m.monthly_avg_sales is not None:
                dist_parts.append(f"{m.pharmacy_name}: {qty_txt} ({m.monthly_avg_sales}/ay)")
            else:
                dist_parts.append(f"{m.pharmacy_name}: {qty_txt}")
        total_val = int(item.total_stock) if float(item.total_stock).is_integer() else item.total_stock
        ws.append([
            item.barcode,
            item.product_name,
            total_val,
            item.group_monthly_sales if item.group_monthly_sales is not None else "-",
            item.group_days_of_cover if item.group_days_of_cover is not None else "-",
            item.positive_member_count,
            ", ".join(dist_parts),
        ])

    widths = [18, 40, 18, 18, 22, 18, 52]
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


@router.post("/stock/export-joint-order")
def export_joint_order(payload: ExportJointOrderRequest):
    """Kardeş eczane ortak alım & MF (mal fazlası) dağılım listesini Excel (.xlsx) olarak indirir."""
    wb = Workbook()
    ws = wb.active
    ws.title = f"Ortak Alim ({payload.target_days}G)"

    headers = [
        "Barkod",
        "Ürün Adı",
        "Hedef Gün",
        "Grup Mevcut Stok",
        "Grup Aylık Çıkış",
        "Grup Toplam İhtiyaç",
        "MF Baremi",
        "Toplam MF",
        "Toplam Gelecek (Alım+MF)",
        "Eczane Bazlı Dağılım (Alım + MF)",
    ]
    ws.append(headers)

    header_fill = PatternFill(start_color="0F294A", end_color="0F294A", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    for item in payload.items:
        dist_parts = []
        for m in item.members:
            if m.need <= 0 and m.mf_share <= 0:
                continue
            label = f"{m.pharmacy_name}: {m.need} al"
            if m.mf_share > 0:
                label += f" + {m.mf_share} MF"
            dist_parts.append(label)

        total_stock_val = int(item.total_stock) if float(item.total_stock).is_integer() else item.total_stock
        ws.append([
            item.barcode,
            item.product_name,
            payload.target_days,
            total_stock_val,
            item.group_monthly_sales if item.group_monthly_sales is not None else "-",
            item.total_need,
            item.mf_rule if item.mf_rule else "-",
            item.total_mf,
            item.total_need + item.total_mf,
            ", ".join(dist_parts) if dist_parts else "-",
        ])

    widths = [18, 40, 12, 18, 18, 20, 14, 12, 24, 58]
    for idx, width in enumerate(widths, start=1):
        ws.column_dimensions[chr(64 + idx)].width = width

    buf = io.BytesIO()
    wb.save(buf)
    filename = build_export_filename(f"kardes_eczane_ortak_alim_{payload.target_days}gun")
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


class GroupNoteCreateRequest(BaseModel):
    group_id: str = Field(..., min_length=1)
    message: str = Field(..., min_length=1, max_length=1000)


@router.get("/notes")
def get_group_notes(
    group_id: str = Query(..., min_length=1),
    current_user: dict = Depends(get_current_user),
):
    try:
        items = list_sister_group_notes(group_id, current_user["pharmacy_id"])
        return {"items": items, "count": len(items)}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


@router.post("/notes")
def create_group_note(
    payload: GroupNoteCreateRequest,
    current_user: dict = Depends(get_current_user),
):
    try:
        note = add_sister_group_note(
            group_id=payload.group_id,
            pharmacy_id=current_user["pharmacy_id"],
            pharmacy_name=current_user.get("pharmacy_name", ""),
            author_name=current_user.get("full_name", ""),
            message=payload.message,
        )
        return {"item": note, "message": "Not eklendi."}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/notes/{note_id}")
def remove_group_note(
    note_id: str,
    group_id: str = Query(..., min_length=1),
    current_user: dict = Depends(get_current_user),
):
    try:
        removed = delete_sister_group_note(note_id, group_id, current_user["pharmacy_id"])
        if not removed:
            raise HTTPException(status_code=404, detail="Not bulunamadı veya silme yetkiniz yok.")
        return {"message": "Not silindi."}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


class GroupNoteReadRequest(BaseModel):
    group_id: str = Field(..., min_length=1)


@router.get("/notes/unread")
def get_unread_notes(current_user: dict = Depends(get_current_user)):
    return get_unread_sister_note_counts(current_user["pharmacy_id"])


@router.post("/notes/read")
def mark_notes_read(
    payload: GroupNoteReadRequest,
    current_user: dict = Depends(get_current_user),
):
    try:
        ts = mark_sister_group_notes_read(payload.group_id, current_user["pharmacy_id"])
        return {"ok": True, "last_read_at": ts}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
