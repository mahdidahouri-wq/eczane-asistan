from fastapi import APIRouter
from app.core.config import settings

router = APIRouter(tags=["Sistem"])


@router.get("/health")
async def health_check():
    """Uygulama sağlık durumunu döndürür."""
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "multi_tenant": settings.MULTI_TENANT_ENABLED,
    }
