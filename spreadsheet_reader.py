import io
import re
from typing import List, Optional, Tuple

import pandas as pd

from app.core.exceptions import ExcelProcessingError

_TIME_ONLY_RE = re.compile(r"^\d{1,2}:\d{2}(:\d{2})?$")
_TOTAL_PREFIX_RE = re.compile(r"^(genel\s+)?toplam\b", re.IGNORECASE)
_PAGE_MARKER_RE = re.compile(r"^sayfa\s*\d+", re.IGNORECASE)
_HEADER_KEYWORDS = (
    "sıra", "sira", "tarih", "açıklama", "aciklama", "ürün", "urun",
    "ilaç", "ilac", "barkod", "miktar", "mik.", "adet", "stok", "fiyat", "tutar",
    "maliyet", "ecz.kar",
)
# Bilge Eczanem "ÜRÜN SATIŞ LİSTESİ" gibi çizgisiz PDF satırları için hızlı regex:
# Örn: "211348 02/01/2026 Pos Satış ARVELES 25 MG 20 FILM TABLET [8699...] 10 1 103.89 93.50 93.50"
_ECZANEM_SALE_ROW_RE = re.compile(
    r"^(?P<sira>\d+)\s+"
    r"(?P<tarih>\d{2}[./-]\d{2}[./-]\d{4})\s+"
    r"(?P<rest>.+?)\s+"
    r"(?P<kamu_pct>\d+(?:[.,]\d+)?)\s+"
    r"(?P<miktar>\d+(?:[.,]\d+)?)\s+"
    r"(?P<fiyat>\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)\s+"
    r"(?P<kamu_fiyat>\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)\s+"
    r"(?P<kamu_tutar>\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)$"
)
# Bilge Eczanem "SATIŞLARA AİT ÜRÜNLER RAPORU" satır başlangıcı ve sayısal kuyruk:
# Sütunlar: S.Sıra | Tarih (saat opsiyonel) | Hasta Adı Soyadı | Ürün Adı | Açıklama | Stok | Mik. | Net Tutar | Ecz.Kar | Maliyet
_NUM_TOKEN = r"-?\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|-?\d+(?:[.,]\d+)?"
_SATIS_URUN_ROW_RE = re.compile(
    r"^(?P<sira>\d+)\s+"
    r"(?P<tarih>\d{2}[./-]\d{2}[./-]\d{4})"
    r"(?:\s+\d{2}:\d{2}(?::\d{2})?)?\s+"
    r"(?P<middle>.+?)\s+"
    r"(?P<stok>-?\d+(?:[.,]\d+)?)\s+"
    r"(?P<miktar>-?\d+(?:[.,]\d+)?)\s+"
    rf"(?P<net_tutar>{_NUM_TOKEN})\s+"
    rf"(?P<ecz_kar>{_NUM_TOKEN})\s+"
    rf"(?P<maliyet>{_NUM_TOKEN})$"
)
_SATIS_DESC_TAIL_RE = re.compile(
    r"^(?P<before>.+?)\s+(?P<desc>(?:Pos|Perakende|Reçeteli|Receteli|Emanet|Faturalı|Faturali|Veresiye|Nak(?:it)?|İade|Iade|Kurum|Medula)\s+Sat[ıi][şs]|Sat[ıi][şs]|İade|Iade)$",
    re.IGNORECASE,
)
_BARCODE_TAIL_RE = re.compile(r"\s+(?P<bc>\d{8,14})$")
_SALE_DESC_PREFIX_RE = re.compile(
    r"^(?P<desc>(?:Pos|Perakende|Reçeteli|Receteli|Emanet|Faturalı|Faturali|Veresiye|Nak(?:it)?|İade|Iade|Kurum|Medula)\s+Sat[ıi][şs]|Sat[ıi][şs]|İade|Iade)\s+(?P<name>.+)$",
    re.IGNORECASE,
)


def is_supported_file(filename: str) -> bool:
    low = (filename or "").lower()
    return low.endswith((".xlsx", ".xls", ".pdf"))


def _clean_text_line(line: str) -> str:
    return re.sub(r"\s+", " ", (line or "").strip())


def _is_header_like(line: str) -> bool:
    low = line.casefold()
    hits = sum(1 for kw in _HEADER_KEYWORDS if kw in low)
    return hits >= 3


