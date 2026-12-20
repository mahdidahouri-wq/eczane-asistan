import io
import math
from typing import Dict, List, Optional, Tuple
import pandas as pd

from app.core.exceptions import ExcelProcessingError
from app.schemas.stock import (
    ProductItem,
    SalesMergeResponse,
    SalesReportItem,
    SalesSummary,
    StandaloneSalesResponse,
    StandaloneSalesSummary,
)
from app.services.barcode_catalog import resolve_product_info
from app.services.excel_parser import (
    BARCODE_EXACT,
    BARCODE_PARTIAL,
    NAME_EXACT,
    NAME_PARTIAL,
    _clean_barcode,
    _clean_product_name,
    _normalize_header,
    _parse_stock_value,
)

SALES_QTY_EXACT = {
    "satis miktari",
    "satis miktar",
    "satilan",
    "satilan miktar",
    "satis adedi",
    "satis adet",
    "satis",
    "cikis",
    "cikis miktari",
    "miktar",
    "adet",
    "toplam satis",
}
SALES_QTY_PARTIAL = ("satis miktar", "satilan", "satis adet", "cikis", "satis", "miktar", "adet")
SALES_EXCLUDE_KEYWORDS = ("fiyat", "tutar", "maliyet", "kdv", "iskonto", "kar", "tarih", "stok", "bakiye")


def _score_sales_columns(row_values: List[object]) -> Tuple[Optional[int], Optional[int], Optional[int], int]:
    """Satış raporundaki başlık satırını puanlar."""
    barcode_idx: Optional[int] = None
    name_idx: Optional[int] = None
    qty_idx: Optional[int] = None
    b_score = 0
    n_score = 0
    q_score = 0

    for idx, raw in enumerate(row_values):
        norm = _normalize_header(raw)
        if not norm:
            continue

        if norm in BARCODE_EXACT and 10 > b_score:
            barcode_idx, b_score = idx, 10
        elif any(p in norm for p in BARCODE_PARTIAL) and "tip" not in norm and 6 > b_score:
            barcode_idx, b_score = idx, 6

        if norm in NAME_EXACT and 10 > n_score:
            name_idx, n_score = idx, 10
        elif any(p in norm for p in NAME_PARTIAL) and 6 > n_score:
            name_idx, n_score = idx, 6

        if any(ex in norm for ex in SALES_EXCLUDE_KEYWORDS):
            continue
        if norm in SALES_QTY_EXACT:
            priority = 12 if "satis" in norm or "satilan" in norm else 10
            if priority > q_score:
                qty_idx, q_score = idx, priority
        elif any(p in norm for p in SALES_QTY_PARTIAL) and 6 > q_score:
            qty_idx, q_score = idx, 6

    return barcode_idx, name_idx, qty_idx, b_score + n_score + q_score


def _parse_sales_rows(file_bytes: bytes, filename: str):
    """Satış Excel dosyasını okur ve ürün bazında toplam satışları döndürür."""
    if not file_bytes:
        raise ExcelProcessingError("Yüklenen satış raporu boş görünüyor.")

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
        raise ExcelProcessingError(
            "Satış Excel dosyası okunamadı. Dosyanın bozuk veya şifreli olmadığından emin olun."
        ) from exc

    if raw_df.empty:
        raise ExcelProcessingError("Satış Excel dosyasında veri bulunamadı.")

    best_row_idx = -1
    best_cols: Tuple[Optional[int], Optional[int], Optional[int], int] = (None, None, None, 0)
    for row_idx in range(min(20, len(raw_df))):
        b_idx, n_idx, q_idx, score = _score_sales_columns(raw_df.iloc[row_idx].tolist())
        if (b_idx is not None or n_idx is not None) and q_idx is not None and score > best_cols[3]:
            best_row_idx = row_idx
            best_cols = (b_idx, n_idx, q_idx, score)

    barcode_idx, name_idx, qty_idx, _ = best_cols
    if best_row_idx == -1 or qty_idx is None:
        raise ExcelProcessingError(
            "Satış raporunda 'Satış Miktarı' (veya Adet/Çıkış) sütunu tespit edilemedi. "
            "Lütfen geçerli bir Bilge Eczanem satış raporu yükleyin."
        )

    aggregated: Dict[str, Dict[str, object]] = {}
    sales_by_barcode: Dict[str, float] = {}
    sales_by_name: Dict[str, float] = {}
    total_units_sold = 0.0
    valid_found = False

    data_df = raw_df.iloc[best_row_idx + 1 :]
    for _, row in data_df.iterrows():
        barcode = _clean_barcode(row.iloc[barcode_idx]) if barcode_idx is not None else ""
        product_name = _clean_product_name(row.iloc[name_idx]) if name_idx is not None else ""
        barcode, product_name = resolve_product_info(product_name, barcode)
        qty = _parse_stock_value(row.iloc[qty_idx])

        norm_name = _normalize_header(product_name)
        if norm_name in {"toplam", "genel toplam", "ara toplam"} and not barcode:
            continue
        if qty is None or qty < 0:
            continue
        if not barcode and not product_name:
            continue

        valid_found = True
        total_units_sold += qty
        if barcode:
            b_key = barcode.lower()
            sales_by_barcode[b_key] = sales_by_barcode.get(b_key, 0.0) + qty
        if norm_name:
            sales_by_name[norm_name] = sales_by_name.get(norm_name, 0.0) + qty

        agg_key = f"b:{barcode.lower()}" if barcode else f"n:{norm_name}"
        if agg_key not in aggregated:
            aggregated[agg_key] = {
                "barcode": barcode if barcode else "-",
                "product_name": product_name if product_name else barcode,
                "total_sold": 0.0,
            }
        aggregated[agg_key]["total_sold"] = float(aggregated[agg_key]["total_sold"]) + qty

    if not valid_found:
        raise ExcelProcessingError("Satış raporunda geçerli sayısal satış miktarı bulunamadı.")

    return aggregated, sales_by_barcode, sales_by_name, total_units_sold


