from fastapi import APIRouter, Depends, HTTPException, status

from app.core.security import (
    create_access_token,
    get_current_user,
    hash_password,
    verify_password,
)
from app.db.database import (
    calc_trial_days_left,
    create_pharmacy_and_user,
    get_user_by_email,
    is_trial_expired,
)
from app.schemas.auth import AuthResponse, LoginRequest, RegisterRequest, UserProfile

router = APIRouter(prefix="/auth", tags=["Üyelik ve Giriş"])


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterRequest):
    """Yeni eczane hesabı (14 günlük ücretsiz deneme) ve kullanıcısı oluşturur."""
    if "@" not in payload.email or "." not in payload.email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Lütfen geçerli bir e-posta adresi girin.")

    pw_hash = hash_password(payload.password)
    try:
        user_data = create_pharmacy_and_user(
            pharmacy_name=payload.pharmacy_name,
            full_name=payload.full_name,
            email=payload.email,
            password_hash=pw_hash,
            gln_number=payload.gln_number,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    token = create_access_token(user_data["id"], user_data["pharmacy_id"])
    return AuthResponse(access_token=token, user=UserProfile(**user_data))


@router.post("/login", response_model=AuthResponse)
async def login(payload: LoginRequest):
    """E-posta ve şifre ile üye girişi yapar."""
    user_row = get_user_by_email(payload.email)
    if not user_row or not verify_password(payload.password, user_row["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="E-posta adresi veya şifre hatalı.",
        )
    if not user_row.get("is_active", 1) or not user_row.get("pharmacy_active", 1):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hesabınız pasif durumda.",
        )
    if is_trial_expired(user_row["plan"], user_row.get("trial_ends_at"), user_row["role"]):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="14 günlük ücretsiz deneme süreniz sona erdi. Aboneliğinizi aktif etmek için yönetici ile iletişime geçin.",
        )

    token = create_access_token(user_row["id"], user_row["pharmacy_id"])
    profile = UserProfile(
        id=user_row["id"],
        pharmacy_id=user_row["pharmacy_id"],
        pharmacy_name=user_row["pharmacy_name"],
        full_name=user_row["full_name"],
        email=user_row["email"],
        role=user_row["role"],
        plan=user_row["plan"],
        trial_days_left=calc_trial_days_left(
            user_row["plan"], user_row.get("trial_ends_at"), user_row["role"]
        ),
    )
    return AuthResponse(access_token=token, user=profile)


@router.get("/me", response_model=UserProfile)
async def get_me(current_user: dict = Depends(get_current_user)):
    """Aktif oturumdaki kullanıcı ve eczane bilgisini döndürür."""
    return UserProfile(**current_user)
