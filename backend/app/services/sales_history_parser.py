"""
Yıllık Satış Hareketi (Tarih + Adet) Ayrıştırıcı
-------------------------------------------------
Bilge Grup Eczanem Otomasyon ve benzeri eczane yazılımlarından alınan
tarihli ürün hareketi / satış raporu Excel dosyalarını (.xlsx / .xls) okur.

Her satırda:
- Barkod (yoksa barcode_catalog üzerinden 5 aşamalı otomatik eşleştirme)
- Ürün Adı
- Satılan Adet (Çıkış / Satış Miktarı)
- Satış Tarihi (gerçek YYYY-MM ve mevsim bilgisine dönüştürülür)

çıkarır ve (item_key, year_month) bazında birleştirir.
"""

import io
import re
from datetime import date, datetime, timedelta
from typing import Dict, List, Optional, Tuple

import pandas as pd

from app.core.exceptions import ExcelProcessingError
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

DATE_EXACT = {
    "tarih",
    "islem tarihi",
    "satis tarihi",
    "fatura tarihi",
    "fis tarihi",
    "hareket tarihi",
    "recete tarihi",
    "donem",
    "ay",
    "date",
    "sale date",
}
DATE_PARTIAL = ("tarih", "donem", "date")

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

TURKISH_MONTHS = {
    "ocak": 1,
    "oca": 1,
    "subat": 2,
    "sub": 2,
    "mart": 3,
    "mar": 3,
    "nisan": 4,
    "nis": 4,
    "mayis": 5,
    "may": 5,
    "haziran": 6,
    "haz": 6,
    "temmuz": 7,
    "tem": 7,
    "agustos": 8,
    "agu": 8,
    "eylul": 9,
    "eyl": 9,
    "ekim": 10,
    "eki": 10,
    "kasim": 11,
    "kas": 11,
    "aralik": 12,
    "ara": 12,
}

SEASON_LABELS = {
    "winter": "Kışlık",
    "spring": "İlkbaharlık",
    "summer": "Yazlık",
    "autumn": "Sonbaharlık",
}

MONTH_SHORT_TR = {
    1: "Oca",
    2: "Şub",
    3: "Mar",
    4: "Nis",
    5: "May",
    6: "Haz",
    7: "Tem",
    8: "Ağu",
    9: "Eyl",
    10: "Eki",
    11: "Kas",
    12: "Ara",
}


def month_to_season(month: int) -> str:
    """1-12 ay numarasını mevsime çevirir."""
    if month in (12, 1, 2):
        return "winter"
    if month in (3, 4, 5):
        return "spring"
    if month in (6, 7, 8):
        return "summer"
    return "autumn"


def _score_history_columns(
    row_values: List[object],
) -> Tuple[Optional[int], Optional[int], Optional[int], Optional[int], int]:
    barcode_idx: Optional[int] = None
    name_idx: Optional[int] = None
    qty_idx: Optional[int] = None
    date_idx: Optional[int] = None
    b_score = n_score = q_score = d_score = 0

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

        if norm in DATE_EXACT and 12 > d_score:
            date_idx, d_score = idx, 12
        elif any(p in norm for p in DATE_PARTIAL) and "son kullanma" not in norm and "miad" not in norm and 7 > d_score:
            date_idx, d_score = idx, 7

        if not any(ex in norm for ex in SALES_EXCLUDE_KEYWORDS):
            if norm in SALES_QTY_EXACT:
                priority = 12 if ("satis" in norm or "satilan" in norm or "cikis" in norm) else 10
                if priority > q_score:
                    qty_idx, q_score = idx, priority
            elif any(p in norm for p in SALES_QTY_PARTIAL) and 6 > q_score:
                qty_idx, q_score = idx, 6

    return barcode_idx, name_idx, qty_idx, date_idx, (b_score + n_score + q_score + d_score)


