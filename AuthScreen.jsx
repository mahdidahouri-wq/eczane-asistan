import React, { useState } from "react";
import { loginUser, registerUser } from "../api/authApi";

export default function AuthScreen({ onAuthenticated, initialMode = "login", onBack = null }) {
  const [mode, setMode] = useState(initialMode);
  const [pharmacyName, setPharmacyName] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);
    try {
      const user =
        mode === "login"
          ? await loginUser({ email, password })
          : await registerUser({
              pharmacy_name: pharmacyName,
              full_name: fullName,
              email,
              password,
            });
      onAuthenticated(user);
    } catch (err) {
      setError(err.message || "İşlem sırasında bir hata oluştu.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="auth-wrapper">
      <div className="auth-card">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            style={{
              background: "none",
              border: "none",
              color: "var(--text-muted)",
              fontSize: "0.84rem",
              fontWeight: 600,
              cursor: "pointer",
              padding: "0 0 12px",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
            }}
          >
            ← Tanıtım Sayfasına Dön
          </button>
        )}
        <div className="auth-tabs">
          <button
            type="button"
            className={`tab-btn ${mode === "login" ? "active" : ""}`}
            onClick={() => {
              setMode("login");
              setError("");
            }}
          >
            Üye Girişi
          </button>
          <button
            type="button"
            className={`tab-btn ${mode === "register" ? "active" : ""}`}
            onClick={() => {
              setMode("register");
              setError("");
            }}
          >
            Yeni Eczane Kaydı
          </button>
        </div>

        <h2 className="table-title" style={{ marginBottom: "6px" }}>
          {mode === "login" ? "Eczane Asistan'a Giriş Yapın" : "Eczane Hesabı Oluşturun"}
        </h2>
        <p className="card-hint" style={{ marginTop: 0, marginBottom: "18px" }}>
          {mode === "login"
            ? "E-posta ve şifrenizle hesabınıza güvenle bağlanın."
            : "Kendi eczaneniz için ücretsiz hesap oluşturup hemen kullanmaya başlayın."}
        </p>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          {mode === "register" && (
            <>
              <div className="form-field">
                <label htmlFor="auth-pharmacy">Eczane Adı</label>
                <input
                  id="auth-pharmacy"
                  type="text"
                  required
                  placeholder="Örn: Şifa Eczanesi"
                  value={pharmacyName}
                  onChange={(e) => setPharmacyName(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="auth-name">Ad Soyad</label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  placeholder="Örn: Ecz. Ahmet Yılmaz"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="form-field">
            <label htmlFor="auth-email">E-posta Adresi</label>
            <input
              id="auth-email"
              type="email"
              required
              placeholder="eczane@ornek.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label htmlFor="auth-password">Şifre</label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              placeholder="En az 6 karakter"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={isLoading} style={{ width: "100%" }}>
            {isLoading
              ? "İşleniyor..."
              : mode === "login"
              ? "Giriş Yap"
              : "Hesap Oluştur ve Başla"}
          </button>
        </form>
      </div>
    </div>
  );
}
