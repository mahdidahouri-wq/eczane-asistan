import io
import re
from typing import Dict, List, Optional, Tuple
import pandas as pd

from app.core.exceptions import ExcelProcessingError
from app.services.barcode_catalog import resolve_product_info
from app.schemas.stock import (
    DetectedColumns,
    ProductItem,
    StockAnalysisResponse,
    StockSummary,
)

# Türkçe alfabe sırası (alfabetik sıralama için)
_TR_ALPHABET = "0123456789abcçdefgğhıijklmnoöprsştuüvyz"
_TR_ORDER: Dict[str, int] = {ch: idx for idx, ch in enumerate(_TR_ALPHABET)}


def turkish_sort_key(text: str) -> List[int]:
    """Türkçe karakter duyarlı alfabetik sıralama anahtarı üretir."""
    normalized = (
        text.replace("İ", "i")
        .replace("I", "ı")
        .lower()
        .strip()
    )
    return [_TR_ORDER.get(ch, 100 + ord(ch)) for ch in normalized]


def _normalize_header(value: object) -> str:
    """Sütun başlığını esnek eşleştirme için normalize eder."""
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return ""
    text = str(value).strip()
    text = (
        text.replace("İ", "i")
        .replace("I", "i")
        .replace("ı", "i")
        .replace("Ş", "s")
        .replace("ş", "s")
        .replace("Ğ", "g")
        .replace("ğ", "g")
        .replace("Ü", "u")
        .replace("ü", "u")
        .replace("Ö", "o")
        .replace("ö", "o")
        .replace("Ç", "c")
        .replace("ç", "c")
        .lower()
    )
    text = re.sub(r"[^a-z0-9]+", " ", text).strip()
    return text


# Bilge Grup Eczanem ve benzeri eczane otomasyonları için esnek sütun kalıpları
BARCODE_EXACT = {
    "barkod",
    "barkod no",
    "barkodu",
    "urun barkod",
    "urun barkodu",
    "barcode",
    "gtin",
    "ean",
    "karekod",
    "ilac barkod",
    "ilac barkodu",
}
BARCODE_PARTIAL = ("barkod", "barcode", "gtin", "ean")

NAME_EXACT = {
    "urun adi",
    "urun ad",
    "ilac adi",
    "ilac ad",
    "stok adi",
    "stok ad",
    "malzeme adi",
    "urun",
    "urun ismi",
    "ad",
    "adi",
    "product name",
    "ilac",
}
NAME_PARTIAL = ("urun ad", "ilac ad", "stok ad", "malzeme ad", "urun ism", "product")

STOCK_EXACT = {
    "mevcut stok",
    "stok",
    "stok miktari",
    "stok miktar",
    "miktar",
    "kalan",
    "kalan stok",
    "eldeki stok",
    "stok adedi",
    "stok adet",
    "bakiye",
    "mevcut",
    "adet",
    "stock",
    "quantity",
}
STOCK_EXCLUDE_KEYWORDS = (
    "min",
    "maks",
    "max",
    "kritik",
    "fiyat",
    "tutar",
    "maliyet",
    "kdv",
    "iskonto",
    "depo",
    "raf",
    "tarih",
    "miad",
    "siparis",
)
STOCK_PARTIAL = ("mevcut stok", "stok miktar", "kalan stok", "eldeki stok", "stok", "miktar", "bakiye")


def _score_columns(row_values: List[object]) -> Tuple[Optional[int], Optional[int], Optional[int], int]:
    """Bir satırdaki başlık adaylarını puanlar ve (barkod_idx, ad_idx, stok_idx, skor) döndürür."""
    barcode_idx: Optional[int] = None
    name_idx: Optional[int] = None
    stock_idx: Optional[int] = None
    barcode_score = 0
    name_score = 0
    stock_score = 0

    for idx, raw in enumerate(row_values):
        norm = _normalize_header(raw)
        if not norm:
            continue

        # Barkod adayı
        if norm in BARCODE_EXACT and 10 > barcode_score:
            barcode_idx, barcode_score = idx, 10
        elif any(p in norm for p in BARCODE_PARTIAL) and "tip" not in norm and 6 > barcode_score:
            barcode_idx, barcode_score = idx, 6

        # Ürün adı adayı
        if norm in NAME_EXACT and 10 > name_score:
            name_idx, name_score = idx, 10
        elif any(p in norm for p in NAME_PARTIAL) and 6 > name_score:
            name_idx, name_score = idx, 6

        # Stok miktarı adayı (fiyat/min/kritik vb. hariç)
        if any(ex in norm for ex in STOCK_EXCLUDE_KEYWORDS):
            continue
        if norm in STOCK_EXACT:
            # 'mevcut stok' ve 'stok miktari' en yüksek önceliğe sahip
            priority = 12 if norm in {"mevcut stok", "stok miktari", "stok"} else 10
            if priority > stock_score:
                stock_idx, stock_score = idx, priority
        elif any(p in norm for p in STOCK_PARTIAL) and 6 > stock_score:
            stock_idx, stock_score = idx, 6

    total_score = barcode_score + name_score + stock_score
    return barcode_idx, name_idx, stock_idx, total_score


