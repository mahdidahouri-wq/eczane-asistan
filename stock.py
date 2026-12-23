from typing import List, Optional
from pydantic import BaseModel, Field


class ProductItem(BaseModel):
    """Tek bir ürünün barkod, ad ve stok bilgisi."""

    barcode: str = Field(..., description="Ürünün barkod numarası")
    product_name: str = Field(..., description="Ürünün adı")
    stock: float = Field(..., description="Mevcut stok miktarı")
    period_sold: Optional[float] = Field(None, description="Seçilen dönemdeki toplam satış adedi")
    daily_avg_sales: Optional[float] = Field(None, description="Günlük ortalama satış hızı")
    recommended_order: Optional[int] = Field(None, description="Önerilen sipariş miktarı")


class StockSummary(BaseModel):
    """Stok analiz özeti."""

    total_products: int = Field(..., description="Tekilleştirilmiş toplam ürün sayısı")
    in_stock_count: int = Field(..., description="Stok miktarı 0'dan büyük olan ürün sayısı")
    zero_stock_count: int = Field(..., description="Stok miktarı tam olarak 0 olan ürün sayısı")
    low_stock_count: int = Field(0, description="Kritik eşikte (stoku azalan) olan ürün sayısı")
    low_stock_threshold: int = Field(3, description="Azalan stok eşik değeri (kutu)")
    negative_stock_count: int = Field(0, description="Stok miktarı 0'dan küçük (negatif) olan ürün sayısı")
    duplicate_count: int = Field(0, description="Mükerrer olarak tespit edilip tekilleştirilen kayıt sayısı")
    skipped_rows_count: int = Field(0, description="Geçersiz veya eksik stok nedeniyle atlanan satır sayısı")


class DetectedColumns(BaseModel):
    """Excel dosyasında otomatik tespit edilen sütun eşleştirmeleri."""

    barcode_column: Optional[str] = None
    product_name_column: str
    stock_column: str
    header_row_index: int = Field(..., description="1 tabanlı başlık satırı numarası")


class StockAnalysisResponse(BaseModel):
    """Excel yükleme ve stok analizi sonucu."""

    filename: str
    summary: StockSummary
    detected_columns: DetectedColumns
    order_list: List[ProductItem] = Field(default_factory=list)
    low_stock_items: List[ProductItem] = Field(default_factory=list)
    negative_stock_items: List[ProductItem] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)


class SalesSummary(BaseModel):
    """Stok ile birleştirilmiş satış raporu özeti."""

    filename: str
    period_days: int
    target_days: int
    total_units_sold: float
    matched_zero_stock_count: int
    total_recommended_units: int


class SalesMergeResponse(BaseModel):
    """Stok ve satış raporu birleştirme sonucu."""

    sales_summary: SalesSummary
    order_list: List[ProductItem] = Field(default_factory=list)


class SalesReportItem(BaseModel):
    """Bağımsız haftalık/aylık satış analizi ürün satırı."""

    barcode: str
    product_name: str
    total_sold: float
    daily_avg_sales: float
    recommended_stock: int


class StandaloneSalesSummary(BaseModel):
    """Bağımsız haftalık/aylık satış raporu özeti."""

    filename: str
    period_days: int
    target_days: int
    unique_products_count: int
    total_units_sold: float
    daily_avg_total: float


class StandaloneSalesResponse(BaseModel):
    """Bağımsız haftalık/aylık satış analizi yanıtı."""

    summary: StandaloneSalesSummary
    items: List[SalesReportItem] = Field(default_factory=list)


class HikeSimulationItem(BaseModel):
    """İlaç zammı öncesi akıllı stok simülasyonu ürün satırı."""

    barcode: str
    product_name: str
    period_sold: float
    daily_velocity: float
    unit_cost: float
    unit_sale_price: Optional[float] = None
    post_hike_sale_price: Optional[float] = None
    current_stock: Optional[float] = None
    recommended_qty: int
    allocated_budget: float
    estimated_gain: float
    days_of_cover: float


