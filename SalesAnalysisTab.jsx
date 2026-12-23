import React, { useMemo, useRef, useState } from "react";
import { analyzeStandaloneSales, downloadSalesAnalysisExcel } from "../api/stockApi";
import SeasonalAnalysisTab from "./SeasonalAnalysisTab";
import MfModuleTab from "./MfModuleTab";

export default function SalesAnalysisTab() {
  const inputRef = useRef(null);
  const [periodDays, setPeriodDays] = useState(7);
  const [targetDays, setTargetDays] = useState(7);
  const [dragActive, setDragActive] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState(null);
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState("standard");

  const handleFile = async (file) => {
    if (!file || isLoading) return;
    setError("");
    setIsLoading(true);
    try {
      const data = await analyzeStandaloneSales(file, periodDays, targetDays);
      setReport(data);
    } catch (err) {
      setReport(null);
      setError(err.message || "Satış raporu okunurken bir hata oluştu.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleExport = async () => {
    if (!report || report.items.length === 0) return;
    setError("");
    setIsExporting(true);
    try {
      await downloadSalesAnalysisExcel(report.items);
    } catch (err) {
      setError(err.message || "Excel dosyası indirilemedi.");
    } finally {
      setIsExporting(false);
    }
  };

  const filteredItems = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLocaleLowerCase("tr-TR");
    if (!q) return report.items;
    return report.items.filter(
      (item) =>
        item.product_name.toLocaleLowerCase("tr-TR").includes(q) ||
        item.barcode.toLocaleLowerCase("tr-TR").includes(q)
    );
  }, [report, search]);

  const summary = report?.summary;

  return (
    <div>
      <div
        style={{
          display: "inline-flex",
          gap: "6px",
          padding: "4px",
          background: "var(--navy-soft)",
          borderRadius: "10px",
          marginBottom: "16px",
        }}
        role="tablist"
        aria-label="Analiz Alt Sekmeleri"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "standard"}
          onClick={() => setMode("standard")}
          style={{
            padding: "8px 16px",
            borderRadius: "8px",
            border: "none",
            fontSize: "14px",
            fontWeight: 600,
            cursor: "pointer",
            background: mode === "standard" ? "var(--navy)" : "transparent",
            color: mode === "standard" ? "#ffffff" : "var(--text)",
          }}
        >
          Standart Dönem Analizi
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "seasonal"}
          onClick={() => setMode("seasonal")}
          style={{
            padding: "8px 16px",
            borderRadius: "8px",
            border: "none",
            fontSize: "14px",
            fontWeight: 600,
            cursor: "pointer",
            background: mode === "seasonal" ? "var(--navy)" : "transparent",
            color: mode === "seasonal" ? "#ffffff" : "var(--text)",
          }}
        >
          Mevsimsel Analiz (4 Mevsim)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "mf"}
          onClick={() => setMode("mf")}
          style={{
            padding: "8px 16px",
            borderRadius: "8px",
            border: "none",
            fontSize: "14px",
            fontWeight: 600,
            cursor: "pointer",
            background: mode === "mf" ? "var(--navy)" : "transparent",
            color: mode === "mf" ? "#ffffff" : "var(--text)",
          }}
        >
          MF Modülü
        </button>
      </div>

      {mode === "seasonal" ? (
        <SeasonalAnalysisTab />
      ) : mode === "mf" ? (
        <MfModuleTab />
      ) : (
        <>
      <section className="summary-grid" aria-label="Satış Analizi Özeti">
        <div className="summary-card navy">
          <span className="card-label">Toplam Satılan Kutu / Adet</span>
          <span className="card-value">{summary ? summary.total_units_sold : 0}</span>
          <span className="card-hint">
            {summary ? `${summary.period_days} günlük dönem toplamı` : "Satış raporu bekleniyor"}
          </span>
        </div>

        <div className="summary-card green">
          <span className="card-label">Satışı Olan Ürün Çeşidi</span>
          <span className="card-value">{summary ? summary.unique_products_count : 0}</span>
          <span className="card-hint">Tekilleştirilmiş aktif ürün</span>
        </div>

        <div className="summary-card navy">
          <span className="card-label">Günlük Ortalama Satış</span>
          <span className="card-value">{summary ? summary.daily_avg_total : 0}</span>
          <span className="card-hint">Gün başına ortalama çıkış</span>
        </div>
      </section>

      {error && (
        <div className="alert alert-error" role="alert">
          <strong>Hata:</strong> {error}
        </div>
      )}

      <section className="panel" aria-label="Dönem Analizi Satış Raporu Yükleme">
        <div className="sales-controls" style={{ marginTop: 0, marginBottom: "18px" }}>
          <div className="control-group">
            <label htmlFor="standalone-period">Rapor Dönemi</label>
            <select
              id="standalone-period"
              value={periodDays}
              onChange={(e) => setPeriodDays(Number(e.target.value))}
              disabled={isLoading}
            >
              <option value={7}>Haftalık (Son 7 Gün)</option>
              <option value={30}>Aylık (Son 30 Gün)</option>
              <option value={90}>3 Aylık (Son 90 Gün)</option>
            </select>
          </div>

          <div className="control-group">
            <label htmlFor="standalone-target">Hedef Stok Süresi</label>
            <select
              id="standalone-target"
              value={targetDays}
              onChange={(e) => setTargetDays(Number(e.target.value))}
              disabled={isLoading}
            >
              <option value={7}>7 Günlük Stok Öner</option>
              <option value={14}>14 Günlük Stok Öner</option>
              <option value={30}>30 Günlük Stok Öner</option>
            </select>
          </div>
        </div>

        <div
          className={`upload-zone ${dragActive ? "drag-active" : ""} ${isLoading ? "disabled" : ""}`}
          onDragEnter={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setDragActive(false);
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (e.dataTransfer.files?.[0]) handleFile(e.dataTransfer.files[0]);
          }}
          onClick={() => !isLoading && inputRef.current?.click()}
          role="button"
          tabIndex={0}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls,.pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/pdf"
            style={{ display: "none" }}
            onChange={(e) => {
              if (e.target.files?.[0]) handleFile(e.target.files[0]);
              e.target.value = "";
            }}
          />

          <h2 className="upload-title">
            {isLoading
              ? "Satış Raporu Analiz Ediliyor..."
              : "Haftalık veya Aylık Satış Excel / PDF Dosyasını Yükleyin"}
          </h2>
          <p className="upload-subtitle">
            Bilge Eczanem satış hareketi dosyanızı (.xlsx, .xls veya .pdf) sürükleyip bırakın ya da seçin.
          </p>

          <button
            type="button"
            className="btn btn-primary"
            disabled={isLoading}
            onClick={(e) => {
              e.stopPropagation();
              inputRef.current?.click();
            }}
          >
            {isLoading ? "Analiz Ediliyor..." : "Excel / PDF Dosyası Seç"}
          </button>
        </div>
      </section>

      {report && (
        <section className="panel" aria-label="Satış Analizi Sonuçları">
          <div className="table-header">
            <div>
              <h2 className="table-title">
                En Çok Satanlar &amp; Stok Önerisi ({summary.period_days} Günlük)
              </h2>
              <span className="card-hint">
                Dosya: {summary.filename} • Çok satandan aza sıralı ({report.items.length} ürün)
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
                disabled={isExporting || report.items.length === 0}
              >
                {isExporting ? "Hazırlanıyor..." : "Analizi Excel İndir"}
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Barkod</th>
                  <th>Ürün Adı</th>
                  <th style={{ textAlign: "center" }}>Toplam Satış</th>
                  <th style={{ textAlign: "center" }}>Günlük Ort.</th>
                  <th style={{ textAlign: "center" }}>
                    Önerilen Stok ({summary.target_days} Gün)
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item, idx) => (
                  <tr key={`${item.barcode}-${idx}`}>
                    <td className="mono">{item.barcode}</td>
                    <td>{item.product_name}</td>
                    <td style={{ textAlign: "center", fontWeight: 600 }}>{item.total_sold}</td>
                    <td style={{ textAlign: "center" }}>{item.daily_avg_sales}</td>
                    <td style={{ textAlign: "center" }}>
                      <span className="stock-badge recommended">{item.recommended_stock}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
        </>
      )}
    </div>
  );
}
