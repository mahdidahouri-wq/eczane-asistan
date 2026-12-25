import React, { useEffect, useMemo, useRef, useState } from "react";
import { matchSisterStock } from "../api/sisterApi";

function getBarcodeKey(barcode, productName) {
  const b = String(barcode || "").trim();
  if (b && b !== "-") return b;
  return String(productName || "").trim().toUpperCase();
}

export default function BarcodeLookupPanel({ analysis, outOfStockItems = [] }) {
  const [query, setQuery] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [sisterResult, setSisterResult] = useState(null);
  const [sisterLoading, setSisterLoading] = useState(false);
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
    const q = query.trim().toLowerCase();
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

  const runSisterLookup = async (rawVal, fallbackName = "") => {
    const val = String(rawVal || "").trim();
    if (!val) return;
    const cleanDigits = val.replace(/\.0$/, "").replace(/\s+/g, "");
    const isBarcode = /^\d{6,14}$/.test(cleanDigits);
    const barcode = isBarcode ? cleanDigits : "-";
    const product_name = fallbackName || (isBarcode ? "" : val);
    setSearchedKey(val);
    setSisterLoading(true);
    setSisterResult(null);
    try {
      const res = await matchSisterStock([{ barcode, product_name }], { includeSelf: true });
      const key = getBarcodeKey(barcode, product_name);
      const matchesMap = res?.matches || {};
      const entry =
        matchesMap[key] ||
        matchesMap[barcode] ||
        matchesMap[product_name.toUpperCase()] ||
        Object.values(matchesMap)[0] ||
        null;
      setSisterResult({
        inGroup: Boolean(res?.in_group),
        entry,
        barcode,
        product_name,
      });
    } catch {
      setSisterResult({ inGroup: false, entry: null, barcode, product_name, error: true });
    } finally {
      setSisterLoading(false);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const val = query.trim();
    if (!val) return;
    const bestLocal = localMatches[0];
    runSisterLookup(bestLocal?.barcode && bestLocal.barcode !== "-" ? bestLocal.barcode : val, bestLocal?.product_name || "");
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
              runSisterLookup(code, "");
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

  return (
    <section className="panel barcode-panel" aria-label="Barkod ile Hızlı Ürün Sorgulama">
      <div className="barcode-header">
        <div>
          <h2 className="table-title" style={{ margin: 0 }}>Hızlı Barkod Arama</h2>
          <span className="barcode-subtitle">
            Barkod veya ürün adı yazın; stok ve kardeş eczane durumunu tek ekranda görün.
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
        <button type="submit" className="btn btn-primary" disabled={!query.trim() || sisterLoading}>
          {sisterLoading ? "Aranıyor..." : "Sorgula"}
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

      {localMatches.length > 0 && (
        <div className="barcode-results">
          <div className="barcode-section-label">Kendi Kayıtlarınızdaki Eşleşmeler</div>
          {localMatches.map((it, idx) => (
            <div key={`${it.barcode}-${idx}`} className="barcode-result-row">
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

      {searchedKey && !sisterLoading && sisterResult && (
        <div className="barcode-sister-box">
          <div className="barcode-section-label">Kardeş Eczane Durumu ({searchedKey})</div>
          {sisterResult.error ? (
            <span className="barcode-prod-meta">Kardeş eczane sorgusu şu an yapılamadı.</span>
          ) : !sisterResult.inGroup ? (
            <span className="barcode-prod-meta">Aktif bir kardeş eczane grubunda değilsiniz.</span>
          ) : Array.isArray(sisterResult.entry) && sisterResult.entry.length > 0 ? (
            <div className="barcode-sister-list">
              {sisterResult.entry.map((m, i) => (
                <div key={i} className="barcode-sister-row">
                  <span>{m.pharmacy_name || "Kardeş Eczane"}</span>
                  <span className="barcode-badge ok">Stok: {m.stock ?? m.current_stock ?? "Var"}{m.monthly_avg_sales != null ? ` • ${m.monthly_avg_sales}/ay` : ""}</span>
                </div>
              ))}
            </div>
          ) : (
            <span className="barcode-prod-meta">Gruptaki eczanelerde bu ürün eşleşmedi.</span>
          )}
        </div>
      )}
    </section>
  );
}
