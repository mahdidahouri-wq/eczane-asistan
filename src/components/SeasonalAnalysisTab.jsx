import React, { useEffect, useMemo, useState } from "react";
import {
  analyzeSeasonalSales,
  deleteLatestSeasonalAnalysis,
  downloadSeasonalExcel,
  fetchLatestSeasonalAnalysis,
} from "../api/stockApi";

const SEASONS = [
  { key: "winter", label: "Kış", months: "Aralık – Ocak – Şubat" },
  { key: "spring", label: "İlkbahar", months: "Mart – Nisan – Mayıs" },
  { key: "summer", label: "Yaz", months: "Haziran – Temmuz – Ağustos" },
  { key: "autumn", label: "Sonbahar", months: "Eylül – Ekim – Kasım" },
];

const SEASON_TAG_MAP = {
  winter: "Kışlık",
  spring: "İlkbaharlık",
  summer: "Yazlık",
  autumn: "Sonbaharlık",
};

const TAG_STYLE = {
  Kışlık: { bg: "#dbeafe", color: "#1d4ed8" },
  İlkbaharlık: { bg: "#dcfce7", color: "#15803d" },
  Yazlık: { bg: "#fef3c7", color: "#b45309" },
  Sonbaharlık: { bg: "#ffedd5", color: "#c2410c" },
  Sabit: { bg: "#f1f5f9", color: "#475569" },
};

function _currentSeasonKey() {
  const m = new Date().getMonth() + 1;
  if (m === 12 || m <= 2) return "winter";
  if (m <= 5) return "spring";
  if (m <= 8) return "summer";
  return "autumn";
}

