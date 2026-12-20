import io
import math
from typing import Dict, List, Optional, Tuple
import pandas as pd

from app.core.exceptions import ExcelProcessingError
from app.schemas.stock import SeasonalItem, SeasonalResponse, SeasonalSummary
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

SEASON_LABELS = {
    "winter": "Kışlık",
    "spring": "İlkbaharlık",
    "summer": "Yazlık",
    "autumn": "Sonbaharlık",
}

EXCLUDED_NAMES = {
    "toplam",
    "genel toplam",
    "ara toplam",
    "fiyat farki",
    "fiyat fark",
    "strip farki",
    "strip fark",
    "majistral",
}


def _detect_sales_columns(row_values: List[object]) -> Tuple[Optional[int], Optional[int], Optional[int], int]:
    barcode_idx: Optional[int] = None
    name_idx: Optional[int] = None
    qty_idx: Optional[int] = None
    b_score = n_score = q_score = 0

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
                priority = 12 if ("satis" in norm or "satilan" in norm) else 10
                if priority > q_score:
                    qty_idx, q_score = idx, priority
            elif any(p in norm for p in SALES_QTY_PARTIAL) and 6 > q_score:
                qty_idx, q_score = idx, 6

    return barcode_idx, name_idx, qty_idx, b_score + n_score + q_score


def _parse_single_season(file_bytes: bytes, filename: str, season_months: float = 3.0) -> Dict[str, dict]:
    if not file_bytes:
        raise ExcelProcessingError(f"'{filename}' dosyası boş görünüyor.")

    lower_name = filename.lower()
    if lower_name.endswith(".xlsx"):
        engine = "openpyxl"
    elif lower_name.endswith(".xls"):
        engine = "xlrd"
    else:
        raise ExcelProcessingError(f"'{filename}' desteklenmiyor. Lütfen .xlsx veya .xls yükleyin.")

    try:
        raw_df = pd.read_excel(io.BytesIO(file_bytes), sheet_name=0, header=None, engine=engine)
    except Exception as exc:
        raise ExcelProcessingError(f"'{filename}' Excel dosyası okunamadı.") from exc

    if raw_df.empty:
        raise ExcelProcessingError(f"'{filename}' dosyasında veri bulunamadı.")

    best_row_idx = -1
    best_cols: Tuple[Optional[int], Optional[int], Optional[int], int] = (None, None, None, 0)
    for row_idx in range(min(20, len(raw_df))):
        cols = _detect_sales_columns(raw_df.iloc[row_idx].tolist())
        if (cols[0] is not None or cols[1] is not None) and cols[2] is not None and cols[3] > best_cols[3]:
            best_row_idx = row_idx
            best_cols = cols

    barcode_idx, name_idx, qty_idx, _ = best_cols
    if best_row_idx == -1 or qty_idx is None:
        raise ExcelProcessingError(
            f"'{filename}' dosyasında 'Satış Miktarı' (Sat.Adet) sütunu tespit edilemedi."
        )

    result: Dict[str, dict] = {}
    for _, row in raw_df.iloc[best_row_idx + 1 :].iterrows():
        barcode = _clean_barcode(row.iloc[barcode_idx]) if barcode_idx is not None else ""
        product_name = _clean_product_name(row.iloc[name_idx]) if name_idx is not None else ""
        barcode, product_name = resolve_product_info(product_name, barcode)
        qty = _parse_stock_value(row.iloc[qty_idx])

        norm_name = _normalize_header(product_name)
        if not barcode and not product_name:
            continue
        if norm_name in EXCLUDED_NAMES and not barcode:
            continue
        if qty is None or qty <= 0:
            continue

        key = f"b:{barcode.lower()}" if barcode else f"n:{norm_name}"
        if key not in result:
            result[key] = {
                "barcode": barcode if barcode else "-",
                "product_name": product_name if product_name else barcode,
                "total_sold": 0.0,
            }
        result[key]["total_sold"] += float(qty)

    # Aylık ortalama satış hızına çevir (varsayılan 3 aylık mevsim raporu)
    for entry in result.values():
        entry["monthly_avg"] = entry["total_sold"] / max(1.0, float(season_months))

    return result


