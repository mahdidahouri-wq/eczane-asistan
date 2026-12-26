import io
import re
from typing import Dict, List, Optional, Tuple

import pandas as pd

from app.core.exceptions import ExcelProcessingError

_TIME_ONLY_RE = re.compile(r"^\d{1,2}:\d{2}(:\d{2})?$")
_TOTAL_PREFIX_RE = re.compile(r"^(genel\s+)?toplam\b", re.IGNORECASE)
_PAGE_MARKER_RE = re.compile(r"^sayfa\s*:?\s*\d+", re.IGNORECASE)
_HEADER_KEYWORDS = (
    "sıra", "sira", "tarih", "açıklama", "aciklama", "ürün", "urun",
    "ilaç", "ilac", "barkod", "miktar", "mik.", "adet", "stok", "fiyat", "tutar",
    "maliyet", "ecz.kar",
)
# Bilge Eczanem "ÜRÜN SATIŞ LİSTESİ" gibi çizgisiz PDF satırları için hızlı regex:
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
_SATIS_DESC_ONLY_RE = re.compile(
    r"^(?:Pos|Perakende|Reçeteli|Receteli|Emanet|Faturalı|Faturali|Veresiye|Nak(?:it)?|İade|Iade|Kurum|Medula)\s+Sat[ıi][şs]|^(?:Sat[ıi][şs]|İade|Iade)$",
    re.IGNORECASE,
)
_SATIS_DESC_FIRST_WORD_RE = re.compile(
    r"\s+(?:Pos|Perakende|Reçeteli|Receteli|Emanet|Faturalı|Faturali|Veresiye|Nakit|İade|Iade|Kurum|Medula)$",
    re.IGNORECASE,
)
_BARCODE_TAIL_RE = re.compile(r"\s+(?P<bc>\d{8,14})$")
_SALE_DESC_PREFIX_RE = re.compile(
    r"^(?P<desc>(?:Pos|Perakende|Reçeteli|Receteli|Emanet|Faturalı|Faturali|Veresiye|Nak(?:it)?|İade|Iade|Kurum|Medula)\s+Sat[ıi][şs]|Sat[ıi][şs]|İade|Iade)\s+(?P<name>.+)$",
    re.IGNORECASE,
)

# Hızlı PDF içerik akışı (ToUnicode + /W genişlik takipli TJ) regex'leri
_BFCHAR_RE = re.compile(rb"beginbfchar\s*(.*?)\s*endbfchar", re.S)
_BFRANGE_RE = re.compile(rb"beginbfrange\s*(.*?)\s*endbfrange", re.S)
_PAIR_RE = re.compile(rb"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>")
_RANGE_RE = re.compile(rb"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>")
_BT_TJ_RE = re.compile(
    rb"/(\S+)\s+([\d.]+)\s+Tf\s+[-\d.]+\s+[-\d.]+\s+[-\d.]+\s+[-\d.]+\s+([-\d.]+)\s+([-\d.]+)\s+Tm\s*\[(.*?)\]\s*TJ",
    re.S,
)
_TJ_TOK_RE = re.compile(rb"<([0-9A-Fa-f]{4})>|(-?\d+(?:\.\d+)?)")
_DATE_START_RE = re.compile(r"^(\d{2}[./-]\d{2}[./-]\d{4})(?:\s+\d{2}:\d{2}(?::\d{2})?)?$")
_SIRA_RE = re.compile(r"^\d+$")
_NUM_ONLY_RE = re.compile(r"^-?\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?$|^-?\d+(?:[.,]\d+)?$")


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


def _is_urun_stok_listesi_header(text: str) -> bool:
    low = _tr_fold(text)
    return (
        ("ürün stok listesi" in low or "urun stok listesi" in low)
        or (("sıra" in low or "sira" in low) and ("ürün adı" in low or "urun adi" in low) and ("stok miktar" in low))
    )


def _is_satislara_ait_urunler_header(text: str) -> bool:
    low = _tr_fold(text)
    return (
        ("satışlara ait ürünler raporu" in low or "satislara ait urunler raporu" in low)
        or ("s.sıra" in low and "mik." in low and "ecz.kar" in low)
        or ("s.sira" in low and "mik." in low and "maliyet" in low)
    )


