import React, { useEffect, useState } from "react";
import {
  fetchAnnualHistoryAnalysis,
  resetSalesHistory,
  uploadSalesHistoryFiles,
} from "../api/historyApi";

const SEASON_TABS = [
  { key: "all", label: "Tümü" },
  { key: "winter", label: "Kışlık" },
  { key: "spring", label: "İlkbaharlık" },
  { key: "summer", label: "Yazlık" },
  { key: "autumn", label: "Sonbaharlık" },
  { key: "stable", label: "Düzenli" },
];

export default function AnnualHistoryTab({ onStatusChange }) {
  const [data, setData] = useState({ meta: null, summary: null, items: [] });
  const [season, setSeason] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [extraFile, setExtraFile] = useState(null);
  const [isUpdating, setIsUpdating] = useState(false);

  const loadData = async (nextSeason = season, nextQuery = search) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetchAnnualHistoryAnalysis({ season: nextSeason, q: nextQuery, limit: 300 });
      setData(res);
      if (onStatusChange && res?.meta) onStatusChange(res.meta);
    } catch (err) {
      setError(err.message || "Satış hafızası yüklenemedi.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData("all", "");
  }, []);

  const handleSearch = (e) => {
    e.preventDefault();
    loadData(season, search);
  };

  const handleSeasonClick = (key) => {
    setSeason(key);
    loadData(key, search);
  };

  const handleAddYearFile = async (e) => {
    e.preventDefault();
    if (!extraFile) return;
    setIsUpdating(true);
    setError("");
    setMessage("");
    try {
      const res = await uploadSalesHistoryFiles(extraFile, null, {
        replace: false,
        requireOneYear: false,
      });
      const warnText = res?.warnings?.length ? ` Uyarılar: ${res.warnings.join(" | ")}` : "";
      setMessage((res.message || "Rapor eklendi ve satış hafızası güncellendi.") + warnText);
      setExtraFile(null);
      await loadData(season, search);
    } catch (err) {
      const msg = err?.message || "";
      if (/failed to fetch/i.test(msg)) {
        setError(
          "Sunucuya ulaşılamadı (bağlantı, CORS veya zaman aşımı). Dosya çok büyükse (.pdf) Excel (.xlsx) olarak dışa aktarıp ya da iki parçaya bölerek yüklemeyi deneyin."
        );
      } else {
        setError(msg || "Dosya eklenemedi.");
      }
    } finally {
      setIsUpdating(false);
    }
  };

  const handleReset = async () => {
    const ok = window.confirm(
      "Kayıtlı tüm yıllık satış hafızası silinecek. Yeniden 1 yıllık rapor yüklemeniz gerekecek. Devam edilsin mi?"
    );
    if (!ok) return;
    setError("");
    setMessage("");
    try {
      await resetSalesHistory();
      setData({ meta: { is_ready: false, months_count: 0 }, summary: null, items: [] });
      if (onStatusChange) onStatusChange({ is_ready: false, months_count: 0 });
    } catch (err) {
      setError(err.message || "Sıfırlama başarısız.");
    }
  };

  const meta = data?.meta;
  const summary = data?.summary;
  const monthlyTotals = summary?.pharmacy_monthly_totals || [];
  const maxMonthAvg = Math.max(1, ...monthlyTotals.map((m) => m.avg_units || 0));

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <section className="panel">
        <div className="panel-header" style={{ flexWrap: "wrap", gap: "10px" }}>
          <div>
            <h2 className="table-title">Yıllık Satış Hafızası</h2>
            <p className="upload-hint" style={{ margin: "4px 0 0 0" }}>
              {meta?.min_date && meta?.max_date
                ? `Kapsam: ${meta.min_date} – ${meta.max_date} (${meta.months_count} ay, ${meta.unique_products} ürün, ${Number(meta.total_units || 0).toLocaleString("tr-TR")} kutu)`
                : "Henüz tarihli satış raporu yüklenmedi."}
            </p>
          </div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-outline" onClick={handleReset}>
              Hafızayı Sıfırla
            </button>
          </div>
        </div>

        {error && (
          <div className="alert-error" role="alert">
            <div className="alert-error-text">{error}</div>
          </div>
        )}
        {message && (
          <div className="alert-warning" role="status">
            <div>{message}</div>
          </div>
        )}

        {summary && (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(125px, 1fr))",
                gap: "10px",
                marginBottom: "14px",
              }}
            >
              <div className="summary-card">
                <div className="summary-label">Toplam Ürün</div>
                <div className="summary-value">{summary.total_products}</div>
              </div>
              <div className="summary-card">
                <div className="summary-label">Kışlık</div>
                <div className="summary-value">{summary.winter_count}</div>
              </div>
              <div className="summary-card">
                <div className="summary-label">İlkbaharlık</div>
                <div className="summary-value">{summary.spring_count}</div>
              </div>
              <div className="summary-card">
                <div className="summary-label">Yazlık</div>
                <div className="summary-value">{summary.summer_count}</div>
              </div>
              <div className="summary-card">
                <div className="summary-label">Sonbaharlık</div>
                <div className="summary-value">{summary.autumn_count}</div>
              </div>
              <div className="summary-card">
                <div className="summary-label">Düzenli</div>
                <div className="summary-value">{summary.stable_count}</div>
              </div>
            </div>

            {monthlyTotals.length > 0 && (
              <div style={{ marginTop: "8px" }}>
                <div style={{ fontWeight: 600, fontSize: "0.9rem", marginBottom: "8px", color: "var(--text)" }}>
                  Eczane Geneli Aylık Ortalama Kutu Satışı
                </div>
                <div
                  className="month-grid-scroll"
                  style={{
                    padding: "8px",
                    borderRadius: "10px",
                    background: "var(--bg)",
                    border: "1px solid var(--border)",
                  }}
                >
                <div
                  className="month-grid-12"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
                    gap: "6px",
                    alignItems: "end",
                    height: "96px",
                  }}
                >
                  {monthlyTotals.map((m) => {
                    const pct = Math.max(4, Math.round(((m.avg_units || 0) / maxMonthAvg) * 100));
                    return (
                      <div
                        key={m.month}
                        title={`${m.label}: ${m.avg_units} kutu/ay`}
                        style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "4px", height: "100%", justifyContent: "flex-end" }}
                      >
                        <div
                          style={{
                            width: "100%",
                            height: `${Math.round(pct * 0.65)}%`,
                            background: "var(--navy)",
                            borderRadius: "4px 4px 0 0",
                          }}
                        />
                        <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{m.label}</span>
                      </div>
                    );
                  })}
                </div>
                </div>
              </div>
            )}
          </>
        )}

        <form
          onSubmit={handleAddYearFile}
          style={{
            display: "flex",
            gap: "10px",
            alignItems: "center",
            flexWrap: "wrap",
            marginTop: "14px",
            padding: "10px 12px",
            borderRadius: "10px",
            background: "var(--navy-soft)",
          }}
        >
          <span style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text)" }}>
            {meta?.has_second_year ? "Ek Dönem Raporu Ekle / Güncelle:" : "2. Yıl (Opsiyonel) Raporu Ekle:"}
          </span>
          <input
            type="file"
            accept=".xlsx,.xls,.pdf"
            onChange={(e) => setExtraFile(e.target.files?.[0] || null)}
          />
          <button type="submit" className="btn btn-primary" disabled={!extraFile || isUpdating}>
            {isUpdating ? "Ekleniyor..." : "Hafızaya Ekle"}
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-header" style={{ flexWrap: "wrap", gap: "10px" }}>
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {SEASON_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                className={`tab-btn ${season === t.key ? "active" : ""}`}
                onClick={() => handleSeasonClick(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSearch} style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <input
              type="search"
              className="search-input"
              placeholder="Barkod veya ilaç adı ara..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button type="submit" className="btn btn-outline">
              Ara
            </button>
          </form>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Barkod</th>
                <th>Ürün Adı</th>
                <th>Mevsim</th>
                <th>Zirve Ay</th>
                <th>Toplam Satış</th>
                <th>Aylık Ort.</th>
                <th>Kış</th>
                <th>İlkbahar</th>
                <th>Yaz</th>
                <th>Sonbahar</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={10} style={{ textAlign: "center", padding: "20px" }}>
                    Yükleniyor...
                  </td>
                </tr>
              ) : (data?.items || []).length === 0 ? (
                <tr>
                  <td colSpan={10} style={{ textAlign: "center", padding: "20px" }}>
                    Eşleşen ürün bulunamadı.
                  </td>
                </tr>
              ) : (
                data.items.map((item, idx) => (
                  <tr key={`${item.barcode}-${item.product_name}-${idx}`}>
                    <td className="mono">{item.barcode}</td>
                    <td>{item.product_name}</td>
                    <td>{item.season_tag}</td>
                    <td>{item.peak_month}</td>
                    <td>{item.total_sold}</td>
                    <td>{item.monthly_avg}/ay</td>
                    <td>{item.winter_avg}</td>
                    <td>{item.spring_avg}</td>
                    <td>{item.summer_avg}</td>
                    <td>{item.autumn_avg}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
