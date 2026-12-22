import React, { useMemo, useRef, useState } from "react";
import { analyzePreseasonInvestment } from "../api/stockApi";

const SEASON_OPTIONS = [
  { key: "winter", label: "Kış", monthsLabel: "Ara, Oca, Şub" },
  { key: "spring", label: "İlkbahar", monthsLabel: "Mar, Nis, May" },
  { key: "summer", label: "Yaz", monthsLabel: "Haz, Tem, Ağu" },
  { key: "autumn", label: "Sonbahar", monthsLabel: "Eyl, Eki, Kas" },
];

function formatTl(value) {
  const num = Number(value || 0);
  return `₺${Math.round(num).toLocaleString("tr-TR")}`;
}

function getDefaultUpcomingSeason() {
  const m = new Date().getMonth() + 1;
  if (m >= 9 && m <= 11) return "winter";
  if (m === 12 || m <= 2) return "spring";
  if (m >= 3 && m <= 5) return "summer";
  return "autumn";
}

export default function PreSeasonPanel() {
  const [season, setSeason] = useState(getDefaultUpcomingSeason);
  const [file, setFile] = useState(null);
  const [budgetTl, setBudgetTl] = useState(150000);
  const [expectedHikePct, setExpectedHikePct] = useState(20);
  const [coverageDays, setCoverageDays] = useState(90);
  const [defaultUnitCost, setDefaultUnitCost] = useState(120);
  const [minMonthlySales, setMinMonthlySales] = useState(3);
  const [minPeakRatio, setMinPeakRatio] = useState(1.25);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [search, setSearch] = useState("");
  const fileInputRef = useRef(null);

  const handleRun = async (overrideFile = undefined) => {
    setError("");
    setIsLoading(true);
    try {
      const targetFile = overrideFile === undefined ? file : overrideFile;
      const res = await analyzePreseasonInvestment({
        file: targetFile,
        season,
        budgetTl,
        expectedHikePct,
        coverageDays,
        defaultUnitCost,
        minMonthlySales,
        minPeakRatio,
      });
      setResult(res);
    } catch (err) {
      setError(err.message || "Analiz yapılamadı.");
    } finally {
      setIsLoading(false);
    }
  };

  const filteredItems = useMemo(() => {
    const list = result?.items || [];
    const q = search.trim().toLocaleLowerCase("tr-TR");
    if (!q) return list;
    return list.filter(
      (it) =>
        (it.product_name || "").toLocaleLowerCase("tr-TR").includes(q) ||
        (it.barcode || "").toLocaleLowerCase("tr-TR").includes(q)
    );
  }, [result, search]);

  const s = result?.summary;
  const stockHint = (() => {
    if (!s) return "";
    if (s.stock_source === "file") {
      return `Güncel stok: Yüklenen dosyadan (${s.stock_matched_count} ürün)`;
    }
    if (s.stock_source === "sister_snapshot") {
      return `Güncel stok: Kardeş Eczaneler (${s.stock_matched_count}/${s.sister_stock_total_count} ürün eşleşti)`;
    }
    return "Güncel stok: Bulunamadı (0 kabul edildi)";
  })();

  return (
    <>
      <section className="panel" aria-label="Sezon Öncesi Yatırım Fırsatları">
        <h2 className="table-title" style={{ marginBottom: "6px" }}>
          Sezon Öncesi Yatırım Fırsatları
        </h2>
        <p style={{ margin: "0 0 14px", fontSize: "0.86rem", color: "var(--text-muted)" }}>
          Hedef sezonda satışı belirgin artan ürünleri çıkarır. Dosya yüklerseniz veriyi ve stoğu dosyadan alır; yüklemezseniz{" "}
          <strong>Yıllık Satış Hafızası</strong> kullanılır ve güncel stok <strong>Kardeş Eczaneler</strong> verisinden düşülür.
        </p>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "14px" }}>
          {SEASON_OPTIONS.map((opt) => {
            const active = season === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSeason(opt.key)}
                style={{
                  padding: "8px 14px",
                  borderRadius: "10px",
                  border: `1.5px solid ${active ? "var(--navy)" : "var(--border)"}`,
                  background: active ? "var(--navy)" : "var(--white)",
                  color: active ? "#ffffff" : "var(--text)",
                  fontWeight: 600,
                  fontSize: "0.85rem",
                  cursor: "pointer",
                }}
              >
                {opt.label}{" "}
                <span style={{ opacity: active ? 0.85 : 0.65, fontSize: "0.78rem" }}>
                  ({opt.monthsLabel})
                </span>
              </button>
            );
          })}
        </div>

        <div className="sales-controls">
          <div className="control-group">
            <label htmlFor="ps-budget">Hedef Bütçe (TL)</label>
            <input
              id="ps-budget"
              type="number"
              min={0}
              step={5000}
              value={budgetTl}
              onChange={(e) => setBudgetTl(Number(e.target.value) || 0)}
            />
          </div>
          <div className="control-group">
            <label htmlFor="ps-hike">Beklenen Kazanç / Zam (%)</label>
            <input
              id="ps-hike"
              type="number"
              min={0}
              max={200}
              step={1}
              value={expectedHikePct}
              onChange={(e) => setExpectedHikePct(Number(e.target.value) || 0)}
            />
          </div>
          <div className="control-group">
            <label htmlFor="ps-days">Stok Süresi (Gün)</label>
            <select
              id="ps-days"
              value={coverageDays}
              onChange={(e) => setCoverageDays(Number(e.target.value))}
            >
              <option value={30}>30 Günlük</option>
              <option value={60}>60 Günlük</option>
              <option value={90}>90 Günlük (Tüm Sezon)</option>
              <option value={120}>120 Günlük</option>
            </select>
          </div>
          <div className="control-group">
            <label htmlFor="ps-cost">Varsayılan Kutu Maliyeti (TL)</label>
            <input
              id="ps-cost"
              type="number"
              min={1}
              step={10}
              value={defaultUnitCost}
              onChange={(e) => setDefaultUnitCost(Number(e.target.value) || 120)}
            />
          </div>
          <div className="control-group">
            <label htmlFor="ps-min-sales">Min. Sezonluk Satış / Ay</label>
            <select
              id="ps-min-sales"
              value={minMonthlySales}
              onChange={(e) => setMinMonthlySales(Number(e.target.value))}
            >
              <option value={1}>En az 1 kutu/ay</option>
              <option value={3}>En az 3 kutu/ay</option>
              <option value={5}>En az 5 kutu/ay</option>
              <option value={10}>En az 10 kutu/ay</option>
            </select>
          </div>
          <div className="control-group">
            <label htmlFor="ps-ratio">Min. Sezon Artış Katı</label>
            <select
              id="ps-ratio"
              value={minPeakRatio}
              onChange={(e) => setMinPeakRatio(Number(e.target.value))}
            >
              <option value={1.0}>Tümü (1.0x ve üzeri)</option>
              <option value={1.25}>1.25x (Önerilen)</option>
              <option value={1.5}>1.5x (Belirgin sezonluk)</option>
              <option value={2.0}>2.0x (Güçlü pik ürünler)</option>
            </select>
          </div>
        </div>

        <div className="action-bar">
          <div className="file-meta">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.pdf"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                setFile(f);
                if (f) handleRun(f);
                e.target.value = "";
              }}
            />
            {file ? (
              <>
                Seçili dosya: <strong>{file.name}</strong>{" "}
                <button
                  type="button"
                  onClick={() => setFile(null)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "var(--red)",
                    cursor: "pointer",
                    fontWeight: 600,
                    padding: "0 4px",
                  }}
                >
                  (Kaldır)
                </button>
              </>
            ) : (
              "Dosya seçilmedi — Yıllık Satış Hafızası + Kardeş Eczaneler stoğu kullanılacak"
            )}
          </div>
          <div className="action-buttons">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={isLoading}
            >
              Excel / PDF Yükle (Opsiyonel)
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleRun()}
              disabled={isLoading}
            >
              {isLoading
                ? "Hesaplanıyor..."
                : file
                  ? "Dosyayla Hesapla"
                  : "Yıllık Hafızayla Hesapla"}
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div className="alert alert-error" role="alert">
          <strong>Hata:</strong> {error}
        </div>
      )}

      {s && (
        <>
          <section className="summary-grid" aria-label="Sezon Öncesi Yatırım Özeti">
            <div className="summary-card navy">
              <span className="card-label">Kullanılan Bütçe</span>
              <span className="card-value">{formatTl(s.used_budget_tl)}</span>
              <span className="card-hint">
                {s.budget_tl > 0 ? `Hedef bütçe: ${formatTl(s.budget_tl)}` : "Bütçe sınırı yok"}
              </span>
            </div>
            <div className="summary-card green">
              <span className="card-label">Tahmini Sezon Kârı</span>
              <span className="card-value">{formatTl(s.estimated_total_profit_tl)}</span>
              <span className="card-hint">%{s.expected_hike_pct} beklentiyle (maliyet bazlı)</span>
            </div>
            <div className="summary-card amber">
              <span className="card-label">Önerilen Ürün / Kutu</span>
              <span className="card-value">
                {s.total_products} / {s.total_recommended_boxes}
              </span>
              <span className="card-hint">{s.season_label} sezonu hazırlık planı</span>
            </div>
          </section>

          <section className="panel">
            <div className="table-header">
              <div>
                <h3 className="table-title">{s.season_label} Sezonu Öncesi Önerilen Ürünler</h3>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "4px" }}>
                  Kaynak: {s.data_source === "file" ? s.filename : "Yıllık Satış Hafızası"} • {stockHint}
                  {s.skipped_stocked_count > 0 && ` • Stoğu yeterli ${s.skipped_stocked_count} ürün atlandı`}
                </div>
              </div>
              <input
                type="search"
                className="search-input"
                placeholder="Barkod veya ürün ara..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            {filteredItems.length === 0 ? (
              <div className="alert alert-warning" style={{ marginBottom: 0 }}>
                Seçilen filtrelere uygun sezon öncesi yatırım fırsatı bulunamadı.{" "}
                <strong>Min. Sezon Artış Katı</strong> veya <strong>Min. Sezonluk Satış</strong> değerini düşürmeyi deneyebilirsiniz.
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Barkod</th>
                      <th>Ürün Adı</th>
                      <th>Sezon/Ay</th>
                      <th>Diğer Ay</th>
                      <th>Artış</th>
                      <th>Stok</th>
                      <th>Öneri</th>
                      <th>Bütçe</th>
                      <th>Tahmini Kâr</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredItems.map((it, idx) => (
                      <tr key={`${it.barcode}-${idx}`}>
                        <td className="mono">{it.barcode}</td>
                        <td>{it.product_name}</td>
                        <td>{it.seasonal_monthly_avg}</td>
                        <td>{it.offseason_monthly_avg !== null ? it.offseason_monthly_avg : "-"}</td>
                        <td>
                          {it.seasonality_ratio !== null ? (
                            <span className="stock-badge recommended">
                              {it.seasonality_ratio >= 9.99 ? "Sadece sezon" : `${it.seasonality_ratio}x`}
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                        <td>{it.current_stock !== null ? it.current_stock : "-"}</td>
                        <td>
                          <span className="stock-badge recommended">{it.recommended_qty}</span>
                        </td>
                        <td>{formatTl(it.allocated_budget_tl)}</td>
                        <td style={{ color: "var(--green)", fontWeight: 700 }}>
                          +{formatTl(it.estimated_profit_tl)}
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
    </>
  );
}
