import React, { useEffect, useRef, useState } from "react";
import { analyzeMfProduct } from "../api/historyApi";

const MONTHS = [
  { id: 1, short: "Oca", label: "Ocak" },
  { id: 2, short: "Şub", label: "Şubat" },
  { id: 3, short: "Mar", label: "Mart" },
  { id: 4, short: "Nis", label: "Nisan" },
  { id: 5, short: "May", label: "Mayıs" },
  { id: 6, short: "Haz", label: "Haziran" },
  { id: 7, short: "Tem", label: "Temmuz" },
  { id: 8, short: "Ağu", label: "Ağustos" },
  { id: 9, short: "Eyl", label: "Eylül" },
  { id: 10, short: "Eki", label: "Ekim" },
  { id: 11, short: "Kas", label: "Kasım" },
  { id: 12, short: "Ara", label: "Aralık" },
];

const MF_PRESETS = [
  { buy: 5, free: 1, label: "5+1" },
  { buy: 10, free: 1, label: "10+1" },
  { buy: 10, free: 2, label: "10+2" },
  { buy: 20, free: 3, label: "20+3" },
  { buy: 25, free: 5, label: "25+5" },
  { buy: 50, free: 10, label: "50+10" },
  { buy: 100, free: 25, label: "100+25" },
];

const MF_STORAGE_KEY = "eczane_mf_module_state_v1";

