import math
from typing import Dict, List, Optional

from app.services.excel_parser import (
    _clean_barcode,
    _clean_product_name,
    _normalize_header,
    _parse_stock_value,
)
from app.services.price_hike_simulator import _detect_hike_columns
from app.services.spreadsheet_reader import read_table_file

SEASONS: Dict[str, dict] = {
    "winter": {"label": "Kış", "months": [12, 1, 2]},
    "spring": {"label": "İlkbahar", "months": [3, 4, 5]},
    "summer": {"label": "Yaz", "months": [6, 7, 8]},
    "autumn": {"label": "Sonbahar", "months": [9, 10, 11]},
}


def analyze_preseason_investment(
    season: str = "winter",
    file_bytes: Optional[bytes] = None,
    filename: str = "Yıllık Satış Hafızası",
    budget_tl: float = 150000.0,
    expected_hike_pct: float = 20.0,
    coverage_days: int = 90,
    default_unit_cost: float = 120.0,
    min_monthly_sales: float = 3.0,
    min_peak_ratio: float = 1.25,
    history_source: Optional[dict] = None,
) -> dict:
    """
    Sezon Öncesi Yatırım Fırsatları analizi.
    - Dosya yüklendiyse satış ve stok verisini dosyadan okur.
    - Dosya yüklenmediyse yıllık satış hafızasını (12 aylık profil) kullanır ve
      güncel stok sayısını Kardeş Eczaneler (pharmacy_stock_snapshot) verisinden düşer.
    """
    s_key = season if season in SEASONS else "winter"
    s_info = SEASONS[s_key]
    target_months: List[int] = s_info["months"]
    target_set = set(target_months)
    coverage_months = max(0.5, float(coverage_days) / 30.0)
    hike_factor = max(0.0, float(expected_hike_pct)) / 100.0
    budget_limit = max(0.0, float(budget_tl))
    min_sales = max(0.0, float(min_monthly_sales))
    min_ratio = max(0.0, float(min_peak_ratio))
    fallback_cost = max(1.0, float(default_unit_cost))

    candidates: List[dict] = []
    stock_source = "none"
    stock_matched_count = 0
    sister_stock_total_count = 0
    data_source = "history"
    skipped_stocked_count = 0
    skipped_non_seasonal_count = 0

    if file_bytes is not None:
        data_source = "file"
        df = read_table_file(file_bytes, filename)
        if df is None or df.empty:
            raise ValueError("Yüklenen dosyadan okunabilir tablo verisi bulunamadı.")

        best_row = -1
        best_score = -1
        best_tuple = None
        max_scan = min(20, len(df))

        sc0 = _detect_hike_columns(list(df.columns))
        if sc0[8] > best_score:
            best_score = sc0[8]
            best_row = -1
            best_tuple = sc0

        for ri in range(max_scan):
            sc = _detect_hike_columns(list(df.iloc[ri].tolist()))
            if sc[8] > best_score:
                best_score = sc[8]
                best_row = ri
                best_tuple = sc

        if not best_tuple or best_tuple[2] is None or best_tuple[1] is None:
            raise ValueError(
                "Dosyada ürün adı ve satış adedi sütunları algılanamadı. "
                "Dosya yüklemeden yıllık satış hafızasını kullanabilirsiniz."
            )

        data_df = df if best_row == -1 else df.iloc[best_row + 1 :]
        bc_idx, name_idx, sales_idx, cost_idx, _retail_idx, stock_idx = best_tuple[:6]
        stock_source = "file" if stock_idx is not None else "none"

        seen: Dict[str, dict] = {}
        for row in data_df.itertuples(index=False, name=None):
            if name_idx >= len(row) or sales_idx >= len(row):
                continue
            pname = _clean_product_name(row[name_idx])
            if not pname:
                continue
            bc = _clean_barcode(row[bc_idx]) if bc_idx is not None and bc_idx < len(row) else "-"
            sold = _parse_stock_value(row[sales_idx])
            if sold is None or sold <= 0:
                continue
            st_val = (
                _parse_stock_value(row[stock_idx])
                if stock_idx is not None and stock_idx < len(row)
                else None
            )
            cost_val = (
                _parse_stock_value(row[cost_idx])
                if cost_idx is not None and cost_idx < len(row)
                else None
            )
            unit_cost = float(cost_val) if cost_val and cost_val > 0 else fallback_cost
            key = bc.lower() if bc and bc != "-" else _normalize_header(pname)
            if key in seen:
                seen[key]["sold"] += float(sold)
                if st_val is not None:
                    seen[key]["stock"] = float(st_val)
            else:
                seen[key] = {
                    "barcode": bc,
                    "product_name": pname,
                    "sold": float(sold),
                    "stock": float(st_val) if st_val is not None else None,
                    "unit_cost": unit_cost,
                }

        for entry in seen.values():
            monthly_avg = entry["sold"] / 3.0  # varsayılan 90 günlük dosya dönemi
            if monthly_avg < min_sales:
                skipped_non_seasonal_count += 1
                continue
            st = entry["stock"]
            if st is not None:
                stock_matched_count += 1
            avail_stock = max(0.0, st) if st is not None else 0.0
            target_qty = math.ceil(monthly_avg * coverage_months)
            needed_qty = max(0, int(target_qty - avail_stock))
            if needed_qty <= 0:
                skipped_stocked_count += 1
                continue
            candidates.append(
                {
                    "barcode": entry["barcode"],
                    "product_name": entry["product_name"],
                    "seasonal_monthly_avg": round(monthly_avg, 2),
                    "offseason_monthly_avg": None,
                    "seasonality_ratio": None,
                    "current_stock": round(st, 1) if st is not None else None,
                    "unit_cost_tl": round(entry["unit_cost"], 2),
                    "max_needed_qty": needed_qty,
                    "score": monthly_avg * entry["unit_cost"] * max(hike_factor, 0.01),
                }
            )
    else:
        data_source = "history"
        if not history_source or not history_source.get("has_history"):
            raise ValueError(
                "Yıllık satış hafızası bulunamadı. Önce yıllık rapor yükleyin veya doğrudan bu ekrana Excel/PDF yükleyin."
            )
        sister_stock_total_count = int(history_source.get("stock_rows_count") or 0)
        stock_source = "sister_snapshot" if sister_stock_total_count > 0 else "none"
        months_seen = set(history_source.get("months_seen") or [])

        for item in (history_source.get("items") or {}).values():
            m_avgs: dict = item.get("monthly_avgs") or {}
            st = item.get("current_stock")
            if st is not None:
                stock_matched_count += 1

            # Hedef sezon ortalaması (mevcut sezon aylarına göre)
            season_vals = [float(m_avgs.get(m, 0.0)) for m in target_months if m in months_seen or m in m_avgs]
            if not season_vals:
                season_vals = [float(m_avgs.get(m, 0.0)) for m in target_months]
            seasonal_avg = sum(season_vals) / max(1, len(season_vals))

            if seasonal_avg < min_sales:
                skipped_non_seasonal_count += 1
                continue

            other_months = [m for m in months_seen if m not in target_set]
            if other_months:
                other_vals = [float(m_avgs.get(m, 0.0)) for m in other_months]
                offseason_avg = sum(other_vals) / max(1, len(other_vals))
                if offseason_avg > 0:
                    ratio = round(seasonal_avg / offseason_avg, 2)
                else:
                    ratio = 9.99  # yalnızca bu sezonda satılmış
            else:
                offseason_avg = None
                ratio = None

            if ratio is not None and ratio < min_ratio:
                skipped_non_seasonal_count += 1
                continue

            avail_stock = max(0.0, float(st)) if st is not None else 0.0
            target_qty = math.ceil(seasonal_avg * coverage_months)
            needed_qty = max(0, int(target_qty - avail_stock))
            if needed_qty <= 0:
                skipped_stocked_count += 1
                continue

            boost = min(ratio, 4.0) if ratio is not None else 1.5
            candidates.append(
                {
                    "barcode": item.get("barcode") or "-",
                    "product_name": item.get("product_name") or "",
                    "seasonal_monthly_avg": round(seasonal_avg, 2),
                    "offseason_monthly_avg": round(offseason_avg, 2) if offseason_avg is not None else None,
                    "seasonality_ratio": ratio,
                    "current_stock": round(float(st), 1) if st is not None else None,
                    "unit_cost_tl": round(fallback_cost, 2),
                    "max_needed_qty": needed_qty,
                    "score": seasonal_avg * boost * fallback_cost * max(hike_factor, 0.01),
                }
            )

    # En yüksek sezon sıçraması + satış potansiyeline göre sırala
    candidates.sort(key=lambda x: x["score"], reverse=True)

    items_out: List[dict] = []
    used_budget = 0.0
    total_profit = 0.0
    total_boxes = 0

    for c in candidates:
        unit_cost = c["unit_cost_tl"]
        if budget_limit > 0:
            remaining = budget_limit - used_budget
            if remaining < unit_cost:
                break
            max_afford = int(remaining // unit_cost)
            qty = min(c["max_needed_qty"], max_afford)
        else:
            qty = c["max_needed_qty"]

        if qty <= 0:
            continue

        line_budget = round(qty * unit_cost, 2)
        line_profit = round(line_budget * hike_factor, 2)
        used_budget += line_budget
        total_profit += line_profit
        total_boxes += qty

        items_out.append(
            {
                "barcode": c["barcode"],
                "product_name": c["product_name"],
                "seasonal_monthly_avg": c["seasonal_monthly_avg"],
                "offseason_monthly_avg": c["offseason_monthly_avg"],
                "seasonality_ratio": c["seasonality_ratio"],
                "current_stock": c["current_stock"],
                "recommended_qty": qty,
                "unit_cost_tl": unit_cost,
                "allocated_budget_tl": line_budget,
                "estimated_profit_tl": line_profit,
            }
        )

    return {
        "summary": {
            "season": s_key,
            "season_label": s_info["label"],
            "target_months": target_months,
            "data_source": data_source,
            "filename": filename,
            "stock_source": stock_source,
            "stock_matched_count": stock_matched_count,
            "sister_stock_total_count": sister_stock_total_count,
            "budget_tl": round(budget_limit, 2),
            "used_budget_tl": round(used_budget, 2),
            "remaining_budget_tl": round(max(0.0, budget_limit - used_budget), 2) if budget_limit > 0 else 0.0,
            "expected_hike_pct": round(float(expected_hike_pct), 2),
            "estimated_total_profit_tl": round(total_profit, 2),
            "total_products": len(items_out),
            "total_recommended_boxes": total_boxes,
            "skipped_stocked_count": skipped_stocked_count,
            "skipped_non_seasonal_count": skipped_non_seasonal_count,
        },
        "items": items_out,
    }
