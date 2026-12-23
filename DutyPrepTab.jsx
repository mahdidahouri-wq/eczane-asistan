import React, { useMemo, useRef, useState } from "react";
import { analyzeDutyPrep, downloadDutyPrepExcel } from "../api/stockApi";

export default function DutyPrepTab() {
  const day1Ref = useRef(null);
  const day2Ref = useRef(null);
  const stockRef = useRef(null);

  const [day1File, setDay1File] = useState(null);
  const [day2File, setDay2File] = useState(null);
  const [stockFile, setStockFile] = useState(null);
  const [safetyMultiplier, setSafetyMultiplier] = useState(1.2);

  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [search, setSearch] = useState("");

  const handleAnalyze = async () => {
    if (!day1File) {
      setError("Lütfen en azından 1. Gün (Nöbet Akşamı) satış Excel / PDF dosyasını seçin.");
      return;
    }
    setError("");
    setIsLoading(true);
    try {
      const data = await analyzeDutyPrep(day1File, day2File, stockFile, safetyMultiplier);
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err.message || "Nöbet analizi yapılırken hata oluştu.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleExport = async () => {
    if (!result || result.items.length === 0) return;
    setError("");
    setIsExporting(true);
    try {
      await downloadDutyPrepExcel(result.items);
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
      <section className="summary-grid" aria-label="Nöbet Analizi Özeti">
        <div className="summary-card navy">
          <span className="card-label">Nöbette Satılan Toplam Kutu</span>
          <span className="card-value">{summary ? summary.total_duty_units_sold : 0}</span>
          <span className="card-hint">
            {summary ? `${summary.files_processed} dosya birleştirildi` : "00:00 öncesi + sonrası toplamı"}
          </span>
        </div>

        <div className="summary-card green">
          <span className="card-label">Nöbet Ürün Çeşidi</span>
          <span className="card-value">{summary ? summary.unique_products_count : 0}</span>
          <span className="card-hint">Tekilleştirilmiş nöbet kalemi</span>
        </div>

        {summary?.stock_checked && (
          <div className="summary-card red">
            <span className="card-label">Nöbet Öncesi Kritik Eksik</span>
            <span className="card-value">{summary.critical_missing_count}</span>
            <span className="card-hint">Tamamlanması önerilen ürün</span>
          </div>
        )}
      </section>

      {error && (
        <div className="alert alert-error" role="alert">
          <strong>Hata:</strong> {error}
        </div>
      )}

      <section className="panel" aria-label="Nöbet Dosyaları Yükleme">
        <h2 className="table-title" style={{ marginBottom: "6px" }}>
          Nöbet Günü Stok Hazırlayıcısı (2 Gün / 00:00 Uyumlu)
        </h2>
        <p className="card-hint" style={{ marginTop: 0, marginBottom: "16px" }}>
          Bilge Eczanem saat 00:00&apos;ı geçince yeni güne böldüğü için, 2 günlük tek dosya yükleyebilir veya
          1. Gün (akşam) ile 2. Gün (gece/sabah) dosyalarını ayrı ayrı seçip tek nöbette birleştirebilirsiniz.
        </p>

        <div className="sales-controls" style={{ marginBottom: "18px" }}>
          <div className="control-group">
            <label>1. Gün Satış Dosyası (Zorunlu)</label>
            <input
              ref={day1Ref}
              type="file"
              accept=".xlsx,.xls,.pdf"
              style={{ display: "none" }}
              onChange={(e) => setDay1File(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => day1Ref.current?.click()}
              disabled={isLoading}
            >
              {day1File ? `✓ ${day1File.name}` : "1. Gün Dosya Seç (Excel / PDF)"}
            </button>
          </div>

          <div className="control-group">
            <label>2. Gün Satış Dosyası (00:00 Sonrası - İsteğe Bağlı)</label>
            <input
              ref={day2Ref}
              type="file"
              accept=".xlsx,.xls,.pdf"
              style={{ display: "none" }}
              onChange={(e) => setDay2File(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => day2Ref.current?.click()}
              disabled={isLoading}
            >
              {day2File ? `✓ ${day2File.name}` : "2. Gün Dosya Seç (Excel / PDF)"}
            </button>
          </div>

          <div className="control-group">
            <label>Güncel Stok Dosyası (Eksik Kontrolü - İsteğe Bağlı)</label>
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
            <label htmlFor="duty-safety">Nöbet Güvenlik Payı</label>
            <select
              id="duty-safety"
              value={safetyMultiplier}
              onChange={(e) => setSafetyMultiplier(Number(e.target.value))}
              disabled={isLoading}
            >
              <option value={1}>1.0x (Birebir)</option>
              <option value={1.2}>1.2x (%20 Güvenlik Payı)</option>
              <option value={1.5}>1.5x (%50 Güvenlik Payı)</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={handleAnalyze}
          disabled={isLoading || !day1File}
        >
          {isLoading ? "Nöbet Verileri Birleştiriliyor..." : "Nöbet Listesini Analiz Et"}
        </button>
      </section>

      {result && (
        <section className="panel" aria-label="Nöbet Hazırlık Sonuçları">
          <div className="table-header">
            <div>
              <h2 className="table-title">Nöbet Öncesi Hazırlık Listesi</h2>
              <span className="card-hint">
                Toplam {result.items.length} ürün • En kritik / en çok gidenler üstte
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
                {isExporting ? "Hazırlanıyor..." : "Nöbet Listesini İndir (.xlsx)"}
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Barkod</th>
                  <th>Ürün Adı</th>
                  <th style={{ textAlign: "center" }}>Nöbette Satılan</th>
                  <th style={{ textAlign: "center" }}>Önerilen Nöbet Stoğu</th>
                  {summary.stock_checked && <th style={{ textAlign: "center" }}>Mevcut Stok</th>}
                  {summary.stock_checked && <th style={{ textAlign: "center" }}>Tamamlanacak</th>}
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item, idx) => (
                  <tr key={`${item.barcode}-${idx}`}>
                    <td className="mono">{item.barcode}</td>
                    <td>{item.product_name}</td>
                    <td style={{ textAlign: "center", fontWeight: 600 }}>{item.duty_sold}</td>
                    <td style={{ textAlign: "center" }}>
                      <span className="stock-badge recommended">{item.recommended_duty_stock}</span>
                    </td>
                    {summary.stock_checked && (
                      <td style={{ textAlign: "center" }}>
                        {item.current_stock !== null && item.current_stock !== undefined
                          ? item.current_stock
                          : "Stokta Var"}
                      </td>
                    )}
                    {summary.stock_checked && (
                      <td style={{ textAlign: "center" }}>
                        {(item.missing_qty || 0) > 0 ? (
                          <span className="stock-badge zero">+{item.missing_qty}</span>
                        ) : (
                          <span className="stock-badge neutral">Tamam</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
