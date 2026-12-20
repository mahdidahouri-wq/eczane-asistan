from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import admin, auth, health, history, sister, stock
from app.core.config import settings
from app.core.security import hash_password
from app.db.database import ensure_configured_admin, init_db
from app.services.barcode_catalog import seed_product_catalog


def create_app() -> FastAPI:
    init_db()
    seed_product_catalog()
    ensure_configured_admin(hash_password)

    app = FastAPI(
        title=settings.APP_NAME,
        version=settings.APP_VERSION,
        description="Bilge Grup Eczanem Otomasyon uyumlu günlük stok, satış analizi, zam simülatörü ve nöbet asistanı.",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health.router, prefix=settings.API_PREFIX)
    app.include_router(auth.router, prefix=settings.API_PREFIX)
    app.include_router(admin.router, prefix=settings.API_PREFIX)
    app.include_router(stock.router, prefix=settings.API_PREFIX)
    app.include_router(sister.router, prefix=settings.API_PREFIX)
    app.include_router(history.router, prefix=settings.API_PREFIX)

    return app


app = create_app()