def _parse_date_value(raw: object) -> Optional[date]:
    """Excel hücre değerinden tarih çıkarır (DD.MM.YYYY, YYYY-MM-DD, serial, Türkçe ay vb.)."""
    if raw is None or (isinstance(raw, float) and pd.isna(raw)):
        return None
    if isinstance(raw, pd.Timestamp):
        if pd.isna(raw):
            return None
        return raw.date()
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    if isinstance(raw, (int, float)):
        val = float(raw)
        # Excel serial tarih aralığı (yaklaşık 2000-2035)
        if 36526 <= val <= 50000:
            try:
                return date(1899, 12, 30) + timedelta(days=int(val))
            except Exception:
                return None
        return None

    text = str(raw).strip()
    if not text or text.lower() in {"nan", "nat", "none", "-"}:
        return None

    # YYYY-MM-DD veya DD.MM.YYYY / DD/MM/YYYY / DD-MM-YYYY
    m_iso = re.match(r"^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})", text)
    if m_iso:
        try:
            return date(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)))
        except ValueError:
            return None

    m_tr = re.match(r"^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})", text)
    if m_tr:
        try:
            return date(int(m_tr.group(3)), int(m_tr.group(2)), int(m_tr.group(1)))
        except ValueError:
            return None

    # YYYY-MM veya MM/YYYY
    m_ym = re.match(r"^(\d{4})[.\-/](\d{1,2})$", text)
    if m_ym:
        try:
            return date(int(m_ym.group(1)), int(m_ym.group(2)), 1)
        except ValueError:
            return None

    m_my = re.match(r"^(\d{1,2})[.\-/](\d{4})$", text)
    if m_my:
        try:
            return date(int(m_my.group(2)), int(m_my.group(1)), 1)
        except ValueError:
            return None

    # Türkçe ay adı + yıl (ör. "Ocak 2025", "2025 Temmuz")
    norm = _normalize_header(text)
    year_match = re.search(r"(20\d{2})", norm)
    if year_match:
        yr = int(year_match.group(1))
        for m_name, m_num in TURKISH_MONTHS.items():
            if re.search(rf"\b{m_name}\w*", norm):
                return date(yr, m_num, 1)

    # Son çare: pandas
    try:
        parsed = pd.to_datetime(text, dayfirst=True, errors="coerce")
        if not pd.isna(parsed):
            return parsed.date()
    except Exception:
        return None
    return None