def _parse_tounicode_cmap(data: bytes) -> Dict[int, str]:
    mp: Dict[int, str] = {}
    for blk in _BFCHAR_RE.findall(data):
        for k, v in _PAIR_RE.findall(blk):
            try:
                mp[int(k, 16)] = bytes.fromhex(v.decode("ascii")).decode("utf-16-be", errors="replace")
            except Exception:
                continue
    for blk in _BFRANGE_RE.findall(data):
        for s, e, d in _RANGE_RE.findall(blk):
            start, end, dst = int(s, 16), int(e, 16), int(d, 16)
            for code in range(start, end + 1):
                mp[code] = chr(dst + (code - start))
    return mp


def _parse_cid_widths(font_obj) -> Tuple[float, Dict[int, float]]:
    dw = 600.0
    widths: Dict[int, float] = {}
    try:
        df = font_obj.get("/DescendantFonts")
        if df:
            cid = df.get_object()[0].get_object()
            if "/DW" in cid:
                dw = float(cid["/DW"])
            w_arr = cid.get("/W")
            if w_arr:
                w_arr = w_arr.get_object()
                i = 0
                while i < len(w_arr):
                    c = int(w_arr[i])
                    nxt = w_arr[i + 1]
                    if isinstance(nxt, list):
                        for j, val in enumerate(nxt):
                            widths[c + j] = float(val)
                        i += 2
                    else:
                        end = int(nxt)
                        val = float(w_arr[i + 2])
                        for code in range(c, end + 1):
                            widths[code] = val
                        i += 3
    except Exception:
        pass
    return dw, widths


def _strip_glued_desc_from_name(name: str) -> str:
    """Açıklama sütunundan Ürün Adı içine sızan satış türü kelimelerini temizler."""
    cleaned = _clean_text_line(name)
    if not cleaned:
        return ""
    m_full = _SATIS_DESC_TAIL_RE.match(cleaned)
    if m_full:
        return m_full.group("before").strip()
    cleaned = _SATIS_DESC_FIRST_WORD_RE.sub("", cleaned).strip()
    return cleaned


