import React, { useEffect, useRef, useState } from "react";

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

const MONTHS_SHORT_TR = [
  "Oca",
  "Şub",
  "Mar",
  "Nis",
  "May",
  "Haz",
  "Tem",
  "Ağu",
  "Eyl",
  "Eki",
  "Kas",
  "Ara",
];

function getCurrentMonthIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonthTr(ym) {
  if (!ym || ym.length < 7) return "";
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return ym;
  return `${MONTHS_TR[m - 1]} ${y}`;
}

export default function TurkishMonthPicker({
  id,
  value = "",
  onChange,
  ariaLabel = "Ay seçin",
  className = "",
}) {
  const currentIso = getCurrentMonthIso();
  const rootRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(() => {
    const y = Number((value || currentIso).slice(0, 4));
    return y || new Date().getFullYear();
  });

  useEffect(() => {
    if (!open) return;
    const y = Number((value || currentIso).slice(0, 4));
    if (y) setViewYear(y);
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
  }, [open, value, currentIso]);

  const selectMonth = (mIdx) => {
    const ym = `${viewYear}-${String(mIdx + 1).padStart(2, "0")}`;
    onChange(ym);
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
          {value ? formatMonthTr(value) : "Ay seçin"}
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
        <div className="tr-picker-popover tr-month-popover" role="dialog" aria-label="Türkçe ay seçici">
          <div className="tr-picker-head">
            <button
              type="button"
              className="tr-picker-nav"
              aria-label="Önceki yıl"
              onClick={() => setViewYear((y) => y - 1)}
            >
              ‹
            </button>
            <span className="tr-picker-title">{viewYear}</span>
            <button
              type="button"
              className="tr-picker-nav"
              aria-label="Sonraki yıl"
              onClick={() => setViewYear((y) => y + 1)}
            >
              ›
            </button>
          </div>

          <div className="tr-month-grid">
            {MONTHS_SHORT_TR.map((label, idx) => {
              const ym = `${viewYear}-${String(idx + 1).padStart(2, "0")}`;
              return (
                <button
                  key={label}
                  type="button"
                  className={`tr-month-btn ${ym === value ? "selected" : ""} ${ym === currentIso ? "today" : ""}`}
                  onClick={() => selectMonth(idx)}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="tr-picker-footer">
            <button
              type="button"
              className="tr-picker-action primary"
              onClick={() => {
                onChange(currentIso);
                setOpen(false);
              }}
            >
              Bu Ay
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