class HikeSimulationSummary(BaseModel):
    """İlaç zammı öncesi akıllı stok simülasyonu özeti."""

    filename: str
    period_days: int
    budget_tl: float
    used_budget_tl: float
    remaining_budget_tl: float
    expected_hike_pct: float
    estimated_total_gain_tl: float
    selected_products_count: int
    total_recommended_units: int
    cost_column_detected: bool
    sale_price_column_detected: bool = False
    stock_column_detected: bool = False
    skipped_slow_count: int = 0
    skipped_stocked_count: int = 0
    excluded_count: int = 0
    data_source: str = "file"
    target_months: List[int] = Field(default_factory=list)
    auto_filled_slow_count: int = 0
    budget_shortfall_reason: Optional[str] = None
    stock_source: str = "none"
    stock_matched_count: int = 0
    sister_stock_total_count: int = 0


class HikeSimulationResponse(BaseModel):
    """İlaç zammı simülasyonu yanıtı."""

    summary: HikeSimulationSummary
    items: List[HikeSimulationItem] = Field(default_factory=list)


class ExportOrderRequest(BaseModel):
    """Sipariş listesini Excel olarak indirme isteği."""

    items: List[ProductItem]
    pharmacy_name: Optional[str] = None


class ExportSalesAnalysisRequest(BaseModel):
    """Haftalık/aylık satış analizini Excel olarak indirme isteği."""

    items: List[SalesReportItem]


class ExportHikeSimulationRequest(BaseModel):
    """Zam öncesi simülasyon sonuçlarını Excel olarak indirme isteği."""

    items: List[HikeSimulationItem]


class DutyPrepItem(BaseModel):
    """Nöbet öncesi stok hazırlığı ürün satırı."""

    barcode: str
    product_name: str
    duty_sold: float
    recommended_duty_stock: int
    current_stock: Optional[float] = None
    missing_qty: Optional[int] = None


class DutyPrepSummary(BaseModel):
    """Nöbet hazırlığı analiz özeti."""

    files_processed: int
    total_duty_units_sold: float
    unique_products_count: int
    stock_checked: bool
    critical_missing_count: int = 0


class DutyPrepResponse(BaseModel):
    """Nöbet hazırlığı yanıtı."""

    summary: DutyPrepSummary
    items: List[DutyPrepItem] = Field(default_factory=list)


class ExportDutyPrepRequest(BaseModel):
    """Nöbet hazırlık listesini Excel olarak indirme isteği."""

    items: List[DutyPrepItem]


class RunoutItem(BaseModel):
    """Stok tükenme geri sayımı ürün satırı."""

    barcode: str
    product_name: str
    current_stock: float
    period_sold: float
    daily_velocity: float
    days_remaining: float
    recommended_order: int


class RunoutSummary(BaseModel):
    """Bitmeden Yakala analiz özeti."""

    period_days: int
    alert_threshold_days: int
    target_days: int
    zero_now_count: int
    at_risk_count: int
    total_recommended_units: int


class RunoutResponse(BaseModel):
    """Bitmeden Yakala yanıtı."""

    summary: RunoutSummary
    items: List[RunoutItem] = Field(default_factory=list)


class ExportRunoutRequest(BaseModel):
    """Bitmeden Yakala listesini Excel olarak indirme isteği."""

    items: List[RunoutItem]


class SeasonalItem(BaseModel):
    """4 mevsim satış analizi ürün satırı."""

    barcode: str
    product_name: str
    winter_monthly: Optional[float] = None
    spring_monthly: Optional[float] = None
    summer_monthly: Optional[float] = None
    autumn_monthly: Optional[float] = None
    annual_monthly_avg: float
    peak_season: str
    season_tag: str
    is_seasonal: bool
    seasonality_ratio: float
    target_monthly: float
    diff_vs_annual_pct: float
    recommended_qty: int


class SeasonalSummary(BaseModel):
    """4 mevsim satış analizi özeti."""

    seasons_loaded: List[str] = Field(default_factory=list)
    target_season: str
    target_days: int
    safety_multiplier: float
    total_products: int
    seasonal_products_count: int
    winter_count: int
    spring_count: int
    summer_count: int
    autumn_count: int
    stable_count: int


class SeasonalResponse(BaseModel):
    """4 mevsim satış analizi yanıtı."""

    summary: SeasonalSummary
    items: List[SeasonalItem] = Field(default_factory=list)


class ExportSeasonalRequest(BaseModel):
    """Mevsimsel analiz sonucunu Excel olarak indirme isteği."""

    items: List[SeasonalItem]
