import React, { useEffect, useRef, useState } from "react";

const SHELF_ROWS = [
  // [y, heights, colors_after, colors_before]
  { y: 24, h: 48 },
  { y: 102, h: 50 },
  { y: 182, h: 48 },
  { y: 260, h: 52 },
];

// Deterministic tidy shelf boxes (after Eczane Asistan)
function AfterShelfSvg() {
  const palette = ["#0f766e", "#1e3a5f", "#2563eb", "#0d9488", "#3b82f6", "#334155", "#0284c7", "#10b981"];
  const softBg = "#f1f5f9";
  return (
    <svg viewBox="0 0 640 340" className="shelf-svg" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="640" height="340" fill="#e8f1f5" />
      <rect x="0" y="0" width="640" height="340" fill="url(#afterWall)" />
      <defs>
        <linearGradient id="afterWall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f0f9ff" />
          <stop offset="100%" stopColor="#e2eff5" />
        </linearGradient>
      </defs>

      {/* Subtle shelf frame */}
      <rect x="20" y="12" width="600" height="316" rx="10" fill={softBg} stroke="#cbd5e1" strokeWidth="2" />
      <line x1="320" y1="12" x2="320" y2="328" stroke="#cbd5e1" strokeWidth="4" />

      {SHELF_ROWS.map((row, ri) => {
        const boxes = [];
        let x = 36;
        let idx = ri * 17;
        while (x < 300) {
          const w = 18 + ((idx * 7) % 16);
          const bh = row.h - 4 - ((idx * 5) % 12);
          const c = palette[idx % palette.length];
          boxes.push(
            <g key={`al-${ri}-${idx}`}>
              <rect x={x} y={row.y + (row.h - bh)} width={w} height={bh} rx="2.5" fill={c} opacity="0.92" />
              <rect x={x + 2} y={row.y + (row.h - bh) + 5} width={Math.max(4, w - 4)} height="6" rx="1" fill="#ffffff" opacity="0.72" />
              <rect x={x + 2} y={row.y + (row.h - bh) + 14} width={Math.max(4, w - 8)} height="3" rx="1" fill="#ffffff" opacity="0.45" />
            </g>
          );
          x += w + 5;
          idx += 1;
        }
        x = 336;
        while (x < 600) {
          const w = 18 + ((idx * 11) % 16);
          const bh = row.h - 4 - ((idx * 3) % 12);
          const c = palette[(idx + 2) % palette.length];
          boxes.push(
            <g key={`ar-${ri}-${idx}`}>
              <rect x={x} y={row.y + (row.h - bh)} width={w} height={bh} rx="2.5" fill={c} opacity="0.92" />
              <rect x={x + 2} y={row.y + (row.h - bh) + 5} width={Math.max(4, w - 4)} height="6" rx="1" fill="#ffffff" opacity="0.72" />
              <rect x={x + 2} y={row.y + (row.h - bh) + 14} width={Math.max(4, w - 8)} height="3" rx="1" fill="#ffffff" opacity="0.45" />
            </g>
          );
          x += w + 5;
          idx += 1;
        }
        return (
          <g key={`arow-${ri}`}>
            {boxes}
            <rect x="24" y={row.y + row.h} width="592" height="7" rx="2" fill="#cbd5e1" />
            <rect x="24" y={row.y + row.h + 5} width="592" height="2" fill="#94a3b8" opacity="0.45" />
          </g>
        );
      })}
    </svg>
  );
}

