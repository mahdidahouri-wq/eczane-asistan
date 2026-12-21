from abc import ABC, abstractmethod
from typing import Optional
from app.schemas.stock import StockAnalysisResponse


class StockRepository(ABC):
    """Gelecek sürümlerde PostgreSQL veritabanı işlemlerini soyutlamak için depo arayüzü.

    MVP sürümünde veriler bellekte işlenir ve kalıcı olarak saklanmaz.
    İleride abonelik, geçmiş sipariş takibi ve 7/30/90 günlük satış analizi
    eklendiğinde bu arayüzü uygulayan `PostgresStockRepository` sınıfı bağlanacaktır.
    """

    @abstractmethod
    async def save_analysis_snapshot(
        self,
        pharmacy_id: str,
        analysis: StockAnalysisResponse,
    ) -> Optional[str]:
        """Analiz sonucunu eczane hesabına kaydeder."""
        raise NotImplementedError
