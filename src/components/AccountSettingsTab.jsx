import React, { useEffect, useState } from "react";
import { changeEmail, changePassword, updateProfile } from "../api/authApi";

export default function AccountSettingsTab({ user, onUserUpdated }) {
  const [pharmacyName, setPharmacyName] = useState(user?.pharmacy_name || "");
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [glnNumber, setGlnNumber] = useState(user?.gln_number || "");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState("");
  const [profileErr, setProfileErr] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);

  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailMsg, setEmailMsg] = useState("");
  const [emailErr, setEmailErr] = useState("");
  const [emailSaving, setEmailSaving] = useState(false);

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    setEmailMsg("");
    setEmailErr("");
    if (!newEmail.trim()) {
      setEmailErr("Yeni e-posta adresini girin.");
      return;
    }
    if (!emailPassword) {
      setEmailErr("Güvenlik için mevcut şifrenizi girin.");
      return;
    }
    setEmailSaving(true);
    try {
      const res = await changeEmail({
        new_email: newEmail.trim(),
        current_password: emailPassword,
      });
      if (res.user && onUserUpdated) {
        onUserUpdated(res.user);
      }
      setNewEmail("");
      setEmailPassword("");
      setEmailMsg("E-posta adresiniz başarıyla güncellendi.");
    } catch (err) {
      setEmailErr(err.message || "E-posta adresi güncellenemedi.");
    } finally {
      setEmailSaving(false);
    }
  };
  const [pwMsg, setPwMsg] = useState("");
  const [pwErr, setPwErr] = useState("");

  useEffect(() => {
    setPharmacyName(user?.pharmacy_name || "");
    setFullName(user?.full_name || "");
    setGlnNumber(user?.gln_number || "");
  }, [user]);

  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    setProfileMsg("");
    setProfileErr("");
    if (pharmacyName.trim().length < 2 || fullName.trim().length < 2) {
      setProfileErr("Eczane adı ve ad soyad en az 2 karakter olmalıdır.");
      return;
    }
    setProfileSaving(true);
    try {
      const updated = await updateProfile({
        pharmacy_name: pharmacyName.trim(),
        full_name: fullName.trim(),
        gln_number: glnNumber.trim() || null,
      });
      if (onUserUpdated) onUserUpdated(updated);
      setProfileMsg("Eczane ve profil bilgileriniz kaydedildi.");
    } catch (err) {
      setProfileErr(err.message || "Bilgiler güncellenemedi.");
    } finally {
      setProfileSaving(false);
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPwMsg("");
    setPwErr("");
    if (!currentPassword) {
      setPwErr("Lütfen mevcut şifrenizi girin.");
      return;
    }
    if (newPassword.length < 6) {
      setPwErr("Yeni şifre en az 6 karakter olmalıdır.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwErr("Yeni şifre ve tekrarı eşleşmiyor.");
      return;
    }
    setPwSaving(true);
    try {
      const res = await changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwMsg(res.message || "Şifreniz başarıyla güncellendi.");
    } catch (err) {
      setPwErr(err.message || "Şifre değiştirilemedi.");
    } finally {
      setPwSaving(false);
    }
  };

  const planLabel =
    user?.plan === "trial"
      ? `Deneme Planı${user?.trial_days_left != null ? ` (${user.trial_days_left} gün kaldı)` : ""}`
      : user?.plan === "pro"
        ? "Aktif (Pro)"
        : user?.plan || "-";

  return (
    <div style={{ display: "grid", gap: "20px", maxWidth: "680px", margin: "0 auto" }}>
      <section className="panel" aria-label="Eczane ve Profil Bilgileri">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "14px" }}>
          <h2 className="table-title" style={{ margin: 0 }}>Eczane ve Profil Bilgileri</h2>
          <span
            style={{
              fontSize: "12px",
              fontWeight: 600,
              padding: "4px 10px",
              borderRadius: "999px",
              background: "var(--navy-soft)",
              color: "#0369a1",
            }}
          >
            {planLabel}
          </span>
        </div>

        {profileMsg && (
          <div className="alert alert-success" role="status" style={{ marginBottom: "12px" }}>
            {profileMsg}
          </div>
        )}
        {profileErr && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: "12px" }}>
            <strong>Hata:</strong> {profileErr}
          </div>
        )}

        <form onSubmit={handleProfileSubmit} style={{ display: "grid", gap: "14px" }}>
          <div className="control-group">
            <label htmlFor="acc-pharmacy">Eczane Adı</label>
            <input
              id="acc-pharmacy"
              type="text"
              value={pharmacyName}
              onChange={(e) => setPharmacyName(e.target.value)}
              disabled={profileSaving}
              required
            />
          </div>

          <div className="control-group">
            <label htmlFor="acc-fullname">Yetkili / Eczacı Ad Soyad</label>
            <input
              id="acc-fullname"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              disabled={profileSaving}
              required
            />
          </div>

          <div className="control-group">
            <label htmlFor="acc-gln">GLN Numarası (İsteğe Bağlı)</label>
            <input
              id="acc-gln"
              type="text"
              value={glnNumber}
              onChange={(e) => setGlnNumber(e.target.value)}
              placeholder="Örn: 8680001234567"
              disabled={profileSaving}
            />
          </div>

          <div className="control-group">
            <label htmlFor="acc-email">Mevcut E-posta Adresi</label>
            <input
              id="acc-email"
              type="email"
              value={user?.email || ""}
              disabled
              style={{ background: "var(--navy-soft)", color: "var(--text-muted)" }}
            />
          </div>

          <div>
            <button type="submit" className="btn btn-primary" disabled={profileSaving}>
              {profileSaving ? "Kaydediliyor..." : "Bilgileri Kaydet"}
            </button>
          </div>
        </form>
      </section>

      <section className="panel" aria-label="E-posta Değiştirme">
        <h2 className="table-title" style={{ marginTop: 0, marginBottom: "14px" }}>E-posta Değiştirme</h2>

        {emailMsg && (
          <div className="alert alert-success" role="status" style={{ marginBottom: "12px" }}>
            {emailMsg}
          </div>
        )}
        {emailErr && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: "12px" }}>
            <strong>Hata:</strong> {emailErr}
          </div>
        )}

        <form onSubmit={handleEmailSubmit} style={{ display: "grid", gap: "14px" }}>
          <div className="control-group">
            <label htmlFor="email-new">Yeni E-posta Adresi</label>
            <input
              id="email-new"
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="ornek@eczane.com"
              disabled={emailSaving}
              autoComplete="email"
              required
            />
          </div>

          <div className="control-group">
            <label htmlFor="email-current-pw">Mevcut Şifre</label>
            <input
              id="email-current-pw"
              type="password"
              value={emailPassword}
              onChange={(e) => setEmailPassword(e.target.value)}
              disabled={emailSaving}
              autoComplete="current-password"
              required
            />
          </div>

          <div>
            <button type="submit" className="btn btn-primary" disabled={emailSaving}>
              {emailSaving ? "Güncelleniyor..." : "E-postayı Güncelle"}
            </button>
          </div>
        </form>
      </section>

      <section className="panel" aria-label="Şifre Değiştirme">
        <h2 className="table-title" style={{ marginTop: 0, marginBottom: "14px" }}>Şifre Değiştirme</h2>

        {pwMsg && (
          <div className="alert alert-success" role="status" style={{ marginBottom: "12px" }}>
            {pwMsg}
          </div>
        )}
        {pwErr && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: "12px" }}>
            <strong>Hata:</strong> {pwErr}
          </div>
        )}

        <form onSubmit={handlePasswordSubmit} style={{ display: "grid", gap: "14px" }}>
          <div className="control-group">
            <label htmlFor="pw-current">Mevcut Şifre</label>
            <input
              id="pw-current"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              disabled={pwSaving}
              autoComplete="current-password"
              required
            />
          </div>

          <div className="control-group">
            <label htmlFor="pw-new">Yeni Şifre (En az 6 karakter)</label>
            <input
              id="pw-new"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={pwSaving}
              autoComplete="new-password"
              required
            />
          </div>

          <div className="control-group">
            <label htmlFor="pw-confirm">Yeni Şifre (Tekrar)</label>
            <input
              id="pw-confirm"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={pwSaving}
              autoComplete="new-password"
              required
            />
          </div>

          <div>
            <button type="submit" className="btn btn-primary" disabled={pwSaving}>
              {pwSaving ? "Güncelleniyor..." : "Şifreyi Güncelle"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
