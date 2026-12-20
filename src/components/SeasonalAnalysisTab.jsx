import React, { useEffect, useMemo, useRef, useState } from "react";
import { fetchSeasonalPlanFromMemory } from "../api/historyApi";

const MONTHS = [
  { num: 1, label: "Ocak", short: "Oca" },
  { num: 2, label: "Şubat", short: "Şub" },
  { num: 3, label: "Mart", short: "Mar" },
  { num: 4, label: "Nisan", short: "Nis" },
  { num: 5, label: "Mayıs", short: "May" },
  { num: 6, label: "Haziran", short: "Haz" },
  { num: 7, label: "Temmuz", short: "Tem" },
  { num: 8, label: "Ağustos", short: "Ağu" },
  { num: 9, label: "Eylül", short: "Eyl" },
  { num: 10, label: "Ekim", short: "Eki" },
  { num: 11, label: "Kasım", short: "Kas" },
  { num: 12, label: "Aralık", short: "Ara" },
];

const SEASON_PRESETS = [
  { key: "winter", label: "Kış (Ara–Oca–Şub)", months: [12, 1, 2] },
  { key: "spring", label: "İlkbahar (Mar–Nis–May)", months: [3, 4, 5] },
  { key: "summer", label: "Yaz (Haz–Tem–Ağu)", months: [6, 7, 8] },
  { key: "autumn", label: "Sonbahar (Eyl–Eki–Kas)", months: [9, 10, 11] },
];