def _tr_fold(text: str) -> str:
    return (
        (text or "")
        .replace("İ", "i")
        .replace("I", "ı")
        .replace("Ş", "ş")
        .replace("Ğ", "ğ")
        .replace("Ü", "ü")
        .replace("Ö", "ö")
        .replace("Ç", "ç")
        .lower()
    )


def _is_satislara_ait_urunler_header(text: str) -> bool:
    low = _tr_fold(text)
    return (
        ("satışlara ait ürünler raporu" in low or "satislara ait urunler raporu" in low)
        or ("s.sıra" in low and "mik." in low and "ecz.kar" in low)
        or ("s.sira" in low and "mik." in low and "maliyet" in low)
    )


def _detect_product_x_bounds(page) -> Optional[Tuple[float, float]]:
    """
    İlk sayfadan 'Ürün Adı' ve 'Açıklama' başlıklarının x-koordinatlarını bularak
    Hasta Adı Soyadı sütununu atlamak için güvenli yatay sınırları döndürür.
    """
    words = page.extract_words(keep_blank_chars=False) or []
    if not words:
        return None
    lines: List[Tuple[float, list]] = []
    for w in sorted(words, key=lambda x: (round(x["top"], 1), x["x0"])):
        if lines and abs(lines[-1][0] - w["top"]) <= 4.0:
            lines[-1][1].append(w)
        else:
            lines.append((w["top"], [w]))

    for _, ws in lines:
        joined = _tr_fold(" ".join(w["text"] for w in ws))
        if "ürün" in joined or "urun" in joined:
            if "açıklama" in joined or "aciklama" in joined or "mik." in joined:
                prod_x0 = None
                desc_x0 = None
                for w in sorted(ws, key=lambda x: x["x0"]):
                    wt = _tr_fold(w["text"])
                    if prod_x0 is None and (wt.startswith("ürün") or wt.startswith("urun")):
                        prod_x0 = w["x0"]
                    elif prod_x0 is not None and desc_x0 is None and (
                        wt.startswith("açıklama") or wt.startswith("aciklama")
                    ):
                        desc_x0 = w["x0"]
                if prod_x0 is not None and desc_x0 is not None and desc_x0 > prod_x0:
                    return (prod_x0 - 4.0, desc_x0 - 2.0)
    return None


