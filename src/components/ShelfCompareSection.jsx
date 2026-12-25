import React, { useEffect, useRef, useState } from "react";

export default function ShelfCompareSection() {
  const [pos, setPos] = useState(50); // 0 = full "before", 100 = full "after"
  const [autoPlay, setAutoPlay] = useState(true);
  const dirRef = useRef(1);
  const draggingRef = useRef(false);
  const stageRef = useRef(null);

  useEffect(() => {
    if (!autoPlay) return undefined;
    const id = window.setInterval(() => {
      if (draggingRef.current) return;
      setPos((prev) => {
        let next = prev + dirRef.current * 0.9;
        if (next >= 100) {
          next = 100;
          dirRef.current = -1;
        } else if (next <= 0) {
          next = 0;
          dirRef.current = 1;
        }
        return Number(next.toFixed(1));
      });
    }, 35);
    return () => window.clearInterval(id);
  }, [autoPlay]);

  const updateFromClientX = (clientX) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPos(Math.max(0, Math.min(100, Number(pct.toFixed(1)))));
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
        {/* Interactive Photorealistic Before / After Stage */}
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
                setPos((p) => Math.max(0, p - 5));
              } else if (e.key === "ArrowRight") {
                setAutoPlay(false);
                setPos((p) => Math.min(100, p + 5));
              } else if (e.key === "Home") {
                setAutoPlay(false);
                setPos(0);
              } else if (e.key === "End") {
                setAutoPlay(false);
                setPos(100);
              }
            }}
          >
            {/* Base layer: BEFORE (Overstocked / Unbalanced) */}
            <div className="shelf-layer">
              <img
                src="/images/shelf-before.jpg"
                alt="Önce – fazla stoklu ve dengesiz eczane rafı"
                className="shelf-photo"
                draggable={false}
              />
              <span className="shelf-top-pill before">Önce – fazla stok</span>
              <span className="shelf-callout before" style={{ top: "24%", right: "10%" }}><span className="shelf-dot before" />Fazla adet</span>
              <span className="shelf-callout before" style={{ top: "51%", right: "14%" }}><span className="shelf-dot before" />Eksik çeşit</span>
              <span className="shelf-callout before" style={{ top: "78%", right: "8%" }}><span className="shelf-dot before" />Bağlı sermaye</span>
            </div>

            {/* Clipped top layer: AFTER (Organized / Balanced) */}
            <div
              className="shelf-layer shelf-layer-after"
              style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
            >
              <img
                src="/images/shelf-after.jpg"
                alt="Eczane Asistan ile – doğru stoklu ve dengeli eczane rafı"
                className="shelf-photo"
                draggable={false}
              />
              <span className="shelf-top-pill after">Eczane Asistan ile – doğru stok</span>
              <span className="shelf-callout after" style={{ top: "24%", left: "8%" }}><span className="shelf-dot after" />Doğru adet</span>
              <span className="shelf-callout after" style={{ top: "51%", left: "12%" }}><span className="shelf-dot after" />Daha fazla çeşit</span>
              <span className="shelf-callout after" style={{ top: "78%", left: "8%" }}><span className="shelf-dot after" />Serbest sermaye</span>
            </div>

            {/* Full 0%-100% Divider line + handle */}
            <div className="shelf-divider" style={{ left: `${pos}%` }}>
              <span className="shelf-handle" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="9 18 3 12 9 6" />
                  <polyline points="15 6 21 12 15 18" />
                </svg>
              </span>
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
              En sağa ve en sola tam çekerek önce / sonra farkını inceleyin.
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
                setPos(0);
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
                setPos(100);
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