def _try_parse_satislara_ait_urunler_fast_pdf(file_bytes: bytes) -> Optional[pd.DataFrame]:
    """
    Bilge Eczanem 'SATIŞLARA AİT ÜRÜNLER RAPORU' (YILLIK RAPOR.pdf vb.) için
    pypdf içerik akışı (ToUnicode + /W genişlik takipli TJ) ile yüksek hızlı ve
    koordinat-kesin ayrıştırıcı.

    - 2.774 sayfalık (~80.000 satır) raporu saniyeler içinde okur.
    - 'Hasta Adı Soyadı' sütununu x-koordinatına göre tamamen dışlar.
    - Alt satıra taşan çok satırlı 'Ürün Adı' devamlarını birleştirir.
    - 'Net Tutar', 'Ecz.Kar' ve 'Maliyet' sütunlarını küçük y-kaymalarına rağmen doğru x sırasına yerleştirir.
    """
    try:
        import pypdf
    except ImportError:
        return None

    try:
        reader = pypdf.PdfReader(io.BytesIO(file_bytes))
        if not reader.pages:
            return None

        p0 = reader.pages[0]
        p0_text = p0.extract_text() or ""
        if not _is_satislara_ait_urunler_header(p0_text):
            return None

        res = p0.get("/Resources")
        if not res:
            return None
        fonts_obj = res.get_object().get("/Font")
        if not fonts_obj:
            return None

        fonts_info: Dict[str, Tuple[Dict[int, str], float, Dict[int, float]]] = {}
        for fn, fr in fonts_obj.get_object().items():
            fo = fr.get_object()
            tu = fo.get("/ToUnicode")
            if tu:
                cmap = _parse_tounicode_cmap(tu.get_object().get_data())
                dw, widths = _parse_cid_widths(fo)
                fonts_info[fn] = (cmap, dw, widths)

        if not fonts_info:
            return None

        def extract_segments(page) -> List[Tuple[float, float, str]]:
            contents = page.get_contents()
            if contents is None:
                return []
            raw = contents.get_data()
            segs: List[Tuple[float, float, str]] = []
            for m in _BT_TJ_RE.finditer(raw):
                fn = "/" + m.group(1).decode("ascii", errors="ignore")
                info = fonts_info.get(fn)
                if not info:
                    continue
                cmap, dw, widths = info
                fsize = float(m.group(2))
                x = float(m.group(3))
                y = float(m.group(4))
                scale = fsize / 1000.0
                cur: List[str] = []
                seg_x = x
                for tok in _TJ_TOK_RE.finditer(m.group(5)):
                    h = tok.group(1)
                    if h:
                        cid = int(h, 16)
                        if not cur:
                            seg_x = x
                        cur.append(cmap.get(cid, ""))
                        x += widths.get(cid, dw) * scale
                    else:
                        adj = float(tok.group(2))
                        if adj < -400:
                            if cur:
                                s = "".join(cur).strip()
                                if s:
                                    segs.append((y, seg_x, s))
                                cur = []
                        x -= adj * scale
                if cur:
                    s = "".join(cur).strip()
                    if s:
                        segs.append((y, seg_x, s))
            return segs

        p0_segs = extract_segments(p0)
        if not p0_segs:
            return None

        # İlk sayfadaki başlık satırından sütun x-koordinatlarını bul
        header_y: Optional[float] = None
        col_x: Dict[str, float] = {}
        for y, x, t in p0_segs:
            tf = _tr_fold(t)
            if "s.sıra" in tf or "s.sira" in tf:
                header_y = y
                break
        if header_y is None:
            return None

        for y, x, t in p0_segs:
            if abs(y - header_y) > 4.0:
                continue
            tf = _tr_fold(t)
            if tf.startswith("s.s"):
                col_x["sira"] = x
            elif tf.startswith("tarih"):
                col_x["tarih"] = x
            elif tf.startswith("hasta"):
                col_x["hasta"] = x
            elif tf.startswith("ürün") or tf.startswith("urun"):
                col_x["urun"] = x
            elif tf.startswith("açıklama") or tf.startswith("aciklama"):
                col_x["aciklama"] = x
            elif tf.startswith("stok"):
                col_x["stok"] = x
            elif tf.startswith("mik"):
                col_x["mik"] = x
            elif "net" in tf and "tutar" in tf:
                col_x["net"] = x
            elif "ecz" in tf and "kar" in tf:
                col_x["kar"] = x
            elif tf.startswith("maliyet"):
                col_x["maliyet"] = x

        required_cols = ("sira", "tarih", "urun", "aciklama", "stok", "mik", "net", "kar", "maliyet")
        if not all(k in col_x for k in required_cols):
            return None

        # Sütun aralıkları (başlık konumlarından biraz sola esneme payı — veri sola yaslı olabilir)
        tarih_lo = col_x["tarih"] - 4.0
        hasta_lo = col_x.get("hasta", (col_x["tarih"] + col_x["urun"]) / 2.0) - 4.0
        urun_lo = col_x["urun"] - 4.0
        # Açıklama verisi (ör. "Pos Satış") başlığa göre ~19pt solda başlayabilir
        desc_lo = col_x["aciklama"] - 28.0
        stok_lo = col_x["stok"] - 6.0
        mik_lo = col_x["mik"] - 4.0
        net_lo = col_x["net"] - 4.0
        kar_lo = col_x["kar"] - 4.0
        mal_lo = col_x["maliyet"] - 4.0

        rows: List[List[str]] = []

        for page in reader.pages:
            segs = extract_segments(page)
            if not segs:
                continue

            # y-koordinatına göre satır grupla (±3.0pt tolerans — Net Tutar ~0.7pt kaymasını aynı satıra alır)
            segs.sort(key=lambda item: (item[0], item[1]))
            lines: List[Tuple[float, List[Tuple[float, str]]]] = []
            for y, x, t in segs:
                if lines and abs(lines[-1][0] - y) <= 3.0:
                    lines[-1][1].append((x, t))
                else:
                    lines.append((y, [(x, t)]))

            for _, items in lines:
                items.sort(key=lambda item: item[0])
                first_x, first_t = items[0]

                # Sayfa başlığı, altbilgi ve toplam satırlarını atla
                if first_t.startswith("Sayfa:") or _PAGE_MARKER_RE.match(first_t):
                    continue
                if "SATIŞLARA AİT ÜRÜNLER RAPORU" in first_t or "SATISLARA AIT URUNLER RAPORU" in first_t:
                    continue
                if first_t.startswith("Listelenen") or first_t.startswith("T O P L A M") or _TOTAL_PREFIX_RE.match(first_t):
                    continue
                if first_t in ("S.Sıra", "S.Sira"):
                    continue

                # Yeni veri satırı mı? (S.Sıra rakam + Tarih sütununda DD/MM/YYYY)
                sira_val = ""
                tarih_val = ""
                prod_parts: List[str] = []
                desc_parts: List[str] = []
                stok_val = ""
                mik_val = ""
                net_val = ""
                kar_val = ""
                mal_val = ""
                right_nums: List[str] = []

                for x, t in items:
                    if x < tarih_lo:
                        sira_val = (sira_val + " " + t).strip()
                    elif x < hasta_lo:
                        tarih_val = (tarih_val + " " + t).strip()
                    elif x < urun_lo:
                        # Hasta Adı Soyadı sütunu — gizlilik ve temiz eşleşme için atlanır
                        continue
                    elif x < desc_lo:
                        # Eğer Ürün Adı ve Açıklama tek segmentte birleşmişse ayır
                        dm = _SATIS_DESC_TAIL_RE.match(t)
                        if dm:
                            prod_parts.append(dm.group("before").strip())
                            desc_parts.append(dm.group("desc").strip())
                        else:
                            prod_parts.append(t)
                    elif x < stok_lo:
                        if _SATIS_DESC_ONLY_RE.match(t):
                            desc_parts.append(t)
                        else:
                            dm = _SATIS_DESC_TAIL_RE.match(t)
                            if dm:
                                prod_parts.append(dm.group("before").strip())
                                desc_parts.append(dm.group("desc").strip())
                            else:
                                # Uzun ürün adı ve satış türü bitişik gelmişse (ör. "...IND.Pos Satış") ayır
                                m_glued = re.match(
                                    r"^(?P<before>.+?)(?P<desc>(?:Pos|Perakende|Reçeteli|Receteli|Emanet|Faturalı|Faturali)\s+Sat[ıi][şs])$",
                                    t,
                                    re.IGNORECASE,
                                )
                                if m_glued:
                                    prod_parts.append(m_glued.group("before").strip())
                                    desc_parts.append(m_glued.group("desc").strip())
                                else:
                                    # Çok uzun ürün adı Açıklama sınırına hafif taşmış olabilir
                                    prod_parts.append(t)
                    else:
                        # Sağdaki 5 sayısal sütunu (Stok, Mik., Net Tutar, Ecz.Kar, Maliyet)
                        # geniş sayılarda (ör. 564,465.82) x-taşmasına karşı sıra bazlı topla
                        if _NUM_ONLY_RE.match(t):
                            right_nums.append(t)
                        elif x < mik_lo:
                            stok_val = t
                        elif x < net_lo:
                            mik_val = t
                        elif x < kar_lo:
                            net_val = t
                        elif x < mal_lo:
                            kar_val = t
                        else:
                            mal_val = t

                if len(right_nums) == 5:
                    stok_val, mik_val, net_val, kar_val, mal_val = right_nums
                elif right_nums:
                    # Eksik sütun varsa sondan geriye doğru hizala
                    padded = [""] * max(0, 5 - len(right_nums)) + right_nums[-5:]
                    stok_val, mik_val, net_val, kar_val, mal_val = padded

                date_m = _DATE_START_RE.match(tarih_val)
                if _SIRA_RE.match(sira_val) and date_m and _NUM_ONLY_RE.match(mik_val):
                    clean_date = date_m.group(1)
                    prod_name = _clean_text_line(" ".join(prod_parts))
                    prod_name = re.sub(
                        r"(?<=\.)(?:Pos|Perakende|Reçeteli|Receteli|Emanet|Faturalı|Faturali)$",
                        "",
                        prod_name,
                        flags=re.IGNORECASE,
                    ).strip()
                    desc = _clean_text_line(" ".join(desc_parts))
                    rows.append([
                        sira_val,
                        clean_date,
                        desc,
                        prod_name,
                        stok_val,
                        mik_val,
                        net_val,
                        kar_val,
                        mal_val,
                    ])
                elif rows and prod_parts and not sira_val and not tarih_val and not mik_val:
                    # Alt satıra taşan Ürün Adı devam satırını bir önceki kayda ekle
                    cont = _clean_text_line(" ".join(prod_parts))
                    if cont and not _TOTAL_PREFIX_RE.match(cont) and not _PAGE_MARKER_RE.match(cont):
                        rows[-1][3] = _clean_text_line(rows[-1][3] + " " + cont)

        if rows:
            header = [
                "Sıra No", "Tarih", "Açıklama", "Ürün Adı",
                "Stok", "Miktar", "Net Tutar", "Ecz.Kar", "Maliyet",
            ]
            return pd.DataFrame([header] + rows)
    except Exception:
        return None
    return None


