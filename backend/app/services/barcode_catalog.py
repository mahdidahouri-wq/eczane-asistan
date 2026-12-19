"""
Ürün ve Barkod Kataloğu Servisi
-------------------------------
'app/data/urun_barkod_katalogu.csv' içindeki 10.206 ürün-barkod kaydını
uygulama ilk açıldığında veritabanındaki 'product_catalog' tablosuna
tek seferde ve tekrar etmeden yükler (hem SQLite hem PostgreSQL uyumlu).

Ayrıca hızlı bellek önbelleği (cache) üzerinden ürün adı -> barkod
eşleştirmesi yapar; Excel'de barkod eksik olsa bile tüm modüllerde
ürünlerin karşısında barkod görünmesini sağlar.
"""

import csv
import re
from datetime import datetime
from pathlib import Path
from typing import Dict, Optional

from app.db.database import get_connection

CATALOG_CSV_PATH = Path(__file__).resolve().parent.parent / "data" / "urun_barkod_katalogu.csv"

# Süreç ömrü boyunca hızlı eşleştirme için bellek içi önbellek
_NAME_TO_BARCODE_CACHE: Optional[Dict[str, str]] = None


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


def invalidate_catalog_cache() -> None:
    """Katalog güncellendiğinde bellek önbelleğini sıfırlar."""
    global _NAME_TO_BARCODE_CACHE
    _NAME_TO_BARCODE_CACHE = None


def get_name_to_barcode_cache() -> Dict[str, str]:
    """product_catalog tablosunu tek seferde belleğe alır (normalized_name -> barcode)."""
    global _NAME_TO_BARCODE_CACHE
    if _NAME_TO_BARCODE_CACHE is not None:
        return _NAME_TO_BARCODE_CACHE

    cache: Dict[str, str] = {}
    try:
        with get_connection() as conn:
            rows = conn.execute(
                "SELECT normalized_name, barcode FROM product_catalog WHERE normalized_name != ''"
            ).fetchall()
            for row in rows:
                norm_name = row[0] if not isinstance(row, dict) else row["normalized_name"]
                barcode = row[1] if not isinstance(row, dict) else row["barcode"]
                if norm_name and barcode and norm_name not in cache:
                    cache[norm_name] = str(barcode).strip()
    except Exception:
        # Tablo henüz oluşturulmamışsa boş önbellekle devam et
        return {}

    _NAME_TO_BARCODE_CACHE = cache
    return cache


def seed_product_catalog(csv_path: Path = CATALOG_CSV_PATH, force: bool = False) -> int:
    """
    product_catalog tablosu boşsa (veya force=True ise) CSV dosyasından
    barkod-ürün adı kayıtlarını veritabanına aktarır.
    """
    if not csv_path.exists():
        return 0

    with get_connection() as conn:
        existing_count = conn.execute("SELECT COUNT(*) FROM product_catalog").fetchone()[0]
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
        return conn.execute("SELECT COUNT(*) FROM product_catalog").fetchone()[0]


def find_barcode_by_name(product_name: str) -> Optional[str]:
    """Ürün adına göre katalogdan barkod arar (bulamazsa None döner)."""
    norm = normalize_product_name(product_name)
    if not norm:
        return None
    cache = get_name_to_barcode_cache()
    return cache.get(norm)


def resolve_barcode(product_name: str, existing_barcode: str = "") -> str:
    """
    Mevcut barkod varsa onu korur; yoksa veya '-' ise product_catalog
    tablosundan ürün adına göre otomatik tamamlar.
    """
    cleaned = (existing_barcode or "").strip()
    if cleaned and cleaned != "-":
        return cleaned
    found = find_barcode_by_name(product_name)
    return found if found else ""
