import React from "react";

export default function Header({
  canInstallPwa,
  onInstallPwa,
  user,
  onLogout,
  onOpenAccount,
  onOpenAdmin,
  darkMode = false,
  onToggleDarkMode,
  onOpenAuth = null,
}) {
  const trialText =
    user && user.plan === "trial" && user.trial_days_left !== null && user.trial_days_left !== undefined
      ? ` • Deneme: ${user.trial_days_left} gün kaldı`
      : "";

  const isAdmin = user?.role === "admin";

  return (
    <header className="header">
      <div className="header-inner">
        <div className="brand">
          <div className="brand-icon" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <rect x="10" y="3" width="4" height="18" rx="1.5" fill="#FFFFFF" />
              <rect x="3" y="10" width="18" height="4" rx="1.5" fill="#FFFFFF" />
            </svg>
          </div>
          <div>
            <h1 className="brand-title">Eczane Asistan</h1>
            <p className="brand-subtitle">
              {user
                ? `${user.pharmacy_name} • ${user.full_name}${trialText}`
                : "Akıllı Stok, Satış Analizi & Nöbet Asistanı"}
            </p>
          </div>
        </div>

        {!user && onOpenAuth && (
          <nav className="header-nav-links" aria-label="Tanıtım">
            <a href="#ozellikler">Özellikler</a>
            <a href="#nasil-calisir">Nasıl Çalışır?</a>
            <a href="#guvenlik">Güvenlik</a>
            <a href="#sss">SSS</a>
          </nav>
        )}

        <div className="header-actions">
          {canInstallPwa && (
            <button type="button" className="pwa-install-btn" onClick={onInstallPwa}>
              Ana Ekrana Ekle
            </button>
          )}
          {onToggleDarkMode && (
            <button
              type="button"
              className="pwa-install-btn"
              onClick={onToggleDarkMode}
              title={darkMode ? "Açık temaya geç" : "Koyu temaya geç"}
              aria-label={darkMode ? "Açık temaya geç" : "Koyu temaya geç"}
            >
              {darkMode ? "☀️ Açık" : "🌙 Koyu"}
            </button>
          )}
          {user && isAdmin && onOpenAdmin && (
            <button type="button" className="pwa-install-btn" onClick={onOpenAdmin}>
              Yönetici
            </button>
          )}
          {user && !isAdmin && onOpenAccount && (
            <button type="button" className="pwa-install-btn" onClick={onOpenAccount}>
              Hesabım
            </button>
          )}
          {!user && onOpenAuth && (
            <>
              <button
                type="button"
                className="pwa-install-btn"
                onClick={() => onOpenAuth("login")}
              >
                Giriş Yap
              </button>
              <button
                type="button"
                className="header-cta-btn"
                onClick={() => onOpenAuth("register")}
              >
                Ücretsiz Dene
              </button>
            </>
          )}
          {user && (
            <button type="button" className="pwa-install-btn" onClick={onLogout}>
              Çıkış Yap
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
