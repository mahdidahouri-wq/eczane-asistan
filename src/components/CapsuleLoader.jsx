import React, { useEffect, useState } from "react";
import { subscribeLoading } from "../utils/loadingTracker";

export default function CapsuleLoader() {
  const [activeCount, setActiveCount] = useState(0);
  const [visible, setVisible] = useState(false);
  const [slowHint, setSlowHint] = useState(false);

  useEffect(() => {
    return subscribeLoading(setActiveCount);
  }, []);

  useEffect(() => {
    if (activeCount > 0) {
      // Çok hızlı isteklerde yanıp sönmeyi önlemek için 200ms gecikme
      const showTimer = setTimeout(() => setVisible(true), 200);
      const slowTimer = setTimeout(() => setSlowHint(true), 6000);
      return () => {
        clearTimeout(showTimer);
        clearTimeout(slowTimer);
      };
    }
    setVisible(false);
    setSlowHint(false);
  }, [activeCount]);

  if (!visible) return null;

  return (
    <div
      className="capsule-loader-overlay"
      role="status"
      aria-live="polite"
      aria-label="Veriler işleniyor"
    >
      <div className="capsule-loader-card">
        <div className="capsule-loader-spinner" aria-hidden="true">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none">
            <rect
              x="7"
              y="2.5"
              width="10"
              height="19"
              rx="5"
              fill="#FFFFFF"
              stroke="#0F294A"
              strokeWidth="1.6"
            />
            <path d="M7.8 12V7.5a4.2 4.2 0 0 1 8.4 0V12z" fill="#2563EB" />
            <line x1="7" y1="12" x2="17" y2="12" stroke="#0F294A" strokeWidth="1.4" />
            <path
              d="M9.6 6.8a1.9 1.9 0 0 1 1.4-1.6"
              stroke="#FFFFFF"
              strokeOpacity="0.8"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <div className="capsule-loader-title">Veriler işleniyor...</div>
        {slowHint && (
          <div className="capsule-loader-sub">
            Büyük dosyalar birkaç saniye sürebilir, lütfen bekleyin.
          </div>
        )}
      </div>
    </div>
  );
}
