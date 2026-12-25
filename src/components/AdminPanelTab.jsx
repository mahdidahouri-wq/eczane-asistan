import React, { useEffect, useState } from "react";
import { deleteAdminPharmacy, fetchAdminPharmacies, fetchAdminVisitStats, updateAdminPharmacy } from "../api/adminApi";

export default function AdminPanelTab() {
  const [data, setData] = useState(null);
  const [visitStats, setVisitStats] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [updatingId, setUpdatingId] = useState("");

  const loadPharmacies = async () => {
    setError("");
    setIsLoading(true);
    try {
      const [res, vs] = await Promise.all([
        fetchAdminPharmacies(),
        fetchAdminVisitStats().catch(() => null),
      ]);
      setData(res);
      if (vs) setVisitStats(vs);
    } catch (err) {
      setError(err.message || "Veriler yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadPharmacies();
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
      {visitStats && (
        <section className="summary-grid" aria-label="Ziyaretçi İstatistikleri" style={{ marginBottom: "14px" }}>
          <div className="summary-card navy">
            <span className="card-label">Bugünkü Ziyaret</span>
            <span className="card-value">{visitStats.today_visits}</span>
            <span className="card-hint">Günlük tekil cihaz</span>
          </div>
          <div className="summary-card amber">
            <span className="card-label">Son 7 Gün</span>
            <span className="card-value">{visitStats.week_visits}</span>
            <span className="card-hint">Haftalık ziyaret</span>
          </div>
          <div className="summary-card green">
            <span className="card-label">Toplam Ziyaret</span>
            <span className="card-value">{visitStats.total_visits}</span>
            <span className="card-hint">Gün bazlı toplam</span>
          </div>
          <div className="summary-card navy">
            <span className="card-label">Tekil Cihaz</span>
            <span className="card-value">{visitStats.unique_visitors}</span>
            <span className="card-hint">Anonim tarayıcı</span>
          </div>
        </section>
      )}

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
                        style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--border)" }}
                      >
                        <option value="trial">Deneme (14 Gün)</option>
                        <option value="standard">Standart</option>
                        <option value="pro">Pro</option>
                      </select>
                    </td>
                    <td>
                      {item.role === "admin" || item.plan !== "trial" || item.trial_days_left === null ? (
                        <span className="card-hint">-</span>
                      ) : item.trial_days_left === 0 ? (
                        <span className="stock-badge zero">Süresi Doldu</span>
                      ) : (
                        <span className="stock-badge neutral">{item.trial_days_left} gün</span>
                      )}
                    </td>
                    <td>
                      <span className={`stock-badge ${item.is_active ? "recommended" : "zero"}`}>
                        {item.is_active ? "Aktif" : "Pasif"}
                      </span>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      {item.role !== "admin" ? (
                        <div style={{ display: "inline-flex", gap: "6px", flexWrap: "wrap", justifyContent: "center" }}>
                          {item.plan === "trial" && (
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: "6px 10px", fontSize: "0.82rem" }}
                              disabled={updatingId === item.pharmacy_id}
                              onClick={() => handleExtendTrial(item)}
                            >
                              +14 Gün Uzat
                            </button>
                          )}
                          <button
                            type="button"
                            className={`btn ${item.is_active ? "btn-danger" : "btn-success"}`}
                            style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                            disabled={updatingId === item.pharmacy_id}
                            onClick={() => handleToggleActive(item)}
                          >
                            {item.is_active ? "Pasif Yap" : "Aktif Et"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "6px 10px", fontSize: "0.82rem", color: "#DC2626", borderColor: "#FCA5A5" }}
                            disabled={updatingId === item.pharmacy_id}
                            onClick={() => handleDeleteAccount(item)}
                          >
                            Hesabı Sil
                          </button>
                        </div>
                      ) : (
                        <span className="card-hint">Ana Hesap</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