def _try_parse_satislara_ait_urunler_pdf(pdf) -> Optional[pd.DataFrame]:
    """
    Bilge Eczanem 'SATIŞLARA AİT ÜRÜNLER RAPORU' (YILLIK RAPOR.pdf vb.) çizgisiz PDF
    formatını yüksek hız ve düşük bellek ile okur. Hasta adı/soyadı sütununu dışlar.
    """
    if not pdf.pages:
        return None

    prod_bounds = _detect_product_x_bounds(pdf.pages[0])
    rows: List[List[str]] = []

    if prod_bounds is not None:
        prod_lo, prod_hi = prod_bounds
        for page in pdf.pages:
            words = page.extract_words(keep_blank_chars=False) or []
            p_lines: List[Tuple[float, list]] = []
            for w in sorted(words, key=lambda x: (round(x["top"], 1), x["x0"])):
                if p_lines and abs(p_lines[-1][0] - w["top"]) <= 4.0:
                    p_lines[-1][1].append(w)
                else:
                    p_lines.append((w["top"], [w]))

            for _, ws in p_lines:
                line = _clean_text_line(" ".join(w["text"] for w in ws))
                if not line or _TIME_ONLY_RE.match(line):
                    continue
                if _TOTAL_PREFIX_RE.match(line) or _PAGE_MARKER_RE.match(line):
                    continue
                if _is_header_like(line) or "satışlara ait ürünler raporu" in _tr_fold(line):
                    continue
                m = _SATIS_URUN_ROW_RE.match(line)
                if not m:
                    # Alt satıra taşan Ürün Adı devamı varsa önceki satıra ekle
                    if rows and not re.match(r"^\d+\s+\d{2}[./-]", line):
                        cont = " ".join(
                            w["text"] for w in sorted(ws, key=lambda x: x["x0"])
                            if prod_lo <= w["x0"] < prod_hi
                        ).strip()
                        if cont and not _TOTAL_PREFIX_RE.match(cont) and not _PAGE_MARKER_RE.match(cont):
                            rows[-1][3] = (rows[-1][3] + " " + cont).strip()
                    continue

                middle = m.group("middle").strip()
                dm = _SATIS_DESC_TAIL_RE.match(middle)
                desc = dm.group("desc").strip() if dm else ""

                # x-koordinatına göre yalnızca Ürün Adı sütununu al (Hasta Adı Soyadı hariç)
                prod_name = " ".join(
                    w["text"] for w in sorted(ws, key=lambda x: x["x0"])
                    if prod_lo <= w["x0"] < prod_hi
                ).strip()
                if not prod_name and dm:
                    prod_name = dm.group("before").strip()

                rows.append([
                    m.group("sira"),
                    m.group("tarih"),
                    desc,
                    prod_name,
                    m.group("stok"),
                    m.group("miktar"),
                    m.group("net_tutar"),
                    m.group("ecz_kar"),
                    m.group("maliyet"),
                ])
    else:
        for page in pdf.pages:
            txt = page.extract_text() or ""
            for raw_line in txt.splitlines():
                line = _clean_text_line(raw_line)
                if not line or _TIME_ONLY_RE.match(line):
                    continue
                if _TOTAL_PREFIX_RE.match(line) or _PAGE_MARKER_RE.match(line):
                    continue
                if _is_header_like(line) or "satışlara ait ürünler raporu" in _tr_fold(line):
                    continue
                m = _SATIS_URUN_ROW_RE.match(line)
                if not m:
                    continue
                middle = m.group("middle").strip()
                dm = _SATIS_DESC_TAIL_RE.match(middle)
                if dm:
                    desc = dm.group("desc").strip()
                    prod_name = dm.group("before").strip()
                else:
                    desc = ""
                    prod_name = middle

                # Placeholder '????????' temizle
                prod_name = re.sub(r"\?+\s*\?*", "", prod_name).strip()

                rows.append([
                    m.group("sira"),
                    m.group("tarih"),
                    desc,
                    prod_name,
                    m.group("stok"),
                    m.group("miktar"),
                    m.group("net_tutar"),
                    m.group("ecz_kar"),
                    m.group("maliyet"),
                ])

    if rows:
        header = [
            "Sıra No", "Tarih", "Açıklama", "Ürün Adı",
            "Stok", "Miktar", "Net Tutar", "Ecz.Kar", "Maliyet",
        ]
        return pd.DataFrame([header] + rows)
    return None


def _try_parse_eczanem_sales_pdf(pdf) -> Optional[pd.DataFrame]:
    """
    Bilge Eczanem 'ÜRÜN SATIŞ LİSTESİ' çizgisiz PDF formatını yüksek doğrulukla okur.
    Tekrarlanan sayfa başlıklarını, saat satırlarını ve 'TOPLAM' özet satırını otomatik atlar.
    """
    rows: List[List[str]] = []
    matched_count = 0
    for page in pdf.pages:
        txt = page.extract_text() or ""
        for raw_line in txt.splitlines():
            line = _clean_text_line(raw_line)
            if not line:
                continue
            if _TIME_ONLY_RE.match(line):
                continue
            if _TOTAL_PREFIX_RE.match(line) or _PAGE_MARKER_RE.match(line):
                continue
            if _is_header_like(line):
                continue
            m = _ECZANEM_SALE_ROW_RE.match(line)
            if not m:
                continue
            matched_count += 1
            rest = m.group("rest").strip()
            dm = _SALE_DESC_PREFIX_RE.match(rest)
            if dm:
                desc = dm.group("desc").strip()
                name_part = dm.group("name").strip()
            else:
                desc = ""
                name_part = rest

            barcode = ""
            bm = _BARCODE_TAIL_RE.search(name_part)
            if bm:
                barcode = bm.group("bc")
                name_part = name_part[: bm.start()].strip()

            rows.append([
                m.group("sira"),
                m.group("tarih"),
                desc,
                name_part,
                barcode,
                m.group("kamu_pct"),
                m.group("miktar"),
                m.group("fiyat"),
                m.group("kamu_fiyat"),
                m.group("kamu_tutar"),
            ])

    if matched_count >= 1:
        header = [
            "Sıra No", "Tarih", "Açıklama", "Ürün Adı", "Barkod",
            "Kamu(%)", "Miktar", "Fiyat", "Kamu Fiyat", "Kamu Tutar",
        ]
        return pd.DataFrame([header] + rows)
    return None


