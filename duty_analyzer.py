import math
from typing import Dict, List, Optional
from app.schemas.stock import DutyPrepItem, DutyPrepResponse, DutyPrepSummary
from app.services.excel_parser import _normalize_header, extract_all_stock_map
from app.services.sales_analyzer import _parse_sales_rows


def analyze_duty_preparation(
    day1_bytes: bytes,
    day1_filename: str,
    day2_bytes: Optional[bytes] = None,
    day2_filename: Optional[str] = None,
    stock_bytes: Optional[bytes] = None,
    stock_filename: Optional[str] = None,
    safety_multiplier: float = 1.2,
) -> DutyPrepResponse:
    """Bilge Eczanem'de 00:00 sonrası bölünen 2 günlük nöbet satış raporlarını birleştirir.

    İsteğe bağlı olarak güncel stok dosyası da verilirse, nöbette çok giden ürünlerle
    mevcut stoğu (0, negatif veya >0 dahil tümünü) karşılaştırıp tamamlanması gereken eksik adetleri çıkarır.
    """
    agg1, _, _, total1 = _parse_sales_rows(day1_bytes, day1_filename)
    combined: Dict[str, Dict[str, object]] = {k: dict(v) for k, v in agg1.items()}
    total_sold = total1
    files_count = 1

    if day2_bytes and day2_filename:
        agg2, _, _, total2 = _parse_sales_rows(day2_bytes, day2_filename)
        total_sold += total2
        files_count += 1
        for key, entry in agg2.items():
            if key not in combined:
                combined[key] = dict(entry)
            else:
                combined[key]["total_sold"] = float(combined[key]["total_sold"]) + float(entry["total_sold"])

    stock_by_barcode: Dict[str, float] = {}
    stock_by_name: Dict[str, float] = {}
    stock_checked = False

    if stock_bytes and stock_filename:
        stock_by_barcode, stock_by_name = extract_all_stock_map(stock_bytes, stock_filename)
        stock_checked = True

    items: List[DutyPrepItem] = []
    critical_missing = 0

    for entry in combined.values():
        sold = float(entry["total_sold"])
        if sold <= 0:
            continue

        barcode = str(entry["barcode"])
        name = str(entry["product_name"])
        rec_stock = max(1, math.ceil(sold * safety_multiplier))

        cur_stock: Optional[float] = None
        missing: Optional[int] = None

        if stock_checked:
            b_key = barcode.strip().lower()
            n_key = _normalize_header(name)
            if b_key and b_key != "-" and b_key in stock_by_barcode:
                cur_stock = stock_by_barcode[b_key]
            elif n_key in stock_by_name:
                cur_stock = stock_by_name[n_key]
            else:
                cur_stock = 0.0

            effective_stock = max(0.0, cur_stock)
            missing = max(0, math.ceil(rec_stock - effective_stock))
            if missing > 0:
                critical_missing += 1

        items.append(
            DutyPrepItem(
                barcode=barcode,
                product_name=name,
                duty_sold=round(sold, 2),
                recommended_duty_stock=rec_stock,
                current_stock=cur_stock,
                missing_qty=missing,
            )
        )

    items.sort(
        key=lambda x: (
            -(x.missing_qty if x.missing_qty is not None else -1),
            -x.duty_sold,
            x.product_name,
        )
    )

    summary = DutyPrepSummary(
        files_processed=files_count,
        total_duty_units_sold=round(total_sold, 2),
        unique_products_count=len(items),
        stock_checked=stock_checked,
        critical_missing_count=critical_missing,
    )

    return DutyPrepResponse(summary=summary, items=items)
