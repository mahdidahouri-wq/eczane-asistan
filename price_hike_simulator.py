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
    "depo fiyati",
    "eczaci alisi",
    "net fiyat",
}
COST_PARTIAL = ("alis fiyat", "maliyet", "depo fiyat", "eczaci alis")
RETAIL_UNIT_EXACT = {"fiyati", "fiyat", "satis fiyati", "satis fiyat", "etiket fiyati", "psf", "birim fiyat"}
TOTAL_SALE_EXACT = {"tutari", "tutar", "satis tutari", "satis tutar", "toplam tutar", "ciro"}
STOCK_EXACT = {
    "stok",
    "stok mik",
    "stok miktar",
    "stok miktari",
    "mevcut stok",
    "kalan stok",
    "eldeki stok",
    "miktar",
}
STOCK_PARTIAL = ("stok mik", "mevcut stok", "kalan stok", "eldeki stok")

# Zam öncesi stok planına kesinlikle girmemesi gereken iç/düzeltme kalemleri
EXCLUDED_PRODUCT_KEYWORDS = (
    "fiyat farki",
    "fiyat fark",
    "strip farki",
    "strip fark",
    "majistral",
    "toplam",
    "genel toplam",
    "ara toplam",
)


def _detect_hike_columns(
    row_values: List[object],
) -> Tuple[Optional[int], Optional[int], Optional[int], Optional[int], Optional[int], Optional[int], str, bool, int]:
    """Satış, maliyet, perakende fiyat ve mevcut stok sütunlarını tespit eder."""
    barcode_idx: Optional[int] = None
    name_idx: Optional[int] = None
    qty_idx: Optional[int] = None
    cost_idx: Optional[int] = None
    retail_price_idx: Optional[int] = None
    stock_idx: Optional[int] = None
    cost_norm_name = ""
    retail_is_row_total = False
    b_score = n_score = q_score = c_score = r_score = s_score = 0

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

        # Mevcut stok sütunu (Sat.Adet ile karışmaması için 'satis'/'satilan' hariç)
        if "satis" not in norm and "satilan" not in norm and "sat." not in norm:
            if norm in STOCK_EXACT and 12 > s_score:
                stock_idx, s_score = idx, 12
            elif any(p in norm for p in STOCK_PARTIAL) and 8 > s_score:
                stock_idx, s_score = idx, 8
            elif "stok" in norm and "durum" not in norm and "deger" not in norm and 6 > s_score:
                stock_idx, s_score = idx, 6

        # Satış fiyatı sütunu: Birim Fiyatı (Fiyatı / PSF) öncelikli, yoksa Tutarı (satır toplamı)
        if norm in RETAIL_UNIT_EXACT and 12 > r_score:
            retail_price_idx, r_score, retail_is_row_total = idx, 12, False
        elif norm in TOTAL_SALE_EXACT and 8 > r_score:
            retail_price_idx, r_score, retail_is_row_total = idx, 8, True

        # Maliyet sütunu ('fiyat' gibi perakende fiyatla çakışan başlıkları alma)
        if "toplam" not in norm and "kdv" not in norm and "satis" not in norm:
            if norm in COST_EXACT:
                priority = 12 if "maliyet" in norm or "alis" in norm else 10
                if priority > c_score:
                    cost_idx, c_score, cost_norm_name = idx, priority, norm
            elif any(p in norm for p in COST_PARTIAL) and 6 > c_score:
                cost_idx, c_score, cost_norm_name = idx, 6, norm

    total_score = b_score + n_score + q_score + c_score + r_score + s_score
    return (
        barcode_idx,
        name_idx,
        qty_idx,
        cost_idx,
        retail_price_idx,
        stock_idx,
        cost_norm_name,
        retail_is_row_total,
        total_score,
    )


