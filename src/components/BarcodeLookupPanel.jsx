import React, { useEffect, useMemo, useRef, useState } from "react";
import { barcodeLookup } from "../api/stockApi";

export default function BarcodeLookupPanel({ analysis, outOfStockItems = [] }) {
  const [query, setQuery] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [searchedKey, setSearchedKey] = useState("");

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);

  const localIndex = useMemo(() => {
    const list = [];
    const seen = new Set();
    const pushAll = (arr, statusLabel, statusTone) => {
      for (const it of arr || []) {
        const key = `${it.barcode || ""}|${it.product_name || ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({
          barcode: it.barcode || "-",
          product_name: it.product_name || "İsimsiz ürün",
          current_stock: it.current_stock ?? it.stock ?? null,
          monthly_avg: it.monthly_avg ?? it.monthly_sales ?? it.avg_monthly_sales ?? null,
          statusLabel,
          statusTone,
        });
      }
    };
    pushAll(analysis?.negative_stock_items, "Eksi Stok", "danger");
    pushAll(analysis?.out_of_stock_items, "Biten", "danger");
    pushAll(analysis?.low_stock_items, "Kritik / Azalan", "warn");
    pushAll(outOfStockItems, "Yok Listesinde", "neutral");
    return list;
  }, [analysis, outOfStockItems]);

  const localMatches = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\.0$/, "");
    if (!q) return [];
    return localIndex
      .filter(
        (it) =>
          String(it.barcode || "").toLowerCase().includes(q) ||
          String(it.product_name || "").toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [query, localIndex]);

  const stopCamera = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanning(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const runLookup = async (rawVal) => {
    const val = String(rawVal || "").trim();
    if (!val) return;
    const cleanVal = val.replace(/\.0$/, "");
    setSearchedKey(cleanVal);
    setLookupLoading(true);
    setLookupResult(null);
    try {
      const res = await barcodeLookup(cleanVal);
      setLookupResult(res);
    } catch {
      setLookupResult({
        error: true,
        in_group: false,
        has_stock_memory: false,
        has_sales_memory: false,
        own_matches: [],
        sister_matches: [],
      });
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const val = query.trim();
    if (!val) return;
    runLookup(val);
  };

  const startCamera = async () => {
    setScanError("");
    if (typeof window === "undefined" || !("BarcodeDetector" in window)) {
      setScanError("Bu tarayıcıda canlı kamera barkod okuyucu desteklenmiyor. Barkodu elle yazabilirsiniz (Chrome/Android önerilir).");
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setScanError("Kamera erişimi bu cihazda veya bağlantıda kullanılamıyor.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      setScanning(true);

      const detector = new window.BarcodeDetector({
        formats: ["ean_13", "ean_8", "code_128", "upc_a", "qr_code"],
      });

      const tick = async () => {
        const video = videoRef.current;
        if (!streamRef.current) return;
        if (video && video.readyState >= 2) {
          try {
            const codes = await detector.detect(video);
            if (codes && codes.length > 0 && codes[0].rawValue) {
              const code = String(codes[0].rawValue).trim();
              stopCamera();
              setQuery(code);
              runLookup(code);
              return;
            }
          } catch {
            // Keep scanning quietly on frame read issues
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };

      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
        rafRef.current = requestAnimationFrame(tick);
      });
    } catch {
      stopCamera();
      setScanError("Kamera izni verilmedi veya kamera açılamadı.");
    }
  };

  const ownMatches = lookupResult?.own_matches || [];
  const sisterMatches = lookupResult?.sister_matches || [];

  return (
    <section className="panel barcode-panel" aria-label="Barkod ile Hızlı Ürün Sorgulama">
      <div className="barcode-header">
        <div>
          <h2 className="table-title" style={{ margin: 0 }}>Hızlı Barkod Arama</h2>
          <span className="barcode-subtitle">
            Barkod veya ürün adı yazın; Stok Hafızası, Satış Hafızası ve kardeş eczane durumunu tek ekranda görün.
          </span>
        </div>
        <button
          type="button"
          className="btn btn-outline barcode-scan-btn"
          onClick={scanning ? stopCamera : startCamera}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 7V5a2 2 0 0 1 2-2h2" />
            <path d="M20 7V5a2 2 0 0 0-2-2h-2" />
            <path d="M4 17v2a2 2 0 0 0 2 2h2" />
            <path d="M20 17v2a2 2 0 0 1-2 2h-2" />
            <path d="M7 12h10" />
          </svg>
          {scanning ? "Kamerayı Kapat" : "Kamerayla Tara"}
        </button>
      </div>

      <form onSubmit={handleSearchSubmit} className="barcode-form">
        <input
          type="text"
          className="search-input barcode-input"
          placeholder="Barkod (869...) veya ürün adı..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={!query.trim() || lookupLoading}>
          {lookupLoading ? "Aranıyor..." : "Sorgula"}
        </button>
      </form>

      {scanError && (
        <div className="barcode-note" role="status">
          {scanError}
        </div>
      )}

      {scanning && (
        <div className="barcode-camera-box">
          <video ref={videoRef} playsInline muted className="barcode-video" />
          <div className="barcode-aim-line" aria-hidden="true" />
        </div>
      )}

      {!searchedKey && localMatches.length > 0 && (
        <div className="barcode-results">
          <div className="barcode-section-label">Anlık Rapordaki Eşleşmeler</div>
          {localMatches.map((it, idx) => (
            <div
              key={`${it.barcode}-${idx}`}
              className="barcode-result-row"
              style={{ cursor: "pointer" }}
              onClick={() => {
                const target = it.barcode && it.barcode !== "-" ? it.barcode : it.product_name;
                setQuery(target);
                runLookup(target);
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div className="barcode-prod-name">{it.product_name}</div>
                <div className="barcode-prod-meta">
                  Barkod: {it.barcode}
                  {it.current_stock !== null ? ` • Stok: ${it.current_stock}` : ""}
                  {it.monthly_avg !== null ? ` • Aylık: ${Number(it.monthly_avg).toFixed(1)}` : ""}
                </div>
              </div>
              <span className={`barcode-badge ${it.statusTone}`}>{it.statusLabel}</span>
            </div>
          ))}
        </div>
      )}

      {searchedKey && !lookupLoading && lookupResult && (
        <>
          <div className="barcode-results">
            <div className="barcode-section-label">
              Kendi Stok ve Satış Bilgisi ({searchedKey})
            </div>
            {lookupResult.error ? (
              <span className="barcode-prod-meta">Sorgu şu an yapılamadı. Lütfen tekrar deneyin.</span>
            ) : ownMatches.length > 0 ? (
              ownMatches.map((it, idx) => {
                const st = it.stock;
                const badgeTone = st === null ? "neutral" : st <= 0 ? "danger" : st <= 3 ? "warn" : "ok";
                const badgeText = st === null ? it.source : `Stok: ${st}`;
                return (
                  <div key={`${it.barcode}-${idx}`} className="barcode-result-row">
                    <div style={{ minWidth: 0 }}>
                      <div className="barcode-prod-name">{it.product_name}</div>
                      <div className="barcode-prod-meta">
                        Barkod: {it.barcode}
                        {it.monthly_avg !== null && it.monthly_avg !== undefined ? ` • Aylık ort.: ${Number(it.monthly_avg).toFixed(1)}` : ""}
                        {it.total_sold !== null && it.total_sold !== undefined ? ` • Toplam satış: ${Number(it.total_sold).toFixed(1)}` : ""}
                        {it.source ? ` • ${it.source}` : ""}
                      </div>
                    </div>
                    <span className={`barcode-badge ${badgeTone}`}>{badgeText}</span>
                  </div>
                );
              })
            ) : (
              <span className="barcode-prod-meta">
                {!lookupResult.has_stock_memory && !lookupResult.has_sales_memory
                  ? "Henüz Stok Hafızası veya Satış Hafızası yüklenmemiş."
                  : "Kendi Stok ve Satış Hafızanızda bu ürün eşleşmedi."}
              </span>
            )}
          </div>

          <div className="barcode-sister-box">
            <div className="barcode-section-label">Kardeş Eczane Durumu ({searchedKey})</div>
            {lookupResult.error ? (
              <span className="barcode-prod-meta">Kardeş eczane sorgusu şu an yapılamadı.</span>
            ) : !lookupResult.in_group ? (
              <span className="barcode-prod-meta">Aktif bir kardeş eczane grubunda değilsiniz.</span>
            ) : sisterMatches.length > 0 ? (
              <div className="barcode-sister-list">
                {sisterMatches.map((m, i) => (
                  <div key={`${m.pharmacy_id}-${i}`} className="barcode-sister-row">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{m.pharmacy_name || "Kardeş Eczane"}</div>
                      <div className="barcode-prod-meta">
                        {m.product_name} • {m.barcode}
                        {m.monthly_avg_sales != null ? ` • ${m.monthly_avg_sales}/ay` : ""}
                      </div>
                    </div>
                    <span className={`barcode-badge ${m.stock > 0 ? "ok" : "danger"}`}>
                      Stok: {m.stock}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <span className="barcode-prod-meta">Gruptaki diğer eczanelerde bu ürün eşleşmedi.</span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
