import os
from typing import List


class Settings:
    """Uygulama yapılandırma ayarları."""

    APP_NAME: str = "Eczane Asistan"
    APP_VERSION: str = "1.2.2"
    API_PREFIX: str = "/api"

    MAX_UPLOAD_SIZE_MB: int = int(os.getenv("MAX_UPLOAD_SIZE_MB", "50"))
    ALLOWED_EXTENSIONS: tuple = (".xlsx", ".xls", ".pdf")

    CORS_ORIGINS: List[str] = [
        origin.strip().rstrip("/")
        for origin in os.getenv(
            "CORS_ORIGINS",
            "https://eczane-asistan-delta.vercel.app,http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://localhost:8080",
        ).split(",")
        if origin.strip()
    ]

    SECRET_KEY: str = os.getenv("SECRET_KEY", "eczane-asistan-yerel-gizli-anahtar-degistirin")
    ACCESS_TOKEN_EXPIRE_DAYS: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_DAYS", "7"))
    TRIAL_DAYS: int = int(os.getenv("TRIAL_DAYS", "14"))
    SQLITE_PATH: str = os.getenv("SQLITE_PATH", "eczane_asistan.db")
    DATABASE_URL: str = os.getenv("DATABASE_URL", "")
    ADMIN_EMAIL: str = os.getenv("ADMIN_EMAIL", "").strip().lower()
    ADMIN_PASSWORD: str = os.getenv("ADMIN_PASSWORD", "")
    ADMIN_FULL_NAME: str = os.getenv("ADMIN_FULL_NAME", "Sistem Yöneticisi")
    ADMIN_PHARMACY_NAME: str = os.getenv("ADMIN_PHARMACY_NAME", "Eczane Asistan Yönetim")
    MULTI_TENANT_ENABLED: bool = True


settings = Settings()
