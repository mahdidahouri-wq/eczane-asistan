"""
Ürün ve Barkod Kataloğu Servisi
-------------------------------
'app/data/urun_barkod_katalogu.csv' içindeki 10.206 ürün-barkod kaydını
uygulama ilk açıldığında veritabanındaki 'product_catalog' tablosuna
tek seferde ve tekrar etmeden yükler (hem SQLite hem PostgreSQL uyumlu).

Ayrıca hızlı bellek önbelleği (cache) üzerinden ürün adı -> barkod
eşleştirmesi yapar. Veritabanı sorgusu boş dönse bile doğrudan CSV'den
yedek önbellek yüklediği için tüm modüllerde barkodlar kesintisiz görünür.
"""

import csv
import logging
import re
from datetime import datetime
from pathlib import Path
from typing import Dict, Optional, Tuple

from app.db.database import get_connection

logger = logging.getLogger(__name__)

CATALOG_CSV_PATH = Path(__file__).resolve().parent.parent / "data" / "urun_barkod_katalogu.csv"

# Süreç ömrü boyunca hızlı eşleştirme için bellek içi önbellekler
_NAME_TO_BARCODE_CACHE: Optional[Dict[str, str]] = None
_LOOSE_NAME_TO_BARCODE_CACHE: Optional[Dict[str, str]] = None


