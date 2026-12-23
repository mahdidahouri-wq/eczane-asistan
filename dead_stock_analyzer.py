from typing import Dict, List, Optional

from app.services.excel_parser import (
    _clean_barcode,
    _clean_product_name,
    _normalize_header,
    _parse_stock_value,
)
from app.services.price_hike_simulator import _detect_hike_columns
from app.services.spreadsheet_reader import read_table_file


def _is_seasonal_profile(monthly_avgs: Dict[int, float]) -> bool:
    """Ürünün belirli aylarda belirgin satış sıçraması (sezonluk) olup olmadığını kontrol eder."""
    if not monthly_avgs:
        return False
    vals = [float(v) for v in monthly_avgs.values() if float(v) > 0]
    if not vals:
        return False
    peak = max(vals)
    if peak < 2.0:
        return False
    # 12 aylık pencerede sıfır/düşük aylar dahil ortalama
    full_avg = sum(vals) / 12.0
    if full_avg <= 0:
        return False
    return (peak / full_avg) >= 2.0 and len(vals) <= 6


def analyze_dead_stock(
    file_bytes: Optional[bytes] = None,
    filename: str = "Yıllık Satış Hafızası + Kardeş Stok",
    inactive_days: int = 180,
    slow_cover_days: int = 180,
    default_unit_cost: float = 120.0,
    alt_annual_rate_pct: float = 40.0,
    source_data: Optional[dict] = None,
) -> dict:
    """
    Hareketsiz Stok (Ölü Sermaye) analizi.
    - Excel/PDF yüklendiyse stok ve satış verisini dosyadan okur.
    - Dosya yüklenmediyse güncel stoğu Kardeş Eczaneler (pharmacy_stock_snapshot)
      verisinden, satış hareketini ise Yıllık Satış Hafızasından alır.
    """
    inact_days = max(30, int(inactive_days))
    slow_days = max(30, int(slow_cover_days))
    fallback_cost = max(1.0, float(default_unit_cost))
    alt_rate = max(0.0, float(alt_annual_rate_pct)) / 100.0

    items_out: List[dict] = []
    stock_matched_count = 0
    history_matched_count = 0
    positive_stock_count = 0
    healthy_count = 0
    data_source = "history"
    stock_source = "none"

    if file_bytes is not None:
        data_source = "file"
        stock_source = "file"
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

        if not best_tuple or best_tuple[1] is None or best_tuple[5] is None:
            raise ValueError(
                "Dosyada ürün adı ve güncel stok sütunları algılanamadı. "
                "Dosya yüklemeden Kardeş Eczaneler stoğunu + yıllık hafızayı kullanabilirsiniz."
            )

        bc_idx, name_idx, sales_idx, cost_idx, _retail_idx, stock_idx = best_tuple[:6]
        data_df = df if best_row == -1 else df.iloc[best_row + 1 :]

        merged: Dict[str, dict] = {}
        for row in data_df.itertuples(index=False, name=None):
            if name_idx >= len(row) or stock_idx >= len(row):
                continue
            pname = _clean_product_name(row[name_idx])
            if not pname:
                continue
            st_val = _parse_stock_value(row[stock_idx])
            if st_val is None:
                continue
            bc = _clean_barcode(row[bc_idx]) if bc_idx is not None and bc_idx < len(row) else "-"
            sold_val = (
                _parse_stock_value(row[sales_idx])
                if sales_idx is not None and sales_idx < len(row)
                else 0.0
            )
            sold_num = max(0.0, float(sold_val or 0.0))
            cost_val = (
                _parse_stock_value(row[cost_idx])
                if cost_idx is not None and cost_idx < len(row)
                else None
            )
            unit_cost = float(cost_val) if cost_val and cost_val > 0 else fallback_cost
            key = bc.lower() if bc and bc != "-" else _normalize_header(pname)
            if key in merged:
                merged[key]["stock"] = float(st_val)
                merged[key]["sold"] += sold_num
                if cost_val and cost_val > 0:
                    merged[key]["unit_cost"] = float(cost_val)
            else:
                merged[key] = {
                    "barcode": bc,
                    "product_name": pname,
                    "stock": float(st_val),
                    "sold": sold_num,
                    "unit_cost": unit_cost,
                }

        for entry in merged.values():
            st = entry["stock"]
            if st <= 0:
                continue
            positive_stock_count += 1
            stock_matched_count += 1
            sold = entry["sold"]
            period_days = 90.0 if sales_idx is not None else float(inact_days)
            daily_rate = sold / period_days if period_days > 0 else 0.0
            monthly_rate = round(daily_rate * 30.0, 2)
            days_cover = round(st / daily_rate, 0) if daily_rate > 0 else None

            if sold <= 0:
                status = "dead"
                status_label = "Hareketsiz (0 satış)"
                action = "İade / Takas Öncelikli"
            elif days_cover is not None and days_cover >= slow_days:
                status = "slow"
                status_label = "Yavaş Dönen"
                action = "Siparişi Durdur (Erit)"
            else:
                healthy_count += 1
                continue

            tied = round(st * entry["unit_cost"], 2)
            opp = round(tied * alt_rate, 2)
            items_out.append(
                {
                    "barcode": entry["barcode"],
                    "product_name": entry["product_name"],
                    "current_stock": round(st, 1),
                    "period_sold": round(sold, 1),
                    "monthly_sales_avg": monthly_rate,
                    "days_of_cover": int(days_cover) if days_cover is not None else None,
                    "unit_cost_tl": round(entry["unit_cost"], 2),
                    "tied_capital_tl": tied,
                    "opportunity_cost_annual_tl": opp,
                    "status": status,
                    "status_label": status_label,
                    "action": action,
                    "sister_demand_monthly": 0.0,
                }
            )
    else:
        data_source = "history"
        if not source_data or not source_data.get("has_stock_snapshot"):
            raise ValueError(
                "Kardeş Eczaneler güncel stok verisi bulunamadı. "
                "Önce Kardeş Eczaneler sekmesinden stok paylaşın veya doğrudan bu ekrana stok içeren Excel/PDF yükleyin."
            )
        stock_source = "sister_snapshot"
        all_yms: List[str] = source_data.get("all_year_months") or []
        recent_months_count = max(1, round(inact_days / 30))
        recent_yms = set(all_yms[-recent_months_count:]) if all_yms else set()
        total_months_seen = max(1, len(all_yms))

        for entry in source_data.get("stock_items") or []:
            st = float(entry.get("current_stock") or 0.0)
            if st <= 0:
                continue
            positive_stock_count += 1
            stock_matched_count += 1

            ms_info = entry.get("matched_sales")
            if ms_info is not None:
                history_matched_count += 1
                ym_qty: dict = ms_info.get("ym_qty") or {}
                m_avgs: dict = ms_info.get("monthly_avgs") or {}
                recent_sold = sum(float(ym_qty.get(ym, 0.0)) for ym in recent_yms)
                total_sold = float(ms_info.get("total_qty") or 0.0)
                monthly_avg = total_sold / total_months_seen
                is_seasonal = _is_seasonal_profile(m_avgs)
            else:
                recent_sold = float(entry.get("snapshot_monthly_sales") or 0.0)
                monthly_avg = recent_sold
                is_seasonal = False

            daily_rate = monthly_avg / 30.0 if monthly_avg > 0 else 0.0
            days_cover = round(st / daily_rate, 0) if daily_rate > 0 else None
            sister_demand = float(entry.get("sister_demand_monthly") or 0.0)

            if is_seasonal and (recent_sold <= 0 or (days_cover is not None and days_cover >= slow_days)):
                status = "seasonal"
                status_label = "Sezonluk"
                action = "Beklet (Sezonunda Satılır)"
            elif recent_sold <= 0:
                status = "dead"
                status_label = "Hareketsiz (0 satış)"
                action = (
                    "Kardeş Eczane'ye Devret"
                    if sister_demand >= 2.0
                    else "İade / Takas Öncelikli"
                )
            elif days_cover is not None and days_cover >= slow_days:
                status = "slow"
                status_label = "Yavaş Dönen"
                action = (
                    "Kardeş Eczane'ye Kısmi Devir"
                    if sister_demand >= 2.0
                    else "Siparişi Durdur (Erit)"
                )
            else:
                healthy_count += 1
                continue

            tied = round(st * fallback_cost, 2)
            opp = round(tied * alt_rate, 2)
            items_out.append(
                {
                    "barcode": entry.get("barcode") or "-",
                    "product_name": entry.get("product_name") or "",
                    "current_stock": round(st, 1),
                    "period_sold": round(recent_sold, 1),
                    "monthly_sales_avg": round(monthly_avg, 2),
                    "days_of_cover": int(days_cover) if days_cover is not None else None,
                    "unit_cost_tl": round(fallback_cost, 2),
                    "tied_capital_tl": tied,
                    "opportunity_cost_annual_tl": opp,
                    "status": status,
                    "status_label": status_label,
                    "action": action,
                    "sister_demand_monthly": sister_demand,
                }
            )

    # En fazla sermaye bağlayan üstte
    items_out.sort(key=lambda x: x["tied_capital_tl"], reverse=True)

    dead_items = [x for x in items_out if x["status"] == "dead"]
    slow_items = [x for x in items_out if x["status"] == "slow"]
    seasonal_items = [x for x in items_out if x["status"] == "seasonal"]
    sister_match_items = [x for x in items_out if x["sister_demand_monthly"] >= 2.0]

    total_tied = round(sum(x["tied_capital_tl"] for x in dead_items + slow_items), 2)
    total_opp = round(total_tied * alt_rate, 2)

    return {
        "summary": {
            "data_source": data_source,
            "stock_source": stock_source,
            "filename": filename,
            "inactive_days": inact_days,
            "slow_cover_days": slow_days,
            "default_unit_cost": fallback_cost,
            "alt_annual_rate_pct": round(float(alt_annual_rate_pct), 2),
            "positive_stock_count": positive_stock_count,
            "stock_matched_count": stock_matched_count,
            "history_matched_count": history_matched_count,
            "healthy_count": healthy_count,
            "dead_count": len(dead_items),
            "dead_boxes": int(round(sum(x["current_stock"] for x in dead_items))),
            "slow_count": len(slow_items),
            "slow_boxes": int(round(sum(x["current_stock"] for x in slow_items))),
            "seasonal_count": len(seasonal_items),
            "sister_demand_count": len(sister_match_items),
            "total_tied_capital_tl": total_tied,
            "opportunity_cost_annual_tl": total_opp,
        },
        "items": items_out,
    }
