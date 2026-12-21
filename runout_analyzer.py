import math
from typing import List
from app.schemas.stock import RunoutItem, RunoutResponse, RunoutSummary
from app.services.excel_parser import _normalize_header, extract_all_stock_map
from app.services.sales_analyzer import _parse_sales_rows


def analyze_runout_countdown(
    stock_bytes: bytes,
    stock_filename: str,
    sales_bytes: bytes,
    sales_filename: str,
    period_days: int = 30,
    alert_threshold_days: int = 5,
    target_days: int = 14,
) -> RunoutResponse:
    """Mevcut stok ve satış hızını birleştirerek her ürün için kalan gün sayısını hesaplar."""
    stock_by_barcode, stock_by_name = extract_all_stock_map(stock_bytes, stock_filename)
    aggregated_sales, _, _, _ = _parse_sales_rows(sales_bytes, sales_filename)

    items: List[RunoutItem] = []
    zero_now_count = 0
    total_recommended = 0

    for entry in aggregated_sales.values():
        sold = float(entry["total_sold"])
        if sold <= 0:
            continue

        barcode = str(entry["barcode"])
        name = str(entry["product_name"])
        daily_vel = sold / period_days
        if daily_vel <= 0:
            continue

        b_key = barcode.strip().lower()
        n_key = _normalize_header(name)
        if b_key and b_key != "-" and b_key in stock_by_barcode:
            cur_stock = stock_by_barcode[b_key]
        elif n_key in stock_by_name:
            cur_stock = stock_by_name[n_key]
        else:
            cur_stock = 0.0

        effective_stock = max(0.0, cur_stock)
        days_rem = round(effective_stock / daily_vel, 1)

        if days_rem <= alert_threshold_days:
            if effective_stock == 0:
                zero_now_count += 1
            rec_order = max(1, math.ceil((daily_vel * target_days) - effective_stock))
            total_recommended += rec_order
            items.append(
                RunoutItem(
                    barcode=barcode,
                    product_name=name,
                    current_stock=round(cur_stock, 2),
                    period_sold=round(sold, 2),
                    daily_velocity=round(daily_vel, 2),
                    days_remaining=days_rem,
                    recommended_order=rec_order,
                )
            )

    # En az günü kalanlar (en acil) en üstte, eşitlikte günlük satışı yüksek olan önde
    items.sort(key=lambda x: (x.days_remaining, -x.daily_velocity, x.product_name))

    summary = RunoutSummary(
        period_days=period_days,
        alert_threshold_days=alert_threshold_days,
        target_days=target_days,
        zero_now_count=zero_now_count,
        at_risk_count=len(items),
        total_recommended_units=total_recommended,
    )

    return RunoutResponse(summary=summary, items=items)