def analyze_standalone_sales(
    file_bytes: bytes,
    filename: str,
    period_days: int = 7,
    target_days: int = 7,
) -> StandaloneSalesResponse:
    """Bağımsız haftalık/aylık/90 günlük satış analizini hesaplar (en çok satandan aza sıralı)."""
    aggregated, _, _, total_units_sold = _parse_sales_rows(file_bytes, filename)

    items: List[SalesReportItem] = []
    for entry in aggregated.values():
        sold = float(entry["total_sold"])
        daily_avg = round(sold / period_days, 2)
        rec_stock = max(1, math.ceil(daily_avg * target_days)) if sold > 0 else 0
        items.append(
            SalesReportItem(
                barcode=str(entry["barcode"]),
                product_name=str(entry["product_name"]),
                total_sold=round(sold, 2),
                daily_avg_sales=daily_avg,
                recommended_stock=rec_stock,
            )
        )

    # En çok satandan aza sırala
    items.sort(key=lambda x: (-x.total_sold, x.product_name))

    summary = StandaloneSalesSummary(
        filename=filename,
        period_days=period_days,
        target_days=target_days,
        unique_products_count=len(items),
        total_units_sold=round(total_units_sold, 2),
        daily_avg_total=round(total_units_sold / period_days, 2),
    )

    return StandaloneSalesResponse(summary=summary, items=items)


def analyze_and_merge_sales(
    file_bytes: bytes,
    filename: str,
    order_list: List[ProductItem],
    period_days: int = 7,
    target_days: int = 7,
) -> SalesMergeResponse:
    """7/30/90 günlük satış raporunu okur, sıfır stoklu sipariş listesiyle birleştirir."""
    _, sales_by_barcode, sales_by_name, total_units_sold = _parse_sales_rows(file_bytes, filename)

    updated_items: List[ProductItem] = []
    matched_count = 0
    total_recommended = 0

    for item in order_list:
        sold = 0.0
        b_key = item.barcode.strip().lower()
        n_key = _normalize_header(item.product_name)
        if b_key and b_key != "-" and b_key in sales_by_barcode:
            sold = sales_by_barcode[b_key]
        elif n_key and n_key in sales_by_name:
            sold = sales_by_name[n_key]

        daily_avg = round(sold / period_days, 2)
        if sold > 0:
            matched_count += 1
            recommended = max(1, math.ceil(daily_avg * target_days))
        else:
            recommended = 0

        total_recommended += recommended
        updated_items.append(
            ProductItem(
                barcode=item.barcode,
                product_name=item.product_name,
                stock=item.stock,
                period_sold=round(sold, 2),
                daily_avg_sales=daily_avg,
                recommended_order=recommended,
            )
        )

    summary = SalesSummary(
        filename=filename,
        period_days=period_days,
        target_days=target_days,
        total_units_sold=round(total_units_sold, 2),
        matched_zero_stock_count=matched_count,
        total_recommended_units=total_recommended,
    )

    return SalesMergeResponse(sales_summary=summary, order_list=updated_items)
