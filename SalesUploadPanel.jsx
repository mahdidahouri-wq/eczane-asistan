import React, { useRef, useState } from "react";

export default function SalesUploadPanel({ isMerging, salesSummary, onSalesSelected }) {
  const inputRef = useRef(null);
  const [periodDays, setPeriodDays] = useState(7);
  const [targetDays, setTargetDays] = useState(7);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file && !isMerging) {
      onSalesSelected(file, periodDays, targetDays);
    }
    e.target.value = "";
  };

  return (
    <section className="panel" aria-label="Satış Analizi ve Sipariş Adedi Önerisi">
      <div className="sales-panel-header">
        <div>
          <h2 className="table-title">Akıllı Sipariş Adedi Önerisi (İsteğe Bağlı)</h2>
          <p className="card-hint" style={{ margin: "4px 0 0" }}>
            Bilge Eczanem&apos;den aldığınız 7, 30 veya 90 günlük satış raporunu yükleyerek her sıfır stoklu ürün için önerilen sipariş adedini hesaplayın.
          </p>
        </div>
      </div>

      <div className="sales-controls">
        <div className="control-group">
          <label htmlFor="period-select">Rapor Dönemi</label>
          <select
            id="period-select"
            value={periodDays}
            onChange={(e) => setPeriodDays(Number(e.target.value))}
            disabled={isMerging}
          >
            <option value={7}>Son 7 Gün (1 Haftalık)</option>
            <option value={30}>Son 30 Gün (1 Aylık)</option>
            <option value={90}>Son 90 Gün (3 Aylık)</option>
          </select>
        </div>

        <div className="control-group">
          <label htmlFor="target-select">Hedef Stok Süresi</label>
          <select
            id="target-select"
            value={targetDays}
            onChange={(e) => setTargetDays(Number(e.target.value))}
            disabled={isMerging}
          >
            <option value={7}>7 Günlük Stok</option>
            <option value={14}>14 Günlük Stok</option>
            <option value={30}>30 Günlük Stok</option>
          </select>
        </div>

        <div className="control-group" style={{ justifyContent: "flex-end" }}>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls,.pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/pdf"
            style={{ display: "none" }}
            onChange={handleFileChange}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={isMerging}
            onClick={() => inputRef.current?.click()}
          >
            {isMerging ? "Hesaplanıyor..." : "Satış Raporu Yükle (.xlsx / .xls / .pdf)"}
          </button>
        </div>
      </div>

      {salesSummary && (
        <div className="alert alert-success" style={{ marginTop: "14px", marginBottom: 0 }}>
          <strong>{salesSummary.filename}</strong> ({salesSummary.period_days} günlük rapor) işlendi:
          {" "}Toplam <strong>{salesSummary.total_units_sold}</strong> adet satış içinde{" "}
          <strong>{salesSummary.matched_zero_stock_count}</strong> sıfır stoklu ürün eşleşti;{" "}
          {salesSummary.target_days} günlük hedef stok için toplam{" "}
          <strong>{salesSummary.total_recommended_units}</strong> adet sipariş önerildi.
        </div>
      )}
    </section>
  );
}