export default function SeasonalAnalysisTab() {
  const [files, setFiles] = useState({ winter: null, spring: null, summer: null, autumn: null });
  const [targetSeason, setTargetSeason] = useState(_currentSeasonKey());
  const [targetDays, setTargetDays] = useState(30);
  const [safetyMultiplier, setSafetyMultiplier] = useState(1.0);
  const [filterTag, setFilterTag] = useState("all");
  const [search, setSearch] = useState("");

  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState(null);
  const [savedAt, setSavedAt] = useState(null);

  useEffect(() => {
    let active = true;
    fetchLatestSeasonalAnalysis()
      .then((data) => {
        if (!active || !data?.found || !data.result) return;
        setReport(data.result);
        setSavedAt(data.updated_at || null);
        if (data.params) {
          if (data.params.target_season) setTargetSeason(data.params.target_season);
          if (data.params.target_days != null) setTargetDays(Number(data.params.target_days));
          if (data.params.safety_multiplier != null) setSafetyMultiplier(Number(data.params.safety_multiplier));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const selectedCount = useMemo(
    () => Object.values(files).filter(Boolean).length,
    [files]
  );

  const handleAnalyze = async () => {
    if (selectedCount < 2) {
      setError("Lütfen karşılaştırma için en az 2 mevsim Excel dosyası seçin (ör. Kış ve Yaz).");
      return;
    }
    setError("");
    setIsLoading(true);
    try {
      const data = await analyzeSeasonalSales(files, targetSeason, targetDays, safetyMultiplier);
      setReport(data);
      setSavedAt(new Date().toISOString());
    } catch (err) {
      setError(err.message || "Mevsimsel analiz yapılamadı.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleExport = async () => {
    if (!filteredItems.length) return;
    setError("");
    setIsExporting(true);
    try {
      await downloadSeasonalExcel(filteredItems);
    } catch (err) {
      setError(err.message || "Excel dosyası indirilemedi.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleClear = async () => {
    setError("");
    setIsClearing(true);
    try {
      await deleteLatestSeasonalAnalysis();
      setReport(null);
      setSavedAt(null);
      setFiles({ winter: null, spring: null, summer: null, autumn: null });
    } catch (err) {
      setError(err.message || "Kayıtlı mevsimsel analiz temizlenemedi.");
    } finally {
      setIsClearing(false);
    }
  };

  const filteredItems = useMemo(() => {
    const items = report?.items || [];
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (filterTag === "seasonal" && !it.is_seasonal) return false;
      if (filterTag !== "all" && filterTag !== "seasonal" && it.season_tag !== filterTag) return false;
      if (q && !`${it.product_name} ${it.barcode}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [report, filterTag, search]);

  const summary = report?.summary;
  const loadedSeasons = summary?.seasons_loaded || [];

  return (
    <div>
      {summary && (
        <section className="summary-grid" aria-label="Mevsimsel Analiz Özeti">
          <div className="summary-card navy">
            <span className="card-label">Mevsimsel Ürün (≥1,5x fark)</span>
            <span className="card-value">{summary.seasonal_products_count}</span>
            <span className="card-hint">Toplam {summary.total_products} ürün içinde</span>
          </div>
          <div className="summary-card amber">
            <span className="card-label">Yazlık / İlkbaharlık</span>
            <span className="card-value">
              {summary.summer_count} / {summary.spring_count}
            </span>
            <span className="card-hint">Sıcak dönemde artan ürünler</span>
          </div>
          <div className="summary-card red">
            <span className="card-label">Kışlık / Sonbaharlık</span>
            <span className="card-value">
              {summary.winter_count} / {summary.autumn_count}
            </span>
            <span className="card-hint">Soğuk dönemde artan ürünler</span>
          </div>
          <div className="summary-card green">
            <span className="card-label">Sabit Giden Ürün</span>
            <span className="card-value">{summary.stable_count}</span>
            <span className="card-hint">Yıl boyu benzer hız</span>
          </div>
        </section>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          <strong>Uyarı:</strong> {error}
        </div>
      )}

      <section className="panel" aria-label="4 Mevsim Satış Dosyası Yükleme">
        <h2 className="table-title" style={{ marginBottom: "6px" }}>
          4 Mevsim Satış Analizi ve Hedef Stok Önerisi
        </h2>
        <p className="card-hint" style={{ marginTop: 0, marginBottom: "16px" }}>
          Her mevsimin 3 aylık satış Excel&apos;ini yükleyin (en az 2 mevsim yeterli). Sonuçlar veritabanına kaydedilir ve yıllık ortalama yerine seçtiğiniz hedef mevsime göre stok önerilir.
        </p>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: "12px",
            marginBottom: "16px",
          }}
        >
          {SEASONS.map((s) => (
            <label
              key={s.key}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "6px",
                padding: "12px",
                borderRadius: "10px",
                border: files[s.key] ? "1.5px solid #16a34a" : "1.5px dashed #cbd5e1",
                background: files[s.key] ? "#f0fdf4" : "#f8fafc",
                cursor: "pointer",
              }}
            >
              <span style={{ fontWeight: 700, fontSize: "14px", color: "#0f172a" }}>{s.label}</span>
              <span style={{ fontSize: "12px", color: "#64748b" }}>{s.months}</span>
              <input
                type="file"
                accept=".xlsx,.xls"
                style={{ fontSize: "12px", marginTop: "4px" }}
                disabled={isLoading}
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setFiles((prev) => ({ ...prev, [s.key]: f }));
                }}
              />
              {files[s.key] && (
                <span style={{ fontSize: "11px", color: "#15803d", fontWeight: 600 }}>
                  Seçildi: {files[s.key].name}
                </span>
              )}
            </label>
          ))}
        </div>

        <div className="sales-controls" style={{ marginBottom: "14px" }}>
          <div className="control-group">
            <label htmlFor="sea-target">Hedef Mevsim</label>
            <select
              id="sea-target"
              value={targetSeason}
              onChange={(e) => setTargetSeason(e.target.value)}
              disabled={isLoading}
            >
              {SEASONS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label} ({s.months})
                </option>
              ))}
            </select>
          </div>

          <div className="control-group">
            <label htmlFor="sea-days">Hedef Stok Süresi</label>
            <select
              id="sea-days"
              value={targetDays}
              onChange={(e) => setTargetDays(Number(e.target.value))}
              disabled={isLoading}
            >
              <option value={15}>15 Günlük Stok</option>
              <option value={30}>30 Günlük Stok (1 Ay)</option>
              <option value={45}>45 Günlük Stok</option>
              <option value={60}>60 Günlük Stok (2 Ay)</option>
            </select>
          </div>

          <div className="control-group">
            <label htmlFor="sea-safety">Güvenlik Payı</label>
            <select
              id="sea-safety"
              value={safetyMultiplier}
              onChange={(e) => setSafetyMultiplier(Number(e.target.value))}
              disabled={isLoading}
            >
              <option value={1.0}>Standart (%0)</option>
              <option value={1.1}>+%10 Güvenlik Payı</option>
              <option value={1.2}>+%20 Geçiş Payı</option>
            </select>
          </div>
        </div>

        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleAnalyze}
            disabled={isLoading || selectedCount < 2}
          >
            {isLoading ? "Analiz Ediliyor..." : `Mevsimsel Analiz Yap (${selectedCount}/4 dosya)`}
          </button>
          {savedAt && (
            <span className="card-hint" style={{ margin: 0 }}>
              Veritabanında kayıtlı (Hedef: <strong>{SEASON_TAG_MAP[summary?.target_season] || summary?.target_season}</strong>)
            </span>
          )}
        </div>
      </section>

      {report && (
        <section className="panel" aria-label="Mevsimsel Analiz Sonuçları">
          <div className="table-header" style={{ flexWrap: "wrap", gap: "10px" }}>
            <div>
              <h2 className="table-title">Mevsimsel Karşılaştırma ve Stok Önerisi</h2>
              <span className="card-hint">
                Gösterilen: {filteredItems.length} ürün • Hedef: {SEASON_TAG_MAP[summary.target_season] || summary.target_season} ({summary.target_days} günlük)
              </span>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <input
                type="text"
                placeholder="Ürün veya barkod ara..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ padding: "7px 10px", borderRadius: "8px", border: "1px solid #cbd5e1", fontSize: "13px" }}
              />
              <button
                type="button"
                className="btn btn-success"
                onClick={handleExport}
                disabled={isExporting || filteredItems.length === 0}
              >
                {isExporting ? "Hazırlanıyor..." : "Excel İndir (.xlsx)"}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleClear}
                disabled={isClearing}
              >
                {isClearing ? "Siliniyor..." : "Temizle"}
              </button>
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "12px" }}>
            {[
              { id: "all", label: "Tümü" },
              { id: "seasonal", label: "Mevsimsel (≥1,5x)" },
              { id: "Kışlık", label: "Kışlık" },
              { id: "İlkbaharlık", label: "İlkbaharlık" },
              { id: "Yazlık", label: "Yazlık" },
              { id: "Sonbaharlık", label: "Sonbaharlık" },
              { id: "Sabit", label: "Sabit" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterTag(f.id)}
                style={{
                  padding: "5px 12px",
                  fontSize: "12px",
                  fontWeight: 600,
                  borderRadius: "999px",
                  border: "1px solid #cbd5e1",
                  cursor: "pointer",
                  background: filterTag === f.id ? "#1e3a5f" : "#ffffff",
                  color: filterTag === f.id ? "#ffffff" : "#334155",
                }}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="table-wrap">
            <table style={{ fontSize: "13px" }}>
              <thead>
                <tr>
                  <th style={{ padding: "10px 8px" }}>Ürün Adı</th>
                  {loadedSeasons.includes("winter") && <th style={{ textAlign: "center", padding: "10px 6px" }}>Kış/Ay</th>}
                  {loadedSeasons.includes("spring") && <th style={{ textAlign: "center", padding: "10px 6px" }}>İlkb./Ay</th>}
                  {loadedSeasons.includes("summer") && <th style={{ textAlign: "center", padding: "10px 6px" }}>Yaz/Ay</th>}
                  {loadedSeasons.includes("autumn") && <th style={{ textAlign: "center", padding: "10px 6px" }}>Sonb./Ay</th>}
                  <th style={{ textAlign: "center", padding: "10px 6px" }}>Yıllık Ort.</th>
                  <th style={{ textAlign: "center", padding: "10px 6px" }}>Etiket</th>
                  <th style={{ textAlign: "center", padding: "10px 6px" }}>Hedef Öneri</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((it, idx) => {
                  const st = TAG_STYLE[it.season_tag] || TAG_STYLE.Sabit;
                  return (
                    <tr key={`${it.barcode}-${it.product_name}-${idx}`}>
                      <td style={{ padding: "8px 8px", maxWidth: "240px" }}>{it.product_name}</td>
                      {loadedSeasons.includes("winter") && (
                        <td style={{ textAlign: "center", padding: "8px 6px" }}>{it.winter_monthly ?? "-"}</td>
                      )}
                      {loadedSeasons.includes("spring") && (
                        <td style={{ textAlign: "center", padding: "8px 6px" }}>{it.spring_monthly ?? "-"}</td>
                      )}
                      {loadedSeasons.includes("summer") && (
                        <td style={{ textAlign: "center", padding: "8px 6px" }}>{it.summer_monthly ?? "-"}</td>
                      )}
                      {loadedSeasons.includes("autumn") && (
                        <td style={{ textAlign: "center", padding: "8px 6px" }}>{it.autumn_monthly ?? "-"}</td>
                      )}
                      <td style={{ textAlign: "center", padding: "8px 6px", fontWeight: 600 }}>
                        {it.annual_monthly_avg}
                      </td>
                      <td style={{ textAlign: "center", padding: "8px 6px" }}>
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: 700,
                            padding: "3px 8px",
                            borderRadius: "999px",
                            background: st.bg,
                            color: st.color,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {it.season_tag}
                        </span>
                      </td>
                      <td style={{ textAlign: "center", padding: "8px 6px" }}>
                        <span className="stock-badge recommended">{it.recommended_qty}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