def _cluster_words_by_header_columns(pdf) -> Optional[pd.DataFrame]:
    """
    Çizgisiz genel PDF tablolarında ilk sayfadaki başlık kelimelerinin x-koordinatlarını
    kullanarak sütun sınırlarını çıkarır ve tüm sayfalardaki satırları sütunlara yerleştirir.
    """
    if not pdf.pages:
        return None
    first_page = pdf.pages[0]
    words0 = first_page.extract_words(keep_blank_chars=False) or []
    if not words0:
        return None

    # Satırlara grupla
    lines0: List[Tuple[float, list]] = []
    for w in sorted(words0, key=lambda x: (round(x["top"], 1), x["x0"])):
        if lines0 and abs(lines0[-1][0] - w["top"]) <= 4.0:
            lines0[-1][1].append(w)
        else:
            lines0.append((w["top"], [w]))

    header_idx = None
    for idx, (_, ws) in enumerate(lines0):
        joined = " ".join(w["text"] for w in ws)
        if _is_header_like(joined):
            header_idx = idx
            break
    if header_idx is None:
        return None

    h_words = sorted(lines0[header_idx][1], key=lambda x: x["x0"])
    # Çok yakın başlık kelimelerini tek sütun adı olarak birleştir (ör. "Ürün Adı", "Sıra No")
    col_groups: List[dict] = []
    for w in h_words:
        if col_groups and (w["x0"] - col_groups[-1]["x1"]) <= 12.0:
            col_groups[-1]["text"] += " " + w["text"]
            col_groups[-1]["x1"] = w["x1"]
        else:
            col_groups.append({"text": w["text"], "x0": w["x0"], "x1": w["x1"]})

    if len(col_groups) < 2:
        return None

    # Sütun sınırları (komşu sütunların orta noktası)
    boundaries: List[Tuple[float, float]] = []
    for i, cg in enumerate(col_groups):
        left = 0.0 if i == 0 else (col_groups[i - 1]["x1"] + cg["x0"]) / 2.0
        right = float("inf") if i == len(col_groups) - 1 else (cg["x1"] + col_groups[i + 1]["x0"]) / 2.0
        boundaries.append((left, right))

    header_row = [cg["text"] for cg in col_groups]
    data_rows: List[List[str]] = []

    for page in pdf.pages:
        words = page.extract_words(keep_blank_chars=False) or []
        p_lines: List[Tuple[float, list]] = []
        for w in sorted(words, key=lambda x: (round(x["top"], 1), x["x0"])):
            if p_lines and abs(p_lines[-1][0] - w["top"]) <= 4.0:
                p_lines[-1][1].append(w)
            else:
                p_lines.append((w["top"], [w]))

        for _, ws in p_lines:
            joined = _clean_text_line(" ".join(w["text"] for w in ws))
            if not joined or _TIME_ONLY_RE.match(joined):
                continue
            if _TOTAL_PREFIX_RE.match(joined) or _PAGE_MARKER_RE.match(joined):
                continue
            if _is_header_like(joined):
                continue
            row = [""] * len(col_groups)
            for w in sorted(ws, key=lambda x: x["x0"]):
                cx = (w["x0"] + w["x1"]) / 2.0
                for ci, (lo, hi) in enumerate(boundaries):
                    if lo <= cx < hi:
                        row[ci] = (row[ci] + " " + w["text"]).strip()
                        break
            if sum(1 for cell in row if cell) >= 2:
                data_rows.append(row)

    if not data_rows:
        return None
    return pd.DataFrame([header_row] + data_rows)