export default function SeasonalAnalysisTab() {
  const [selectedMonths, setSelectedMonths] = useState([12, 1, 2]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [safetyMultiplier, setSafetyMultiplier] = useState(1.0);
  const [search, setSearch] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const selectedLabel = useMemo(() => {
    if (!selectedMonths.length) return "Ay seçmek için tıklayın...";
    const sorted = [...selectedMonths].sort((a, b) => a - b);
    const preset = SEASON_PRESETS.find(
      (p) => p.months.length === sorted.length && [...p.months].sort((a, b) => a - b).every((m, i) => m === sorted[i])
    );
    if (preset) return preset.label;
    return sorted
      .map((m) => MONTHS.find((x) => x.num === m)?.label)
      .filter(Boolean)
      .join(", ");
  }, [selectedMonths]);

  const toggleMonth = (num) => {
    setSelectedMonths((prev) =>
      prev.includes(num) ? prev.filter((m) => m !== num) : [...prev, num].sort((a, b) => a - b)
    );
  };

  const runAnalysis = async (months = selectedMonths, mult = safetyMultiplier, q = search) => {
    if (!months.length) {
      setError("Lütfen en az 1 ay seçin.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const data = await fetchSeasonalPlanFromMemory({
        months,
        safetyMultiplier: mult,
        q,
        limit: 300,
      });
      setResult(data);
    } catch (err) {
      setError(err.message || "Mevsimsel alım önerisi alınamadı.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runAnalysis([12, 1, 2], 1.0, "");
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    setDropdownOpen(false);
    runAnalysis(selectedMonths, safetyMultiplier, search);
  };

  const meta = result?.meta;
  const summary = result?.summary;
  const items = result?.items || [];

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <section className="panel" aria-label="Satış Hafızasından Mevsimsel Analiz">
        <div className="panel-header" style={{ flexDirection: "column", alignItems: "flex-start", gap: "4px" }}>
          <h2 className="table-title" style={{ margin: 0 }}>
            Mevsimsel Analiz ve Hedef Ay Önerisi
          </h2>
          <p className="upload-hint" style={{ margin: 0 }}>
            {meta?.min_date && meta?.max_date
              ? `Hesaplama doğrudan Satış Hafızası verinizden yapılır (${meta.min_date} – ${meta.max_date}, ${meta.months_count} ay). Hangi aylar için alım yapacaksanız aşağıdan seçin.`
              : "Mevsimsel öneriler doğrudan Ana Pano → Satış Hafızası bölümündeki 1 yıllık verinizden hesaplanır."}
          </p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {SEASON_PRESETS.map((preset) => {
              const active =
                preset.months.length === selectedMonths.length &&
                [...preset.months].sort((a, b) => a - b).every((m, i) => m === [...selectedMonths].sort((a, b) => a - b)[i]);
              return (
                <button
                  key={preset.key}
                  type="button"
                  className={`tab-btn ${active ? "active" : ""}`}
                  style={{ border: "1px solid var(--border)" }}
                  onClick={() => {
                    setSelectedMonths([...preset.months]);
                    runAnalysis(preset.months, safetyMultiplier, search);
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "12px",
              alignItems: "end",
            }}
          >
            {/* Multi-select month dropdown */}
            <div ref={dropdownRef} style={{ position: "relative" }}>
              <label style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, marginBottom: "6px" }}>
                Hedef Aylar ({selectedMonths.length} seçili)
              </label>
              <button
                type="button"
                className="search-input"
                onClick={() => setDropdownOpen((o) => !o)}
                style={{
                  width: "100%",
                  textAlign: "left",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  cursor: "pointer",
                  minHeight: "40px",
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {selectedLabel}
                </span>
                <span style={{ marginLeft: "8px", fontSize: "0.8rem" }}>{dropdownOpen ? "▲" : "▼"}</span>
              </button>

              {dropdownOpen && (
                <div
                  style={{
                    position: "absolute",
                    top: "100%",
                    left: 0,
                    right: 0,
                    zIndex: 40,
                    marginTop: "6px",
                    padding: "12px",
                    borderRadius: "10px",
                    background: "var(--white)",
                    border: "1px solid var(--border)",
                    boxShadow: "var(--shadow)",
                  }}
                >
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                      gap: "6px",
                    }}
                  >
                    {MONTHS.map((m) => {
                      const checked = selectedMonths.includes(m.num);
                      return (
                        <label
                          key={m.num}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "6px 8px",
                            borderRadius: "8px",
                            border: `1px solid ${checked ? "var(--navy)" : "var(--border)"}`,
                            background: checked ? "var(--navy-soft)" : "var(--bg)",
                            color: "var(--text)",
                            fontSize: "0.85rem",
                            cursor: "pointer",
                            userSelect: "none",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMonth(m.num)}
                            style={{ margin: 0 }}
                          />
                          <span>{m.label}</span>
                        </label>
                      );
                    })}
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: "10px", gap: "8px" }}>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ padding: "4px 10px", fontSize: "0.8rem" }}
                      onClick={() => setSelectedMonths([])}
                    >
                      Temizle
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: "4px 12px", fontSize: "0.8rem" }}
                      onClick={() => {
                        setDropdownOpen(false);
                        runAnalysis(selectedMonths, safetyMultiplier, search);
                      }}
                    >
                      Uygula
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, marginBottom: "6px" }}>
                Güvenlik Payı
              </label>
              <select
                className="search-input"
                style={{ width: "100%", minHeight: "40px" }}
                value={safetyMultiplier}
                onChange={(e) => setSafetyMultiplier(Number(e.target.value))}
              >
                <option value={1.0}>Standart (%0)</option>
                <option value={1.1}>+%10 Güvenlik Payı</option>
                <option value={1.2}>+%20 Güvenlik Payı</option>
                <option value={1.3}>+%30 Güvenlik Payı</option>
                <option value={1.5}>+%50 Güvenlik Payı</option>
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, marginBottom: "6px" }}>
                Barkod veya İlaç Ara
              </label>
              <input
                type="search"
                className="search-input"
                style={{ width: "100%", minHeight: "40px" }}
                placeholder="Barkod veya ilaç adı..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ minHeight: "40px" }}
              disabled={loading || selectedMonths.length === 0}
            >
              {loading ? "Hesaplanıyor..." : "Öneri Hesapla"}
            </button>
          </div>
        </form>

        {error && (
          <div className="alert alert-error" role="alert" style={{ marginTop: "12px", marginBottom: 0 }}>
            {error}
          </div>
        )}
      </section>

      {summary && (
        <section className="summary-grid" aria-label="Mevsimsel Öneri Özeti">
          <div className="summary-card navy">
            <span className="card-label">Seçili Ay Sayısı</span>
            <span className="card-value">{selectedMonths.length} ay</span>
            <span className="card-hint">{selectedLabel}</span>
          </div>
          <div className="summary-card navy">
            <span className="card-label">Listelenen Ürün</span>
            <span className="card-value">{summary.product_count}</span>
            <span className="card-hint">Seçili aylarda satışı olan</span>
          </div>
          <div className="summary-card amber">
            <span className="card-label">Beklenen Satış</span>
            <span className="card-value">{Number(summary.total_expected_units || 0).toLocaleString("tr-TR")}</span>
            <span className="card-hint">Geçmiş yıl ortalaması (kutu)</span>
          </div>
          <div className="summary-card green">
            <span className="card-label">Önerilen Toplam Alım</span>
            <span className="card-value">{Number(summary.total_recommended_units || 0).toLocaleString("tr-TR")}</span>
            <span className="card-hint">Güvenlik payı dahil (kutu)</span>
          </div>
        </section>
      )}

      <section className="panel" aria-label="Mevsimsel Alım Öneri Listesi">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Barkod</th>
                <th>Ürün Adı</th>
                <th>Mevsim</th>
                <th>Zirve Ay</th>
                <th>Yıllık Aylık Ort.</th>
                <th>Seçili Aylarda Beklenen</th>
                <th>Önerilen Sipariş</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", padding: "24px" }}>
                    Hesaplanıyor...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", padding: "24px" }}>
                    {meta?.is_ready
                      ? "Seçili aylar veya arama için eşleşen ürün bulunamadı."
                      : "Henüz Satış Hafızası yüklenmemiş. Ana Pano → Satış Hafızası üzerinden 1 yıllık rapor yükleyin."}
                  </td>
                </tr>
              ) : (
                items.map((it, idx) => (
                  <tr key={`${it.barcode}-${it.product_name}-${idx}`}>
                    <td className="mono">{it.barcode}</td>
                    <td>{it.product_name}</td>
                    <td>
                      <span className="stock-badge neutral">{it.season_tag}</span>
                    </td>
                    <td>{it.peak_month}</td>
                    <td>{it.annual_monthly_avg}/ay</td>
                    <td>{it.selected_months_expected} kutu</td>
                    <td>
                      <span className="stock-badge recommended">{it.recommended_qty} kutu</span>
                    </td>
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
