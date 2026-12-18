import React, { useEffect, useRef, useState } from "react";
import {
  deleteLatestHikeSimulation,
  downloadHikeSimulationExcel,
  fetchLatestHikeSimulation,
  simulatePriceHike,
} from "../api/stockApi";

function _itemExcludeKey(item) {
  const bc = (item.barcode || "").trim();
  if (bc && bc !== "-") return bc;
  return (item.product_name || "").trim();
}

export default function PriceHikeTab() {
  const inputRef = useRef(null);
  const [periodDays, setPeriodDays] = useState(90);
  const [budgetTl, setBudgetTl] = useState(100000);
  const [expectedHikePct, setExpectedHikePct] = useState(25);
  const [maxStockDays, setMaxStockDays] = useState(45);
  const [defaultUnitCost, setDefaultUnitCost] = useState(120);
  const [strategy, setStrategy] = useState("profit");
  const [minMonthlySales, setMinMonthlySales] = useState(3);

  const [lastFile, setLastFile] = useState(null);
  const [excludedItems, setExcludedItems] = useState([]);
  const [excludedLabels, setExcludedLabels] = useState({});

  const [dragActive, setDragActive] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [savedAt, setSavedAt] = useState(null);
  const [isClearing, setIsClearing] = useState(false);

  useEffect(() => {
    let active = true;
    fetchLatestHikeSimulation()
      .then((data) => {
        if (!active || !data?.found || !data.result) return;
        setResult(data.result);
        setSavedAt(data.updated_at || null);
        if (data.params) {
          if (data.params.period_days != null) setPeriodDays(Number(data.params.period_days));
          if (data.params.budget_tl != null) setBudgetTl(Number(data.params.budget_tl));
          if (data.params.expected_hike_pct != null) setExpectedHikePct(Number(data.params.expected_hike_pct));
          if (data.params.max_stock_days != null) setMaxStockDays(Number(data.params.max_stock_days));
          if (data.params.default_unit_cost != null) setDefaultUnitCost(Number(data.params.default_unit_cost));
          if (data.params.strategy) setStrategy(data.params.strategy);
          if (data.params.min_monthly_sales != null) setMinMonthlySales(Number(data.params.min_monthly_sales));
          if (Array.isArray(data.params.excluded_items)) {
            setExcludedItems(data.params.excluded_items);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const formatTl = (val) =>
    new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(val || 0);

  const runSimulation = async (file, nextExcluded) => {
    if (!file || isLoading) return;
    setError("");
    setIsLoading(true);
    try {
      const data = await simulatePriceHike(
        file,
        periodDays,
        budgetTl,
        expectedHikePct,
        maxStockDays,
        defaultUnitCost,
        strategy,
        minMonthlySales,
        nextExcluded
      );
      setResult(data);
      setSavedAt(new Date().toISOString());
    } catch (err) {
      setError(err.message || "Simülasyon hesaplanırken hata oluştu.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleFile = async (file) => {
    if (!file || isLoading) return;
    setLastFile(file);
    setExcludedItems([]);
    setExcludedLabels({});
    await runSimulation(file, []);
  };

  const handleRemoveItem = async (item) => {
    const key = _itemExcludeKey(item);
    if (!key) return;
    const nextExcluded = excludedItems.includes(key) ? excludedItems : [...excludedItems, key];
    setExcludedItems(nextExcluded);
    setExcludedLabels((prev) => ({ ...prev, [key]: item.product_name }));

    if (lastFile) {
      await runSimulation(lastFile, nextExcluded);
    } else {
      setError(
        "Sayfa yenilendiği için ham Excel hafızada değil. Çıkarılan ürünün bütçesini diğer ürünlere dağıtmak için Excel dosyasını bir kez daha seçin."
      );
    }
  };

  const handleRestoreItem = async (key) => {
    const nextExcluded = excludedItems.filter((k) => k !== key);
    setExcludedItems(nextExcluded);
    if (lastFile) {
      await runSimulation(lastFile, nextExcluded);
    }
  };

  const handleRestoreAll = async () => {
    setExcludedItems([]);
    setExcludedLabels({});
    if (lastFile) {
      await runSimulation(lastFile, []);
    }
  };

  const handleClearSaved = async () => {
    setError("");
    setIsClearing(true);
    try {
      await deleteLatestHikeSimulation();
      setResult(null);
      setSavedAt(null);
      setLastFile(null);
      setExcludedItems([]);
      setExcludedLabels({});
    } catch (err) {
      setError(err.message || "Kayıtlı simülasyon temizlenemedi.");
    } finally {
      setIsClearing(false);
    }
  };

  const handleExport = async () => {
    if (!result || result.items.length === 0) return;
    setError("");
    setIsExporting(true);
    try {
      await downloadHikeSimulationExcel(result.items);
    } catch (err) {
      setError(err.message || "Excel dosyası indirilemedi.");
    } finally {
      setIsExporting(false);
    }
  };

  const summary = result?.summary;

  return (
    <div>
      <section className="summary-grid" aria-label="Zam Simülasyonu Özeti">
        <div className="summary-card navy">
          <span className="card-label">Kullanılan Bütçe</span>
          <span className="card-value">{summary ? formatTl(summary.used_budget_tl) : "0 ₺"}</span>
          <span className="card-hint">
            {summary ? `Hedef bütçe: ${formatTl(summary.budget_tl)}` : "Bütçe limiti belirleyin"}
          </span>
        </div>

        <div className="summary-card green">
          <span className="card-label">Tahmini Toplam Kâr</span>
          <span className="card-value">
            {summary ? formatTl(summary.estimated_total_gain_tl) : "0 ₺"}
          </span>
          <span className="card-hint">
            {summary
              ? summary.sale_price_column_detected
                ? `Eski alış → %${summary.expected_hike_pct} zamlı satıştan`
                : `%${summary.expected_hike_pct} zam beklentisiyle (maliyet bazlı)`
              : "Eski alış ve zam sonrası satış farkı"}
          </span>
        </div>

        <div className="summary-card navy">
          <span className="card-label">Önerilen Ürün / Kutu</span>
          <span className="card-value">
            {summary ? `${summary.selected_products_count} / ${summary.total_recommended_units}` : "0 / 0"}
          </span>
          <span className="card-hint">Çeşit / Toplam kutu sayısı</span>
        </div>
      </section>

      {error && (
        <div className="alert alert-error" role="alert">
          <strong>Uyarı:</strong> {error}
        </div>
      )}

      <section className="panel" aria-label="Simülasyon Parametreleri ve Dosya Yükleme">
        <h2 className="table-title" style={{ marginBottom: "6px" }}>
          İlaç Zammı (Kur Güncellemesi) Öncesi Akıllı Stok Simülatörü
        </h2>
        <p className="card-hint" style={{ marginTop: 0, marginBottom: "16px" }}>
          Satış hızı yüksek ürünlere bütçenizi akıllıca dağıtarak zam öncesi maksimum kâr elde edin; istemediğiniz ürünü çıkarırsanız bütçe otomatik diğer ürünlere aktarılır.
        </p>

        <div className="sales-controls" style={{ marginBottom: "18px" }}>
          <div className="control-group">
            <label htmlFor="hike-period">Satış Raporu Dönemi</label>
            <select
              id="hike-period"
              value={periodDays}
              onChange={(e) => setPeriodDays(Number(e.target.value))}
              disabled={isLoading}
            >
              <option value={30}>Son 30 Gün</option>
              <option value={60}>Son 60 Gün</option>
              <option value={90}>Son 90 Gün</option>
            </select>
          </div>

          <div className="control-group">
            <label htmlFor="hike-budget">Nakit Bütçe Limiti (TL)</label>
            <input
              id="hike-budget"
              type="number"
              min="1000"
              step="5000"
              value={budgetTl}
              onChange={(e) => setBudgetTl(Number(e.target.value))}
              disabled={isLoading}
            />
          </div>

          <div className="control-group">
            <label htmlFor="hike-pct">Beklenen Zam Oranı (%)</label>
            <input
              id="hike-pct"
              type="number"
              min="1"
              max="200"
              value={expectedHikePct}
              onChange={(e) => setExpectedHikePct(Number(e.target.value))}
              disabled={isLoading}
            />
          </div>

          <div className="control-group">
            <label htmlFor="hike-days">Maks. Stok Süresi (Gün)</label>
            <select
              id="hike-days"
              value={maxStockDays}
              onChange={(e) => setMaxStockDays(Number(e.target.value))}
              disabled={isLoading}
            >
              <option value={30}>30 Günlük Tavan</option>
              <option value={45}>45 Günlük Tavan</option>
              <option value={60}>60 Günlük Tavan</option>
              <option value={90}>90 Günlük Tavan</option>
            </select>
          </div>

          <div className="control-group">
            <label htmlFor="hike-strategy">Dağıtım Stratejisi</label>
            <select
              id="hike-strategy"
              value={strategy}
              onChange={(e) => setStrategy(e.target.value)}
              disabled={isLoading}
            >
              <option value="profit">Maksimum Kâr Öncelikli</option>
              <option value="velocity">En Hızlı Dönen (Güvenli)</option>
            </select>
          </div>

          <div className="control-group">
            <label htmlFor="hike-min-sales">Min. Aylık Satış Filtresi</label>
            <select
              id="hike-min-sales"
              value={minMonthlySales}
              onChange={(e) => setMinMonthlySales(Number(e.target.value))}
              disabled={isLoading}
            >
              <option value={0}>Filtre yok (tüm ürünler)</option>
              <option value={1}>En az 1 kutu/ay</option>
              <option value={3}>En az 3 kutu/ay (Önerilen)</option>
              <option value={5}>En az 5 kutu/ay</option>
              <option value={10}>En az 10 kutu/ay</option>
            </select>
          </div>

          <div className="control-group">
            <label htmlFor="hike-cost">Varsayılan Kutu Maliyeti (TL)</label>
            <input
              id="hike-cost"
              type="number"
              min="1"
              value={defaultUnitCost}
              onChange={(e) => setDefaultUnitCost(Number(e.target.value))}
              disabled={isLoading}
              title="Excel dosyasında Alış Fiyatı sütunu yoksa kullanılır"
            />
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
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            style={{ display: "none" }}
            onChange={(e) => {
              if (e.target.files?.[0]) handleFile(e.target.files[0]);
              e.target.value = "";
            }}
          />

          <h2 className="upload-title">
            {isLoading ? "Simülasyon Hesaplanıyor..." : "Satış Raporu Excel Dosyasını Yükleyin"}
          </h2>
          <p className="upload-subtitle">
            Excel&apos;de Alış/Birim Fiyat sütunu varsa otomatik kullanılır; yoksa yukarıdaki varsayılan maliyet baz alınır.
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
            {isLoading ? "Hesaplanıyor..." : "Satış Excel'i Seç ve Simüle Et"}
          </button>
        </div>
      </section>

      {result && (
        <section className="panel" aria-label="Simülasyon Sonuçları">
          <div className="table-header">
            <div>
              <h2 className="table-title">Önerilen Zam Öncesi Stok Planı</h2>
              <span className="card-hint">
                {summary.cost_column_detected ? "Gerçek alış maliyeti" : `Varsayılan ${defaultUnitCost} TL maliyet`}
                {summary.sale_price_column_detected
                  ? " ve zam sonrası satış fiyatı farkından hesaplandı"
                  : " (satış fiyatı sütunu bulunamadığı için maliyet üzerinden tahmin edildi)"}
                {summary.stock_column_detected ? " • Mevcut stok düşüldü" : ""}
                {summary.skipped_stocked_count > 0 ? ` • Stoktaki ${summary.skipped_stocked_count} ürün atlandı` : ""}
                {summary.skipped_slow_count > 0 ? ` • Yavaş giden ${summary.skipped_slow_count} ürün elendi` : ""}
                {summary.excluded_count > 0 ? ` • ${summary.excluded_count} ürün çıkarıldı` : ""}
              </span>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="btn btn-success"
                onClick={handleExport}
                disabled={isExporting || result.items.length === 0}
              >
                {isExporting ? "Hazırlanıyor..." : "Planı Excel İndir (.xlsx)"}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleClearSaved}
                disabled={isClearing}
              >
                {isClearing ? "Temizleniyor..." : "Veriyi Temizle"}
              </button>
            </div>
          </div>

          {excludedItems.length > 0 && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "8px",
                alignItems: "center",
                marginBottom: "14px",
                padding: "10px 12px",
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                borderRadius: "8px",
              }}
            >
              <span style={{ fontSize: "13px", fontWeight: 600, color: "#475569" }}>
                Hariç tutulanlar ({excludedItems.length}):
              </span>
              {excludedItems.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleRestoreItem(key)}
                  disabled={isLoading}
                  title="Listeye geri ekle"
                  style={{
                    fontSize: "12px",
                    padding: "4px 10px",
                    borderRadius: "999px",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: "#334155",
                    cursor: "pointer",
                  }}
                >
                  {excludedLabels[key] || key} ×
                </button>
              ))}
              <button
                type="button"
                onClick={handleRestoreAll}
                disabled={isLoading}
                style={{
                  fontSize: "12px",
                  padding: "4px 10px",
                  borderRadius: "999px",
                  border: "none",
                  background: "#e2e8f0",
                  color: "#0f172a",
                  fontWeight: 600,
                  cursor: "pointer",
                  marginLeft: "auto",
                }}
              >
                Tümünü Geri Al
              </button>
            </div>
          )}

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Barkod</th>
                  <th>Ürün Adı</th>
                  <th style={{ textAlign: "center" }}>Günlük Hız</th>
                  {summary.stock_column_detected && <th style={{ textAlign: "center" }}>Mevcut Stok</th>}
                  <th style={{ textAlign: "center" }}>Eski Alış</th>
                  {summary.sale_price_column_detected && <th style={{ textAlign: "center" }}>Eski / Zamlı Satış</th>}
                  <th style={{ textAlign: "center" }}>Önerilen Adet</th>
                  <th style={{ textAlign: "center" }}>Ayrılan Bütçe</th>
                  <th style={{ textAlign: "center" }}>Tahmini Kazanç</th>
                  <th style={{ textAlign: "center" }}>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((item, idx) => (
                  <tr key={`${item.barcode}-${item.product_name}-${idx}`}>
                    <td className="mono">{item.barcode}</td>
                    <td>{item.product_name}</td>
                    <td style={{ textAlign: "center" }}>{item.daily_velocity}</td>
                    {summary.stock_column_detected && (
                      <td style={{ textAlign: "center" }}>{item.current_stock ?? "-"}</td>
                    )}
                    <td style={{ textAlign: "center" }}>{formatTl(item.unit_cost)}</td>
                    {summary.sale_price_column_detected && (
                      <td style={{ textAlign: "center" }}>
                        {item.unit_sale_price != null && item.post_hike_sale_price != null
                          ? `${formatTl(item.unit_sale_price)} → ${formatTl(item.post_hike_sale_price)}`
                          : "-"}
                      </td>
                    )}
                    <td style={{ textAlign: "center" }}>
                      <span className="stock-badge recommended">{item.recommended_qty}</span>
                    </td>
                    <td style={{ textAlign: "center", fontWeight: 600 }}>
                      {formatTl(item.allocated_budget)}
                    </td>
                    <td style={{ textAlign: "center", color: "var(--green)", fontWeight: 700 }}>
                      +{formatTl(item.estimated_gain)}
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item)}
                        disabled={isLoading}
                        title="Listeden çıkar ve bütçeyi diğer ürünlere dağıt"
                        style={{
                          padding: "4px 10px",
                          fontSize: "12px",
                          fontWeight: 600,
                          borderRadius: "6px",
                          border: "1px solid #fecaca",
                          background: "#fef2f2",
                          color: "#b91c1c",
                          cursor: isLoading ? "not-allowed" : "pointer",
                        }}
                      >
                        Çıkar
                      </button>
                    </td>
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
