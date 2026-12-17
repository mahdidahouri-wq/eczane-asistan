"""Gelecek sürümler için veritabanı şema taslakları (PostgreSQL / SQLAlchemy uyumlu).

MVP sürümünde aktif veritabanı bağlantısı zorunlu değildir. Bu modül,
çoklu eczane, kullanıcı kimlik doğrulama, abonelik ve satış geçmişi
özelliklerinin ekleneceği V2 mimarisine temel oluşturur.
"""

from dataclasses import dataclass, field
from datetime import datetime
from typing import Optional


@dataclass
class PharmacyTenant:
    """Çoklu eczane (multi-tenant) hesap modeli."""

    id: str
    name: str
    gln_number: Optional[str] = None
    subscription_plan: str = "trial"
    is_active: bool = True
    created_at: datetime = field(default_factory=datetime.utcnow)


@dataclass
class UserAccount:
    """Eczane kullanıcısı (kimlik doğrulama modeli)."""

    id: str
    pharmacy_id: str
    email: str
    hashed_password: str
    role: str = "pharmacist"
    is_active: bool = True


@dataclass
class SalesHistoryRecord:
    """Son 7, 30 ve 90 günlük satış analizi / yapay zekâ tahmini için gelecek tablo taslağı."""

    id: str
    pharmacy_id: str
    barcode: str
    sold_quantity: float
    recorded_at: datetime
