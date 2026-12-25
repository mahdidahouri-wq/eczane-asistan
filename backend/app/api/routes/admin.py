from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.core.security import require_admin
from app.db.database import delete_pharmacy_completely, get_site_visit_stats, list_all_pharmacies, update_pharmacy_account

router = APIRouter(
    prefix="/admin",
    tags=["Yönetici Paneli"],
    dependencies=[Depends(require_admin)],
)


class PharmacyAdminItem(BaseModel):
    pharmacy_id: str
    pharmacy_name: str
    gln_number: Optional[str] = None
    plan: str
    is_active: bool
    trial_days_left: Optional[int] = None
    created_at: str
    full_name: str
    email: str
    role: str


class AdminPharmaciesResponse(BaseModel):
    total_count: int
    active_count: int
    inactive_count: int
    pharmacies: List[PharmacyAdminItem]


class UpdatePharmacyRequest(BaseModel):
    is_active: Optional[bool] = None
    plan: Optional[str] = None
    extend_trial_days: Optional[int] = None


@router.get("/pharmacies", response_model=AdminPharmaciesResponse)
async def get_pharmacies():
    """Kayıtlı tüm eczaneleri ve kalan deneme günlerini döndürür."""
    rows = list_all_pharmacies()
    items = [
        PharmacyAdminItem(
            pharmacy_id=r["pharmacy_id"],
            pharmacy_name=r["pharmacy_name"],
            gln_number=r["gln_number"],
            plan=r["plan"],
            is_active=bool(r["is_active"]),
            trial_days_left=r.get("trial_days_left"),
            created_at=r["created_at"],
            full_name=r["full_name"],
            email=r["email"],
            role=r["role"],
        )
        for r in rows
    ]
    active_count = sum(1 for i in items if i.is_active)
    return AdminPharmaciesResponse(
        total_count=len(items),
        active_count=active_count,
        inactive_count=len(items) - active_count,
        pharmacies=items,
    )


@router.patch("/pharmacies/{pharmacy_id}", response_model=PharmacyAdminItem)
async def patch_pharmacy(pharmacy_id: str, payload: UpdatePharmacyRequest):
    """Üye eczanenin aktiflik durumunu, planını veya deneme süresini günceller."""
    if payload.plan is not None and payload.plan not in ("trial", "standard", "pro"):
        raise HTTPException(status_code=400, detail="Geçersiz abonelik planı.")

    updated = update_pharmacy_account(
        pharmacy_id=pharmacy_id,
        is_active=payload.is_active,
        plan=payload.plan,
        extend_trial_days=payload.extend_trial_days,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Eczane hesabı bulunamadı.")

    return PharmacyAdminItem(
        pharmacy_id=updated["pharmacy_id"],
        pharmacy_name=updated["pharmacy_name"],
        gln_number=updated["gln_number"],
        plan=updated["plan"],
        is_active=bool(updated["is_active"]),
        trial_days_left=updated.get("trial_days_left"),
        created_at=updated["created_at"],
        full_name=updated["full_name"],
        email=updated["email"],
        role=updated["role"],
    )


@router.delete("/pharmacies/{pharmacy_id}")
async def delete_pharmacy(pharmacy_id: str):
    """Üye eczane hesabını ve tüm verilerini kalıcı olarak siler."""
    try:
        result = delete_pharmacy_completely(pharmacy_id)
        return {
            "message": f"'{result['pharmacy_name']}' hesabı ve tüm verileri kalıcı olarak silindi.",
            **result,
        }
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/visits")
async def get_visit_stats():
    """Anonim günlük/haftalık/toplam ziyaretçi sayılarını döndürür."""
    return get_site_visit_stats()
