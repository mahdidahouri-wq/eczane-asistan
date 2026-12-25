from typing import Optional
from pydantic import BaseModel, Field


class RegisterRequest(BaseModel):
    """Yeni eczane ve kullanıcı kaydı isteği."""

    pharmacy_name: str = Field(..., min_length=2, max_length=120)
    full_name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=6, max_length=128)
    gln_number: Optional[str] = Field(None, max_length=32)


class LoginRequest(BaseModel):
    """Üye girişi isteği."""

    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=1, max_length=128)


class UserProfile(BaseModel):
    """Giriş yapmış kullanıcı ve eczane bilgileri."""

    id: str
    pharmacy_id: str
    pharmacy_name: str
    full_name: str
    email: str
    role: str
    plan: str
    trial_days_left: Optional[int] = None
    gln_number: Optional[str] = None


class AuthResponse(BaseModel):
    """Giriş veya kayıt sonrası döndürülen token ve profil."""

    access_token: str
    token_type: str = "bearer"
    user: UserProfile


class UpdateProfileRequest(BaseModel):
    """Kullanıcı ve eczane profili güncelleme isteği."""

    pharmacy_name: str = Field(..., min_length=2, max_length=120)
    full_name: str = Field(..., min_length=2, max_length=100)
    gln_number: Optional[str] = Field(None, max_length=32)


class ChangePasswordRequest(BaseModel):
    """Şifre değiştirme isteği."""

    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=6, max_length=128)


class ChangeEmailRequest(BaseModel):
    new_email: str = Field(..., min_length=5, max_length=160)
    current_password: str = Field(..., min_length=1, max_length=128)
