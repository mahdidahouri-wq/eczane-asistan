import io
import math
from typing import Dict, List, Optional, Tuple
import pandas as pd

from app.core.exceptions import ExcelProcessingError
from app.schemas.stock import (
    HikeSimulationItem,
    HikeSimulationResponse,
    HikeSimulationSummary,
)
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
from app.services.sales_analyzer import (
    SALES_EXCLUDE_KEYWORDS,
    SALES_QTY_EXACT,
    SALES_QTY_PARTIAL,
)

COST_EXACT = {
    "alis fiyati",
    "alis fiyat",
    "maliyet",
    "birim maliyet",
    "birim fiyat",
    "fiyat",
    "depo fiyati",
    "eczaci alisi",
    "net fiyat",
}
COST_PARTIAL = ("alis fiyat", "maliyet", "birim fiyat", "depo fiyat", "fiyat")
RETAIL_PRICE_EXACT = {"fiyati", "satis fiyati", "satis fiyat", "etiket fiyati", "psf"}
TOTAL_SALE_EXACT = {"tutari", "tutar", "satis tutari", "satis tutar", "toplam tutar", "ciro"}


def _detect_hike_columns(
    row_values: List[object],
) -> Tuple[Optional[int], Optional[int], Optional[int], Optional[int], Optional[int], str, int]:
    """Satış, varsa birim maliyet/toplam maliyet ve perakende fiyat sütunlarını tespit eder."""
    barcode_idx: Optional[int] = None
    name_idx: Optional[int] = None
    qty_idx: Optional[int] = None
    cost_idx: Optional[int] = None
    retail_price_idx: Optional[int] = None
    cost_norm_name = ""
    b_score = n_score = q_score = c_score = 0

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

        if not any(ex in norm for ex in SALES_EXCLUDE_KEYWORDS):
            if norm in SALES_QTY_EXACT:
                priority = 12 if "satis" in norm or "satilan" in norm else 10
                if priority > q_score:
                    qty_idx, q_score = idx, priority
            elif any(p in norm for p in SALES_QTY_PARTIAL) and 6 > q_score:
                qty_idx, q_score = idx, 6

        if norm in RETAIL_PRICE_EXACT:
            retail_price_idx = idx
            cost_norm_name = cost_norm_name  # keep unchanged
        elif retail_price_idx is None and norm in TOTAL_SALE_EXACT:
            retail_price_idx = idx

        if "toplam" not in norm and "kdv" not in norm:
            if norm in COST_EXACT:
                priority = 12 if "alis" in norm or "maliyet" in norm else 9
                if priority > c_score:
                    cost_idx, c_score, cost_norm_name = idx, priority, norm
            elif any(p in norm for p in COST_PARTIAL) and 6 > c_score:
                cost_idx, c_score, cost_norm_name = idx, 6, norm

    return barcode_idx, name_idx, qty_idx, cost_idx, retail_price_idx, cost_norm_name, b_score + n_score + q_score + c_score