function loadSavedMfState() {
  try {
    const raw = localStorage.getItem(MF_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export default function MfModuleTab() {
  const fileInputRef = useRef(null);
  const dropdownRef = useRef(null);

  const [initial] = useState(() => loadSavedMfState() || {});

  const [query, setQuery] = useState(typeof initial.query === "string" ? initial.query : "");
  const [excelFile, setExcelFile] = useState(null);
  const [savedFileName, setSavedFileName] = useState(typeof initial.savedFileName === "string" ? initial.savedFileName : "");
  const [excelPeriod, setExcelPeriod] = useState(typeof initial.excelPeriod === "string" ? initial.excelPeriod : "auto");
  const [targetMode, setTargetMode] = useState(typeof initial.targetMode === "string" ? initial.targetMode : "monthly");
  const [targetMonths, setTargetMonths] = useState(
    Array.isArray(initial.targetMonths) && initial.targetMonths.length > 0 ? initial.targetMonths : [12, 1, 2]
  );
  const [monthsOpen, setMonthsOpen] = useState(false);

  const [buyQty, setBuyQty] = useState(Number.isFinite(Number(initial.buyQty)) && Number(initial.buyQty) > 0 ? Number(initial.buyQty) : 10);
  const [freeQty, setFreeQty] = useState(Number.isFinite(Number(initial.freeQty)) && Number(initial.freeQty) >= 0 ? Number(initial.freeQty) : 2);
  const [currentStock, setCurrentStock] = useState(initial.currentStock !== undefined && initial.currentStock !== null ? String(initial.currentStock) : "");

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(initial.result || null);

  useEffect(() => {
    try {
      const payload = {
        query,
        savedFileName,
        excelPeriod,
        targetMode,
        targetMonths,
        buyQty,
        freeQty,
        currentStock,
        result,
      };
      localStorage.setItem(MF_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Depolama dolu veya kapalıysa sessizce devam et
    }
  }, [query, savedFileName, excelPeriod, targetMode, targetMonths, buyQty, freeQty, currentStock, result]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setMonthsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const toggleMonth = (mId) => {
    setTargetMonths((prev) => {
      if (prev.includes(mId)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== mId);
      }
      return [...prev, mId].sort((a, b) => a - b);
    });
  };

  const runAnalysis = async (overrideQuery = null) => {
    const effectiveQuery = overrideQuery !== null ? overrideQuery : query;
    if (!excelFile && !effectiveQuery.trim()) {
      setError("Lütfen bir ilaç adı/barkod girin veya ürün bazlı Excel / PDF yükleyin.");
      return;
    }
    setError("");
    setIsLoading(true);
    try {
      const data = await analyzeMfProduct({
        query: effectiveQuery.trim(),
        targetMode,
        targetMonths,
        excelPeriod,
        buyQty: Math.max(1, Number(buyQty) || 1),
        freeQty: Math.max(0, Number(freeQty) || 0),
        currentStock,
        file: excelFile,
      });
      setResult(data);
      if (excelFile?.name) {
        setSavedFileName(excelFile.name);
      }
    } catch (err) {
      setError(err.message || "MF analizi hesaplanamadı.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleClearAll = () => {
    setQuery("");
    setExcelFile(null);
    setSavedFileName("");
    setExcelPeriod("auto");
    setTargetMode("monthly");
    setTargetMonths([12, 1, 2]);
    setBuyQty(10);
    setFreeQty(2);
    setCurrentStock("");
    setResult(null);
    setError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
    try {
      localStorage.removeItem(MF_STORAGE_KEY);
    } catch {}
  };

  const hasAnySavedData = Boolean(
    result || query.trim() || savedFileName || currentStock !== ""
  );

  const handleSubmit = (e) => {
    e.preventDefault();
    runAnalysis();
  };

  const handlePickCandidate = (cand) => {
    const nextQ = cand.barcode && cand.barcode !== "-" ? cand.barcode : cand.product_name;
    setQuery(nextQ);
    runAnalysis(nextQ);
  };

  const selectedMonthsText = MONTHS.filter((m) => targetMonths.includes(m.id))
    .map((m) => m.short)
    .join(", ");

  const profileValues = result?.product?.monthly_profile
    ? MONTHS.map((m) => Number(result.product.monthly_profile[String(m.id)] || 0))
    : [];
  const maxProfileVal = Math.max(1, ...profileValues);

  return (
    <div>
      <section className="panel" aria-label="MF Modülü Ürün Bazlı Analiz">
        <h2 style={{ marginTop: 0, marginBottom: "6px", color: "var(--navy)" }}>
          MF Modülü (Ürün Bazlı Depo Alım Analizi)
        </h2>
        <p style={{ marginTop: 0, marginBottom: "18px", color: "var(--text-muted)", fontSize: "14px" }}>
          İlaç adı veya barkod girerek <strong>Satış Hafızası</strong> üzerinden mevsimsel hareketi çekin; isterseniz
          ürün bazlı aylık, mevsimlik veya yıllık Excel / PDF yükleyip o veriyi esas alın.
        </p>

        <form onSubmit={handleSubmit}>
          {/* 1. Satır: İlaç arama + Opsiyonel Excel */}
          <div className="sales-controls" style={{ marginTop: 0, marginBottom: "16px", alignItems: "flex-end" }}>
            <div className="control-group" style={{ flex: "1 1 280px" }}>
              <label htmlFor="mf-product-query">İlaç Adı veya Barkod</label>
              <input
                id="mf-product-query"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Örn: ARVELES, PAROL veya 8699832090055"
                disabled={isLoading}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                  fontSize: "14px",
                }}
              />
            </div>

            <div className="control-group" style={{ flex: "1 1 260px" }}>
              <label htmlFor="mf-excel-file">Ürün Bazlı Dosya — Excel / PDF (Opsiyonel)</label>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                <input
                  ref={fileInputRef}
                  id="mf-excel-file"
                  type="file"
                  accept=".xlsx,.xls,.pdf"
                  disabled={isLoading}
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setExcelFile(f);
                    if (f) setSavedFileName(f.name);
                  }}
                  style={{
                    flex: 1,
                    padding: "7px 8px",
                    borderRadius: "8px",
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    fontSize: "13px",
                  }}
                />
                {(excelFile || savedFileName) && (
                  <button
                    type="button"
                    className="btn"
                    style={{
                      padding: "8px 10px",
                      background: "var(--navy-soft)",
                      color: "var(--text)",
                      border: "1px solid var(--border)",
                    }}
                    onClick={() => {
                      setExcelFile(null);
                      setSavedFileName("");
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                  >
                    Temizle
                  </button>
                )}
              </div>
            </div>

            {!excelFile && savedFileName && (
              <div style={{ flex: "1 1 100%", fontSize: "12px", color: "var(--text-muted)", marginTop: "-6px" }}>
                Hafızadaki son dosya sonucu gösteriliyor: <strong>{savedFileName}</strong> (yeni analiz için tekrar dosya seçebilir veya &quot;Veriyi Temizle&quot;ye basabilirsin)
              </div>
            )}

            {excelFile && (
              <div className="control-group" style={{ flex: "0 0 180px" }}>
                <label htmlFor="mf-excel-period">Dosya Dönemi</label>
                <select
                  id="mf-excel-period"
                  value={excelPeriod}
                  onChange={(e) => setExcelPeriod(e.target.value)}
                  disabled={isLoading}
                >
                  <option value="auto">Otomatik (tarih varsa)</option>
                  <option value="monthly">Aylık (1 ay)</option>
                  <option value="seasonal">Mevsimlik (3 ay)</option>
                  <option value="annual">Yıllık (12 ay)</option>
                </select>
              </div>
            )}
          </div>

          {/* 2. Satır: Stok Hedefi + Mevcut Stok */}
          <div className="sales-controls" style={{ marginTop: 0, marginBottom: "16px", alignItems: "flex-end" }}>
            <div className="control-group" style={{ flex: "0 0 auto" }}>
              <label>Stok Hedefi</label>
              <div
                style={{
                  display: "inline-flex",
                  gap: "6px",
                  padding: "4px",
                  background: "var(--navy-soft)",
                  borderRadius: "8px",
                  border: "1px solid var(--border)",
                }}
              >
                {[
                  { id: "monthly", label: "Aylık" },
                  { id: "annual", label: "Yıllık" },
                  { id: "custom", label: "Özel (Ay Seç)" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTargetMode(opt.id)}
                    style={{
                      padding: "7px 14px",
                      borderRadius: "6px",
                      border: "none",
                      fontSize: "13px",
                      fontWeight: 600,
                      cursor: "pointer",
                      background: targetMode === opt.id ? "var(--navy)" : "transparent",
                      color: targetMode === opt.id ? "#ffffff" : "var(--text)",
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {targetMode === "custom" && (
              <div className="control-group" style={{ position: "relative", minWidth: "0", width: "100%" }} ref={dropdownRef}>
                <label>Hedef Aylar</label>
                <button
                  type="button"
                  onClick={() => setMonthsOpen((v) => !v)}
                  style={{
                    width: "100%",
                    padding: "10px 12px",
                    borderRadius: "8px",
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    fontSize: "14px",
                    textAlign: "left",
                    cursor: "pointer",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span>{selectedMonthsText || "Ay seçin..."}</span>
                  <span style={{ opacity: 0.7 }}>{monthsOpen ? "▲" : "▼"}</span>
                </button>
                {monthsOpen && (
                  <div
                    style={{
                      position: "absolute",
                      top: "100%",
                      left: 0,
                      right: 0,
                      marginTop: "6px",
                      background: "var(--white)",
                      border: "1px solid var(--border)",
                      borderRadius: "10px",
                      padding: "10px",
                      zIndex: 30,
                      display: "grid",
                      gridTemplateColumns: "repeat(3, 1fr)",
                      gap: "6px",
                      boxShadow: "0 10px 25px rgba(0,0,0,0.28)",
                    }}
                  >
                    {MONTHS.map((m) => {
                      const active = targetMonths.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleMonth(m.id)}
                          style={{
                            padding: "7px 6px",
                            borderRadius: "6px",
                            border: active ? "1px solid var(--navy)" : "1px solid var(--border)",
                            background: active ? "var(--navy)" : "var(--bg)",
                            color: active ? "#ffffff" : "var(--text)",
                            fontSize: "12px",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="control-group" style={{ maxWidth: "190px" }}>
              <label htmlFor="mf-current-stock">Mevcut Stok (Opsiyonel)</label>
              <input
                id="mf-current-stock"
                type="number"
                min="0"
                step="1"
                value={currentStock}
                onChange={(e) => setCurrentStock(e.target.value)}
                placeholder="Boşsa sistemden alır"
                disabled={isLoading}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                  fontSize: "14px",
                }}
              />
            </div>
          </div>

          {/* 3. Satır: Depo Şartları + Özel MF + Hesapla */}
          <div
            style={{
              padding: "14px",
              borderRadius: "10px",
              background: "var(--navy-soft)",
              border: "1px solid var(--border)",
              marginBottom: "16px",
            }}
          >
            <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--text)", marginBottom: "10px" }}>
              Depo Şartları (Hızlı Seçim veya Özel MF)
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}>
              {MF_PRESETS.map((p) => {
                const isSelected = Number(buyQty) === p.buy && Number(freeQty) === p.free;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setBuyQty(p.buy);
                      setFreeQty(p.free);
                    }}
                    style={{
                      padding: "6px 12px",
                      borderRadius: "8px",
                      border: isSelected ? "1px solid var(--navy)" : "1px solid var(--border)",
                      background: isSelected ? "var(--navy)" : "var(--white)",
                      color: isSelected ? "#ffffff" : "var(--text)",
                      fontSize: "13px",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "flex-end" }}>
              <div className="control-group" style={{ flex: "1 1 110px", maxWidth: "160px", minWidth: "0" }}>
                <label htmlFor="mf-buy-qty">Alınan (Ücretli)</label>
                <input
                  id="mf-buy-qty"
                  type="number"
                  min="1"
                  step="1"
                  value={buyQty}
                  onChange={(e) => setBuyQty(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "9px 10px",
                    borderRadius: "8px",
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    fontSize: "14px",
                  }}
                />
              </div>
              <span style={{ paddingBottom: "10px", fontWeight: 700, color: "var(--text)" }}>+</span>
              <div className="control-group" style={{ flex: "1 1 110px", maxWidth: "160px", minWidth: "0" }}>
                <label htmlFor="mf-free-qty">Özel MF (Bedelsiz)</label>
                <input
                  id="mf-free-qty"
                  type="number"
                  min="0"
                  step="1"
                  value={freeQty}
                  onChange={(e) => setFreeQty(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "9px 10px",
                    borderRadius: "8px",
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    fontSize: "14px",
                  }}
                />
              </div>
              <div style={{ flex: 1 }} />
              {hasAnySavedData && (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={isLoading}
                  onClick={handleClearAll}
                  style={{ padding: "10px 16px", fontSize: "14px", fontWeight: 600 }}
                >
                  Veriyi Temizle
                </button>
              )}
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isLoading}
                style={{ padding: "10px 22px", fontSize: "14px", fontWeight: 600 }}
              >
                {isLoading ? "Hesaplanıyor..." : "MF Önerisini Hesapla"}
              </button>
            </div>
          </div>
        </form>

        {error && (
          <div className="alert alert-error" role="alert">
            <strong>Hata:</strong> {error}
          </div>
        )}
      </section>

      {result && (
        <>
          {result.warnings?.length > 0 && (
            <div className="alert" style={{ background: "var(--navy-soft)", border: "1px solid var(--border)", color: "var(--text)", marginBottom: "16px" }}>
              {result.warnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}

          {result.candidates?.length > 1 && (
            <section className="panel" style={{ padding: "12px 16px", marginBottom: "16px" }}>
              <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--text-muted)", marginBottom: "8px" }}>
                Eşleşen diğer ürünler ({result.candidates.length}):
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {result.candidates.slice(0, 12).map((c) => {
                  const isCurrent = c.barcode === result.product.barcode && c.product_name === result.product.product_name;
                  return (
                    <button
                      key={`${c.barcode}-${c.product_name}`}
                      type="button"
                      onClick={() => handlePickCandidate(c)}
                      style={{
                        padding: "5px 10px",
                        borderRadius: "999px",
                        border: isCurrent ? "1px solid var(--navy)" : "1px solid var(--border)",
                        background: isCurrent ? "var(--navy)" : "var(--bg)",
                        color: isCurrent ? "#ffffff" : "var(--text)",
                        fontSize: "12px",
                        cursor: "pointer",
                      }}
                    >
                      {c.product_name} ({c.monthly_avg}/ay)
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <section className="panel" style={{ marginBottom: "16px" }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "12px", alignItems: "center", marginBottom: "14px" }}>
              <div>
                <h3 style={{ margin: 0, color: "var(--navy)" }}>{result.product.product_name}</h3>
                <div style={{ fontSize: "13px", color: "var(--text-muted)", marginTop: "4px" }}>
                  Barkod: <strong>{result.product.barcode}</strong> • Mevsim eğilimi:{" "}
                  <strong>{result.product.season_tag}</strong>
                  {result.product.peak_month !== "-" && (
                    <>
                      {" "}• Zirve ay: <strong>{result.product.peak_month}</strong>
                    </>
                  )}
                </div>
              </div>
              <div
                style={{
                  fontSize: "12px",
                  padding: "6px 10px",
                  borderRadius: "999px",
                  background: "var(--navy-soft)",
                  border: "1px solid var(--border)",
                  color: "var(--text)",
                }}
              >
                Kaynak: {result.source_label}
              </div>
            </div>

            <div className="summary-grid" style={{ marginBottom: "16px" }}>
              <div className="summary-card navy">
                <span className="card-label">Hedef Dönem Talebi</span>
                <span className="card-value">{result.plan.expected_demand}</span>
                <span className="card-hint">{result.plan.target_label}</span>
              </div>

              <div className="summary-card green">
                <span className="card-label">Önerilen Depo Alımı</span>
                <span className="card-value">
                  {result.plan.bundle_count} set ({result.plan.mf_label})
                </span>
                <span className="card-hint">
                  {result.plan.paid_units} ücretli + {result.plan.free_units} MF = {result.plan.total_received} kutu
                </span>
              </div>

              <div className="summary-card navy">
                <span className="card-label">MF Avantajı (İndirim)</span>
                <span className="card-value">%{result.plan.effective_discount_pct}</span>
                <span className="card-hint">
                  Mevcut stok: {result.plan.current_stock}
                  {result.auto_stock_used ? " (sistemden)" : ""}
                </span>
              </div>

              <div className="summary-card green">
                <span className="card-label">Alım Sonrası Yeterlilik</span>
                <span className="card-value">
                  {result.plan.days_of_cover != null ? `${result.plan.days_of_cover} gün` : "-"}
                </span>
                <span className="card-hint">
                  Toplam stok: {result.plan.ending_stock} kutu
                  {result.plan.months_of_cover != null ? ` (~${result.plan.months_of_cover} ay)` : ""}
                </span>
              </div>
            </div>

            <div
              style={{
                padding: "12px 14px",
                borderRadius: "8px",
                background: "var(--navy-soft)",
                border: "1px solid var(--border)",
                color: "var(--text)",
                fontSize: "14px",
                marginBottom: "18px",
              }}
            >
              {result.plan.status_note}
            </div>

            <div>
              <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--text)", marginBottom: "10px" }}>
                Aylık Satış Hareketi (Seçili hedef aylar vurgulanır)
              </div>
              <div
                className="month-grid-scroll"
                style={{
                  padding: "12px 8px 6px",
                  borderRadius: "10px",
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                }}
              >
              <div
                className="month-grid-12"
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
                  gap: "6px",
                  alignItems: "end",
                  height: "150px",
                }}
              >
                {MONTHS.map((m) => {
                  const val = Number(result.product.monthly_profile?.[String(m.id)] || 0);
                  const pct = Math.max(4, Math.round((val / maxProfileVal) * 100));
                  const isTarget = result.plan.target_months?.includes(m.id);
                  return (
                    <div
                      key={m.id}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "flex-end",
                        height: "100%",
                        gap: "4px",
                      }}
                      title={`${m.label}: ${val} kutu`}
                    >
                      <span style={{ fontSize: "10px", color: "var(--text-muted)" }}>{val > 0 ? val : "0"}</span>
                      <div
                        style={{
                          width: "100%",
                          maxWidth: "36px",
                          height: `${pct}%`,
                          minHeight: "4px",
                          borderRadius: "4px 4px 0 0",
                          background: isTarget ? "var(--green)" : "var(--navy)",
                          opacity: isTarget ? 1 : 0.65,
                        }}
                      />
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: isTarget ? 700 : 500,
                          color: isTarget ? "var(--text)" : "var(--text-muted)",
                        }}
                      >
                        {m.short}
                      </span>
                    </div>
                  );
                })}
              </div>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
