import React, { useEffect, useState } from "react";
import { deleteAdminPharmacy, fetchAdminPharmacies, fetchAdminVisitStats, updateAdminPharmacy } from "../api/adminApi";

export default function AdminPanelTab() {
  const [adminTab, setAdminTab] = useState("pharmacies"); // "pharmacies" | "analytics"
  const [data, setData] = useState(null);
  const [visitStats, setVisitStats] = useState(null);
  const [visitError, setVisitError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [visitsLoading, setVisitsLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [updatingId, setUpdatingId] = useState("");

  const loadVisits = async () => {
    setVisitError("");
    setVisitsLoading(true);
    try {
      const vs = await fetchAdminVisitStats();
      setVisitStats(vs);
    } catch (err) {
      setVisitError(err.message || "Ziyaretçi verileri alınamadı. Sunucunun güncel olduğundan emin olun.");
    } finally {
      setVisitsLoading(false);
    }
  };

  const loadPharmacies = async () => {
    setError("");
    setIsLoading(true);
    try {
      const res = await fetchAdminPharmacies();
      setData(res);
    } catch (err) {
      setError(err.message || "Veriler yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadPharmacies();
    loadVisits();
  }, []);

  const handleToggleActive = async (item) => {
    setUpdatingId(item.pharmacy_id);
    setError("");
    try {
      await updateAdminPharmacy(item.pharmacy_id, { is_active: !item.is_active });
      await loadPharmacies();
    } catch (err) {
      setError(err.message || "Durum güncellenemedi.");
    } finally {
      setUpdatingId("");
    }
  };

  const handlePlanChange = async (item, newPlan) => {
    setUpdatingId(item.pharmacy_id);
    setError("");
    try {
      await updateAdminPharmacy(item.pharmacy_id, { plan: newPlan });
      await loadPharmacies();
    } catch (err) {
      setError(err.message || "Plan güncellenemedi.");
    } finally {
      setUpdatingId("");
    }
  };

  const handleExtendTrial = async (item) => {
    setUpdatingId(item.pharmacy_id);
    setError("");
    try {
      await updateAdminPharmacy(item.pharmacy_id, { extend_trial_days: 14 });
      await loadPharmacies();
    } catch (err) {
      setError(err.message || "Deneme süresi uzatılamadı.");
    } finally {
      setUpdatingId("");
    }
  };

  const handleDeleteAccount = async (item) => {
    const confirmed = window.confirm(
      `"${item.pharmacy_name}" (${item.email}) hesabı ve bu eczaneye ait TÜM veriler (stok, satış hafızası, yok listesi, grup üyelikleri, notlar) kalıcı olarak silinecek.\n\nBu işlem geri alınamaz. Devam etmek istiyor musunuz?`
    );
    if (!confirmed) return;
    setUpdatingId(item.pharmacy_id);
    setError("");
    setSuccessMsg("");
    try {
      const res = await deleteAdminPharmacy(item.pharmacy_id);
      setSuccessMsg(res.message || "Hesap silindi.");
      await loadPharmacies();
    } catch (err) {
      setError(err.message || "Hesap silinemedi.");
    } finally {
      setUpdatingId("");
    }
  };

  return (
    <div>
      {/* Yönetim Paneli Alt Sekmeleri */}
      <div
        className="panel"
        style={{
          marginBottom: "14px",
          padding: "10px 14px",
          display: "flex",
          gap: "8px",
          alignItems: "center",
          flexWrap: "wrap",
        }}
        role="tablist"
        aria-label="Yönetim paneli sekmeleri"
      >
        <button
          type="button"
          role="tab"
          aria-selected={adminTab === "pharmacies"}
          className={`btn ${adminTab === "pharmacies" ? "btn-primary" : "btn-outline"}`}
          onClick={() => setAdminTab("pharmacies")}
        >
          Üye Eczaneler
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={adminTab === "analytics"}
          className={`btn ${adminTab === "analytics" ? "btn-primary" : "btn-outline"}`}
          onClick={() => {
            setAdminTab("analytics");
            loadVisits();
          }}
        >
          Analiz (Site Ziyaretleri)
        </button>
      </div>

      {adminTab === "analytics" ? (
        <section className="panel" aria-label="Site Ziyaret Analizi">
          <div className="table-header">
            <div>
              <h2 className="table-title">Site Ziyaret Analizi</h2>
              <span className="card-hint">
                Anonim cihaz anahtarı üzerinden günlük, haftalık ve toplam ziyaret sayıları.
              </span>
            </div>
            <button type="button" className="btn btn-outline" onClick={loadVisits} disabled={visitsLoading}>
              {visitsLoading ? "Yenileniyor..." : "Yenile"}
            </button>
          </div>

          {visitError && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: "14px" }}>
              <strong>Hata:</strong> {visitError}
            </div>
          )}

          <div className="summary-grid" aria-label="Ziyaretçi İstatistikleri">
            <div className="summary-card navy">
              <span className="card-label">Bugünkü Ziyaret</span>
              <span className="card-value">{visitStats ? visitStats.today_visits : (visitsLoading ? "..." : 0)}</span>
              <span className="card-hint">Günlük tekil cihaz</span>
            </div>
            <div className="summary-card amber">
              <span className="card-label">Son 7 Gün</span>
              <span className="card-value">{visitStats ? visitStats.week_visits : (visitsLoading ? "..." : 0)}</span>
              <span className="card-hint">Haftalık ziyaret</span>
            </div>
            <div className="summary-card green">
              <span className="card-label">Toplam Ziyaret</span>
              <span className="card-value">{visitStats ? visitStats.total_visits : (visitsLoading ? "..." : 0)}</span>
              <span className="card-hint">Gün bazlı toplam</span>
            </div>
            <div className="summary-card navy">
              <span className="card-label">Tekil Cihaz</span>
              <span className="card-value">{visitStats ? visitStats.unique_visitors : (visitsLoading ? "..." : 0)}</span>
              <span className="card-hint">Anonim tarayıcı</span>
            </div>
          </div>

          <p className="card-hint" style={{ marginTop: "14px", marginBottom: 0 }}>
            Her ziyaretçi tarayıcıda oluşturulan anonim bir anahtarla günde 1 kez sayılır; IP adresi veya kişisel bilgi tutulmaz.
          </p>
        </section>
      ) : (
        <>
          <section className="summary-grid" aria-label="Yönetici Özeti">
            <div className="summary-card navy">
              <span className="card-label">Toplam Üye Eczane</span>
              <span className="card-value">{data ? data.total_count : 0}</span>
              <span className="card-hint">Sisteme kayıtlı tüm hesaplar</span>
            </div>

            <div className="summary-card green">
              <span className="card-label">Aktif Eczaneler</span>
              <span className="card-value">{data ? data.active_count : 0}</span>
              <span className="card-hint">Sistemi kullanabilenler</span>
            </div>

            <div className="summary-card red">
              <span className="card-label">Pasif / Durdurulan</span>
              <span className="card-value">{data ? data.inactive_count : 0}</span>
              <span className="card-hint">Erişimi kapatılan hesaplar</span>
            </div>
          </section>

          {error && (
            <div className="alert alert-error" role="alert">
              <strong>Hata:</strong> {error}
            </div>
          )}
          {successMsg && (
            <div className="alert alert-success" role="status">
              {successMsg}
            </div>
          )}

          <section className="panel" aria-label="Üye Eczane Listesi">
            <div className="table-header">
              <div>
                <h2 className="table-title">Üye Eczaneler &amp; Abonelik Yönetimi</h2>
                <span className="card-hint">
                  Yeni kayıt olan eczaneler otomatik 14 günlük deneme ile başlar. Buradan süre uzatabilir, plan değiştirebilir veya erişimi kapatabilirsiniz.
                </span>
              </div>

              <button type="button" className="btn btn-outline" onClick={loadPharmacies} disabled={isLoading}>
                {isLoading ? "Yenileniyor..." : "Listeyi Yenile"}
              </button>
            </div>

            {isLoading && !data ? (
              <p className="card-hint">Üye eczaneler yükleniyor...</p>
            ) : !data || data.pharmacies.length === 0 ? (
              <p className="card-hint">Henüz kayıtlı eczane bulunmuyor.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Eczane Adı</th>
                      <th>Yetkili</th>
                      <th>E-posta</th>
                      <th>GLN</th>
                      <th>Plan</th>
                      <th>Kalan Deneme</th>
                      <th>Durum</th>
                      <th style={{ textAlign: "center" }}>İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.pharmacies.map((item) => (
                      <tr key={item.pharmacy_id}>
                        <td style={{ fontWeight: 600 }}>
                          {item.pharmacy_name}
                          {item.role === "admin" && (
                            <span className="stock-badge neutral" style={{ marginLeft: "6px" }}>
                              Yönetici
                            </span>
                          )}
                        </td>
                        <td>{item.full_name}</td>
                        <td className="mono">{item.email}</td>
                        <td className="mono">{item.gln_number || "-"}</td>
                        <td>
                          <select
                            value={item.plan}
                            disabled={updatingId === item.pharmacy_id}
                            onChange={(e) => handlePlanChange(item, e.target.value)}
                            style={{ padding: "5px 8px", borderRadius: "6px", border: "1px solid var(--border)" }}
                          >
                            <option value="trial">Deneme (14g)</option>
                            <option value="standard">Standart</option>
                            <option value="pro">Pro</option>
                          </select>
                        </td>
                        <td>
                          {item.plan === "trial" && item.trial_days_left !== null ? (
                            <span className={`stock-badge ${item.trial_days_left <= 3 ? "zero" : "low"}`}>
                              {item.trial_days_left} gün
                            </span>
                          ) : (
                            <span className="stock-badge neutral">-</span>
                          )}
                        </td>
                        <td>
                          <span className={`stock-badge ${item.is_active ? "ok" : "zero"}`}>
                            {item.is_active ? "Aktif" : "Pasif"}
                          </span>
                        </td>
                        <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "5px 10px", fontSize: "0.78rem", marginRight: "6px" }}
                            disabled={updatingId === item.pharmacy_id}
                            onClick={() => handleExtendTrial(item)}
                          >
                            +14 Gün
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "5px 10px", fontSize: "0.78rem", marginRight: "6px" }}
                            disabled={updatingId === item.pharmacy_id}
                            onClick={() => handleToggleActive(item)}
                          >
                            {item.is_active ? "Durdur" : "Aç"}
                          </button>
                          {item.role !== "admin" && (
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: "5px 10px", fontSize: "0.78rem", color: "#b91c1c", borderColor: "#fecaca" }}
                              disabled={updatingId === item.pharmacy_id}
                              onClick={() => handleDeleteAccount(item)}
                            >
                              Sil
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
