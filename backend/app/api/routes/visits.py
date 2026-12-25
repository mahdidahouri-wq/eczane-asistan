from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.db.database import record_site_visit

router = APIRouter(prefix="/visits", tags=["Ziyaret Sayacı"])


class TrackVisitRequest(BaseModel):
    visitor_key: str = Field(..., min_length=6, max_length=128)


@router.post("/track")
async def track_visit(payload: TrackVisitRequest):
    """Anonim ziyaretçi anahtarını günlük tekil olarak kaydeder (IP/kişisel veri tutmaz)."""
    record_site_visit(payload.visitor_key)
    return {"ok": True}