def simulate_price_hike_stock(
    file_bytes: Optional[bytes] = None,
    filename: str = "Yıllık Satış Hafızası",
    period_days: int = 90,
    budget_tl: float = 100000.0,
    expected_hike_pct: float = 25.0,
    max_stock_days: int = 45,
    default_unit_cost: float = 120.0,
    strategy: str = "profit",
    min_monthly_sales: float = 3.0,
    excluded_keys: Optional[List[str]] = None,
    target_months: Optional[List[int]] = None,
    history_source: Optional[dict] = None,
) -> HikeSimulationResponse:
    """
    Zam öncesi bütçeyi mevcut stoku düşerek hızlı dönen ve kârlı ürünlere dağıtır.
    - file_bytes verilirse yüklenen Excel / PDF raporunu kullanır.
    - file_bytes verilmezse history_source (yıllık satış hafızası) üzerinden hesaplar.
    - target_months verilirse (ör. [1, 2, 3]) o ayların geçmiş satış hareketine göre mal alımı önerir.
    """
    clean_months = sorted({int(m) for m in (target_months or []) if 1 <= int(m) <= 12})
    has_history = bool(history_source and history_source.get("has_history"))
    history_items_map = (history_source or {}).get("items") or {}
    history_stock_map = (history_source or {}).get("stock_map") or {}

    aggregated: Dict[str, Dict[str, object]] = {}
    cost_found_any = False
    retail_found_any = False
    stock_found_any = False
    stock_source = "none"
    sister_stock_total_count = int((history_source or {}).get("stock_rows_count") or 0)
    data_source = "file"
    effective_period_days = max(1, int(period_days))
    effective_target_days = max(1, int(max_stock_days))

    if file_bytes:
        from app.services.spreadsheet_reader import read_table_file
        raw_df = read_table_file(file_bytes, filename)

        if raw_df.empty:
            raise ExcelProcessingError("Dosyada veri bulunamadı.")

        best_row_idx = -1
        best_cols: Tuple[
            Optional[int], Optional[int], Optional[int], Optional[int], Optional[int], Optional[int], str, bool, int
        ] = (None, None, None, None, None, None, "", False, 0)

        for row_idx in range(min(20, len(raw_df))):
            cols = _detect_hike_columns(raw_df.iloc[row_idx].tolist())
            b_idx, n_idx, q_idx = cols[0], cols[1], cols[2]
            score = cols[8]
            if (b_idx is not None or n_idx is not None) and q_idx is not None and score > best_cols[8]:
                best_row_idx = row_idx
                best_cols = cols

        (
            barcode_idx,
            name_idx,
            qty_idx,
            cost_idx,
            retail_price_idx,
            stock_idx,
            cost_norm_name,
            retail_is_row_total,
            _,
        ) = best_cols

        if best_row_idx == -1 or qty_idx is None:
            raise ExcelProcessingError(
                "Dosyada 'Satış Miktarı' sütunu tespit edilemedi. Lütfen geçerli bir satış raporu yükleyin."
            )

        for row_vals in raw_df.iloc[best_row_idx + 1 :].itertuples(index=False, name=None):
            barcode = _clean_barcode(row_vals[barcode_idx]) if barcode_idx is not None else ""
            product_name = _clean_product_name(row_vals[name_idx]) if name_idx is not None else ""
            barcode, product_name = resolve_product_info(product_name, barcode)
            qty = _parse_stock_value(row_vals[qty_idx])
            cost_val = _parse_stock_value(row_vals[cost_idx]) if cost_idx is not None else None
            retail_val = _parse_stock_value(row_vals[retail_price_idx]) if retail_price_idx is not None else None
            stock_val = _parse_stock_value(row_vals[stock_idx]) if stock_idx is not None else None

            norm_name = _normalize_header(product_name)
            if not barcode and not product_name:
                continue
            if any(kw in norm_name for kw in EXCLUDED_PRODUCT_KEYWORDS) and (not barcode or norm_name in {"toplam", "genel toplam", "ara toplam"}):
                continue
            if qty is None or qty <= 0:
                continue

            if cost_val is not None and cost_val > 0:
                cost_found_any = True
            if retail_val is not None and retail_val > 0:
                retail_found_any = True
            if stock_val is not None:
                stock_found_any = True
                stock_source = "file"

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
                    "current_stock": None,
                }
            aggregated[key]["total_sold"] = float(aggregated[key]["total_sold"]) + qty

            if stock_val is not None:
                aggregated[key]["current_stock"] = float(stock_val)

            if cost_val is not None and cost_val > 0:
                is_row_total_cost = (
                    cost_norm_name == "maliyet"
                    or (
                        retail_val is not None
                        and retail_val > 0
                        and qty > 1
                        and not retail_is_row_total
                        and cost_val > retail_val * 1.05
                    )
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

        # Eğer dosya yüklendi ve ayrıca hedef aylar seçildiyse, geçmiş hafızayla talebi ağırlıklandır
        if clean_months and has_history:
            hist_days = max(30, int(history_source.get("effective_days") or (len(clean_months) * 30)))
            matched_hist = 0
            for key, entry in aggregated.items():
                bc = str(entry["barcode"]).strip().lower()
                h_entry = history_items_map.get(key) or (history_items_map.get(f"b:{bc}") if bc and bc != "-" else None)
                if h_entry is not None:
                    entry["override_daily_vel"] = float(h_entry["period_sold"]) / hist_days
                    matched_hist += 1
            if matched_hist > 0:
                effective_target_days = hist_days
                data_source = "file+history"

        # Dosyada stok sütunu yoksa Kardeş Eczaneler stok anlık görüntüsünden doldur
        if not stock_found_any and history_stock_map:
            for key, entry in aggregated.items():
                bc = _clean_barcode(entry["barcode"]).lower()
                nm_norm = _normalize_header(entry["product_name"])
                st = history_stock_map.get(key)
                if st is None and bc and bc != "-":
                    st = history_stock_map.get(f"b:{bc}")
                if st is None and nm_norm:
                    st = history_stock_map.get(f"n:{nm_norm}")
                if st is not None:
                    entry["current_stock"] = float(st)
                    stock_found_any = True
                    stock_source = "sister_snapshot"
    else:
        # Dosya yüklenmedi → Yıllık Satış Hafızasını kullan
        if not has_history:
            raise ExcelProcessingError(
                "Henüz yıllık satış hafızası yüklenmemiş. Lütfen bir satış raporu Excel / PDF dosyası seçin "
                "ya da önce 'Dönem Analizi / Yıllık Satış Hafızası' bölümünden yıllık rapor yükleyin."
            )
        data_source = "annual_history"
        filename = "Yıllık Satış Hafızası"
        effective_period_days = max(30, int(history_source.get("effective_days") or 30))
        if clean_months:
            effective_target_days = len(clean_months) * 30
        for item in history_source.get("unique_items", []):
            norm_name = _normalize_header(item.get("product_name", ""))
            bc = str(item.get("barcode") or "-").strip()
            if any(kw in norm_name for kw in EXCLUDED_PRODUCT_KEYWORDS) and (bc == "-" or norm_name in {"toplam", "genel toplam", "ara toplam"}):
                continue
            sold_val = float(item.get("period_sold") or 0.0)
            if sold_val <= 0:
                continue
            st_val = item.get("current_stock")
            if st_val is not None:
                stock_found_any = True
                stock_source = "sister_snapshot"
            key = str(item.get("item_key") or (f"b:{bc.lower()}" if bc != "-" else f"n:{norm_name}"))
            aggregated[key] = {
                "barcode": bc,
                "product_name": str(item.get("product_name") or bc),
                "total_sold": sold_val,
                "cost_sum": 0.0,
                "cost_qty": 0.0,
                "retail_sum": 0.0,
                "retail_qty": 0.0,
                "current_stock": float(st_val) if st_val is not None else None,
            }
        if not aggregated:
            if clean_months:
                raise ExcelProcessingError(
                    "Seçilen aylara ait yıllık satış hafızasında pozitif satış kaydı bulunamadı."
                )
            raise ExcelProcessingError("Yıllık satış hafızasında pozitif satış kaydı bulunamadı.")

    # Birinci tur için min_monthly_sales filtresine uyanlar, kalan bütçe olursa ikinci tur için yavaş dönenler
    filtered_values = []
    slow_values = []
    skipped_slow_count = 0
    for item in aggregated.values():
        dv = float(item["override_daily_vel"]) if "override_daily_vel" in item else (float(item["total_sold"]) / effective_period_days)
        monthly_sales = dv * 30.0
        if monthly_sales >= float(min_monthly_sales):
            filtered_values.append(item)
        elif monthly_sales > 0:
            slow_values.append(item)
            skipped_slow_count += 1
        else:
            skipped_slow_count += 1

    if not filtered_values and not slow_values:
        raise ExcelProcessingError(
            f"Seçilen 'en az {min_monthly_sales:g} kutu/ay' filtresine uyan ürün bulunamadı. "
            "Lütfen 'Satış Raporu Dönemi' veya 'Min. Aylık Satış Filtresi' değerini kontrol edin."
        )
    if not filtered_values:
        raise ExcelProcessingError(
            f"Seçilen 'en az {min_monthly_sales:g} kutu/ay' filtresine uyan ürün bulunamadı. "
            "Lütfen 'Satış Raporu Dönemi' veya 'Min. Aylık Satış Filtresi' değerini kontrol edin."
        )

    def _candidate_daily_profit(x: Dict[str, object]) -> float:
        sold_val = float(x["total_sold"])
        daily_v = float(x["override_daily_vel"]) if "override_daily_vel" in x else (sold_val / effective_period_days)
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
        slow_candidates = sorted(
            slow_values,
            key=lambda x: (-_candidate_daily_profit(x), -float(x["total_sold"]), str(x["product_name"])),
        )
    else:
        candidates = sorted(
            filtered_values,
            key=lambda x: (-float(x["total_sold"]), str(x["product_name"])),
        )
        slow_candidates = sorted(
            slow_values,
            key=lambda x: (-float(x["total_sold"]), str(x["product_name"])),
        )

    remaining_budget = float(budget_tl)
    selected_items: List[HikeSimulationItem] = []
    total_units = 0
    total_gain = 0.0
    skipped_stocked_count = 0
    excluded_set = set()
    for raw_k in (excluded_keys or []):
        k_clean = str(raw_k).strip().lower()
        if k_clean and k_clean != "-":
            excluded_set.add(k_clean)
            excluded_set.add(_normalize_header(k_clean))
    excluded_count = 0
    auto_filled_slow_count = 0

    def _allocate_from(pool, is_slow_fallback: bool = False):
        nonlocal remaining_budget, total_units, total_gain, skipped_stocked_count, excluded_count, auto_filled_slow_count
        for entry in pool:
            if remaining_budget <= 0:
                break

            bc_low = str(entry["barcode"]).strip().lower()
            nm_low = str(entry["product_name"]).strip().lower()
            nm_norm = _normalize_header(entry["product_name"])
            if (bc_low and bc_low != "-" and bc_low in excluded_set) or (nm_low in excluded_set) or (nm_norm in excluded_set):
                if not is_slow_fallback:
                    excluded_count += 1
                continue

            sold = float(entry["total_sold"])
            cost_qty = float(entry["cost_qty"])
            unit_cost = (float(entry["cost_sum"]) / cost_qty) if cost_qty > 0 else float(default_unit_cost)
            if unit_cost <= 0 or remaining_budget < unit_cost:
                continue

            daily_vel = float(entry["override_daily_vel"]) if "override_daily_vel" in entry else (sold / effective_period_days)
            target_qty = max(1, math.ceil(daily_vel * effective_target_days))

            current_stock_raw = entry["current_stock"]
            current_stock: Optional[float] = float(current_stock_raw) if current_stock_raw is not None else None
            existing_positive_stock = math.ceil(max(0.0, current_stock)) if current_stock is not None else 0
            needed_qty = target_qty - existing_positive_stock

            if needed_qty <= 0:
                if not is_slow_fallback:
                    skipped_stocked_count += 1
                continue

            affordable_qty = int(remaining_budget // unit_cost)
            rec_qty = min(needed_qty, affordable_qty)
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
            cover_days = round(rec_qty / daily_vel, 1) if daily_vel > 0 else float(effective_target_days)

            remaining_budget = round(remaining_budget - allocated, 2)
            total_units += rec_qty
            total_gain += gain
            if is_slow_fallback:
                auto_filled_slow_count += 1

            selected_items.append(
                HikeSimulationItem(
                    barcode=str(entry["barcode"]),
                    product_name=str(entry["product_name"]),
                    period_sold=round(sold, 2),
                    daily_velocity=round(daily_vel, 2),
                    unit_cost=round(unit_cost, 2),
                    unit_sale_price=round(unit_sale, 2) if unit_sale is not None else None,
                    post_hike_sale_price=post_hike_sale,
                    current_stock=round(current_stock, 2) if current_stock is not None else None,
                    recommended_qty=rec_qty,
                    allocated_budget=allocated,
                    estimated_gain=gain,
                    days_of_cover=cover_days,
                )
            )

    _allocate_from(candidates, is_slow_fallback=False)
    # Çok ürün çıkarıldığında veya uygun ürünler stok tavanına ulaştığında kalan bütçeyi
    # hariç tutulmamış ve satışı olan diğer ürünlere otomatik dağıt (asla çıkarılanları geri eklemez).
    if remaining_budget >= max(1.0, float(default_unit_cost)) and slow_candidates:
        _allocate_from(slow_candidates, is_slow_fallback=True)
        skipped_slow_count = max(0, skipped_slow_count - auto_filled_slow_count)

    budget_shortfall_reason = None
    if remaining_budget > max(1000.0, float(default_unit_cost) * 5):
        budget_shortfall_reason = (
            "Hariç tutulmamış ve satışı olan tüm uygun ürünler seçili stok tavanına ulaştığı için "
            "kalan bütçe daha fazla ürüne dağıtılamadı."
        )

    used_budget = round(budget_tl - remaining_budget, 2)
    summary = HikeSimulationSummary(
        filename=filename,
        period_days=effective_period_days,
        budget_tl=round(budget_tl, 2),
        used_budget_tl=used_budget,
        remaining_budget_tl=remaining_budget,
        expected_hike_pct=expected_hike_pct,
        estimated_total_gain_tl=round(total_gain, 2),
        selected_products_count=len(selected_items),
        total_recommended_units=total_units,
        cost_column_detected=cost_found_any,
        sale_price_column_detected=retail_found_any,
        stock_column_detected=stock_found_any,
        skipped_slow_count=skipped_slow_count,
        skipped_stocked_count=skipped_stocked_count,
        excluded_count=excluded_count,
        data_source=data_source,
        target_months=clean_months,
        auto_filled_slow_count=auto_filled_slow_count,
        budget_shortfall_reason=budget_shortfall_reason,
        stock_source=stock_source,
        stock_matched_count=sum(1 for it in aggregated.values() if it.get("current_stock") is not None),
        sister_stock_total_count=sister_stock_total_count,
    )

    return HikeSimulationResponse(summary=summary, items=selected_items)
