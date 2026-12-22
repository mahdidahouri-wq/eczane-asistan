import React, { useMemo, useRef, useState } from "react";
import { analyzeDeadStock, downloadDeadStockExcel } from "../api/stockApi";

function formatTl(value) {
  return `₺${Math.round(Number(value || 0)).toLocaleString("tr-TR")}`;
}

export default function DeadStockTab() {
  const [file, setFile] = useState(null);
  const [inactiveDays, setInactiveDays] = useState(180);
  const [slowCoverDays, setSlowCoverDays] = useState(180);
  const [defaultUnitCost, setDefaultUnitCost] = useState(120);
  const [altAnnualRatePct, setAltAnnualRatePct] = useState(40);

  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const fileInputRef = useRef(null);

  const handleRun = async (overrideFile = undefined) => {
    setError("");
    setIsLoading(true);
    try {
      const targetFile = overrideFile === undefined ? file : overrideFile;
      const res = await analyzeDeadStock({
        file: targetFile,
        inactiveDays,
        slowCoverDays,
        defaultUnitCost,
        altAnnualRatePct,
      });
      setResult(res);
      setFilter("all");
    } catch (err) {
      setError(err.message || "Analiz yapılamadı.");
    } finally {
      setIsLoading(false);
    }
  };

  const filteredItems = useMemo(() => {
    let list = result?.items || [];
    if (filter === "dead") list = list.filter((x) => x.status === "dead");
    else if (filter === "slow") list = list.filter((x) => x.status === "slow");
    else if (filter === "seasonal") list = list.filter((x) => x.status === "seasonal");
    else if (filter === "sister") list = list.filter((x) => Number(x.sister_demand_monthly || 0) >= 2);

    const q = search.trim().toLocaleLowerCase("tr-TR");
    if (q) {
      list = list.filter(
        (it) =>
          (it.product_name || "").toLocaleLowerCase("tr-TR").includes(q) ||
          (it.barcode || "").toLocaleLowerCase("tr-TR").includes(q)
      );
    }
    return list;
  }, [result, filter, search]);

  const handleExport = async () => {
    if (!filteredItems.length) return;
    setError("");
    setIsExporting(true);
    try {
      await downloadDeadStockExcel(filteredItems);
    } catch (err) {
      setError(err.message || "Excel indirilemedi.");
    } finally {
      setIsExporting(false);
    }
  };

  const s = result?.summary;

  return (
    <>
      <section className="panel" aria-label="Hareketsiz Stok Parametreleri">
        <h2 className="table-title" style={{ marginBottom: "6px" }}>
          Hareketsiz Stok (Ölü Sermaye) Analizi
        </h2>
        <p style={{ margin: "0 0 14px", fontSize: "0.86rem", color: "var(--text-muted)" }}>
          Rafta bekleyip para bağlayan ürünleri tespit eder. Dosya yüklerseniz stok ve satışı dosyadan alır;
          yüklemezseniz güncel stoğu <strong>Kardeş Eczaneler</strong> verisinden, satış hareketini ise{" "}
          <strong>Yıllık Satış Hafızası</strong>ndan çeker. Sezonluk ürünler ayrı etiketlenir.
        </p>

        <div className="sales-controls">
          <div className="control-group">
            <label htmlFor="ds-inactive">Hareketsizlik Eşiği</label>
            <select
              id="ds-inactive"
              value={inactiveDays}
              onChange={(e) => setInactiveDays(Number(e.target.value))}
            >
              <option value={90}>Son 90 gün (3 ay)</option>
              <option value={120}>Son 120 gün (4 ay)</option>
              <option value={180}>Son 180 gün (6 ay)</option>
              <option value={365}>Son 365 gün (1 yıl)</option>
            </select>
          </div>
          <div className="control-group">
            <label htmlFor="ds-slow">Yavaş Stok Sınırı (Eritme)</label>
            <select
              id="ds-slow"
              value={slowCoverDays}
              onChange={(e) => setSlowCoverDays(Number(e.target.value))}
            >
              <option value={90}>≥ 90 gün yeten stok</option>
              <option value={180}>≥ 180 gün yeten stok</option>
              <option value={270}>≥ 270 gün yeten stok</option>
              <option value={365}>≥ 365 gün yeten stok</option>
            </select>
          </div>
          <div className="control-group">
            <label htmlFor="ds-cost">Varsayılan Kutu Maliyeti (TL)</label>
            <input
              id="ds-cost"
              type="number"
              min={1}
              step={10}
              value={defaultUnitCost}
              onChange={(e) => setDefaultUnitCost(Number(e.target.value) || 120)}
            />
          </div>
          <div className="control-group">
            <label htmlFor="ds-rate">Alternatif Getiri (% Yıllık)</label>
            <input
              id="ds-rate"
              type="number"
              min={0}
              max={200}
              step={1}
              value={altAnnualRatePct}
              onChange={(e) => setAltAnnualRatePct(Number(e.target.value) || 0)}
            />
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
              "Dosya seçilmedi — Kardeş Eczaneler güncel stoğu + Yıllık Satış Hafızası kullanılacak"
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
                ? "Taranıyor..."
                : file
                  ? "Dosyayla Tara"
                  : "Kardeş Stokla Tara"}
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
          <section className="summary-grid" aria-label="Hareketsiz Stok Özeti">
            <div className="summary-card red">
              <span className="card-label">Bağlı Sermaye (Ölü + Yavaş)</span>
              <span className="card-value">{formatTl(s.total_tied_capital_tl)}</span>
              <span className="card-hint">Sezonluk ürünler hariç</span>
            </div>
            <div className="summary-card amber">
              <span className="card-label">Hareketsiz (0 Satış)</span>
              <span className="card-value">
                {s.dead_count} / {s.dead_boxes}
              </span>
              <span className="card-hint">Ürün / kutu (son {s.inactive_days} gün)</span>
            </div>
            <div className="summary-card navy">
              <span className="card-label">Yavaş Dönen</span>
              <span className="card-value">
                {s.slow_count} / {s.slow_boxes}
              </span>
              <span className="card-hint">Ürün / kutu (≥ {s.slow_cover_days} gün yeten)</span>
            </div>
            <div className="summary-card green">
              <span className="card-label">Yıllık Fırsat Maliyeti</span>
              <span className="card-value">{formatTl(s.opportunity_cost_annual_tl)}</span>
              <span className="card-hint">%{s.alt_annual_rate_pct} alternatif getiriyle</span>
            </div>
          </section>

          <section className="panel">
            <div className="table-header">
              <div>
                <h3 className="table-title">Hareketsiz ve Yavaş Dönen Ürünler</h3>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "4px" }}>
                  {s.stock_source === "file"
                    ? `Kaynak: ${s.filename} (${s.positive_stock_count} stoklu ürün tarandı)`
                    : `Güncel stok: Kardeş Eczaneler (${s.positive_stock_count} pozitif stoklu ürün tarandı, ${s.history_matched_count} tanesi satış hafızasıyla eşleşti)`}
                  {s.seasonal_count > 0 && ` • ${s.seasonal_count} sezonluk ürün korundu`}
                </div>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <input
                  type="search"
                  className="search-input"
                  placeholder="Barkod veya ürün ara..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-success"
                  onClick={handleExport}
                  disabled={isExporting || filteredItems.length === 0}
                >
                  {isExporting ? "İndiriliyor..." : "Excel İndir"}
                </button>
              </div>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "14px" }}>
              {[
                { key: "all", label: `Tümü (${(result.items || []).length})` },
                { key: "dead", label: `Hareketsiz (${s.dead_count})` },
                { key: "slow", label: `Yavaş (${s.slow_count})` },
                { key: "seasonal", label: `Sezonluk (${s.seasonal_count})` },
                { key: "sister", label: `Kardeş Talep (${s.sister_demand_count})` },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFilter(opt.key)}
                  style={{
                    padding: "6px 12px",
                    borderRadius: "999px",
                    border: `1.5px solid ${filter === opt.key ? "var(--navy)" : "var(--border)"}`,
                    background: filter === opt.key ? "var(--navy)" : "var(--white)",
                    color: filter === opt.key ? "#ffffff" : "var(--text)",
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {filteredItems.length === 0 ? (
              <div className="alert alert-success" style={{ marginBottom: 0 }}>
                Bu filtrede hareketsiz veya yavaş dönen ürün görünmüyor.
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Barkod</th>
                      <th>Ürün Adı</th>
                      <th>Durum</th>
                      <th>Stok</th>
                      <th>Satış/Ay</th>
                      <th>Eritme</th>
                      <th>Bağlı Sermaye</th>
                      <th>Önerilen Aksiyon</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredItems.map((it, idx) => (
                      <tr key={`${it.barcode}-${idx}`}>
                        <td className="mono">{it.barcode}</td>
                        <td>
                          {it.product_name}
                          {Number(it.sister_demand_monthly || 0) >= 2 && (
                            <div style={{ marginTop: "4px" }}>
                              <span className="stock-badge recommended">
                                Kardeş Eczane'de talep: {it.sister_demand_monthly}/ay
                              </span>
                            </div>
                          )}
                        </td>
                        <td>
                          <span
                            className={`stock-badge ${
                              it.status === "dead"
                                ? "zero"
                                : it.status === "slow"
                                  ? "negative"
                                  : "neutral"
                            }`}
                          >
                            {it.status_label}
                          </span>
                        </td>
                        <td>{it.current_stock}</td>
                        <td>{it.monthly_sales_avg}</td>
                        <td>{it.days_of_cover !== null ? `${it.days_of_cover} gün` : "Satış yok"}</td>
                        <td style={{ fontWeight: 700 }}>{formatTl(it.tied_capital_tl)}</td>
                        <td>{it.action}</td>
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