def _try_parse_urun_stok_listesi_fast_pdf(file_bytes: bytes) -> Optional[pd.DataFrame]:
    """
    Bilge Eczanem 'ÜRÜN STOK LİSTESİ' (GÜNCEL STOK.pdf vb.) için
    pypdf içerik akışı (ToUnicode + /W genişlik takipli TJ) ile yüksek hızlı ve
    koordinat-kesin ayrıştırıcı.

    - 759 sayfalık (37.160 satır) stok raporunu ~1-2 saniyede eksiksiz okur.
    - Sıra, Ürün Adı ve Stok Miktarı sütunlarını x-koordinatına göre hatasız ayırır.
    - Negatif (-1, -29 vb.), sıfır ve pozitif/ondalıklı stokları eksiksiz korur.
    - Alt satıra taşan çok satırlı 'Ürün Adı' devamlarını bir önceki ürüne ekler.
    - Tekrarlanan sayfa başlıklarını ('ÜRÜN STOK LİSTESİ', 'Eczane :', 'Sayfa:N') atlar.
    """
    try:
        import pypdf
    except ImportError:
        return None

    try:
        reader = pypdf.PdfReader(io.BytesIO(file_bytes))
        if not reader.pages:
            return None

        p0 = reader.pages[0]
        p0_text = p0.extract_text() or ""
        if not _is_urun_stok_listesi_header(p0_text):
            return None

        res = p0.get("/Resources")
        if not res:
            return None
        fonts_obj = res.get_object().get("/Font")
        if not fonts_obj:
            return None

        fonts_info: Dict[str, Tuple[Dict[int, str], float, Dict[int, float]]] = {}
        for fn, fr in fonts_obj.get_object().items():
            fo = fr.get_object()
            tu = fo.get("/ToUnicode")
            if tu:
                cmap = _parse_tounicode_cmap(tu.get_object().get_data())
                dw, widths = _parse_cid_widths(fo)
                fonts_info[fn] = (cmap, dw, widths)

        if not fonts_info:
            return None

        def extract_segments(page) -> List[Tuple[float, float, str]]:
            contents = page.get_contents()
            if contents is None:
                return []
            raw = contents.get_data()
            segs: List[Tuple[float, float, str]] = []
            for m in _BT_TJ_RE.finditer(raw):
                fn = "/" + m.group(1).decode("ascii", errors="ignore")
                info = fonts_info.get(fn)
                if not info:
                    continue
                cmap, dw, widths = info
                fsize = float(m.group(2))
                x = float(m.group(3))
                y = float(m.group(4))
                scale = fsize / 1000.0
                cur: List[str] = []
                seg_x = x
                for tok in _TJ_TOK_RE.finditer(m.group(5)):
                    h = tok.group(1)
                    if h:
                        cid = int(h, 16)
                        if not cur:
                            seg_x = x
                        cur.append(cmap.get(cid, ""))
                        x += widths.get(cid, dw) * scale
                    else:
                        adj = float(tok.group(2))
                        if adj < -400:
                            if cur:
                                s = "".join(cur).strip()
                                if s:
                                    segs.append((y, seg_x, s))
                                cur = []
                        x -= adj * scale
                if cur:
                    s = "".join(cur).strip()
                    if s:
                        segs.append((y, seg_x, s))
            return segs

        p0_segs = extract_segments(p0)
        if not p0_segs:
            return None

        header_y: Optional[float] = None
        for y, _, t in p0_segs:
            tf = _tr_fold(t)
            if tf.startswith("sıra") or tf.startswith("sira"):
                header_y = y
                break
        if header_y is None:
            return None

        col_x: Dict[str, float] = {}
        for y, x, t in p0_segs:
            if abs(y - header_y) > 4.0:
                continue
            tf = _tr_fold(t)
            if tf.startswith("sıra") or tf.startswith("sira"):
                col_x["sira"] = x
            elif tf.startswith("ürün") or tf.startswith("urun"):
                col_x["urun"] = x
            elif tf.startswith("stok"):
                col_x["stok"] = x

        if not all(k in col_x for k in ("sira", "urun", "stok")):
            return None

        # İlk sayfadaki veri satırlarından 'Ürün Adı' sol başlangıç konumunu hassas belirle
        first_data_x_samples: List[float] = []
        for y, x, t in p0_segs:
            if y <= header_y + 5.0:
                continue
            if x > col_x["sira"] + 20.0 and x < col_x["stok"] - 10.0 and not _SIRA_RE.match(t):
                first_data_x_samples.append(x)
        if first_data_x_samples:
            urun_data_x = min(first_data_x_samples)
            sira_hi = max(col_x["sira"] + 18.0, urun_data_x - 6.0)
        else:
            sira_hi = col_x["sira"] + 34.0
        stok_lo = col_x["stok"] - 10.0

        rows: List[List[str]] = []

        for page in reader.pages:
            segs = extract_segments(page)
            if not segs:
                continue

            segs.sort(key=lambda item: (item[0], item[1]))
            lines: List[Tuple[float, List[Tuple[float, str]]]] = []
            for y, x, t in segs:
                if lines and abs(lines[-1][0] - y) <= 3.0:
                    lines[-1][1].append((x, t))
                else:
                    lines.append((y, [(x, t)]))

            for y, items in lines:
                if y < header_y + 5.0:
                    continue
                items.sort(key=lambda item: item[0])
                first_t = items[0][1]
                first_fold = _tr_fold(first_t)

                if first_t.startswith("Sayfa:") or _PAGE_MARKER_RE.match(first_t):
                    continue
                if "ürün stok listesi" in first_fold or "urun stok listesi" in first_fold:
                    continue
                if first_t.startswith("Listelenen") or _TOTAL_PREFIX_RE.match(first_t):
                    continue
                if first_fold in ("sıra", "sira"):
                    continue

                sira_val = ""
                prod_parts: List[str] = []
                stok_val = ""
                for x, t in items:
                    if x < sira_hi:
                        sira_val = (sira_val + " " + t).strip()
                    elif x >= stok_lo:
                        stok_val = (stok_val + " " + t).strip()
                    else:
                        prod_parts.append(t)

                if _SIRA_RE.match(sira_val) and _NUM_ONLY_RE.match(stok_val):
                    prod_name = _clean_text_line(" ".join(prod_parts))
                    rows.append([sira_val, prod_name, stok_val])
                elif rows and prod_parts and not sira_val and not stok_val:
                    cont = _clean_text_line(" ".join(prod_parts))
                    if cont and not _TOTAL_PREFIX_RE.match(cont) and not _PAGE_MARKER_RE.match(cont):
                        rows[-1][1] = _clean_text_line(rows[-1][1] + " " + cont)

        if rows:
            header = ["Sıra", "Ürün Adı", "Stok Miktarı"]
            return pd.DataFrame([header] + rows)
    except Exception:
        return None
    return None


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
        ws_sorted = sorted(ws, key=lambda x: x["x0"])
        joined = _tr_fold(" ".join(w["text"] for w in ws_sorted))
        if "ürün" in joined or "urun" in joined:
            if "açıklama" in joined or "aciklama" in joined or "mik." in joined:
                prod_x0 = None
                desc_x0 = None
                for w in ws_sorted:
                    wt = _tr_fold(w["text"])
                    if prod_x0 is None and (wt.startswith("ürün") or wt.startswith("urun")):
                        prod_x0 = w["x0"]
                    elif prod_x0 is not None and desc_x0 is None and (
                        wt.startswith("açıklama") or wt.startswith("aciklama")
                    ):
                        desc_x0 = w["x0"]
                if prod_x0 is not None and desc_x0 is not None and desc_x0 > prod_x0:
                    # Açıklama verisi başlığa göre ~15-18pt daha solda başlayabilir
                    return (prod_x0 - 4.0, desc_x0 - 18.0)
    return None


