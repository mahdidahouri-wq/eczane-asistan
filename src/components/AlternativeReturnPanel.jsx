import React, { useMemo, useState } from "react";

const TERM_OPTIONS = [
  { value: "0", label: "Peşin / Nakit (0 gün)", days: 0 },
  { value: "30", label: "1 Aylık Vade (30 gün)", days: 30 },
  { value: "60", label: "2 Aylık Vade (60 gün)", days: 60 },
  { value: "90", label: "3 Aylık Vade (90 gün)", days: 90 },
  { value: "120", label: "4 Aylık Vade (120 gün)", days: 120 },
  { value: "custom", label: "Özel Vade (Gün gir)", days: null },
];

const WITHHOLDING_PRESETS = [
  { value: 0, label: "%0 (Net)" },
  { value: 10, label: "%10" },
  { value: 15, label: "%15" },
  { value: 17.5, label: "%17,5" },
];

function formatTl(val) {
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits: 0,
  }).format(Number(val) || 0);
}

function formatPct(val) {
  const num = Number(val) || 0;
  return `%${num.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
}

export default function AlternativeReturnPanel({
  summary,
  budgetTl,
  expectedHikePct,
  maxStockDays,
  warehouseTermOption,
  setWarehouseTermOption,
  warehouseTermDays,
  setWarehouseTermDays,
  warehouseFeePct,
  setWarehouseFeePct,
  onBack,
}) {
  const [annualRatePct, setAnnualRatePct] = useState(42);
  const [withholdingPct, setWithholdingPct] = useState(0);
  const [durationMode, setDurationMode] = useState("gradual"); // "gradual" | "full"
  const [customStockDays, setCustomStockDays] = useState(maxStockDays || 45);
  const [manualBudget, setManualBudget] = useState(budgetTl || 100000);
  const [manualGain, setManualGain] = useState(
    Math.round(((budgetTl || 100000) * (expectedHikePct || 25)) / 100)
  );
  const [useManualOverride, setUseManualOverride] = useState(false);

  const hasSim = Boolean(summary && Number(summary.used_budget_tl) > 0);
  const usingSim = hasSim && !useManualOverride;

  const activeBudget = usingSim ? Number(summary.used_budget_tl || 0) : Math.max(0, Number(manualBudget) || 0);
  const activeGrossGain = usingSim
    ? Number(summary.estimated_total_gain_tl || 0)
    : Math.max(0, Number(manualGain) || 0);
  const activeHikePct = usingSim ? Number(summary.expected_hike_pct || expectedHikePct || 0) : (activeBudget > 0 ? (activeGrossGain / activeBudget) * 100 : 0);
  const activeStockDays = Math.max(1, Number(usingSim ? maxStockDays : customStockDays) || 45);
  const activeTermDays = Math.max(0, Number(warehouseTermDays) || 0);
  const activeFeePct = Math.max(0, Number(warehouseFeePct) || 0);

  const calc = useMemo(() => {
    const netAnnualRate = Math.max(0, Number(annualRatePct) || 0) * (1 - Math.max(0, Number(withholdingPct) || 0) / 100);
    const effectiveStockDays = durationMode === "gradual" ? activeStockDays / 2 : activeStockDays;

    // Depo vadesi nedeniyle nakdin gerçekten bağlı kaldığı gün ve elde kalan serbest vade günü
    const netCashTieUpDays = Math.max(0, effectiveStockDays - activeTermDays);
    const surplusFloatDays = Math.max(0, activeTermDays - effectiveStockDays);

    // Depo vade farkı / ek maliyet
    const warehouseFeeTl = activeBudget * (activeFeePct / 100);
    const netHikeGainTl = activeGrossGain - warehouseFeeTl;

    // Vadeli mevduatın aynı stok süresinde getireceği alternatif kazanç
    const depositGainTl = activeBudget * (netAnnualRate / 100) * (effectiveStockDays / 365);

    // Eğer depo vadesi stokun nakde dönüşme süresinden uzunsa, erken tahsil edilen paranın vadeli mevduatta kazandığı ek faiz
    const vadeBonusTl = activeBudget * (netAnnualRate / 100) * (surplusFloatDays / 365);

    // Toplam stok stratejisi net getirisi
    const totalStockStrategyTl = netHikeGainTl + vadeBonusTl;

    // Fark (pozitifse ilaç stoku, negatifse vadeli mevduat avantajlı)
    const diffTl = totalStockStrategyTl - depositGainTl;

    // Başabaş zam oranı (%): depo vade farkı + fırsat maliyeti (mevduat) - vade bonusu
    const breakEvenGainTl = Math.max(0, depositGainTl - vadeBonusTl + warehouseFeeTl);
    const breakEvenHikePct = activeBudget > 0 ? (breakEvenGainTl / activeBudget) * 100 : 0;

    // Gerçekleşen net getiri yüzdesi (yatırılan bütçeye göre)
    const stockRoiPct = activeBudget > 0 ? (totalStockStrategyTl / activeBudget) * 100 : 0;
    const depositRoiPct = activeBudget > 0 ? (depositGainTl / activeBudget) * 100 : 0;

    return {
      netAnnualRate,
      effectiveStockDays,
      netCashTieUpDays,
      surplusFloatDays,
      warehouseFeeTl,
      netHikeGainTl,
      depositGainTl,
      vadeBonusTl,
      totalStockStrategyTl,
      diffTl,
      breakEvenGainTl,
      breakEvenHikePct,
      stockRoiPct,
      depositRoiPct,
    };
  }, [annualRatePct, withholdingPct, durationMode, activeStockDays, activeTermDays, activeFeePct, activeBudget, activeGrossGain]);

  const termLabel =
    activeTermDays === 0
      ? "Peşin (0 gün)"
      : `${activeTermDays} gün${activeTermDays % 30 === 0 ? ` (${activeTermDays / 30} ay)` : ""}`;

  // Karar rozeti durumu
  let verdictTone = "tie"; // "stock" | "deposit" | "tie"
  let verdictBg = "var(--navy-soft)";
  let verdictBorder = "var(--navy)";
  let verdictColor = "var(--navy)";
  let verdictText = "İlaç stoku ve vadeli mevduat neredeyse aynı getiriyi sunuyor.";

  if (calc.diffTl > 250) {
    verdictTone = "stock";
    verdictBg = "rgba(16, 185, 129, 0.12)";
    verdictBorder = "#10b981";
    verdictColor = "#047857";
    verdictText = `Bu koşullarla ilaç stoku (${termLabel}), vadeli mevduattan ${formatTl(calc.diffTl)} daha kârlı.`;
  } else if (calc.diffTl < -250) {
    verdictTone = "deposit";
    verdictBg = "rgba(239, 68, 68, 0.12)";
    verdictBorder = "#ef4444";
    verdictColor = "#b91c1c";
    verdictText = `Bu zam oranıyla stok yerine vadeli mevduatta kalmak ${formatTl(Math.abs(calc.diffTl))} daha kârlı.`;
  }

  // Grafik çubukları için maksimum değer
  const chartRows = [
    {
      key: "hike",
      label: "İlaç Stoku (Net Zam Kazancı)",
      value: calc.netHikeGainTl,
      color: "#10b981",
      sub: `${formatPct(activeHikePct)} zam • ${activeFeePct > 0 ? `${formatPct(activeFeePct)} vade farkı düşüldü` : "ek vade farkı yok"}`,
    },
    ...(calc.vadeBonusTl > 0
      ? [
          {
            key: "float",
            label: "Depo Vade Avantajı (Ek Faiz)",
            value: calc.vadeBonusTl,
            color: "#3b82f6",
            sub: `${Math.round(calc.surplusFloatDays)} gün erken tahsilat getirisi`,
          },
          {
            key: "total",
            label: "Toplam Stok Stratejisi",
            value: calc.totalStockStrategyTl,
            color: "var(--navy)",
            sub: `Zam kazancı + vade avantajı (${formatPct(calc.stockRoiPct)} net)`,
          },
        ]
      : []),
    {
      key: "deposit",
      label: "Vadeli Mevduat (Aynı Süre)",
      value: calc.depositGainTl,
      color: "#f59e0b",
      sub: `${Math.round(calc.effectiveStockDays)} gün • Yıllık net ${formatPct(calc.netAnnualRate)}`,
    },
  ];
  const maxBar = Math.max(1, ...chartRows.map((r) => Math.max(0, r.value)));

  return (
    <section className="panel" aria-label="Alternatif Getiri Kıyaslaması">
      <div className="table-header" style={{ marginBottom: "14px" }}>
        <div>
          <h2 className="table-title" style={{ marginBottom: "4px" }}>
            Alternatif Getiri Kıyaslaması
          </h2>
          <p className="card-hint" style={{ margin: 0 }}>
            Aynı bütçe ve sürede ilaç stoku (zam kazancı + depo vade avantajı) ile <strong>Vadeli Mevduat</strong> getirisini kıyaslayın.
          </p>
        </div>

        <button type="button" className="btn btn-outline" onClick={onBack}>
          ← Zam Simülasyonuna Dön
        </button>
      </div>

      {/* Veri kaynağı rozeti */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "10px",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 14px",
          borderRadius: "10px",
          background: "var(--bg)",
          border: "1px solid var(--border)",
          marginBottom: "16px",
        }}
      >
        <div style={{ fontSize: "0.88rem", color: "var(--text)" }}>
          {usingSim ? (
            <>
              <strong>Simülasyon verisi kullanılıyor:</strong> {formatTl(activeBudget)} bütçe •{" "}
              {formatTl(activeGrossGain)} tahmini zam kazancı ({formatPct(activeHikePct)})
            </>
          ) : (
            <>
              <strong>Manuel değerlerle hesaplanıyor</strong>
              {!hasSim ? " (henüz dosya yüklenmediği için test değerleri açık)" : ""}
            </>
          )}
        </div>
        {hasSim && (
          <button
            type="button"
            className="btn btn-outline"
            style={{ padding: "5px 10px", fontSize: "0.8rem" }}
            onClick={() => {
              if (!useManualOverride) {
                setManualBudget(activeBudget);
                setManualGain(activeGrossGain);
                setCustomStockDays(maxStockDays || 45);
              }
              setUseManualOverride((v) => !v);
            }}
          >
            {usingSim ? "Değerleri Elle Değiştir" : "Simülasyon Verisine Dön"}
          </button>
        )}
      </div>

      {/* Tek cümlelik karar rozeti */}
      <div
        role="status"
        style={{
          padding: "14px 16px",
          borderRadius: "12px",
          background: verdictBg,
          border: `1.5px solid ${verdictBorder}`,
          color: "var(--text)",
          fontWeight: 700,
          fontSize: "0.98rem",
          marginBottom: "18px",
          display: "flex",
          flexWrap: "wrap",
          gap: "8px",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <span style={{ color: verdictTone === "stock" ? "#059669" : verdictTone === "deposit" ? "#dc2626" : "var(--text)" }}>
          {verdictTone === "stock" ? "✓ " : verdictTone === "deposit" ? "! " : "≈ "}
          {verdictText}
        </span>
        <span
          style={{
            fontSize: "0.82rem",
            fontWeight: 600,
            padding: "4px 10px",
            borderRadius: "999px",
            background: "var(--white)",
            border: "1px solid var(--border)",
            color: "var(--text)",
          }}
        >
          Başabaş Zam: {formatPct(calc.breakEvenHikePct)}
        </span>
      </div>

      {/* Ayarlanabilir Girdiler */}
      <div className="sales-controls" style={{ marginBottom: "18px" }}>
        {!usingSim && (
          <>
            <div className="control-group">
              <label htmlFor="alt-budget">Kullanılan Bütçe (TL)</label>
              <input
                id="alt-budget"
                type="number"
                min="0"
                step="5000"
                value={manualBudget}
                onChange={(e) => setManualBudget(Number(e.target.value))}
              />
            </div>
            <div className="control-group">
              <label htmlFor="alt-gain">Tahmini Zam Kazancı (TL)</label>
              <input
                id="alt-gain"
                type="number"
                min="0"
                step="500"
                value={manualGain}
                onChange={(e) => setManualGain(Number(e.target.value))}
              />
            </div>
            <div className="control-group">
              <label htmlFor="alt-stock-days">Stok Süresi (Gün)</label>
              <input
                id="alt-stock-days"
                type="number"
                min="1"
                max="365"
                value={customStockDays}
                onChange={(e) => setCustomStockDays(Number(e.target.value))}
              />
            </div>
          </>
        )}

        <div className="control-group">
          <label htmlFor="alt-rate">Yıllık Vadeli Mevduat Oranı (%)</label>
          <input
            id="alt-rate"
            type="number"
            min="0"
            max="200"
            step="0.5"
            value={annualRatePct}
            onChange={(e) => setAnnualRatePct(Number(e.target.value))}
          />
        </div>

        <div className="control-group">
          <label htmlFor="alt-term">Depo Alım Anlaşması (Vade)</label>
          <select
            id="alt-term"
            value={warehouseTermOption}
            onChange={(e) => {
              const val = e.target.value;
              setWarehouseTermOption(val);
              const found = TERM_OPTIONS.find((t) => t.value === val);
              if (found && found.days !== null) setWarehouseTermDays(found.days);
            }}
          >
            {TERM_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {warehouseTermOption === "custom" && (
          <div className="control-group">
            <label htmlFor="alt-term-custom">Özel Vade Süresi (Gün)</label>
            <input
              id="alt-term-custom"
              type="number"
              min="0"
              max="365"
              value={warehouseTermDays}
              onChange={(e) => setWarehouseTermDays(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
        )}

        <div className="control-group">
          <label htmlFor="alt-fee">Depo Vade Farkı / Kredi (%)</label>
          <input
            id="alt-fee"
            type="number"
            min="0"
            max="100"
            step="0.5"
            value={warehouseFeePct}
            onChange={(e) => setWarehouseFeePct(Math.max(0, Number(e.target.value) || 0))}
            title="Vadeli alım veya kredi kullanıyorsanız toplam ek maliyet yüzdesi"
          />
        </div>

        <div className="control-group">
          <label htmlFor="alt-mode">Süre Hesabı Modu</label>
          <select
            id="alt-mode"
            value={durationMode}
            onChange={(e) => setDurationMode(e.target.value)}
          >
            <option value="gradual">Kademeli Satış (Gerçekçi: Gün / 2)</option>
            <option value="full">Tam Vade (Temkinli: Tüm Gün)</option>
          </select>
        </div>
      </div>

      {/* Stopaj hızlı seçimi */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", marginBottom: "18px" }}>
        <span style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--text)" }}>Stopaj Düşümü:</span>
        {WITHHOLDING_PRESETS.map((p) => {
          const active = Number(withholdingPct) === p.value;
          return (
            <button
              key={p.value}
              type="button"
              onClick={() => setWithholdingPct(p.value)}
              style={{
                padding: "5px 12px",
                borderRadius: "8px",
                border: `1px solid ${active ? "var(--navy)" : "var(--border)"}`,
                background: active ? "var(--navy)" : "var(--bg)",
                color: active ? "#ffffff" : "var(--text)",
                fontSize: "0.82rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {p.label}
            </button>
          );
        })}
        <span style={{ fontSize: "0.82rem", color: "var(--text-muted, #64748b)", marginLeft: "4px" }}>
          Etkin yıllık net faiz: <strong>{formatPct(calc.netAnnualRate)}</strong>
        </span>
      </div>

      {/* 3 KPI Kartı */}
      <div className="summary-grid" style={{ marginBottom: "20px" }}>
        <div className="summary-card green">
          <span className="card-label">Toplam Stok Stratejisi Net Getirisi</span>
          <span className="card-value">{formatTl(calc.totalStockStrategyTl)}</span>
          <span className="card-hint">
            Net zam {formatTl(calc.netHikeGainTl)}
            {calc.vadeBonusTl > 0 ? ` + vade faizi ${formatTl(calc.vadeBonusTl)}` : ""} ({formatPct(calc.stockRoiPct)})
          </span>
        </div>

        <div className="summary-card navy">
          <span className="card-label">Vadeli Mevduat Getirisi</span>
          <span className="card-value">{formatTl(calc.depositGainTl)}</span>
          <span className="card-hint">
            {Math.round(calc.effectiveStockDays)} gün • {formatPct(calc.depositRoiPct)} dönemlik getiri
          </span>
        </div>

        <div className="summary-card navy">
          <span className="card-label">Başabaş Zam Oranı</span>
          <span className="card-value">{formatPct(calc.breakEvenHikePct)}</span>
          <span className="card-hint">
            {calc.breakEvenHikePct === 0
              ? "Depo vadesi tek başına maliyeti karşılıyor"
              : `Mevduatı geçmek için gereken min. zam (${formatTl(calc.breakEvenGainTl)})`}
          </span>
        </div>
      </div>

      {/* Yatay Çubuk Grafik */}
      <div
        style={{
          padding: "16px",
          borderRadius: "12px",
          background: "var(--bg)",
          border: "1px solid var(--border)",
          marginBottom: "18px",
        }}
      >
        <h3 style={{ margin: "0 0 12px 0", fontSize: "0.95rem", color: "var(--text)" }}>
          Getiri Karşılaştırma Grafiği
        </h3>
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {chartRows.map((row) => {
            const pct = Math.max(0, Math.min(100, (Math.max(0, row.value) / maxBar) * 100));
            return (
              <div key={row.key}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", marginBottom: "4px", fontSize: "0.86rem" }}>
                  <span style={{ fontWeight: 600, color: "var(--text)" }}>{row.label}</span>
                  <span style={{ fontWeight: 700, color: "var(--text)" }}>{formatTl(row.value)}</span>
                </div>
                <div
                  style={{
                    width: "100%",
                    height: "14px",
                    borderRadius: "999px",
                    background: "var(--white)",
                    border: "1px solid var(--border)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${pct}%`,
                      height: "100%",
                      borderRadius: "999px",
                      background: row.color,
                      transition: "width 0.25s ease",
                    }}
                  />
                </div>
                <div style={{ fontSize: "0.76rem", color: "var(--text-muted, #64748b)", marginTop: "2px" }}>
                  {row.sub}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Detay Tablosu */}
      <div className="table-container">
        <table className="data-table">
          <thead>
            <tr>
              <th>Kalem</th>
              <th>Süre / Oran</th>
              <th>Tutar</th>
              <th>Açıklama</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Kullanılan Bütçe</td>
              <td>{activeStockDays} gün stok</td>
              <td><strong>{formatTl(activeBudget)}</strong></td>
              <td>{usingSim ? "Zam simülasyonu çıktısından" : "Manuel giriş"}</td>
            </tr>
            <tr>
              <td>Brüt Zam Kazancı</td>
              <td>{formatPct(activeHikePct)}</td>
              <td>{formatTl(activeGrossGain)}</td>
              <td>Depo vade farkı öncesi tahmini kâr</td>
            </tr>
            <tr>
              <td>Depo Vade Farkı / Kredi</td>
              <td>{formatPct(activeFeePct)}</td>
              <td style={{ color: calc.warehouseFeeTl > 0 ? "#dc2626" : "var(--text)" }}>
                {calc.warehouseFeeTl > 0 ? `-${formatTl(calc.warehouseFeeTl)}` : formatTl(0)}
              </td>
              <td>{termLabel} alım anlaşması ek maliyeti</td>
            </tr>
            <tr>
              <td>Nakit Bağlanma Süresi</td>
              <td>{Math.round(calc.netCashTieUpDays)} gün</td>
              <td>—</td>
              <td>
                {durationMode === "gradual" ? `Ortalama satış ${Math.round(calc.effectiveStockDays)} gün` : `Tam vade ${Math.round(calc.effectiveStockDays)} gün`}
                {" − "}
                {activeTermDays} gün depo vadesi
              </td>
            </tr>
            {calc.surplusFloatDays > 0 && (
              <tr>
                <td>Vade Avantajı (Ek Mevduat)</td>
                <td>{Math.round(calc.surplusFloatDays)} gün</td>
                <td style={{ color: "#2563eb", fontWeight: 700 }}>+{formatTl(calc.vadeBonusTl)}</td>
                <td>Ödeme gününe kadar kasada kalan paranın net faiz getirisi</td>
              </tr>
            )}
            <tr>
              <td><strong>Vadeli Mevduat (Alternatif)</strong></td>
              <td>{Math.round(calc.effectiveStockDays)} gün • {formatPct(calc.netAnnualRate)}</td>
              <td><strong>{formatTl(calc.depositGainTl)}</strong></td>
              <td>Aynı bütçeyi peşin mevduata yatırma getirisi</td>
            </tr>
            <tr>
              <td><strong>Net Fark (Stok − Mevduat)</strong></td>
              <td>Başabaş: {formatPct(calc.breakEvenHikePct)}</td>
              <td style={{ fontWeight: 700, color: calc.diffTl >= 0 ? "#059669" : "#dc2626" }}>
                {calc.diffTl >= 0 ? "+" : ""}{formatTl(calc.diffTl)}
              </td>
              <td>{calc.diffTl >= 0 ? "İlaç stoku avantajlı" : "Vadeli mevduat avantajlı"}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