def simulate_price_hike_stock(
    file_bytes: bytes,
    filename: str,
    period_days: int = 90,
    budget_tl: float = 100000.0,
    expected_hike_pct: float = 25.0,
    max_stock_days: int = 45,
    default_unit_cost: float = 120.0,
    strategy: str = "velocity",
    min_monthly_sales: float = 3.0,
) -> HikeSimulationResponse:
    """Zam öncesi bütçeyi en hızlı dönen ürünlere dağıtarak maksimum kâr simülasyonu üretir."""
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
    best_cols: Tuple[Optional[int], Optional[int], Optional[int], Optional[int], Optional[int], str, int] = (
        None,
        None,
        None,
        None,
        None,
        "",
        0,
    )
    for row_idx in range(min(20, len(raw_df))):
        cols = _detect_hike_columns(raw_df.iloc[row_idx].tolist())
        b_idx, n_idx, q_idx = cols[0], cols[1], cols[2]
        score = cols[6]
        if (b_idx is not None or n_idx is not None) and q_idx is not None and score > best_cols[6]:
            best_row_idx = row_idx
            best_cols = cols

    barcode_idx, name_idx, qty_idx, cost_idx, retail_price_idx, cost_norm_name, _ = best_cols
    retail_norm_name = (
        _normalize_header(raw_df.iloc[best_row_idx].iloc[retail_price_idx])
        if retail_price_idx is not None
        else ""
    )
    retail_is_row_total = retail_norm_name in TOTAL_SALE_EXACT
    if best_row_idx == -1 or qty_idx is None:
        raise ExcelProcessingError(
            "Dosyada 'Satış Miktarı' sütunu tespit edilemedi. Lütfen geçerli bir satış raporu yükleyin."
        )

    aggregated: Dict[str, Dict[str, object]] = {}
    cost_found_any = False
    retail_found_any = False

    for _, row in raw_df.iloc[best_row_idx + 1 :].iterrows():
        barcode = _clean_barcode(row.iloc[barcode_idx]) if barcode_idx is not None else ""
        product_name = _clean_product_name(row.iloc[name_idx]) if name_idx is not None else ""
        qty = _parse_stock_value(row.iloc[qty_idx])
        cost_val = _parse_stock_value(row.iloc[cost_idx]) if cost_idx is not None else None
        retail_val = _parse_stock_value(row.iloc[retail_price_idx]) if retail_price_idx is not None else None

        norm_name = _normalize_header(product_name)
        if norm_name in {"toplam", "genel toplam", "ara toplam"} and not barcode:
            continue
        if qty is None or qty <= 0:
            continue
        if not barcode and not product_name:
            continue

        if cost_val is not None and cost_val > 0:
            cost_found_any = True
        if retail_val is not None and retail_val > 0:
            retail_found_any = True

        key = f"b:{barcode.lower()}" if barcode else f"n:{norm_name}"
        if key not in aggregated:
            aggregated[key] = {
                "barcode": barcode if barcode else "-",
                "product_name": product_name if product_name else barcode,
                "total_sold": 0.0,
                "cost_sum": 0.0,
                "cost_qty": 0.0,
                "retail_sum": 0.0,
                "retail_qty": 0.0,
            }
        aggregated[key]["total_sold"] = float(aggregated[key]["total_sold"]) + qty

        if cost_val is not None and cost_val > 0:
            # Bilge Eczanem SATIŞ.xls'de 'Maliyet' sütunu satırdaki Sat.Adet kadar ürünün toplam maliyetidir
            is_row_total_cost = (
                cost_norm_name == "maliyet"
                or (retail_val is not None and retail_val > 0 and qty > 1 and cost_val > retail_val * 1.05)
            )
            row_total_cost = cost_val if is_row_total_cost else (cost_val * qty)
            aggregated[key]["cost_sum"] = float(aggregated[key]["cost_sum"]) + row_total_cost
            aggregated[key]["cost_qty"] = float(aggregated[key]["cost_qty"]) + qty

        if retail_val is not None and retail_val > 0:
            row_total_sale = retail_val if retail_is_row_total else (retail_val * qty)
            aggregated[key]["retail_sum"] = float(aggregated[key]["retail_sum"]) + row_total_sale
            aggregated[key]["retail_qty"] = float(aggregated[key]["retail_qty"]) + qty

    if not aggregated:
        raise ExcelProcessingError("Dosyada satışı pozitif olan ürün bulunamadı.")

    # Yavaş dönen (aylık satış eşiğinin altındaki) ürünleri ele
    filtered_values = [
        x for x in aggregated.values()
        if ((float(x["total_sold"]) / period_days) * 30.0) >= float(min_monthly_sales)
    ]
    if not filtered_values:
        filtered_values = list(aggregated.values())

    # Stratejiye göre sırala (her iki modda da max_stock_days tavanı korunur)
    def _candidate_daily_profit(x: Dict[str, object]) -> float:
        sold_val = float(x["total_sold"])
        daily_v = sold_val / period_days
        cq = float(x["cost_qty"])
        uc = (float(x["cost_sum"]) / cq) if cq > 0 else float(default_unit_cost)
        rq = float(x["retail_qty"])
        us = (float(x["retail_sum"]) / rq) if rq > 0 else None
        if uc <= 0:
            return 0.0
        if us is not None and us > 0:
            post_sale = us * (1.0 + expected_hike_pct / 100.0)
            unit_profit = post_sale - uc
        else:
            unit_profit = uc * (expected_hike_pct / 100.0)
        return daily_v * max(0.0, unit_profit)

    if strategy == "profit":
        candidates = sorted(
            filtered_values,
            key=lambda x: (-_candidate_daily_profit(x), -float(x["total_sold"]), str(x["product_name"])),
        )
    else:
        candidates = sorted(
            filtered_values,
            key=lambda x: (-float(x["total_sold"]), str(x["product_name"])),
        )

    remaining_budget = float(budget_tl)
    selected_items: List[HikeSimulationItem] = []
    total_units = 0
    total_gain = 0.0

    for entry in candidates:
        if remaining_budget <= 0:
            break

        sold = float(entry["total_sold"])
        cost_qty = float(entry["cost_qty"])
        unit_cost = (float(entry["cost_sum"]) / cost_qty) if cost_qty > 0 else float(default_unit_cost)
        if unit_cost <= 0 or remaining_budget < unit_cost:
            continue

        daily_vel = sold / period_days
        max_qty_by_cover = max(1, math.ceil(daily_vel * max_stock_days))
        affordable_qty = int(remaining_budget // unit_cost)
        rec_qty = min(max_qty_by_cover, affordable_qty)

        if rec_qty <= 0:
            continue

        retail_qty = float(entry["retail_qty"])
        unit_sale = (float(entry["retail_sum"]) / retail_qty) if retail_qty > 0 else None
        post_hike_sale = (
            round(unit_sale * (1.0 + expected_hike_pct / 100.0), 2)
            if unit_sale is not None and unit_sale > 0
            else None
        )

        allocated = round(rec_qty * unit_cost, 2)
        if post_hike_sale is not None:
            gain = round(rec_qty * (post_hike_sale - unit_cost), 2)
        else:
            gain = round(allocated * (expected_hike_pct / 100.0), 2)
        cover_days = round(rec_qty / daily_vel, 1) if daily_vel > 0 else float(max_stock_days)

        remaining_budget = round(remaining_budget - allocated, 2)
        total_units += rec_qty
        total_gain += gain

        selected_items.append(
            HikeSimulationItem(
                barcode=str(entry["barcode"]),
                product_name=str(entry["product_name"]),
                period_sold=round(sold, 2),
                daily_velocity=round(daily_vel, 2),
                unit_cost=round(unit_cost, 2),
                unit_sale_price=round(unit_sale, 2) if unit_sale is not None else None,
                post_hike_sale_price=post_hike_sale,
                recommended_qty=rec_qty,
                allocated_budget=allocated,
                estimated_gain=gain,
                days_of_cover=cover_days,
            )
        )

    used_budget = round(budget_tl - remaining_budget, 2)
    summary = HikeSimulationSummary(
        filename=filename,
        period_days=period_days,
        budget_tl=round(budget_tl, 2),
        used_budget_tl=used_budget,
        remaining_budget_tl=remaining_budget,
        expected_hike_pct=expected_hike_pct,
        estimated_total_gain_tl=round(total_gain, 2),
        selected_products_count=len(selected_items),
        total_recommended_units=total_units,
        cost_column_detected=cost_found_any,
        sale_price_column_detected=retail_found_any,
    )

    return HikeSimulationResponse(summary=summary, items=selected_items)
