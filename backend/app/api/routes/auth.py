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
    get_user_password_hash,
    is_trial_expired,
    update_user_and_pharmacy_profile,
    update_user_email,
    update_user_password,
)
from app.schemas.auth import (
    AuthResponse,
    ChangeEmailRequest,
    ChangePasswordRequest,
    LoginRequest,
    RegisterRequest,
    UpdateProfileRequest,
    UserProfile,
)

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
        gln_number=user_row.get("gln_number"),
        trial_days_left=calc_trial_days_left(
            user_row["plan"], user_row.get("trial_ends_at"), user_row["role"]
        ),
    )
    return AuthResponse(access_token=token, user=profile)


@router.get("/me", response_model=UserProfile)
async def get_me(current_user: dict = Depends(get_current_user)):
    """Aktif oturumdaki kullanıcı ve eczane bilgisini döndürür."""
    return UserProfile(**current_user)


@router.put("/profile", response_model=UserProfile)
async def update_profile(
    payload: UpdateProfileRequest,
    current_user: dict = Depends(get_current_user),
):
    """Aktif kullanıcının eczane adı, GLN ve ad soyad bilgilerini günceller."""
    updated = update_user_and_pharmacy_profile(
        user_id=current_user["id"],
        pharmacy_id=current_user["pharmacy_id"],
        pharmacy_name=payload.pharmacy_name,
        full_name=payload.full_name,
        gln_number=payload.gln_number,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")
    updated["trial_days_left"] = calc_trial_days_left(
        updated["plan"], updated.get("trial_ends_at"), updated["role"]
    )
    return UserProfile(**updated)


@router.post("/change-password")
async def change_password(
    payload: ChangePasswordRequest,
    current_user: dict = Depends(get_current_user),
):
    """Mevcut şifreyi doğrulayarak kullanıcının şifresini günceller."""
    current_hash = get_user_password_hash(current_user["id"])
    if not current_hash or not verify_password(payload.current_password, current_hash):
        raise HTTPException(status_code=400, detail="Mevcut şifreniz hatalı.")
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=400, detail="Yeni şifre mevcut şifreyle aynı olamaz.")
    new_hash = hash_password(payload.new_password)
    if not update_user_password(current_user["id"], new_hash):
        raise HTTPException(status_code=500, detail="Şifre güncellenemedi.")
    return {"message": "Şifreniz başarıyla güncellendi."}


@router.post("/change-email", response_model=AuthResponse)
async def change_email(
    payload: ChangeEmailRequest,
    current_user: dict = Depends(get_current_user),
):
    """Mevcut şifreyi doğrulayarak kullanıcının e-posta adresini günceller."""
    cleaned_email = payload.new_email.strip().lower()
    if "@" not in cleaned_email or "." not in cleaned_email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Lütfen geçerli bir e-posta adresi girin.")
    if cleaned_email == str(current_user.get("email", "")).strip().lower():
        raise HTTPException(status_code=400, detail="Yeni e-posta adresi mevcut adresle aynı olamaz.")

    current_hash = get_user_password_hash(current_user["id"])
    if not current_hash or not verify_password(payload.current_password, current_hash):
        raise HTTPException(status_code=400, detail="Mevcut şifreniz hatalı.")

    try:
        updated = update_user_email(current_user["id"], cleaned_email)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    if not updated:
        raise HTTPException(status_code=500, detail="E-posta güncellenemedi.")

    refreshed = get_user_by_email(cleaned_email)
    if not refreshed:
        raise HTTPException(status_code=500, detail="Güncel kullanıcı bilgisi alınamadı.")

    token = create_access_token(refreshed["id"], refreshed["pharmacy_id"])
    profile = UserProfile(
        id=refreshed["id"],
        pharmacy_id=refreshed["pharmacy_id"],
        pharmacy_name=refreshed["pharmacy_name"],
        full_name=refreshed["full_name"],
        email=refreshed["email"],
        role=refreshed["role"],
        plan=refreshed["plan"],
        gln_number=refreshed.get("gln_number"),
        trial_days_left=calc_trial_days_left(
            refreshed.get("plan"),
            refreshed.get("trial_ends_at"),
            refreshed.get("role"),
        ),
        trial_ends_at=refreshed.get("trial_ends_at"),
        is_trial_expired=is_trial_expired(
            refreshed.get("plan"),
            refreshed.get("trial_ends_at"),
            refreshed.get("role"),
        ),
    )
    return AuthResponse(access_token=token, user=profile)
