import React, { useMemo, useRef, useState } from "react";
import { analyzeRunout, downloadRunoutExcel } from "../api/stockApi";

export default function RunoutTab() {
  const stockRef = useRef(null);
  const salesRef = useRef(null);

  const [stockFile, setStockFile] = useState(null);
  const [salesFile, setSalesFile] = useState(null);
  const [periodDays, setPeriodDays] = useState(30);
  const [alertThresholdDays, setAlertThresholdDays] = useState(5);
  const [targetDays, setTargetDays] = useState(14);

  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [search, setSearch] = useState("");

  const handleAnalyze = async () => {
    if (!stockFile || !salesFile) {
      setError("Lütfen hem Güncel Stok hem de Satış Raporu (Excel / PDF) dosyasını seçin.");
      return;
    }
    setError("");
    setIsLoading(true);
    try {
      const data = await analyzeRunout(
        stockFile,
        salesFile,
        periodDays,
        alertThresholdDays,
        targetDays
      );
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err.message || "Tükenme analizi yapılırken hata oluştu.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleExport = async () => {
    if (!result || result.items.length === 0) return;
    setError("");
    setIsExporting(true);
    try {
      await downloadRunoutExcel(result.items);
    } catch (err) {
      setError(err.message || "Excel dosyası indirilemedi.");
    } finally {
      setIsExporting(false);
    }
  };

  const filteredItems = useMemo(() => {
    if (!result) return [];
    const q = search.trim().toLocaleLowerCase("tr-TR");
    if (!q) return result.items;
    return result.items.filter(
      (item) =>
        item.product_name.toLocaleLowerCase("tr-TR").includes(q) ||
        item.barcode.toLocaleLowerCase("tr-TR").includes(q)
    );
  }, [result, search]);

  const summary = result?.summary;

  return (
    <div>
      <section className="summary-grid" aria-label="Bitmeden Yakala Özeti">
        <div className="summary-card red">
          <span className="card-label">Şu An Tükendi (0 Gün)</span>
          <span className="card-value">{summary ? summary.zero_now_count : 0}</span>
          <span className="card-hint">Acil sipariş gereken kalem</span>
        </div>

        <div className="summary-card amber">
          <span className="card-label">Riskli Ürünler (&le; {alertThresholdDays} Gün)</span>
          <span className="card-value">{summary ? summary.at_risk_count : 0}</span>
          <span className="card-hint">Sıfıra düşmeden yakalananlar</span>
        </div>

        <div className="summary-card green">
          <span className="card-label">Toplam Önerilen Sipariş</span>
          <span className="card-value">{summary ? summary.total_recommended_units : 0}</span>
          <span className="card-hint">{targetDays} günlük hedef stok için</span>
        </div>
      </section>

      {error && (
        <div className="alert alert-error" role="alert">
          <strong>Hata:</strong> {error}
        </div>
      )}

      <section className="panel" aria-label="Bitmeden Yakala Dosya Seçimi">
        <h2 className="table-title" style={{ marginBottom: "6px" }}>
          Bitmeden Yakala (Stok Tükenme Geri Sayımı)
        </h2>
        <p className="card-hint" style={{ marginTop: 0, marginBottom: "16px" }}>
          Mevcut stok adedinizi günlük satış hızınıza bölerek her ürünün kaç gün sonra biteceğini hesaplar;
          ürün sıfıra düşüp hasta kapıdan dönmeden önce uyarı verir.
        </p>

        <div className="sales-controls" style={{ marginBottom: "18px" }}>
          <div className="control-group">
            <label>1. Güncel Stok (Excel / PDF)</label>
            <input
              ref={stockRef}
              type="file"
              accept=".xlsx,.xls,.pdf"
              style={{ display: "none" }}
              onChange={(e) => setStockFile(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => stockRef.current?.click()}
              disabled={isLoading}
            >
              {stockFile ? `✓ ${stockFile.name}` : "Güncel Stok Excel / PDF Seç"}
            </button>
          </div>

          <div className="control-group">
            <label>2. Satış Raporu (Excel / PDF)</label>
            <input
              ref={salesRef}
              type="file"
              accept=".xlsx,.xls,.pdf"
              style={{ display: "none" }}
              onChange={(e) => setSalesFile(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => salesRef.current?.click()}
              disabled={isLoading}
            >
              {salesFile ? `✓ ${salesFile.name}` : "Satış Raporu Excel / PDF Seç"}
            </button>
          </div>

          <div className="control-group">
            <label htmlFor="runout-period">Satış Dönemi</label>
            <select
              id="runout-period"
              value={periodDays}
              onChange={(e) => setPeriodDays(Number(e.target.value))}
              disabled={isLoading}
            >
              <option value={7}>Son 7 Gün</option>
              <option value={30}>Son 30 Gün</option>
              <option value={90}>Son 90 Gün</option>
            </select>
          </div>

          <div className="control-group">
            <label htmlFor="runout-threshold">Kritik Uyarı Eşiği</label>
            <select
              id="runout-threshold"
              value={alertThresholdDays}
              onChange={(e) => setAlertThresholdDays(Number(e.target.value))}
              disabled={isLoading}
            >
              <option value={3}>3 Gün ve Altı</option>
              <option value={5}>5 Gün ve Altı</option>
              <option value={7}>7 Gün ve Altı</option>
              <option value={10}>10 Gün ve Altı</option>
            </select>
          </div>

          <div className="control-group">
            <label htmlFor="runout-target">Hedef Sipariş Süresi</label>
            <select
              id="runout-target"
              value={targetDays}
              onChange={(e) => setTargetDays(Number(e.target.value))}
              disabled={isLoading}
            >
              <option value={7}>7 Günlük Tamamla</option>
              <option value={14}>14 Günlük Tamamla</option>
              <option value={30}>30 Günlük Tamamla</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={handleAnalyze}
          disabled={isLoading || !stockFile || !salesFile}
        >
          {isLoading ? "Kalan Günler Hesaplanıyor..." : "Tükenme Riskini Analiz Et"}
        </button>
      </section>

      {result && (
        <section className="panel" aria-label="Bitmeden Yakala Sonuçları">
          <div className="table-header">
            <div>
              <h2 className="table-title">Yakında Tükenecek Ürünler</h2>
              <span className="card-hint">
                En az günü kalanlar en üstte • Toplam {result.items.length} ürün
              </span>
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
              <input
                type="search"
                className="search-input"
                placeholder="Barkod veya ürün adı ara..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-success"
                onClick={handleExport}
                disabled={isExporting || result.items.length === 0}
              >
                {isExporting ? "Hazırlanıyor..." : "Listeyi Excel İndir (.xlsx)"}
              </button>
            </div>
          </div>

          {result.items.length === 0 ? (
            <div className="alert alert-success" style={{ marginBottom: 0 }}>
              Harika! {alertThresholdDays} gün veya daha kısa sürede tükenecek ürün bulunmuyor.
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Barkod</th>
                    <th>Ürün Adı</th>
                    <th style={{ textAlign: "center" }}>Mevcut Stok</th>
                    <th style={{ textAlign: "center" }}>Günlük Satış</th>
                    <th style={{ textAlign: "center" }}>Kalan Gün</th>
                    <th style={{ textAlign: "center" }}>Önerilen Sipariş</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((item, idx) => (
                    <tr key={`${item.barcode}-${idx}`}>
                      <td className="mono">{item.barcode}</td>
                      <td>{item.product_name}</td>
                      <td style={{ textAlign: "center" }}>{item.current_stock}</td>
                      <td style={{ textAlign: "center" }}>{item.daily_velocity}</td>
                      <td style={{ textAlign: "center" }}>
                        <span
                          className={`stock-badge ${
                            item.days_remaining <= 2 ? "zero" : "negative"
                          }`}
                        >
                          {item.days_remaining} gün
                        </span>
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <span className="stock-badge recommended">+{item.recommended_order}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