def _read_pdf_to_dataframe(file_bytes: bytes) -> pd.DataFrame:
    try:
        import pdfplumber
    except ImportError as exc:
        raise ExcelProcessingError(
            "PDF okuma kütüphanesi (pdfplumber) kurulu değil. Lütfen requirements.txt bağımlılıklarını güncelleyin.",
            status_code=500,
        ) from exc

    try:
        with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
            if not pdf.pages:
                raise ExcelProcessingError("Yüklenen PDF dosyasında sayfa bulunamadı.")

            # 0) İlk sayfadan hızlı format tespiti (büyük PDF'lerde ağır extract_tables() döngüsünü önler)
            first_text = pdf.pages[0].extract_text() or ""
            if _is_satislara_ait_urunler_header(first_text):
                satis_df = _try_parse_satislara_ait_urunler_pdf(pdf)
                if satis_df is not None and len(satis_df) >= 2:
                    return satis_df

            if "ürün satış listesi" in _tr_fold(first_text) or "urun satis listesi" in _tr_fold(first_text):
                eczanem_df = _try_parse_eczanem_sales_pdf(pdf)
                if eczanem_df is not None and len(eczanem_df) >= 2:
                    return eczanem_df

            # 1) Çizgili gerçek tablo varsa doğrudan kullan (ilk sayfa tablo kontrolü)
            first_tables = pdf.pages[0].extract_tables() or []
            if first_tables:
                table_rows: List[List[str]] = []
                for page in pdf.pages:
                    tables = page.extract_tables() or []
                    for tbl in tables:
                        for r in tbl:
                            if not r:
                                continue
                            cleaned = [str(c or "").replace("\n", " ").strip() for c in r]
                            first_non_empty = next((c for c in cleaned if c), "")
                            if not first_non_empty:
                                continue
                            if _TOTAL_PREFIX_RE.match(first_non_empty):
                                continue
                            table_rows.append(cleaned)
                if len(table_rows) >= 2:
                    max_cols = max(len(r) for r in table_rows)
                    norm_rows = [r + [""] * (max_cols - len(r)) for r in table_rows]
                    return pd.DataFrame(norm_rows)

            # 2) Bilge Eczanem 'SATIŞLARA AİT ÜRÜNLER RAPORU' ve 'ÜRÜN SATIŞ LİSTESİ' çizgisiz formatları
            satis_df = _try_parse_satislara_ait_urunler_pdf(pdf)
            if satis_df is not None and len(satis_df) >= 2:
                return satis_df

            eczanem_df = _try_parse_eczanem_sales_pdf(pdf)
            if eczanem_df is not None and len(eczanem_df) >= 2:
                return eczanem_df

            # 3) Genel çizgisiz sütunlu PDF tablosu
            generic_df = _cluster_words_by_header_columns(pdf)
            if generic_df is not None and len(generic_df) >= 2:
                return generic_df
    except ExcelProcessingError:
        raise
    except Exception as exc:
        raise ExcelProcessingError(f"PDF dosyası okunamadı: {exc}") from exc

    raise ExcelProcessingError(
        "PDF içinde okunabilir tablo veya metin bulunamadı. Dosyanın taranmış fotoğraf değil, programdan dışa aktarılmış metin tabanlı PDF olduğundan emin olun."
    )


def read_table_file(file_bytes: bytes, filename: str) -> pd.DataFrame:
    """
    Excel (.xlsx, .xls) veya metin tabanlı PDF (.pdf) dosyasını
    mevcut tüm modüllerle uyumlu header=None DataFrame'e çevirir.
    """
    if not file_bytes:
        raise ExcelProcessingError("Yüklenen dosya boş görünüyor.")

    lower_name = (filename or "").lower()
    if lower_name.endswith(".xlsx"):
        try:
            return pd.read_excel(io.BytesIO(file_bytes), sheet_name=0, header=None, engine="openpyxl")
        except Exception as exc:
            raise ExcelProcessingError(f"Excel (.xlsx) dosyası okunamadı: {exc}") from exc
    if lower_name.endswith(".xls"):
        try:
            return pd.read_excel(io.BytesIO(file_bytes), sheet_name=0, header=None, engine="xlrd")
        except Exception as exc:
            raise ExcelProcessingError(f"Excel (.xls) dosyası okunamadı: {exc}") from exc
    if lower_name.endswith(".pdf"):
        return _read_pdf_to_dataframe(file_bytes)

    raise ExcelProcessingError(
        "Desteklenmeyen dosya formatı. Lütfen .xlsx, .xls veya .pdf dosyası yükleyin."
    )