def _clean_barcode(value: object) -> str:
    """Barkod değerini temiz string'e çevirir (sayısal '.0' uzantısını kaldırır)."""
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return ""
    text = str(value).strip()
    if text.lower() in {"nan", "none", "null", "-"}:
        return ""
    if re.fullmatch(r"\d+\.0+", text):
        text = text.split(".")[0]
    return text


def _clean_product_name(value: object) -> str:
    """Ürün adını temizler."""
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return ""
    text = re.sub(r"\s+", " ", str(value)).strip()
    if text.lower() in {"nan", "none", "null"}:
        return ""
    return text


def _parse_stock_value(value: object) -> Optional[float]:
    """Stok miktarını güvenli şekilde sayıya dönüştürür."""
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)

    text = str(value).strip()
    if not text or text.lower() in {"nan", "none", "null", "-"}:
        return None

    # Türkçe binlik/ondalık formatlarını ele al (ör. "1.250,00" veya "0,00")
    text = text.replace(" ", "")
    if "," in text and "." in text:
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    elif "," in text:
        text = text.replace(",", ".")

    try:
        return float(text)
    except ValueError:
        return None


def parse_stock_excel(file_bytes: bytes, filename: str, low_stock_threshold: int = 3) -> StockAnalysisResponse:
    """Bilge Grup Eczanem veya benzeri Excel (.xlsx/.xls) stok dosyasını okur ve analiz eder."""
    if not file_bytes:
        raise ExcelProcessingError("Yüklenen dosya boş görünüyor. Lütfen geçerli bir Excel dosyası seçin.")

    lower_name = filename.lower()
    from app.services.spreadsheet_reader import read_table_file
    raw_df = read_table_file(file_bytes, filename)

    if raw_df.empty:
        raise ExcelProcessingError("Güncel stok Excel dosyasında veri bulunamadı.")

    best_row_idx = -1
    best_cols: Tuple[Optional[int], Optional[int], Optional[int], int] = (None, None, None, 0)
    for row_idx in range(min(20, len(raw_df))):
        b_idx, n_idx, s_idx, score = _score_columns(raw_df.iloc[row_idx].tolist())
        if n_idx is not None and s_idx is not None and score > best_cols[3]:
            best_row_idx = row_idx
            best_cols = (b_idx, n_idx, s_idx, score)

    barcode_idx, name_idx, stock_idx, _ = best_cols
    if best_row_idx == -1 or name_idx is None or stock_idx is None:
        raise ExcelProcessingError("Güncel stok dosyasında 'Ürün Adı' ve 'Stok Miktarı' sütunları tespit edilemedi.")

    by_barcode: Dict[str, float] = {}
    by_name: Dict[str, float] = {}

    for _, row in raw_df.iloc[best_row_idx + 1 :].iterrows():
        name = _clean_product_name(row.iloc[name_idx])
        barcode = _clean_barcode(row.iloc[barcode_idx]) if barcode_idx is not None else ""
        barcode, name = resolve_product_info(name, barcode)
        stock_val = _parse_stock_value(row.iloc[stock_idx])
        norm_name = _normalize_header(name)
        if not name or stock_val is None:
            continue
        if barcode and barcode.lower() not in by_barcode:
            by_barcode[barcode.lower()] = stock_val
        if norm_name and norm_name not in by_name:
            by_name[norm_name] = stock_val

    return by_barcode, by_name