def normalize_product_name(name: str) -> str:
    """Ürün adını Türkçe karakter ve boşluk farklarını gidererek normalize eder."""
    if not name:
        return ""
    text = (
        name.strip()
        .replace("İ", "i")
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
    return re.sub(r"\s+", " ", text).strip()


def normalize_product_name_loose(name: str) -> str:
    """Noktalama işaretlerini (., -, /, parantez vb.) kaldırarak esnek eşleştirme anahtarı üretir."""
    norm = normalize_product_name(name)
    if not norm:
        return ""
    return re.sub(r"[^a-z0-9]+", " ", norm).strip()


def invalidate_catalog_cache() -> None:
    """Katalog güncellendiğinde bellek önbelleğini sıfırlar."""
    global _NAME_TO_BARCODE_CACHE, _LOOSE_NAME_TO_BARCODE_CACHE
    _NAME_TO_BARCODE_CACHE = None
    _LOOSE_NAME_TO_BARCODE_CACHE = None


def _load_csv_into_caches(csv_path: Path = CATALOG_CSV_PATH) -> Tuple[Dict[str, str], Dict[str, str]]:
    """CSV dosyasından doğrudan (tam_norm, esnek_norm) -> barcode sözlükleri oluşturur."""
    exact_map: Dict[str, str] = {}
    loose_map: Dict[str, str] = {}
    if not csv_path.exists():
        return exact_map, loose_map

    with open(csv_path, mode="r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            barcode = (row.get("barkod") or "").strip()
            product_name = (row.get("urun_adi") or "").strip()
            if not barcode or not product_name:
                continue
            norm = normalize_product_name(product_name)
            loose = normalize_product_name_loose(product_name)
            if norm and norm not in exact_map:
                exact_map[norm] = barcode
            if loose and loose not in loose_map:
                loose_map[loose] = barcode
    return exact_map, loose_map


def _ensure_caches() -> Tuple[Dict[str, str], Dict[str, str]]:
    """Önbellekleri önce veritabanından, boş veya hata varsa CSV'den doldurur."""
    global _NAME_TO_BARCODE_CACHE, _LOOSE_NAME_TO_BARCODE_CACHE
    if _NAME_TO_BARCODE_CACHE is not None and _LOOSE_NAME_TO_BARCODE_CACHE is not None:
        return _NAME_TO_BARCODE_CACHE, _LOOSE_NAME_TO_BARCODE_CACHE

    exact_map: Dict[str, str] = {}
    loose_map: Dict[str, str] = {}
    try:
        with get_connection() as conn:
            rows = conn.execute(
                "SELECT normalized_name, barcode, product_name FROM product_catalog WHERE normalized_name != ''"
            ).fetchall()
            for row in rows:
                norm_name = row["normalized_name"]
                barcode = row["barcode"]
                product_name = row["product_name"]
                if norm_name and barcode:
                    bc_str = str(barcode).strip()
                    if norm_name not in exact_map:
                        exact_map[norm_name] = bc_str
                    loose = normalize_product_name_loose(product_name or norm_name)
                    if loose and loose not in loose_map:
                        loose_map[loose] = bc_str
    except Exception as exc:
        logger.warning("product_catalog DB okunamadı, CSV yedeği kullanılıyor: %s", exc)

    if not exact_map:
        exact_map, loose_map = _load_csv_into_caches(CATALOG_CSV_PATH)

    if exact_map:
        _NAME_TO_BARCODE_CACHE = exact_map
        _LOOSE_NAME_TO_BARCODE_CACHE = loose_map
    return exact_map, loose_map


def get_name_to_barcode_cache() -> Dict[str, str]:
    """product_catalog verilerini (normalized_name -> barcode) sözlüğü olarak döndürür."""
    exact_map, _ = _ensure_caches()
    return exact_map


def seed_product_catalog(csv_path: Path = CATALOG_CSV_PATH, force: bool = False) -> int:
    """
    product_catalog tablosu boşsa (veya force=True ise) CSV dosyasından
    barkod-ürün adı kayıtlarını veritabanına aktarır.
    PostgreSQL (RealDictCursor) ve SQLite (sqlite3.Row) ile tam uyumludur.
    """
    if not csv_path.exists():
        logger.warning("Barkod katalog CSV dosyası bulunamadı: %s", csv_path)
        return 0

    with get_connection() as conn:
        existing_row = conn.execute("SELECT COUNT(*) AS cnt FROM product_catalog").fetchone()
        existing_count = int(existing_row["cnt"]) if existing_row is not None else 0
        if existing_count > 0 and not force:
            return existing_count

        now_iso = datetime.utcnow().isoformat()
        rows = []
        with open(csv_path, mode="r", encoding="utf-8", newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                barcode = (row.get("barkod") or "").strip()
                product_name = (row.get("urun_adi") or "").strip()
                if not barcode:
                    continue
                rows.append((barcode, product_name, normalize_product_name(product_name), now_iso))

        if not rows:
            return existing_count

        conn.executemany(
            """
            INSERT INTO product_catalog (barcode, product_name, normalized_name, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(barcode) DO UPDATE SET
                product_name = excluded.product_name,
                normalized_name = excluded.normalized_name,
                updated_at = excluded.updated_at
            """,
            rows,
        )
        conn.commit()
        invalidate_catalog_cache()
        final_row = conn.execute("SELECT COUNT(*) AS cnt FROM product_catalog").fetchone()
        return int(final_row["cnt"]) if final_row is not None else len(rows)


def find_barcode_by_name(product_name: str) -> Optional[str]:
    """Ürün adına göre katalogdan barkod arar (önce tam eşleşme, sonra noktalamasız esnek eşleşme)."""
    if not product_name:
        return None
    exact_map, loose_map = _ensure_caches()
    norm = normalize_product_name(product_name)
    if norm and norm in exact_map:
        return exact_map[norm]
    loose = normalize_product_name_loose(product_name)
    if loose and loose in loose_map:
        return loose_map[loose]
    return None


def resolve_barcode(product_name: str, existing_barcode: str = "") -> str:
    """
    Mevcut barkod varsa onu korur; yoksa veya '-' ise product_catalog
    (ve gerekirse CSV yedeği) üzerinden ürün adına göre otomatik tamamlar.
    """
    cleaned = (existing_barcode or "").strip()
    if cleaned and cleaned != "-":
        return cleaned
    found = find_barcode_by_name(product_name)
    return found if found else ""
