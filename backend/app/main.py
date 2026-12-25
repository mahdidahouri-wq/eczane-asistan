import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import admin, auth, health, history, payments, sister, stock, visits
from app.core.config import settings
from app.core.security import hash_password
from app.db.database import ensure_configured_admin, init_db
from app.services.barcode_catalog import seed_product_catalog

logger = logging.getLogger(__name__)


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

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception):
        logger.exception("Beklenmeyen sunucu hatası: %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=500,
            content={"detail": f"Sunucu hatası oluştu: {exc}"},
        )

    app.include_router(health.router, prefix=settings.API_PREFIX)
    app.include_router(auth.router, prefix=settings.API_PREFIX)
    app.include_router(admin.router, prefix=settings.API_PREFIX)
    app.include_router(stock.router, prefix=settings.API_PREFIX)
    app.include_router(sister.router, prefix=settings.API_PREFIX)
    app.include_router(payments.router, prefix=settings.API_PREFIX)
    app.include_router(visits.router, prefix=settings.API_PREFIX)
    app.include_router(history.router, prefix=settings.API_PREFIX)

    return app


app = create_app()
