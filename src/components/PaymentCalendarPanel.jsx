import React, { useMemo, useState } from "react";
import TurkishDatePicker from "./TurkishDatePicker";
import TurkishMonthPicker from "./TurkishMonthPicker";

const PAYEE_PRESETS = [
  "Selçuk Ecza",
  "Hedef Ecza",
  "Sancak Ecza",
  "Alliance Healthcare",
  "İskoop",
];

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const MONTHS_TR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
function formatMonthLabelTr(ym) { if (!ym || ym.length < 7) return ym || ""; const [y, m] = ym.split("-").map(Number); return (MONTHS_TR[m - 1] && y) ? `${MONTHS_TR[m - 1]} ${y}` : ym; }
const DIST_COLORS = ["#1d4ed8", "#0f766e", "#d97706", "#7c3aed", "#dc2626", "#475569"];

function getTodayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDaysStr(baseStr, days) {
  const [y, m, d] = baseStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function formatTl(val) {
  return `₺${Number(val || 0).toLocaleString("tr-TR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function formatDateTr(dateStr) {
  if (!dateStr || dateStr.length < 10) return dateStr || "";
  const [y, m, d] = dateStr.split("-");
  return `${d}.${m}.${y}`;
}

export default function PaymentCalendarPanel({
  payments = [],
  onAddPayment,
  onTogglePaid,
  onDeletePayment,
}) {
  const todayStr = useMemo(() => getTodayStr(), []);
  const weekEndStr = useMemo(() => addDaysStr(todayStr, 7), [todayStr]);
  const currentMonth = todayStr.slice(0, 7);

  const [open, setOpen] = useState(false);
  const [viewMode, setViewMode] = useState("list"); // "list" | "calendar"
  const [monthFilter, setMonthFilter] = useState(currentMonth);
  const [statusFilter, setStatusFilter] = useState("all"); // "all" | "pending" | "paid" | "overdue"
  const [selectedDay, setSelectedDay] = useState("");

  const [payee, setPayee] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState(todayStr);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState("");

  const stats = useMemo(() => {
    let overdueSum = 0;
    let overdueCount = 0;
    let weekSum = 0;
    let weekCount = 0;
    let monthTotal = 0;
    let paidSum = 0;
    let paidCount = 0;

    for (const p of payments) {
      const amt = Number(p.amount || 0);
      const isOverdue = !p.is_paid && p.due_date < todayStr;
      if (p.due_date.startsWith(monthFilter)) {
        monthTotal += amt;
        if (p.is_paid) {
          paidSum += amt;
          paidCount += 1;
        }
      }
      if (isOverdue) {
        overdueSum += amt;
        overdueCount += 1;
      }
      if (!p.is_paid && p.due_date >= todayStr && p.due_date <= weekEndStr) {
        weekSum += amt;
        weekCount += 1;
      }
    }
    return { overdueSum, overdueCount, weekSum, weekCount, monthTotal, paidSum, paidCount };
  }, [payments, todayStr, weekEndStr, monthFilter]);

  const depotDistribution = useMemo(() => {
    const map = new Map();
    let total = 0;
    for (const p of payments) {
      if (!p.due_date.startsWith(monthFilter)) continue;
      const name = String(p.payee || "Diğer").trim() || "Diğer";
      const amt = Number(p.amount || 0);
      total += amt;
      map.set(name, (map.get(name) || 0) + amt);
    }
    if (total <= 0) return { total: 0, items: [] };
    const items = Array.from(map.entries())
      .map(([name, amount], idx) => ({
        name,
        amount,
        pct: Math.round((amount / total) * 100),
        color: DIST_COLORS[idx % DIST_COLORS.length],
      }))
      .sort((a, b) => b.amount - a.amount)
      .map((it, idx) => ({ ...it, color: DIST_COLORS[idx % DIST_COLORS.length] }));
    return { total, items };
  }, [payments, monthFilter]);

  const filteredList = useMemo(() => {
    return payments.filter((p) => {
      if (monthFilter && !p.due_date.startsWith(monthFilter)) return false;
      if (selectedDay && viewMode === "calendar" && p.due_date !== selectedDay) return false;
      const isOverdue = !p.is_paid && p.due_date < todayStr;
      if (statusFilter === "pending") return !p.is_paid && !isOverdue;
      if (statusFilter === "overdue") return isOverdue;
      if (statusFilter === "paid") return p.is_paid;
      return true;
    });
  }, [payments, monthFilter, statusFilter, selectedDay, viewMode, todayStr]);

  const calendarCells = useMemo(() => {
    const [y, m] = (monthFilter || currentMonth).split("-").map(Number);
    const first = new Date(y, m - 1, 1);
    const daysInMonth = new Date(y, m, 0).getDate();
    const startOffset = (first.getDay() + 6) % 7; // Monday = 0
    const byDate = {};
    for (const p of payments) {
      if (!p.due_date.startsWith(`${y}-${String(m).padStart(2, "0")}`)) continue;
      if (!byDate[p.due_date]) byDate[p.due_date] = { paid: 0, overdue: 0, pending: 0, count: 0 };
      byDate[p.due_date].count += 1;
      if (p.is_paid) byDate[p.due_date].paid += 1;
      else if (p.due_date < todayStr) byDate[p.due_date].overdue += 1;
      else byDate[p.due_date].pending += 1;
    }
    const cells = [];
    for (let i = 0; i < startOffset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ day: d, dateStr: ds, info: byDate[ds] || null });
    }
    return cells;
  }, [monthFilter, currentMonth, payments, todayStr]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError("");
    const num = Number(String(amount).replace(",", "."));
    if (!payee.trim()) {
      setLocalError("Depo / kurum adı girin.");
      return;
    }
    if (!num || num <= 0) {
      setLocalError("Geçerli bir tutar girin.");
      return;
    }
    if (!dueDate) {
      setLocalError("Vade tarihi seçin.");
      return;
    }
    setSubmitting(true);
    try {
      await onAddPayment({ payee: payee.trim(), amount: num, due_date: dueDate, note: note.trim() });
      setPayee("");
      setAmount("");
      setNote("");
      if (dueDate.slice(0, 7) !== monthFilter) setMonthFilter(dueDate.slice(0, 7));
    } catch (err) {
      setLocalError(err.message || "Ödeme eklenemedi.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="panel" aria-label="Ödeme Takvimi" style={{ marginTop: "16px", padding: "14px 20px" }}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
          cursor: "pointer",
          userSelect: "none",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <h2 className="table-title" style={{ margin: 0 }}>
            Ödeme Takvimi
          </h2>
          {stats.overdueCount > 0 && (
            <span className="stock-badge zero">{stats.overdueCount} geciken</span>
          )}
          <span className="stock-badge neutral">
            Bu hafta: {formatTl(stats.weekSum)}
          </span>
        </div>
        <span style={{ fontSize: "0.9rem", fontWeight: 600, color: "var(--navy)" }}>
          {open ? "Kapat ▲" : "Takvimi Aç ▼"}
        </span>
      </div>

      {open && (
        <div style={{ marginTop: "16px", display: "grid", gap: "16px", minWidth: 0 }}>
          {/* 4 Özet Kartı */}
          <div className="summary-grid" style={{ marginBottom: 0 }}>
            <div className="summary-card red">
              <span className="card-label">Gecikenler</span>
              <span className="card-value" style={{ fontSize: "1.25rem" }}>{formatTl(stats.overdueSum)}</span>
              <span className="card-hint">{stats.overdueCount} ödeme</span>
            </div>
            <div className="summary-card amber">
              <span className="card-label">Bu Hafta</span>
              <span className="card-value" style={{ fontSize: "1.25rem" }}>{formatTl(stats.weekSum)}</span>
              <span className="card-hint">{stats.weekCount} yaklaşan</span>
            </div>
            <div className="summary-card navy">
              <span className="card-label">Bu Ay Toplam</span>
              <span className="card-value" style={{ fontSize: "1.25rem" }}>{formatTl(stats.monthTotal)}</span>
              <span className="card-hint">{formatMonthLabelTr(monthFilter)}</span>
            </div>
            <div className="summary-card green">
              <span className="card-label">Ödenenler</span>
              <span className="card-value" style={{ fontSize: "1.25rem" }}>{formatTl(stats.paidSum)}</span>
              <span className="card-hint">{stats.paidCount} ödendi</span>
            </div>
          </div>

          {/* Depo Bazlı Ödeme Dağılımı */}
          {depotDistribution.items.length > 0 && (
            <div className="payment-dist-box">
              <div className="payment-dist-header">
                <span>Depo Bazlı Dağılım ({formatMonthLabelTr(monthFilter)})</span>
                <strong>{formatTl(depotDistribution.total)}</strong>
              </div>
              <div className="payment-dist-bar" role="img" aria-label="Depo bazlı ödeme dağılımı">
                {depotDistribution.items.map((it) => (
                  <div
                    key={it.name}
                    className="payment-dist-seg"
                    style={{ width: `${Math.max(it.pct, 2)}%`, background: it.color }}
                    title={`${it.name}: %${it.pct} (${formatTl(it.amount)})`}
                  />
                ))}
              </div>
              <div className="payment-dist-legend">
                {depotDistribution.items.map((it) => (
                  <span key={it.name} className="payment-dist-chip">
                    <i style={{ background: it.color }} />
                    <span>{it.name}</span>
                    <strong>%{it.pct}</strong>
                    <span className="payment-dist-amt">{formatTl(it.amount)}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Hızlı Ödeme Ekleme */}
          <form onSubmit={handleSubmit} className="payment-form">
            <div className="payment-form-grid">
              <div style={{ minWidth: 0 }}>
                <label className="payment-label" htmlFor="pay-payee">Depo / Kurum</label>
                <input
                  id="pay-payee"
                  list="payee-presets"
                  type="text"
                  className="search-input"
                  style={{ width: "100%", minWidth: 0 }}
                  placeholder="Örn: Selçuk Ecza, Hedef Ecza..."
                  value={payee}
                  onChange={(e) => setPayee(e.target.value)}
                />
                <datalist id="payee-presets">
                  {PAYEE_PRESETS.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>
              <div style={{ minWidth: 0 }}>
                <label className="payment-label" htmlFor="pay-amount">Tutar (₺)</label>
                <input
                  id="pay-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="search-input"
                  style={{ width: "100%", minWidth: 0 }}
                  placeholder="Örn: 25000"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
              <div style={{ minWidth: 0 }}>
                <label className="payment-label" htmlFor="pay-date">Vade Tarihi</label>
                <TurkishDatePicker
                  id="pay-date"
                  ariaLabel="Vade tarihi"
                  placeholder="Vade tarihi seç"
                  value={dueDate}
                  onChange={(val) => setDueDate(val)}
                  allowClear={false}
                />
              </div>
              <div style={{ minWidth: 0 }}>
                <label className="payment-label" htmlFor="pay-note">Not (Opsiyonel)</label>
                <input
                  id="pay-note"
                  type="text"
                  className="search-input"
                  style={{ width: "100%", minWidth: 0 }}
                  placeholder="Fatura no / çek"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            </div>
            {localError && (
              <div className="alert alert-error" style={{ margin: 0, padding: "8px 10px", fontSize: "0.84rem" }}>
                {localError}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? "Ekleniyor..." : "+ Ödeme Ekle"}
              </button>
            </div>
          </form>

          {/* Filtreler ve Görünüm Geçişi */}
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <TurkishMonthPicker
                className="duty-date-input"
                ariaLabel="Ay filtresi"
                value={monthFilter}
                onChange={(val) => {
                  setMonthFilter(val || currentMonth);
                  setSelectedDay("");
                }}
              />
              <select
                className="search-input"
                style={{ width: "auto", minWidth: 0 }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Durum filtresi"
              >
                <option value="all">Tümü</option>
                <option value="pending">Bekleyen</option>
                <option value="overdue">Geciken</option>
                <option value="paid">Ödenen</option>
              </select>
            </div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <button
                type="button"
                className={`btn ${viewMode === "list" ? "btn-primary" : "btn-outline"}`}
                style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                onClick={() => {
                  setViewMode("list");
                  setSelectedDay("");
                }}
              >
                Liste
              </button>
              <button
                type="button"
                className={`btn ${viewMode === "calendar" ? "btn-primary" : "btn-outline"}`}
                style={{ padding: "6px 12px", fontSize: "0.82rem" }}
                onClick={() => setViewMode("calendar")}
              >
                Takvim
              </button>
            </div>
          </div>

          {/* Aylık Takvim Görünümü */}
          {viewMode === "calendar" && (
            <div className="payment-cal-wrap">
              <div className="payment-cal-grid">
                {WEEKDAYS.map((w) => (
                  <div key={w} className="payment-cal-head">{w}</div>
                ))}
                {calendarCells.map((cell, idx) => {
                  if (!cell) return <div key={`e-${idx}`} className="payment-cal-empty" />;
                  const isToday = cell.dateStr === todayStr;
                  const isSelected = cell.dateStr === selectedDay;
                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      className={`payment-cal-day ${isToday ? "today" : ""} ${isSelected ? "selected" : ""}`}
                      onClick={() => setSelectedDay((prev) => (prev === cell.dateStr ? "" : cell.dateStr))}
                    >
                      <span>{cell.day}</span>
                      {cell.info && (
                        <span className="payment-cal-dots">
                          {cell.info.overdue > 0 && <span className="pdot red" />}
                          {cell.info.pending > 0 && <span className="pdot amber" />}
                          {cell.info.paid > 0 && <span className="pdot green" />}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {selectedDay && (
                <div style={{ marginTop: "8px", fontSize: "0.82rem", color: "var(--text-muted)" }}>
                  Seçili gün: <strong>{formatDateTr(selectedDay)}</strong>{" "}
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "2px 8px", fontSize: "0.75rem", marginLeft: "6px" }}
                    onClick={() => setSelectedDay("")}
                  >
                    Tüm Ayı Göster
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Vade Sıralı Liste */}
          {filteredList.length === 0 ? (
            <div className="empty-state">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="17" rx="2" />
                <path d="M8 2v4M16 2v4M3 10h18" />
              </svg>
              <p className="empty-state-title">Bu filtrede kayıtlı ödeme yok</p>
              <p className="empty-state-desc">Yukarıdaki formdan birkaç saniyede depo ödemesi ekleyebilir veya filtreyi değiştirebilirsiniz.</p>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {filteredList.map((p) => {
                const isOverdue = !p.is_paid && p.due_date < todayStr;
                return (
                  <div key={p.id} className={`payment-row ${p.is_paid ? "paid" : isOverdue ? "overdue" : ""}`}>
                    <div style={{ minWidth: 0, flex: "1 1 200px" }}>
                      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                        <strong style={{ fontSize: "0.92rem" }}>{p.payee}</strong>
                        <span className={`stock-badge ${p.is_paid ? "recommended" : isOverdue ? "zero" : "neutral"}`}>
                          {p.is_paid ? "Ödendi" : isOverdue ? "Geciken" : "Bekliyor"}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "3px" }}>
                        Vade: <strong>{formatDateTr(p.due_date)}</strong>
                        {p.note ? ` • ${p.note}` : ""}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: "0.98rem", whiteSpace: "nowrap" }}>{formatTl(p.amount)}</strong>
                      <button
                        type="button"
                        className={`btn ${p.is_paid ? "btn-outline" : "btn-success"}`}
                        style={{ padding: "5px 10px", fontSize: "0.78rem" }}
                        onClick={() => onTogglePaid(p.id, !p.is_paid)}
                      >
                        {p.is_paid ? "Geri Al" : "Ödendi İşaretle"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: "5px 10px", fontSize: "0.78rem", color: "#DC2626", borderColor: "#FCA5A5" }}
                        onClick={() => onDeletePayment(p.id)}
                      >
                        Sil
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