def _try_parse_satislara_ait_urunler_pdf(pdf) -> Optional[pd.DataFrame]:
    """
    Bilge Eczanem 'SATIŞLARA AİT ÜRÜNLER RAPORU' için pdfplumber yedek okuyucu.
    Her satırdaki kelimeleri x0'a göre yeniden sıralayarak tutar kaymalarını önler.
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
                ws_sorted = sorted(ws, key=lambda x: x["x0"])
                line = _clean_text_line(" ".join(w["text"] for w in ws_sorted))
                if not line or _TIME_ONLY_RE.match(line):
                    continue
                if _TOTAL_PREFIX_RE.match(line) or _PAGE_MARKER_RE.match(line):
                    continue
                if _is_header_like(line) or "satışlara ait ürünler raporu" in _tr_fold(line):
                    continue
                m = _SATIS_URUN_ROW_RE.match(line)
                if not m:
                    if rows and not re.match(r"^\d+\s+\d{2}[./-]", line):
                        cont = " ".join(
                            w["text"] for w in ws_sorted
                            if prod_lo <= w["x0"] < prod_hi
                        ).strip()
                        if cont and not _TOTAL_PREFIX_RE.match(cont) and not _PAGE_MARKER_RE.match(cont):
                            rows[-1][3] = _clean_text_line(rows[-1][3] + " " + cont)
                    continue

                middle = m.group("middle").strip()
                dm = _SATIS_DESC_TAIL_RE.match(middle)
                desc = dm.group("desc").strip() if dm else ""

                prod_name = " ".join(
                    w["text"] for w in ws_sorted
                    if prod_lo <= w["x0"] < prod_hi
                ).strip()
                prod_name = _strip_glued_desc_from_name(prod_name)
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

    lines0: List[Tuple[float, list]] = []
    for w in sorted(words0, key=lambda x: (round(x["top"], 1), x["x0"])):
        if lines0 and abs(lines0[-1][0] - w["top"]) <= 4.0:
            lines0[-1][1].append(w)
        else:
            lines0.append((w["top"], [w]))

    header_idx = None
    for idx, (_, ws) in enumerate(lines0):
        joined = " ".join(w["text"] for w in sorted(ws, key=lambda x: x["x0"]))
        if _is_header_like(joined):
            header_idx = idx
            break
    if header_idx is None:
        return None

    h_words = sorted(lines0[header_idx][1], key=lambda x: x["x0"])
    col_groups: List[dict] = []
    for w in h_words:
        if col_groups and (w["x0"] - col_groups[-1]["x1"]) <= 12.0:
            col_groups[-1]["text"] += " " + w["text"]
            col_groups[-1]["x1"] = w["x1"]
        else:
            col_groups.append({"text": w["text"], "x0": w["x0"], "x1": w["x1"]})

    if len(col_groups) < 2:
        return None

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
            ws_sorted = sorted(ws, key=lambda x: x["x0"])
            joined = _clean_text_line(" ".join(w["text"] for w in ws_sorted))
            if not joined or _TIME_ONLY_RE.match(joined):
                continue
            if _TOTAL_PREFIX_RE.match(joined) or _PAGE_MARKER_RE.match(joined):
                continue
            if _is_header_like(joined):
                continue
            row = [""] * len(col_groups)
            for w in ws_sorted:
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
    # 0) Önce hızlı pypdf içerik akışı okuyucularını dene (büyük Bilge Eczanem PDF'leri için ~90x daha hızlı)
    fast_stock_df = _try_parse_urun_stok_listesi_fast_pdf(file_bytes)
    if fast_stock_df is not None and len(fast_stock_df) >= 2:
        return fast_stock_df

    fast_df = _try_parse_satislara_ait_urunler_fast_pdf(file_bytes)
    if fast_df is not None and len(fast_df) >= 2:
        return fast_df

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
