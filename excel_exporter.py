import io
from datetime import datetime
from typing import List
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from app.schemas.stock import ProductItem, SalesReportItem


def generate_order_excel(items: List[ProductItem]) -> bytes:
    """Stoku sıfır olan ürünlerden biçimlendirilmiş Excel (.xlsx) sipariş listesi üretir."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Sipariş Listesi"

    has_sales_data = any(item.recommended_order is not None for item in items)

    if has_sales_data:
        headers = ["Barkod", "Ürün Adı", "Mevcut Stok", "Dönem Satışı", "Önerilen Sipariş"]
    else:
        headers = ["Barkod", "Ürün Adı", "Mevcut Stok"]

    ws.append(headers)
    col_count = len(headers)

    header_fill = PatternFill(start_color="0F294A", end_color="0F294A", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    zebra_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    zero_font = Font(name="Calibri", size=11, bold=True, color="DC2626")
    rec_font = Font(name="Calibri", size=11, bold=True, color="16A34A")
    body_font = Font(name="Calibri", size=11, color="0F172A")
    thin_border = Border(
        left=Side(style="thin", color="CBD5E1"),
        right=Side(style="thin", color="CBD5E1"),
        top=Side(style="thin", color="CBD5E1"),
        bottom=Side(style="thin", color="CBD5E1"),
    )

    for col_idx in range(1, col_count + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.border = thin_border
        cell.alignment = Alignment(
            horizontal="left" if col_idx == 2 else "center",
            vertical="center",
        )
    ws.row_dimensions[1].height = 26

    for row_idx, item in enumerate(items, start=2):
        stock_display = int(item.stock) if float(item.stock).is_integer() else item.stock
        if has_sales_data:
            sold_val = item.period_sold or 0
            sold_display = int(sold_val) if float(sold_val).is_integer() else sold_val
            rec_display = item.recommended_order or 0
            ws.append([item.barcode, item.product_name, stock_display, sold_display, rec_display])
        else:
            ws.append([item.barcode, item.product_name, stock_display])

        for col_idx in range(1, col_count + 1):
            cell = ws.cell(row=row_idx, column=col_idx)
            cell.border = thin_border
            if row_idx % 2 == 1:
                cell.fill = zebra_fill
            if col_idx == 3:
                cell.font = zero_font
                cell.alignment = Alignment(horizontal="center", vertical="center")
            elif col_idx == 5:
                cell.font = rec_font
                cell.alignment = Alignment(horizontal="center", vertical="center")
            elif col_idx in (1, 4):
                cell.font = body_font
                cell.alignment = Alignment(horizontal="center", vertical="center")
            else:
                cell.font = body_font
                cell.alignment = Alignment(horizontal="left", vertical="center")

    max_barcode = max([len(str(i.barcode)) for i in items] + [14])
    max_name = max([len(str(i.product_name)) for i in items] + [28])
    ws.column_dimensions[get_column_letter(1)].width = min(max_barcode + 6, 26)
    ws.column_dimensions[get_column_letter(2)].width = min(max_name + 8, 60)
    ws.column_dimensions[get_column_letter(3)].width = 16
    if has_sales_data:
        ws.column_dimensions[get_column_letter(4)].width = 16
        ws.column_dimensions[get_column_letter(5)].width = 18

    ws.freeze_panes = "A2"
    if items:
        last_col = get_column_letter(col_count)
        ws.auto_filter.ref = f"A1:{last_col}{len(items) + 1}"

    output = io.BytesIO()
    wb.save(output)
    return output.getvalue()


def generate_sales_analysis_excel(items: List[SalesReportItem]) -> bytes:
    """Haftalık/aylık satış analizi tablosunu biçimlendirilmiş Excel (.xlsx) olarak üretir."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Satış Analizi"

    headers = ["Barkod", "Ürün Adı", "Toplam Satış", "Günlük Ort.", "Önerilen Stok"]
    ws.append(headers)

    header_fill = PatternFill(start_color="0F294A", end_color="0F294A", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    zebra_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    rec_font = Font(name="Calibri", size=11, bold=True, color="16A34A")
    body_font = Font(name="Calibri", size=11, color="0F172A")
    thin_border = Border(
        left=Side(style="thin", color="CBD5E1"),
        right=Side(style="thin", color="CBD5E1"),
        top=Side(style="thin", color="CBD5E1"),
        bottom=Side(style="thin", color="CBD5E1"),
    )

    for col_idx in range(1, 6):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.border = thin_border
        cell.alignment = Alignment(horizontal="left" if col_idx == 2 else "center", vertical="center")
    ws.row_dimensions[1].height = 26

    for row_idx, item in enumerate(items, start=2):
        sold_disp = int(item.total_sold) if float(item.total_sold).is_integer() else item.total_sold
        ws.append([item.barcode, item.product_name, sold_disp, item.daily_avg_sales, item.recommended_stock])
        for col_idx in range(1, 6):
            cell = ws.cell(row=row_idx, column=col_idx)
            cell.border = thin_border
            if row_idx % 2 == 1:
                cell.fill = zebra_fill
            cell.font = rec_font if col_idx == 5 else body_font
            cell.alignment = Alignment(horizontal="left" if col_idx == 2 else "center", vertical="center")

    max_barcode = max([len(str(i.barcode)) for i in items] + [14])
    max_name = max([len(str(i.product_name)) for i in items] + [28])
    ws.column_dimensions[get_column_letter(1)].width = min(max_barcode + 6, 26)
    ws.column_dimensions[get_column_letter(2)].width = min(max_name + 8, 60)
    ws.column_dimensions[get_column_letter(3)].width = 16
    ws.column_dimensions[get_column_letter(4)].width = 16
    ws.column_dimensions[get_column_letter(5)].width = 16

    ws.freeze_panes = "A2"
    if items:
        ws.auto_filter.ref = f"A1:E{len(items) + 1}"

    output = io.BytesIO()
    wb.save(output)
    return output.getvalue()


def build_export_filename(prefix: str = "eczane_siparis_listesi") -> str:
    """Tarih damgalı indirme dosya adı üretir."""
    today = datetime.now().strftime("%Y-%m-%d")
    return f"{prefix}_{today}.xlsx"


def generate_hike_simulation_excel(items) -> bytes:
    """Zam öncesi akıllı stok simülasyonu sonucunu Excel (.xlsx) olarak üretir."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Zam Öncesi Stok Planı"

    headers = [
        "Barkod",
        "Ürün Adı",
        "Dönem Satışı",
        "Günlük Hız",
        "Birim Maliyet (TL)",
        "Önerilen Adet",
        "Ayrılan Bütçe (TL)",
        "Tahmini Zam Kazancı (TL)",
    ]
    ws.append(headers)

    header_fill = PatternFill(start_color="0F294A", end_color="0F294A", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    zebra_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    gain_font = Font(name="Calibri", size=11, bold=True, color="16A34A")
    body_font = Font(name="Calibri", size=11, color="0F172A")
    thin_border = Border(
        left=Side(style="thin", color="CBD5E1"),
        right=Side(style="thin", color="CBD5E1"),
        top=Side(style="thin", color="CBD5E1"),
        bottom=Side(style="thin", color="CBD5E1"),
    )

    for col_idx in range(1, 9):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.border = thin_border
        cell.alignment = Alignment(horizontal="left" if col_idx == 2 else "center", vertical="center")
    ws.row_dimensions[1].height = 26

    for row_idx, item in enumerate(items, start=2):
        ws.append([
            item.barcode,
            item.product_name,
            item.period_sold,
            item.daily_velocity,
            item.unit_cost,
            item.recommended_qty,
            item.allocated_budget,
            item.estimated_gain,
        ])
        for col_idx in range(1, 9):
            cell = ws.cell(row=row_idx, column=col_idx)
            cell.border = thin_border
            if row_idx % 2 == 1:
                cell.fill = zebra_fill
            cell.font = gain_font if col_idx in (6, 8) else body_font
            cell.alignment = Alignment(horizontal="left" if col_idx == 2 else "center", vertical="center")

    widths = [18, 38, 14, 14, 18, 15, 18, 22]
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(idx)].width = w

    ws.freeze_panes = "A2"
    if items:
        ws.auto_filter.ref = f"A1:H{len(items) + 1}"

    output = io.BytesIO()
    wb.save(output)
    return output.getvalue()


def generate_duty_prep_excel(items) -> bytes:
    """Nöbet hazırlığı listesini Excel (.xlsx) olarak üretir."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Nöbet Hazırlık Listesi"

    has_stock = any(item.missing_qty is not None for item in items)
    if has_stock:
        headers = ["Barkod", "Ürün Adı", "Nöbet Satışı", "Önerilen Nöbet Stoğu", "Mevcut Stok", "Tamamlanacak Adet"]
    else:
        headers = ["Barkod", "Ürün Adı", "Nöbet Satışı", "Önerilen Nöbet Stoğu"]

    ws.append(headers)
    col_count = len(headers)

    header_fill = PatternFill(start_color="0F294A", end_color="0F294A", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    zebra_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    warn_font = Font(name="Calibri", size=11, bold=True, color="DC2626")
    rec_font = Font(name="Calibri", size=11, bold=True, color="16A34A")
    body_font = Font(name="Calibri", size=11, color="0F172A")
    thin_border = Border(
        left=Side(style="thin", color="CBD5E1"),
        right=Side(style="thin", color="CBD5E1"),
        top=Side(style="thin", color="CBD5E1"),
        bottom=Side(style="thin", color="CBD5E1"),
    )

    for col_idx in range(1, col_count + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.border = thin_border
        cell.alignment = Alignment(horizontal="left" if col_idx == 2 else "center", vertical="center")
    ws.row_dimensions[1].height = 26

    for row_idx, item in enumerate(items, start=2):
        if has_stock:
            ws.append([
                item.barcode,
                item.product_name,
                item.duty_sold,
                item.recommended_duty_stock,
                item.current_stock if item.current_stock is not None else "Yeterli",
                item.missing_qty if item.missing_qty is not None else 0,
            ])
        else:
            ws.append([item.barcode, item.product_name, item.duty_sold, item.recommended_duty_stock])

        for col_idx in range(1, col_count + 1):
            cell = ws.cell(row=row_idx, column=col_idx)
            cell.border = thin_border
            if row_idx % 2 == 1:
                cell.fill = zebra_fill
            if has_stock and col_idx == 6 and (item.missing_qty or 0) > 0:
                cell.font = warn_font
            elif col_idx == 4:
                cell.font = rec_font
            else:
                cell.font = body_font
            cell.alignment = Alignment(horizontal="left" if col_idx == 2 else "center", vertical="center")

    widths = [18, 40, 15, 22, 15, 20][:col_count]
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(idx)].width = w

    ws.freeze_panes = "A2"
    if items:
        ws.auto_filter.ref = f"A1:{get_column_letter(col_count)}{len(items) + 1}"

    output = io.BytesIO()
    wb.save(output)
    return output.getvalue()


def generate_runout_excel(items) -> bytes:
    """Bitmeden Yakala (stok tükenme geri sayımı) listesini Excel (.xlsx) olarak üretir."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Bitmeden Yakala"

    headers = ["Barkod", "Ürün Adı", "Mevcut Stok", "Günlük Satış", "Kalan Gün", "Önerilen Sipariş"]
    ws.append(headers)

    header_fill = PatternFill(start_color="0F294A", end_color="0F294A", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    zebra_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    urgent_font = Font(name="Calibri", size=11, bold=True, color="DC2626")
    rec_font = Font(name="Calibri", size=11, bold=True, color="16A34A")
    body_font = Font(name="Calibri", size=11, color="0F172A")
    thin_border = Border(
        left=Side(style="thin", color="CBD5E1"),
        right=Side(style="thin", color="CBD5E1"),
        top=Side(style="thin", color="CBD5E1"),
        bottom=Side(style="thin", color="CBD5E1"),
    )

    for col_idx in range(1, 7):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.border = thin_border
        cell.alignment = Alignment(horizontal="left" if col_idx == 2 else "center", vertical="center")
    ws.row_dimensions[1].height = 26

    for row_idx, item in enumerate(items, start=2):
        ws.append([
            item.barcode,
            item.product_name,
            item.current_stock,
            item.daily_velocity,
            item.days_remaining,
            item.recommended_order,
        ])
        for col_idx in range(1, 7):
            cell = ws.cell(row=row_idx, column=col_idx)
            cell.border = thin_border
            if row_idx % 2 == 1:
                cell.fill = zebra_fill
            if col_idx == 5 and item.days_remaining <= 2:
                cell.font = urgent_font
            elif col_idx == 6:
                cell.font = rec_font
            else:
                cell.font = body_font
            cell.alignment = Alignment(horizontal="left" if col_idx == 2 else "center", vertical="center")

    widths = [18, 40, 15, 15, 14, 18]
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(idx)].width = w

    ws.freeze_panes = "A2"
    if items:
        ws.auto_filter.ref = f"A1:F{len(items) + 1}"

    output = io.BytesIO()
    wb.save(output)
    return output.getvalue()

def generate_dead_stock_excel(items: list) -> bytes:
    """Hareketsiz / yavaş dönen stok listesini Excel olarak dışa aktarır."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Hareketsiz Stok"

    headers = [
        "Barkod",
        "Ürün Adı",
        "Durum",
        "Güncel Stok",
        "Dönem Satış",
        "Aylık Ort.",
        "Eritme (Gün)",
        "Birim Maliyet (TL)",
        "Bağlı Sermaye (TL)",
        "Yıllık Fırsat Maliyeti (TL)",
        "Kardeş Eczane Talep/Ay",
        "Önerilen Aksiyon",
    ]
    ws.append(headers)
    header_fill = PatternFill(start_color="0F294A", end_color="0F294A", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    for cell in ws[1]:
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    for it in items:
        d = it if isinstance(it, dict) else it.model_dump()
        ws.append([
            d.get("barcode", "-"),
            d.get("product_name", ""),
            d.get("status_label", ""),
            d.get("current_stock", 0),
            d.get("period_sold", 0),
            d.get("monthly_sales_avg", 0),
            d.get("days_of_cover") if d.get("days_of_cover") is not None else "Satış yok",
            d.get("unit_cost_tl", 0),
            d.get("tied_capital_tl", 0),
            d.get("opportunity_cost_annual_tl", 0),
            d.get("sister_demand_monthly", 0),
            d.get("action", ""),
        ])

    widths = [18, 38, 22, 12, 12, 12, 14, 16, 18, 22, 20, 28]
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(idx)].width = w

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()