def analyze_seasonal_sales(
    season_files: Dict[str, Tuple[bytes, str]],
    target_season: str = "winter",
    target_days: int = 30,
    safety_multiplier: float = 1.0,
    season_months: float = 3.0,
    ratio_threshold: float = 1.5,
) -> SeasonalResponse:
    """En az 2 mevsimlik satış raporunu karşılaştırarak mevsimsel stok önerisi üretir."""
    valid_seasons = ["winter", "spring", "summer", "autumn"]
    provided_seasons = [s for s in valid_seasons if s in season_files and season_files[s][0]]
    if len(provided_seasons) < 2:
        raise ExcelProcessingError(
            "Mevsimsel karşılaştırma için en az 2 mevsim dosyası yüklemelisiniz (ör. Kış ve Yaz)."
        )

    if target_season not in provided_seasons:
        target_season = provided_seasons[0]

    parsed_by_season: Dict[str, Dict[str, dict]] = {}
    for s_key in provided_seasons:
        f_bytes, f_name = season_files[s_key]
        parsed_by_season[s_key] = _parse_single_season(f_bytes, f_name, season_months=season_months)

    all_keys = set()
    for s_map in parsed_by_season.values():
        all_keys.update(s_map.keys())

    items: List[SeasonalItem] = []
    seasonal_count = 0
    winter_count = 0
    spring_count = 0
    summer_count = 0
    autumn_count = 0
    stable_count = 0

    for key in all_keys:
        barcode = "-"
        product_name = ""
        monthly_vals: Dict[str, Optional[float]] = {s: None for s in valid_seasons}

        present_vals: List[Tuple[str, float]] = []
        for s_key in provided_seasons:
            rec = parsed_by_season[s_key].get(key)
            if rec:
                if barcode == "-" and rec["barcode"] != "-":
                    barcode = rec["barcode"]
                if not product_name and rec["product_name"]:
                    product_name = rec["product_name"]
                mv = round(float(rec["monthly_avg"]), 2)
            else:
                # Diğer mevsim dosyasında hiç satılmamışsa 0 kabul et
                mv = 0.0
            monthly_vals[s_key] = mv
            present_vals.append((s_key, mv))

        if not product_name:
            continue

        avg_monthly = sum(v for _, v in present_vals) / len(present_vals)
        if avg_monthly <= 0:
            continue

        peak_season, peak_val = max(present_vals, key=lambda x: x[1])
        min_val = min(v for _, v in present_vals)
        ratio = round(peak_val / max(min_val, 0.25), 2)

        if ratio >= ratio_threshold and peak_val >= 1.0:
            season_tag = SEASON_LABELS[peak_season]
            is_seasonal = True
            seasonal_count += 1
            if peak_season == "winter":
                winter_count += 1
            elif peak_season == "spring":
                spring_count += 1
            elif peak_season == "summer":
                summer_count += 1
            elif peak_season == "autumn":
                autumn_count += 1
        else:
            season_tag = "Sabit"
            is_seasonal = False
            stable_count += 1

        target_monthly = float(monthly_vals[target_season] or 0.0)
        diff_pct = round(((target_monthly - avg_monthly) / avg_monthly) * 100.0, 1) if avg_monthly > 0 else 0.0
        rec_qty = max(0, math.ceil((target_monthly / 30.0) * target_days * safety_multiplier))

        items.append(
            SeasonalItem(
                barcode=barcode,
                product_name=product_name,
                winter_monthly=monthly_vals["winter"],
                spring_monthly=monthly_vals["spring"],
                summer_monthly=monthly_vals["summer"],
                autumn_monthly=monthly_vals["autumn"],
                annual_monthly_avg=round(avg_monthly, 2),
                peak_season=peak_season,
                season_tag=season_tag,
                is_seasonal=is_seasonal,
                seasonality_ratio=ratio,
                target_monthly=round(target_monthly, 2),
                diff_vs_annual_pct=diff_pct,
                recommended_qty=rec_qty,
            )
        )

    # En çok mevsimsel dalgalanma ve hedef satış hızına göre sırala
    items.sort(key=lambda x: (-int(x.is_seasonal), -x.target_monthly, -x.seasonality_ratio, x.product_name))

    summary = SeasonalSummary(
        seasons_loaded=provided_seasons,
        target_season=target_season,
        target_days=target_days,
        safety_multiplier=safety_multiplier,
        total_products=len(items),
        seasonal_products_count=seasonal_count,
        winter_count=winter_count,
        spring_count=spring_count,
        summer_count=summer_count,
        autumn_count=autumn_count,
        stable_count=stable_count,
    )
    return SeasonalResponse(summary=summary, items=items)