// Cluttered overstocked shelf boxes (before Eczane Asistan)
function BeforeShelfSvg() {
  const palette = ["#d97706", "#b45309", "#dc2626", "#9ca3af", "#c2410c", "#64748b", "#ea580c"];
  return (
    <svg viewBox="0 0 640 340" className="shelf-svg" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="640" height="340" fill="#f3efe9" />
      <rect x="20" y="12" width="600" height="316" rx="10" fill="#ebe6de" stroke="#cbbba6" strokeWidth="2" />
      <line x1="320" y1="12" x2="320" y2="328" stroke="#cbbba6" strokeWidth="4" />

      {SHELF_ROWS.map((row, ri) => {
        const boxes = [];
        // Left side: huge blocks of duplicate overstock + gaps
        const sameColor = palette[ri % palette.length];
        for (let k = 0; k < 5; k++) {
          const x = 36 + k * 24;
          boxes.push(
            <g key={`bl1-${ri}-${k}`}>
              <rect x={x} y={row.y + 4} width="22" height={row.h - 4} rx="2" fill={sameColor} opacity="0.88" />
              <rect x={x + 2} y={row.y + 10} width="18" height="5" rx="1" fill="#fff7ed" opacity="0.65" />
            </g>
          );
        }
        // Empty missing-variety gap!
        boxes.push(
          <rect
            key={`bgap-${ri}`}
            x="166"
            y={row.y + 10}
            width="64"
            height={row.h - 14}
            rx="4"
            fill="none"
            stroke="#dc2626"
            strokeWidth="1.5"
            strokeDasharray="4 4"
            opacity="0.55"
          />
        );
        for (let k = 0; k < 3; k++) {
          const x = 240 + k * 22;
          boxes.push(
            <rect key={`bl2-${ri}-${k}`} x={x} y={row.y + 10} width="20" height={row.h - 10} rx="2" fill={palette[(ri + 2) % palette.length]} opacity="0.85" />
          );
        }
        // Right side: crowded double-stacked boxes
        for (let k = 0; k < 8; k++) {
          const x = 338 + k * 32;
          const bh = row.h - 2 - (k % 2) * 8;
          boxes.push(
            <g key={`br-${ri}-${k}`}>
              <rect x={x} y={row.y + (row.h - bh)} width="28" height={bh} rx="2" fill={palette[(ri + (k > 4 ? 1 : 3)) % palette.length]} opacity="0.86" />
              <rect x={x + 3} y={row.y + (row.h - bh) + 5} width="22" height="4" rx="1" fill="#ffffff" opacity="0.55" />
            </g>
          );
        }
        return (
          <g key={`brow-${ri}`}>
            {boxes}
            <rect x="24" y={row.y + row.h} width="592" height="7" rx="2" fill="#c7b8a3" />
          </g>
        );
      })}
    </svg>
  );
}

