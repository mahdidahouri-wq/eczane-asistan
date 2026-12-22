import React, { useEffect, useRef, useState } from "react";
import {
  deleteLatestHikeSimulation,
  downloadHikeSimulationExcel,
  fetchLatestHikeSimulation,
  simulatePriceHike,
} from "../api/stockApi";
import AlternativeReturnPanel from "./AlternativeReturnPanel";
import PreSeasonPanel from "./PreSeasonPanel";

function _itemExcludeKey(item) {
  const bc = (item.barcode || "").trim();
  if (bc && bc !== "-") return bc;
  return (item.product_name || "").trim();
}

function _matchesExcluded(item, excludedList) {
  if (!excludedList || excludedList.length === 0) return false;
  const set = new Set(excludedList.map((x) => String(x || "").trim().toLowerCase()));
  const bc = String(item.barcode || "").trim().toLowerCase();
  const nm = String(item.product_name || "").trim().toLowerCase();
  return (bc && bc !== "-" && set.has(bc)) || set.has(nm);
}

function _recomputeResult(prevResult, nextItems, excludedCount) {
  const used = nextItems.reduce((acc, it) => acc + Number(it.allocated_budget || 0), 0);
  const gain = nextItems.reduce((acc, it) => acc + Number(it.estimated_gain || 0), 0);
  const units = nextItems.reduce((acc, it) => acc + Number(it.recommended_qty || 0), 0);
  const budget = Number(prevResult.summary.budget_tl || 0);
  return {
    ...prevResult,
    items: nextItems,
    summary: {
      ...prevResult.summary,
      used_budget_tl: Math.round(used * 100) / 100,
      remaining_budget_tl: Math.round((budget - used) * 100) / 100,
      estimated_total_gain_tl: Math.round(gain * 100) / 100,
      selected_products_count: nextItems.length,
      total_recommended_units: units,
      excluded_count: excludedCount,
    },
  };
}


const MONTH_OPTIONS = [
  { num: 1, short: "Oca", label: "Ocak" },
  { num: 2, short: "Şub", label: "Şubat" },
  { num: 3, short: "Mar", label: "Mart" },
  { num: 4, short: "Nis", label: "Nisan" },
  { num: 5, short: "May", label: "Mayıs" },
  { num: 6, short: "Haz", label: "Haziran" },
  { num: 7, short: "Tem", label: "Temmuz" },
  { num: 8, short: "Ağu", label: "Ağustos" },
  { num: 9, short: "Eyl", label: "Eylül" },
  { num: 10, short: "Eki", label: "Ekim" },
  { num: 11, short: "Kas", label: "Kasım" },
  { num: 12, short: "Ara", label: "Aralık" },
];
const MONTH_LABEL_MAP = Object.fromEntries(MONTH_OPTIONS.map((m) => [m.num, m.short]));
const SEASON_PRESETS = [
  { label: "Kış", months: [12, 1, 2] },
  { label: "İlkbahar", months: [3, 4, 5] },
  { label: "Yaz", months: [6, 7, 8] },
  { label: "Sonbahar", months: [9, 10, 11] },
];