def parse_dated_sales_files(
    files: List[Tuple[bytes, str]],
    require_one_year: bool = True,
) -> dict:
    """
    1 veya 2 yıllık tarihli satış hareketi Excel dosyalarını ayrıştırır ve birleştirir.

    Döndürür:
      - rows: [(item_key, year_month, barcode, product_name, season, qty_sold), ...]
      - meta: {min_date, max_date, covered_days, months_count, unique_products, total_units, has_second_year, filenames}
      - warnings: [...]
    """
    if not files:
        raise ExcelProcessingError("Lütfen en az 1 yıllık ürün hareketi (satış) Excel dosyası yükleyin.")

    aggregated: Dict[Tuple[str, str], dict] = {}
    unique_items = set()
    months_seen = set()
    min_dt: Optional[date] = None
    max_dt: Optional[date] = None
    total_units = 0.0
    total_valid_rows = 0
    warnings: List[str] = []
    filenames: List[str] = []

    for file_bytes, filename in files:
        if not file_bytes:
            raise ExcelProcessingError(f"'{filename}' dosyası boş görünüyor.")
        lower_name = filename.lower()
        from app.services.spreadsheet_reader import read_table_file
        raw_df = read_table_file(file_bytes, filename)

        if raw_df.empty:
            raise ExcelProcessingError(f"'{filename}' dosyasında veri bulunamadı.")

        if lower_name.endswith(".xls") and len(raw_df) >= 65536:
            warnings.append(
                f"'{filename}' dosyası eski Excel (.xls) 65.536 satır sınırına ulaşmış görünüyor; "
                "yılın son günleri kesilmiş olabilir. Eksik dönemi 2. dosya alanına ekleyebilir veya "
                "raporu .xlsx olarak dışa aktarabilirsiniz."
            )

        best_row_idx = -1
        best_cols: Tuple[Optional[int], Optional[int], Optional[int], Optional[int], int] = (
            None,
            None,
            None,
            None,
            0,
        )
        for row_idx in range(min(25, len(raw_df))):
            cols = _score_history_columns(raw_df.iloc[row_idx].tolist())
            has_id = cols[0] is not None or cols[1] is not None
            has_qty = cols[2] is not None
            if has_id and has_qty and cols[4] > best_cols[4]:
                best_row_idx = row_idx
                best_cols = cols

        barcode_idx, name_idx, qty_idx, date_idx, _ = best_cols
        if best_row_idx == -1 or qty_idx is None:
            raise ExcelProcessingError(
                f"'{filename}' dosyasında gerekli sütunlar ('Ürün Adı/Barkod' ve 'Satış Miktarı/Adet') bulunamadı."
            )
        if date_idx is None:
            raise ExcelProcessingError(
                f"'{filename}' dosyasında 'Tarih' sütunu bulunamadı. "
                "Mevsimsel ve yıllık analiz için her satışın hangi tarihte yapıldığını içeren "
                "tarihli ürün hareketi raporu yüklemelisiniz (ör. 'Tarih', 'İşlem Tarihi', 'Satış Tarihi')."
            )

        filenames.append(filename)
        skipped_bad_date = 0

        for row_vals in raw_df.iloc[best_row_idx + 1 :].itertuples(index=False, name=None):
            barcode = _clean_barcode(row_vals[barcode_idx]) if barcode_idx is not None else ""
            product_name = _clean_product_name(row_vals[name_idx]) if name_idx is not None else ""
            barcode, product_name = resolve_product_info(product_name, barcode)
            qty = _parse_stock_value(row_vals[qty_idx])
            dt = _parse_date_value(row_vals[date_idx])

            norm_name = _normalize_header(product_name)
            if not barcode and not product_name:
                continue
            if norm_name in EXCLUDED_NAMES and not barcode:
                continue
            if qty is None or qty <= 0:
                continue
            if dt is None:
                skipped_bad_date += 1
                continue

            item_key = f"b:{barcode.lower()}" if barcode else f"n:{norm_name}"
            ym = f"{dt.year:04d}-{dt.month:02d}"
            season = month_to_season(dt.month)

            if min_dt is None or dt < min_dt:
                min_dt = dt
            if max_dt is None or dt > max_dt:
                max_dt = dt
            months_seen.add(ym)
            unique_items.add(item_key)
            total_units += float(qty)
            total_valid_rows += 1

            agg_key = (item_key, ym)
            if agg_key not in aggregated:
                aggregated[agg_key] = {
                    "item_key": item_key,
                    "year_month": ym,
                    "barcode": barcode if barcode else "-",
                    "product_name": product_name if product_name else barcode,
                    "season": season,
                    "qty_sold": 0.0,
                }
            else:
                if aggregated[agg_key]["barcode"] == "-" and barcode:
                    aggregated[agg_key]["barcode"] = barcode
                if not aggregated[agg_key]["product_name"] and product_name:
                    aggregated[agg_key]["product_name"] = product_name
            aggregated[agg_key]["qty_sold"] += float(qty)

        if skipped_bad_date > 0:
            warnings.append(
                f"'{filename}' dosyasında tarihi okunamayan {skipped_bad_date} satır atlandı."
            )

    if total_valid_rows == 0 or min_dt is None or max_dt is None:
        raise ExcelProcessingError(
            "Yüklenen dosyalarda geçerli tarihli satış kaydı bulunamadı. "
            "Tarih ve adet sütunlarını kontrol edip tekrar deneyin."
        )

    covered_days = (max_dt - min_dt).days + 1
    months_count = len(months_seen)

    # 1 yıl kontrolü: en az 11-12 ay veya >= 330 günlük kapsam
    if require_one_year and covered_days < 330 and months_count < 12:
        xls_hint = ""
        if any("65.536" in w for w in warnings):
            xls_hint = (
                " Not: Yüklediğiniz eski Excel (.xls) dosyası 65.536 satır sınırına ulaştığı için "
                "yılın son günleri kesilmiş görünüyor. Lütfen raporu .xlsx veya .pdf olarak yükleyin "
                "ya da eksik ayları 2. dosya alanına ekleyin."
            )
        raise ExcelProcessingError(
            f"Yüklenen rapor toplam {covered_days} günü ({months_count} ayı) kapsıyor. "
            "Sisteme giriş için en az 1 yıllık (en az 330 gün / 12 ay) tarihli ürün hareketi "
            f"raporu yüklemeniz gerekiyor.{xls_hint}"
        )

    rows = [
        (
            v["item_key"],
            v["year_month"],
            v["barcode"],
            v["product_name"],
            v["season"],
            round(float(v["qty_sold"]), 2),
        )
        for v in aggregated.values()
    ]

    meta = {
        "min_date": min_dt.isoformat(),
        "max_date": max_dt.isoformat(),
        "covered_days": int(covered_days),
        "months_count": int(months_count),
        "unique_products": len(unique_items),
        "total_units": round(total_units, 2),
        "has_second_year": covered_days >= 650 or months_count >= 22 or len(files) >= 2,
        "last_filename": ", ".join(filenames),
    }

    return {
        "rows": rows,
        "meta": meta,
        "warnings": warnings,
    }