export default function ShelfCompareSection() {
  const [pos, setPos] = useState(52); // 0 = full "before", 100 = full "after"
  const [autoPlay, setAutoPlay] = useState(true);
  const dirRef = useRef(1);
  const draggingRef = useRef(false);
  const stageRef = useRef(null);

  useEffect(() => {
    if (!autoPlay) return undefined;
    const id = window.setInterval(() => {
      if (draggingRef.current) return;
      setPos((prev) => {
        let next = prev + dirRef.current * 1.1;
        if (next >= 88) {
          next = 88;
          dirRef.current = -1;
        } else if (next <= 14) {
          next = 14;
          dirRef.current = 1;
        }
        return Number(next.toFixed(1));
      });
    }, 45);
    return () => window.clearInterval(id);
  }, [autoPlay]);

  const updateFromClientX = (clientX) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPos(Math.max(4, Math.min(96, Number(pct.toFixed(1)))));
  };

  const handlePointerDown = (e) => {
    draggingRef.current = true;
    setAutoPlay(false);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    updateFromClientX(e.clientX);
  };
  const handlePointerMove = (e) => {
    if (!draggingRef.current) return;
    updateFromClientX(e.clientX);
  };
  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  // Interpolated metrics (0 -> before, 1 -> after)
  const t = pos / 100;
  const overstockPct = (18.4 - t * (18.4 - 6.1)).toFixed(1).replace(".", ",");
  const purchaseEffPct = Math.round(3 + t * (14 - 3));
  const profitPotPct = Math.round(5 + t * (28 - 5));
  const isBalanced = pos >= 50;

  return (
    <section className="landing-section shelf-compare-section" aria-label="Etkileşimli Raf Karşılaştırması">
      <div className="landing-section-head">
        <h3>Tek Kaydırmayla Eczanenizdeki Farkı Görün</h3>
        <p>Doğru stok dağılımının çeşitlilik, fazla stok ve nakit akışına etkisini canlı karşılaştırın.</p>
      </div>

      <div className="shelf-compare-grid">
        {/* Interactive Slider Canvas */}
        <div className="shelf-compare-left">
          <div
            ref={stageRef}
            className="shelf-compare-stage"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            role="slider"
            aria-label="Önce ve sonra raf karşılaştırma sürgüsü"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pos)}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") {
                setAutoPlay(false);
                setPos((p) => Math.max(4, p - 6));
              } else if (e.key === "ArrowRight") {
                setAutoPlay(false);
                setPos((p) => Math.min(96, p + 6));
              }
            }}
          >
            {/* Base layer: BEFORE */}
            <div className="shelf-layer">
              <BeforeShelfSvg />
              <span className="shelf-top-pill before">Önce – fazla stok</span>
              <span className="shelf-callout before" style={{ top: "30%", right: "12%" }}>Fazla adet</span>
              <span className="shelf-callout before" style={{ top: "54%", right: "18%" }}>Eksik çeşit</span>
              <span className="shelf-callout before" style={{ top: "77%", right: "10%" }}>Bağlı sermaye</span>
            </div>

            {/* Clipped top layer: AFTER */}
            <div
              className="shelf-layer shelf-layer-after"
              style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
            >
              <AfterShelfSvg />
              <span className="shelf-top-pill after">Eczane Asistan ile – doğru stok</span>
              <span className="shelf-callout after" style={{ top: "28%", left: "8%" }}>Doğru adet</span>
              <span className="shelf-callout after" style={{ top: "52%", left: "14%" }}>Daha fazla çeşit</span>
              <span className="shelf-callout after" style={{ top: "76%", left: "10%" }}>Serbest sermaye</span>
            </div>

            {/* Divider line + handle */}
            <div className="shelf-divider" style={{ left: `${pos}%` }}>
              <span className="shelf-handle" aria-hidden="true">‹ ›</span>
            </div>
          </div>

          <div className="shelf-controls-row">
            <button
              type="button"
              className="btn btn-outline shelf-play-btn"
              onClick={() => setAutoPlay((a) => !a)}
            >
              {autoPlay ? "Durdur" : "Oynat"}
            </button>
            <span className="shelf-drag-hint">
              Karşılaştırmak için rafı sürükleyin veya oynatın.
            </span>
          </div>
        </div>

        {/* Live Metrics Panel */}
        <aside className="shelf-metrics-card">
          <div className="shelf-mode-toggle" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={!isBalanced}
              className={!isBalanced ? "active" : ""}
              onClick={() => {
                setAutoPlay(false);
                setPos(18);
              }}
            >
              Önce
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isBalanced}
              className={isBalanced ? "active" : ""}
              onClick={() => {
                setAutoPlay(false);
                setPos(86);
              }}
            >
              Asistan ile
            </button>
          </div>

          <h4 className="shelf-metrics-title">
            {isBalanced ? "Dengeli ve kârlı raf" : "Yığılmış ve verimsiz raf"}
          </h4>
          <p className="shelf-metrics-sub">
            {isBalanced
              ? "Doğru adet • Daha fazla çeşit • Serbest sermaye"
              : "Fazla adet • Eksik çeşit • Bağlı sermaye"}
          </p>

          <div className="shelf-metric-list">
            <div className="shelf-metric-item">
              <div className="shelf-metric-top">
                <span>Fazla stok oranı</span>
                <strong className={isBalanced ? "ok" : "warn"}>%{overstockPct}</strong>
              </div>
              <div className="shelf-metric-bar">
                <div
                  className={`shelf-metric-fill ${isBalanced ? "green" : "amber"}`}
                  style={{ width: `${Math.min(100, Math.round((18.4 - t * 12.3) * 4.5))}%` }}
                />
              </div>
              <span className="shelf-metric-note">Yavaş dönen ürünlere bağlanan sermaye</span>
            </div>

            <div className="shelf-metric-item">
              <div className="shelf-metric-top">
                <span>Satın alma verimi</span>
                <strong className="ok">+%{purchaseEffPct}</strong>
              </div>
              <div className="shelf-metric-bar">
                <div className="shelf-metric-fill green" style={{ width: `${Math.round(purchaseEffPct * 5.8)}%` }} />
              </div>
              <span className="shelf-metric-note">Doğru ürün, doğru adet, avantajlı koşul</span>
            </div>

            <div className="shelf-metric-item">
              <div className="shelf-metric-top">
                <span>Brüt kâr potansiyeli</span>
                <strong className="ok">+%{profitPotPct}</strong>
              </div>
              <div className="shelf-metric-bar">
                <div className="shelf-metric-fill navy" style={{ width: `${Math.round(profitPotPct * 3.1)}%` }} />
              </div>
              <span className="shelf-metric-note">Atıl stok azalır, çeşit ve nakit akışı artar</span>
            </div>
          </div>

          <span className="shelf-disclaimer">
            Temsili görselleştirmedir; gerçek veriler yüklediğiniz raporlara göre hesaplanır.
          </span>
        </aside>
      </div>
    </section>
  );
}
