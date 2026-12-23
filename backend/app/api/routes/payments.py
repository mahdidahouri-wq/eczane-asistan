from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.core.security import get_current_user
from app.db.database import (
    add_pharmacy_payment,
    delete_pharmacy_payment,
    list_pharmacy_payments,
    set_pharmacy_payment_paid,
)

router = APIRouter(prefix="/payments", tags=["Ödeme Takvimi"])


class CreatePaymentRequest(BaseModel):
    payee: str = Field(..., min_length=1, max_length=120)
    amount: float = Field(..., gt=0)
    due_date: str = Field(..., min_length=10, max_length=10)
    note: str = Field(default="", max_length=300)


class TogglePaymentRequest(BaseModel):
    is_paid: bool


@router.get("")
def get_payments(current_user: dict = Depends(get_current_user)):
    items = list_pharmacy_payments(current_user["pharmacy_id"])
    return {"items": items, "count": len(items)}


@router.post("")
def create_payment(
    payload: CreatePaymentRequest,
    current_user: dict = Depends(get_current_user),
):
    try:
        item = add_pharmacy_payment(
            pharmacy_id=current_user["pharmacy_id"],
            payee=payload.payee,
            amount=payload.amount,
            due_date=payload.due_date,
            note=payload.note,
        )
        return {"item": item, "message": "Ödeme takvime eklendi."}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.patch("/{payment_id}")
def toggle_payment(
    payment_id: str,
    payload: TogglePaymentRequest,
    current_user: dict = Depends(get_current_user),
):
    updated = set_pharmacy_payment_paid(current_user["pharmacy_id"], payment_id, payload.is_paid)
    if not updated:
        raise HTTPException(status_code=404, detail="Ödeme kaydı bulunamadı.")
    return {
        "item": updated,
        "message": "Ödeme ödendi olarak işaretlendi." if payload.is_paid else "Ödeme tekrar bekliyor durumuna alındı.",
    }


@router.delete("/{payment_id}")
def remove_payment(
    payment_id: str,
    current_user: dict = Depends(get_current_user),
):
    removed = delete_pharmacy_payment(current_user["pharmacy_id"], payment_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Ödeme kaydı bulunamadı.")
    return {"message": "Ödeme kaydı silindi."}
