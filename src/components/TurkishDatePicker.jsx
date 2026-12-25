import React, { useEffect, useMemo, useRef, useState } from "react";

const MONTHS_TR = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

const WEEKDAYS_TR = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

function getTodayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatDisplayTr(iso) {
  if (!iso || iso.length < 10) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
}

export default function TurkishDatePicker({
  id,
  value = "",
  onChange,
  placeholder = "Tarih seçin",
  ariaLabel = "Tarih seçin",
  className = "",
  allowClear = true,
}) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const rootRef = useRef(null);
  const [open, setOpen] = useState(false);

  const initialYM = (() => {
    if (value && value.length >= 7) {
      const [y, m] = value.split("-").map(Number);
      if (y && m) return { y, m: m - 1 };
    }
    const now = new Date();
    return { y: now.getFullYear(), m: now.getMonth() };
  })();

  const [view, setView] = useState(initialYM);

  useEffect(() => {
    if (!open) return;
    if (value && value.length >= 7) {
      const [y, m] = value.split("-").map(Number);
      if (y && m) setView({ y, m: m - 1 });
    }
    const handleOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [open, value]);

  const cells = useMemo(() => {
    const first = new Date(view.y, view.m, 1);
    const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
    const startOffset = (first.getDay() + 6) % 7; // Pazartesi = 0
    const list = [];
    for (let i = 0; i < startOffset; i++) list.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${view.y}-${String(view.m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      list.push({ day: d, iso });
    }
    return list;
  }, [view]);

  const shiftMonth = (delta) => {
    setView((prev) => {
      const dt = new Date(prev.y, prev.m + delta, 1);
      return { y: dt.getFullYear(), m: dt.getMonth() };
    });
  };

  const selectDate = (iso) => {
    onChange(iso);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className={`tr-picker ${className}`}>
      <button
        id={id}
        type="button"
        className="search-input tr-picker-trigger"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={value ? "tr-picker-value" : "tr-picker-placeholder"}>
          {value ? formatDisplayTr(value) : placeholder}
        </span>
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="tr-picker-icon"
        >
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path d="M8 2v4M16 2v4M3 10h18" />
        </svg>
      </button>

      {open && (
        <div className="tr-picker-popover" role="dialog" aria-label="Türkçe takvim">
          <div className="tr-picker-head">
            <button
              type="button"
              className="tr-picker-nav"
              aria-label="Önceki ay"
              onClick={() => shiftMonth(-1)}
            >
              ‹
            </button>
            <span className="tr-picker-title">
              {MONTHS_TR[view.m]} {view.y}
            </span>
            <button
              type="button"
              className="tr-picker-nav"
              aria-label="Sonraki ay"
              onClick={() => shiftMonth(1)}
            >
              ›
            </button>
          </div>

          <div className="tr-picker-weekdays">
            {WEEKDAYS_TR.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>

          <div className="tr-picker-grid">
            {cells.map((c, idx) =>
              !c ? (
                <span key={`empty-${idx}`} className="tr-picker-empty" />
              ) : (
                <button
                  key={c.iso}
                  type="button"
                  className={`tr-picker-day ${c.iso === value ? "selected" : ""} ${c.iso === todayIso ? "today" : ""}`}
                  onClick={() => selectDate(c.iso)}
                >
                  {c.day}
                </button>
              )
            )}
          </div>

          <div className="tr-picker-footer">
            {allowClear && (
              <button
                type="button"
                className="tr-picker-action"
                onClick={() => selectDate("")}
              >
                Temizle
              </button>
            )}
            <button
              type="button"
              className="tr-picker-action primary"
              onClick={() => selectDate(todayIso)}
            >
              Bugün
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