export default function PriceHikeTab() {
  const inputRef = useRef(null);
  const [periodDays, setPeriodDays] = useState(90);
  const [budgetTl, setBudgetTl] = useState(100000);
  const [expectedHikePct, setExpectedHikePct] = useState(25);
  const [maxStockDays, setMaxStockDays] = useState(45);
  const [defaultUnitCost, setDefaultUnitCost] = useState(120);
  const [strategy, setStrategy] = useState("profit");
  const [minMonthlySales, setMinMonthlySales] = useState(3);
  const [activeSection, setActiveSection] = useState("simulation");
  const [warehouseTermOption, setWarehouseTermOption] = useState(() => {
    try { return localStorage.getItem("hike_warehouse_term_opt") || "0"; } catch { return "0"; }
  });
  const [warehouseTermDays, setWarehouseTermDays] = useState(() => {
    try { return Number(localStorage.getItem("hike_warehouse_term_days") || "0") || 0; } catch { return 0; }
  });
  const [warehouseFeePct, setWarehouseFeePct] = useState(() => {
    try { return Number(localStorage.getItem("hike_warehouse_fee_pct") || "0") || 0; } catch { return 0; }
  });

  useEffect(() => {
    try {
      localStorage.setItem("hike_warehouse_term_opt", warehouseTermOption);
      localStorage.setItem("hike_warehouse_term_days", String(warehouseTermDays));
      localStorage.setItem("hike_warehouse_fee_pct", String(warehouseFeePct));
    } catch {}
  }, [warehouseTermOption, warehouseTermDays, warehouseFeePct]);

  const [lastFile, setLastFile] = useState(null);
  const [excludedItems, setExcludedItems] = useState([]);
  const [excludedLabels, setExcludedLabels] = useState({});
  const [targetMonths, setTargetMonths] = useState([]);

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
          if (Array.isArray(data.params.target_months)) {
            setTargetMonths(data.params.target_months.map(Number).filter((m) => m >= 1 && m <= 12));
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

  const toggleMonth = (monthNum) => {
    setTargetMonths((prev) =>
      prev.includes(monthNum)
        ? prev.filter((m) => m !== monthNum)
        : [...prev, monthNum].sort((a, b) => a - b)
    );
  };

  const runSimulation = async (file, nextExcluded, monthsOverride = null) => {
    if (isLoading) return;
    const activeMonths = monthsOverride !== null ? monthsOverride : targetMonths;
    setError("");
    setIsLoading(true);
    try {
      const data = await simulatePriceHike(
        file || null,
        periodDays,
        budgetTl,
        expectedHikePct,
        maxStockDays,
        defaultUnitCost,
        strategy,
        minMonthlySales,
        nextExcluded,
        activeMonths
      );
      setResult(data);
      setSavedAt(new Date().toISOString());
    } catch (err) {
      setError(err.message || "Simülasyon hesaplanırken hata oluştu.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRunWithHistory = async () => {
    if (isLoading) return;
    setLastFile(null);
    setExcludedItems([]);
    setExcludedLabels({});
    await runSimulation(null, []);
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

    if (result) {
      const filteredItems = result.items.filter((it) => !_matchesExcluded(it, nextExcluded));
      setResult(_recomputeResult(result, filteredItems, nextExcluded.length));
    }

    const useHistoryOnly = !lastFile && result?.summary?.data_source === "annual_history";
    if (lastFile || useHistoryOnly) {
      setError("");
      setIsLoading(true);
      try {
        const data = await simulatePriceHike(
          lastFile || null,
          periodDays,
          budgetTl,
          expectedHikePct,
          maxStockDays,
          defaultUnitCost,
          strategy,
          minMonthlySales,
          nextExcluded,
          targetMonths
        );
        const cleanItems = (data.items || []).filter((it) => !_matchesExcluded(it, nextExcluded));
        const finalData =
          cleanItems.length !== (data.items || []).length
            ? _recomputeResult(data, cleanItems, nextExcluded.length)
            : data;
        setResult(finalData);
        setSavedAt(new Date().toISOString());
      } catch (err) {
        setError(err.message || "Bütçe yeniden dağıtılırken hata oluştu.");
      } finally {
        setIsLoading(false);
      }
    } else {
      const freed = Number(item.allocated_budget || 0);
      setError(
        `${item.product_name} listeden çıkarıldı (${formatTl(freed)} serbest kaldı). Kalan bütçeyi yeniden dağıtmak için 'Yıllık Satış Hafızasıyla Hesapla'ya tıklayın veya dosyayı yeniden seçin.`
      );
    }
  };

  const handleRestoreItem = async (key) => {
    const nextExcluded = excludedItems.filter((k) => k !== key);
    setExcludedItems(nextExcluded);
    if (lastFile || result?.summary?.data_source === "annual_history") {
      await runSimulation(lastFile || null, nextExcluded);
    }
  };

  const handleRestoreAll = async () => {
    setExcludedItems([]);
    setExcludedLabels({});
    if (lastFile || result?.summary?.data_source === "annual_history") {
      await runSimulation(lastFile || null, []);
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

      <div
        role="tablist"
        aria-label="Zam Modülü Bölümleri"
        style={{
          display: "flex",
          gap: "8px",
          flexWrap: "wrap",
          marginBottom: "14px",
        }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === "simulation"}
          onClick={() => setActiveSection("simulation")}
          style={{
            padding: "9px 16px",
            borderRadius: "10px",
            border: `1.5px solid ${activeSection === "simulation" ? "var(--navy)" : "var(--border)"}`,
            background: activeSection === "simulation" ? "var(--navy)" : "var(--white)",
            color: activeSection === "simulation" ? "#ffffff" : "var(--text)",
            fontWeight: 700,
            fontSize: "0.9rem",
            cursor: "pointer",
          }}
        >
          Zam Simülasyonu
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === "comparison"}
          onClick={() => setActiveSection("comparison")}
          style={{
            padding: "9px 16px",
            borderRadius: "10px",
            border: `1.5px solid ${activeSection === "comparison" ? "var(--navy)" : "var(--border)"}`,
            background: activeSection === "comparison" ? "var(--navy)" : "var(--white)",
            color: activeSection === "comparison" ? "#ffffff" : "var(--text)",
            fontWeight: 700,
            fontSize: "0.9rem",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <span>Alternatif Getiri Kıyaslaması</span>
          {warehouseTermDays > 0 && (
            <span
              style={{
                fontSize: "0.72rem",
                padding: "2px 7px",
                borderRadius: "999px",
                background: activeSection === "comparison" ? "rgba(255,255,255,0.22)" : "var(--navy-soft)",
                color: activeSection === "comparison" ? "#ffffff" : "var(--navy)",
                fontWeight: 600,
              }}
            >
              {warehouseTermDays}g vade
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === "preseason"}
          onClick={() => setActiveSection("preseason")}
          style={{
            padding: "9px 16px",
            borderRadius: "10px",
            border: `1.5px solid ${activeSection === "preseason" ? "var(--navy)" : "var(--border)"}`,
            background: activeSection === "preseason" ? "var(--navy)" : "var(--white)",
            color: activeSection === "preseason" ? "#ffffff" : "var(--text)",
            fontWeight: 700,
            fontSize: "0.9rem",
            cursor: "pointer",
          }}
        >
          Sezon Öncesi Fırsatlar
        </button>
      </div>

      {activeSection === "preseason" ? (
        <PreSeasonPanel />
      ) : activeSection === "comparison" ? (
        <AlternativeReturnPanel
          summary={summary}
          budgetTl={budgetTl}
          expectedHikePct={expectedHikePct}
          maxStockDays={maxStockDays}
          warehouseTermOption={warehouseTermOption}
          setWarehouseTermOption={setWarehouseTermOption}
          warehouseTermDays={warehouseTermDays}
          setWarehouseTermDays={setWarehouseTermDays}
          warehouseFeePct={warehouseFeePct}
          setWarehouseFeePct={setWarehouseFeePct}
          onBack={() => setActiveSection("simulation")}
        />
      ) : (
      <>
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
              title="Excel / PDF dosyasında Alış Fiyatı sütunu yoksa kullanılır"
            />
          </div>

          <div className="control-group">
            <label htmlFor="hike-warehouse-term">Depo Alım Anlaşması</label>
            <select
              id="hike-warehouse-term"
              value={warehouseTermOption}
              onChange={(e) => {
                const val = e.target.value;
                setWarehouseTermOption(val);
                if (val !== "custom") setWarehouseTermDays(Number(val));
              }}
              disabled={isLoading}
            >
              <option value="0">Peşin / Nakit (0 gün)</option>
              <option value="30">1 Aylık Vade (30 gün)</option>
              <option value="60">2 Aylık Vade (60 gün)</option>
              <option value="90">3 Aylık Vade (90 gün)</option>
              <option value="120">4 Aylık Vade (120 gün)</option>
              <option value="custom">Özel Vade (Gün gir)</option>
            </select>
          </div>

          {warehouseTermOption === "custom" && (
            <div className="control-group">
              <label htmlFor="hike-warehouse-custom-days">Özel Vade (Gün)</label>
              <input
                id="hike-warehouse-custom-days"
                type="number"
                min="0"
                max="365"
                value={warehouseTermDays}
                onChange={(e) => setWarehouseTermDays(Math.max(0, Number(e.target.value) || 0))}
                disabled={isLoading}
              />
            </div>
          )}

          {warehouseTermDays > 0 && (
            <div className="control-group">
              <label htmlFor="hike-warehouse-fee">Depo Vade Farkı (%)</label>
              <input
                id="hike-warehouse-fee"
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={warehouseFeePct}
                onChange={(e) => setWarehouseFeePct(Math.max(0, Number(e.target.value) || 0))}
                disabled={isLoading}
                title="Depo vadeli alım için ek vade farkı / maliyet yüzdesi"
              />
            </div>
          )}
        </div>


        <div
          style={{
            marginBottom: "16px",
            padding: "12px 14px",
            borderRadius: "10px",
            border: "1px solid var(--border)",
            background: "var(--bg)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
            <div>
              <strong style={{ fontSize: "0.9rem", color: "var(--navy)" }}>
                Sipariş Verilecek Aylar (Opsiyonel)
              </strong>
              <span className="card-hint" style={{ display: "block", marginTop: "2px" }}>
                Ay seçerseniz mal alımı, yıllık satış hafızasındaki o ayların hareketine göre önerilir.
              </span>
            </div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {SEASON_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setTargetMonths([...preset.months].sort((a, b) => a - b))}
                  disabled={isLoading}
                  style={{
                    fontSize: "0.75rem",
                    padding: "4px 9px",
                    borderRadius: "999px",
                    border: "1px solid var(--border)",
                    background: "var(--white)",
                    color: "var(--text)",
                    cursor: "pointer",
                  }}
                >
                  {preset.label}
                </button>
              ))}
              {targetMonths.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTargetMonths([])}
                  disabled={isLoading}
                  style={{
                    fontSize: "0.75rem",
                    padding: "4px 9px",
                    borderRadius: "999px",
                    border: "1px solid #fca5a5",
                    background: "var(--red-soft)",
                    color: "#dc2626",
                    cursor: "pointer",
                  }}
                >
                  Temizle
                </button>
              )}
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            {MONTH_OPTIONS.map((m) => {
              const active = targetMonths.includes(m.num);
              return (
                <button
                  key={m.num}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleMonth(m.num)}
                  disabled={isLoading}
                  style={{
                    padding: "6px 12px",
                    borderRadius: "8px",
                    fontSize: "0.82rem",
                    fontWeight: active ? 700 : 500,
                    border: `1.5px solid ${active ? "var(--navy)" : "var(--border)"}`,
                    background: active ? "var(--navy)" : "var(--white)",
                    color: active ? "#ffffff" : "var(--text)",
                    cursor: "pointer",
                  }}
                >
                  {m.label}
                </button>
              );
            })}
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
            {isLoading ? "Simülasyon Hesaplanıyor..." : "Satış Raporu Excel / PDF Dosyasını Yükleyin"}
          </h2>
          <p className="upload-subtitle">
            Dosya yüklerseniz yüklenen rapor okunur; dosya yüklemezseniz kayıtlı yıllık satış hafızası (varsa güncel stokla) otomatik kullanılır.
          </p>

          <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={isLoading}
              onClick={(e) => {
                e.stopPropagation();
                handleRunWithHistory();
              }}
            >
              {isLoading ? "Hesaplanıyor..." : "Yıllık Satış Hafızasıyla Hesapla"}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isLoading}
              onClick={(e) => {
                e.stopPropagation();
                inputRef.current?.click();
              }}
              style={{
                background: "var(--white)",
                color: "var(--navy)",
                border: "1.5px solid var(--navy)",
              }}
            >
              {isLoading ? "Hesaplanıyor..." : "Excel / PDF Seç ve Simüle Et"}
            </button>
          </div>
        </div>
      </section>

      {result && (
        <section className="panel" aria-label="Simülasyon Sonuçları">
          <div className="table-header">
            <div>
              <h2 className="table-title">Önerilen Zam Öncesi Stok Planı</h2>
              <span className="card-hint">
                {summary.data_source === "annual_history"
                  ? "Kaynak: Yıllık Satış Hafızası"
                  : summary.data_source === "file+history"
                  ? "Kaynak: Yüklenen Rapor + Yıllık Hafıza"
                  : "Kaynak: Yüklenen Rapor"}
                {Array.isArray(summary.target_months) && summary.target_months.length > 0
                  ? ` • Aylar: ${summary.target_months.map((m) => MONTH_LABEL_MAP[m] || m).join(", ")}`
                  : ""}
                {" • "}
                {summary.cost_column_detected ? "Gerçek alış maliyeti" : `Varsayılan ${defaultUnitCost} TL maliyet`}
                {summary.sale_price_column_detected
                  ? " ve zam sonrası satış fiyatı farkından hesaplandı"
                  : " (satış fiyatı sütunu bulunamadığı için maliyet üzerinden tahmin edildi)"}
                {summary.stock_source === "sister_snapshot"
                  ? ` • Güncel stok: Kardeş Eczaneler (${summary.stock_matched_count || 0}/${summary.sister_stock_total_count || 0} ürün eşleşti)`
                  : summary.stock_source === "file"
                  ? " • Güncel stok: Yüklenen dosyadan düşüldü"
                  : summary.stock_column_detected
                  ? " • Mevcut stok düşüldü"
                  : summary.data_source === "annual_history"
                  ? " • Kardeş Eczaneler stoğu bulunamadığı için stok düşülmedi"
                  : ""}
                {summary.skipped_stocked_count > 0 ? ` • Stoktaki ${summary.skipped_stocked_count} ürün atlandı` : ""}
                {summary.auto_filled_slow_count > 0
                  ? ` • Kalan bütçe için yavaş dönen ${summary.auto_filled_slow_count} ürün eklendi`
                  : ""}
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

          {summary.budget_shortfall_reason && (
            <div className="alert alert-warning" role="status" style={{ marginBottom: "14px" }}>
              <strong>Bilgi:</strong> {summary.budget_shortfall_reason}
            </div>
          )}

          {excludedItems.length > 0 && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "8px",
                alignItems: "center",
                marginBottom: "14px",
                padding: "10px 12px",
                background: "var(--bg)",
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
                    background: "var(--white)",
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
                  background: "var(--navy-soft)",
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
            <table style={{ fontSize: "13px" }}>
              <thead>
                <tr>
                  <th style={{ width: "40px", textAlign: "center", padding: "10px 6px" }} title="Listeden çıkar">Sil</th>
                  {result.items.some((it) => it.barcode && it.barcode !== "-") && (
                    <th style={{ padding: "10px 8px" }}>Barkod</th>
                  )}
                  <th style={{ padding: "10px 8px" }}>Ürün Adı</th>
                  <th style={{ textAlign: "center", padding: "10px 6px" }}>Hız/Gün</th>
                  {summary.stock_column_detected && (
                    <th style={{ textAlign: "center", padding: "10px 6px" }}>Stok</th>
                  )}
                  <th style={{ textAlign: "center", padding: "10px 6px" }}>Alış</th>
                  {summary.sale_price_column_detected && (
                    <th style={{ textAlign: "center", padding: "10px 6px" }}>Satış → Zamlı</th>
                  )}
                  <th style={{ textAlign: "center", padding: "10px 6px" }}>Öneri</th>
                  <th style={{ textAlign: "center", padding: "10px 6px" }}>Bütçe</th>
                  <th style={{ textAlign: "center", padding: "10px 6px" }}>Kâr</th>
                </tr>
              </thead>
              <tbody>
                {result.items
                  .filter((it) => !_matchesExcluded(it, excludedItems))
                  .map((item, idx) => (
                    <tr key={`${item.barcode}-${item.product_name}-${idx}`}>
                      <td style={{ textAlign: "center", padding: "8px 6px" }}>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item)}
                          disabled={isLoading}
                          title="Listeden çıkar ve bütçeyi diğer ürünlere dağıt"
                          aria-label={`${item.product_name} çıkar`}
                          style={{
                            width: "26px",
                            height: "26px",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            padding: 0,
                            fontSize: "16px",
                            lineHeight: 1,
                            fontWeight: 700,
                            borderRadius: "6px",
                            border: "1px solid #fca5a5",
                            background: "var(--red-soft)",
                            color: "#dc2626",
                            cursor: isLoading ? "not-allowed" : "pointer",
                          }}
                        >
                          ×
                        </button>
                      </td>
                      {result.items.some((it) => it.barcode && it.barcode !== "-") && (
                        <td className="mono" style={{ padding: "8px 8px" }}>{item.barcode}</td>
                      )}
                      <td style={{ padding: "8px 8px", maxWidth: "240px" }}>{item.product_name}</td>
                      <td style={{ textAlign: "center", padding: "8px 6px" }}>{item.daily_velocity}</td>
                      {summary.stock_column_detected && (
                        <td style={{ textAlign: "center", padding: "8px 6px" }}>{item.current_stock ?? "-"}</td>
                      )}
                      <td style={{ textAlign: "center", padding: "8px 6px", whiteSpace: "nowrap" }}>{formatTl(item.unit_cost)}</td>
                      {summary.sale_price_column_detected && (
                        <td style={{ textAlign: "center", padding: "8px 6px", whiteSpace: "nowrap" }}>
                          {item.unit_sale_price != null && item.post_hike_sale_price != null
                            ? `${formatTl(item.unit_sale_price)} → ${formatTl(item.post_hike_sale_price)}`
                            : "-"}
                        </td>
                      )}
                      <td style={{ textAlign: "center", padding: "8px 6px" }}>
                        <span className="stock-badge recommended">{item.recommended_qty}</span>
                      </td>
                      <td style={{ textAlign: "center", padding: "8px 6px", fontWeight: 600, whiteSpace: "nowrap" }}>
                        {formatTl(item.allocated_budget)}
                      </td>
                      <td style={{ textAlign: "center", padding: "8px 6px", color: "var(--green)", fontWeight: 700, whiteSpace: "nowrap" }}>
                        +{formatTl(item.estimated_gain)}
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
