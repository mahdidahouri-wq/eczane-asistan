"""
Ürün ve Barkod Kataloğu Servisi
-------------------------------
'app/data/urun_barkod_katalogu.csv' içindeki 10.206 ürün-barkod kaydını
uygulama ilk açıldığında veritabanındaki 'product_catalog' tablosuna
tek seferde ve tekrar etmeden yükler (hem SQLite hem PostgreSQL uyumlu).

Ayrıca hızlı bellek önbelleği (cache) üzerinden ürün adı -> barkod
eşleştirmesi yapar. Eczanem / OCR kaynaklı nokta, virgül, bölünmüş boşluk
ve karakter karışıklıklarını (O/Q/0, I/l/1 vb.) 5 aşamalı eşleştirme ile
yakalar. Veritabanı sorgusu boş dönse bile doğrudan CSV'den yedek önbellek
yükler.
"""

import csv
import difflib
import logging
import re
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from app.db.database import get_connection

logger = logging.getLogger(__name__)

CATALOG_CSV_PATH = Path(__file__).resolve().parent.parent / "data" / "urun_barkod_katalogu.csv"

# Süreç ömrü boyunca hızlı eşleştirme için bellek içi önbellekler
_NAME_TO_BARCODE_CACHE: Optional[Dict[str, str]] = None
_LOOSE_NAME_TO_BARCODE_CACHE: Optional[Dict[str, str]] = None
_COMPACT_NAME_TO_BARCODE_CACHE: Optional[Dict[str, str]] = None
_OCR_SKELETON_CACHE: Optional[Dict[str, Tuple[str, str]]] = None  # skel -> (barcode, orig_digits)
_OCR_SKELETON_KEYS: Optional[List[str]] = None
_OCR_SKELETON_BY_DIGITS: Optional[Dict[str, List[str]]] = None
_BARCODE_TO_NAME_CACHE: Optional[Dict[str, str]] = None
_LOOKUP_MEMO: Dict[str, Optional[str]] = {}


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


def normalize_product_name_compact(name: str) -> str:
    """Tüm boşluk ve noktalama işaretlerini kaldırır (örn: 'PAROL 500 MG 3.0, T ABLET' -> 'parol500mg30tablet')."""
    norm = normalize_product_name(name)
    if not norm:
        return ""
    return re.sub(r"[^a-z0-9]+", "", norm)


def normalize_product_name_ocr_skeleton(name: str) -> str:
    """
    Boşluk/noktalama temizliğine ek olarak Eczanem/OCR kaynaklı yaygın
    karakter karışıklıklarını (o/q -> 0, i/l -> 1) normalize eder.
    """
    compact = normalize_product_name_compact(name)
    if not compact:
        return ""
    return (
        compact.replace("o", "0")
        .replace("q", "0")
        .replace("l", "1")
        .replace("i", "1")
    )


def _extract_digits(compact_text: str) -> str:
    """Güvenli fuzzy eşleştirmede doz/adet karışıklığını önlemek için orijinal rakamları çıkarır."""
    return "".join(ch for ch in compact_text if ch.isdigit())


def invalidate_catalog_cache() -> None:
    """Katalog güncellendiğinde bellek önbelleğini sıfırlar."""
    global _NAME_TO_BARCODE_CACHE, _LOOSE_NAME_TO_BARCODE_CACHE
    global _COMPACT_NAME_TO_BARCODE_CACHE, _OCR_SKELETON_CACHE, _OCR_SKELETON_KEYS, _OCR_SKELETON_BY_DIGITS, _BARCODE_TO_NAME_CACHE
    _NAME_TO_BARCODE_CACHE = None
    _LOOSE_NAME_TO_BARCODE_CACHE = None
    _COMPACT_NAME_TO_BARCODE_CACHE = None
    _OCR_SKELETON_CACHE = None
    _OCR_SKELETON_KEYS = None
    _OCR_SKELETON_BY_DIGITS = None
    _BARCODE_TO_NAME_CACHE = None
    _LOOKUP_MEMO.clear()


def _register_entry(
    exact_map: Dict[str, str],
    loose_map: Dict[str, str],
    compact_map: Dict[str, str],
    skeleton_map: Dict[str, Tuple[str, str]],
    product_name: str,
    barcode: str,
) -> None:
    bc_str = str(barcode).strip()
    if not bc_str or not product_name:
        return
    norm = normalize_product_name(product_name)
    loose = normalize_product_name_loose(product_name)
    compact = normalize_product_name_compact(product_name)
    skel = (
        compact.replace("o", "0").replace("q", "0").replace("l", "1").replace("i", "1")
        if compact
        else ""
    )

    if norm and norm not in exact_map:
        exact_map[norm] = bc_str
    if loose and loose not in loose_map:
        loose_map[loose] = bc_str
    if compact and compact not in compact_map:
        compact_map[compact] = bc_str
    if skel and skel not in skeleton_map:
        skeleton_map[skel] = (bc_str, _extract_digits(compact))


def _load_csv_into_caches(
    csv_path: Path = CATALOG_CSV_PATH,
) -> Tuple[Dict[str, str], Dict[str, str], Dict[str, str], Dict[str, Tuple[str, str]]]:
    """CSV dosyasından doğrudan çok seviyeli eşleştirme sözlükleri oluşturur."""
    exact_map: Dict[str, str] = {}
    loose_map: Dict[str, str] = {}
    compact_map: Dict[str, str] = {}
    skeleton_map: Dict[str, Tuple[str, str]] = {}
    if not csv_path.exists():
        return exact_map, loose_map, compact_map, skeleton_map

    with open(csv_path, mode="r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            barcode = (row.get("barkod") or "").strip()
            product_name = (row.get("urun_adi") or "").strip()
            _register_entry(exact_map, loose_map, compact_map, skeleton_map, product_name, barcode)
    return exact_map, loose_map, compact_map, skeleton_map


def _ensure_caches() -> Tuple[Dict[str, str], Dict[str, str], Dict[str, str], Dict[str, Tuple[str, str]], List[str]]:
    """Önbellekleri önce veritabanından, boş veya hata varsa CSV'den doldurur."""
    global _NAME_TO_BARCODE_CACHE, _LOOSE_NAME_TO_BARCODE_CACHE
    global _COMPACT_NAME_TO_BARCODE_CACHE, _OCR_SKELETON_CACHE, _OCR_SKELETON_KEYS, _OCR_SKELETON_BY_DIGITS, _BARCODE_TO_NAME_CACHE
    if (
        _NAME_TO_BARCODE_CACHE is not None
        and _LOOSE_NAME_TO_BARCODE_CACHE is not None
        and _COMPACT_NAME_TO_BARCODE_CACHE is not None
        and _OCR_SKELETON_CACHE is not None
        and _OCR_SKELETON_KEYS is not None
    ):
        return (
            _NAME_TO_BARCODE_CACHE,
            _LOOSE_NAME_TO_BARCODE_CACHE,
            _COMPACT_NAME_TO_BARCODE_CACHE,
            _OCR_SKELETON_CACHE,
            _OCR_SKELETON_KEYS,
        )

    exact_map: Dict[str, str] = {}
    loose_map: Dict[str, str] = {}
    compact_map: Dict[str, str] = {}
    skeleton_map: Dict[str, Tuple[str, str]] = {}
    try:
        with get_connection() as conn:
            rows = conn.execute(
                "SELECT normalized_name, barcode, product_name FROM product_catalog WHERE normalized_name != ''"
            ).fetchall()
            for row in rows:
                norm_name = row["normalized_name"]
                barcode = row["barcode"]
                product_name = row["product_name"]
                _register_entry(
                    exact_map,
                    loose_map,
                    compact_map,
                    skeleton_map,
                    product_name or norm_name,
                    barcode,
                )
    except Exception as exc:
        logger.warning("product_catalog DB okunamadı, CSV yedeği kullanılıyor: %s", exc)

    if not exact_map:
        exact_map, loose_map, compact_map, skeleton_map = _load_csv_into_caches(CATALOG_CSV_PATH)

    skeleton_keys = list(skeleton_map.keys())
    skeleton_by_digits: Dict[str, List[str]] = {}
    for sk, (_, orig_d) in skeleton_map.items():
        skeleton_by_digits.setdefault(orig_d, []).append(sk)
    bc_to_name: Dict[str, str] = {}
    # Always build barcode -> clean canonical product_name map from DB or CSV
    try:
        with get_connection() as conn:
            bc_rows = conn.execute(
                "SELECT barcode, product_name FROM product_catalog WHERE product_name != ''"
            ).fetchall()
            for r in bc_rows:
                b_val = str(r["barcode"] or "").strip()
                p_val = str(r["product_name"] or "").strip()
                if b_val and p_val and b_val not in bc_to_name:
                    bc_to_name[b_val] = p_val
    except Exception:
        pass
    if not bc_to_name and CATALOG_CSV_PATH.exists():
        with open(CATALOG_CSV_PATH, mode="r", encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                b_val = (row.get("barkod") or "").strip()
                p_val = (row.get("urun_adi") or "").strip()
                if b_val and p_val and b_val not in bc_to_name:
                    bc_to_name[b_val] = p_val
    global _BARCODE_TO_NAME_CACHE
    if bc_to_name:
        _BARCODE_TO_NAME_CACHE = bc_to_name
    if exact_map:
        _NAME_TO_BARCODE_CACHE = exact_map
        _LOOSE_NAME_TO_BARCODE_CACHE = loose_map
        _COMPACT_NAME_TO_BARCODE_CACHE = compact_map
        _OCR_SKELETON_CACHE = skeleton_map
        _OCR_SKELETON_KEYS = skeleton_keys
        _OCR_SKELETON_BY_DIGITS = skeleton_by_digits
    return exact_map, loose_map, compact_map, skeleton_map, skeleton_keys


def get_name_to_barcode_cache() -> Dict[str, str]:
    """product_catalog verilerini (normalized_name -> barcode) sözlüğü olarak döndürür."""
    exact_map, _, _, _, _ = _ensure_caches()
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
    """
    Ürün adına göre katalogdan 5 aşamalı barkod arar:
    1) Tam normalize eşleşme
    2) Noktalamasız eşleşme
    3) Boşluk ve noktalamasız birleşik eşleşme (örn: 'CORA S,PIN 100 MG 30 TABLET')
    4) OCR iskelet eşleşmesi: O/Q -> 0, I/l -> 1 (örn: 'ARVELES 25 MG .2Q, F ILM TABLET')
    5) Orijinal rakamları birebir koruyan güvenli benzerlik eşleşmesi (>= 0.90)
    """
    if not product_name:
        return None
    if product_name in _LOOKUP_MEMO:
        return _LOOKUP_MEMO[product_name]

    exact_map, loose_map, compact_map, skeleton_map, skeleton_keys = _ensure_caches()
    result: Optional[str] = None

    norm = normalize_product_name(product_name)
    if norm and norm in exact_map:
        result = exact_map[norm]

    if result is None:
        loose = normalize_product_name_loose(product_name)
        if loose and loose in loose_map:
            result = loose_map[loose]

    compact = ""
    if result is None:
        compact = normalize_product_name_compact(product_name)
        if compact and compact in compact_map:
            result = compact_map[compact]

    skel = ""
    if result is None and compact:
        skel = compact.replace("o", "0").replace("q", "0").replace("l", "1").replace("i", "1")
        if skel in skeleton_map:
            result = skeleton_map[skel][0]

    if result is None and skel and len(skel) >= 6:
        q_digits = _extract_digits(compact)
        pool = (_OCR_SKELETON_BY_DIGITS.get(q_digits, []) if _OCR_SKELETON_BY_DIGITS is not None else skeleton_keys)
        if pool:
            candidates = difflib.get_close_matches(skel, pool, n=3, cutoff=0.90)
            for cand in candidates:
                bc_str, cand_digits = skeleton_map[cand]
                if cand_digits == q_digits:
                    result = bc_str
                    break

    _LOOKUP_MEMO[product_name] = result
    return result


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


def get_canonical_name_by_barcode(barcode: str) -> Optional[str]:
    """Barkoda karşılık gelen temiz/resmi ürün adını katalogdan döndürür."""
    cleaned = (barcode or "").strip()
    if not cleaned or cleaned == "-":
        return None
    _ensure_caches()
    if _BARCODE_TO_NAME_CACHE and cleaned in _BARCODE_TO_NAME_CACHE:
        return _BARCODE_TO_NAME_CACHE[cleaned]
    return None


def resolve_product_info(product_name: str, existing_barcode: str = "") -> Tuple[str, str]:
    """
    (barcode, clean_product_name) döndürür:
    1) Barkod yoksa veya '-' ise 5 aşamalı eşleştirme ile barkodu bulur.
    2) Barkod katalogda varsa bozuk Excel/OCR ürün adını resmi temiz adla değiştirir.
    """
    bc = resolve_barcode(product_name, existing_barcode)
    canonical_name = get_canonical_name_by_barcode(bc) if bc else None
    clean_name = canonical_name if canonical_name else (product_name or "").strip()
    return bc, clean_name
