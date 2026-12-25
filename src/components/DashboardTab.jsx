import React, { useEffect, useMemo, useState } from "react";
import { matchSisterStock } from "../api/sisterApi";
import PaymentCalendarPanel from "./PaymentCalendarPanel";
import BarcodeLookupPanel from "./BarcodeLookupPanel";
import TurkishDatePicker from "./TurkishDatePicker";

function computeFreshnessStats(sisterGroupStatus) {
  const groups = sisterGroupStatus?.groups || (sisterGroupStatus?.group ? [sisterGroupStatus.group] : []);
  if (!groups.length) {
    return { inGroup: false, totalMembers: 0, fresh: 0, aging: 0, stale: 0, none: 0, staleNames: [] };
  }
  const seen = new Map();
  for (const g of groups) {
    for (const m of g.members || []) {
      if (!seen.has(m.pharmacy_id)) {
        seen.set(m.pharmacy_id, m);
      } else {
        const prev = seen.get(m.pharmacy_id);
        if ((m.last_synced_at || "") > (prev.last_synced_at || "")) {
          seen.set(m.pharmacy_id, m);
        }
      }
    }
  }
  let fresh = 0;
  let aging = 0;
  let stale = 0;
  let none = 0;
  const staleNames = [];
  for (const m of seen.values()) {
    if (!m.last_synced_at) {
      none += 1;
      continue;
    }
    const normalized = m.last_synced_at.endsWith("Z") ? m.last_synced_at : `${m.last_synced_at}Z`;
    const diffHours = (Date.now() - new Date(normalized).getTime()) / 3600000;
    if (Number.isNaN(diffHours)) {
      none += 1;
    } else if (diffHours <= 24) {
      fresh += 1;
    } else if (diffHours <= 72) {
      aging += 1;
    } else {
      stale += 1;
      staleNames.push(`${m.pharmacy_name} (${Math.floor(diffHours / 24)} gün)`);
    }
  }
  return {
    inGroup: true,
    totalMembers: seen.size,
    fresh,
    aging,
    stale,
    none,
    staleNames,
  };
}

export default function DashboardTab({
  user,
  analysis,
  thresholdSuggestions = [],
  ignoredProducts = [],
  sisterGroupStatus,
  historyStatus,
  stockMemoryStatus,
  onUploadStockMemory,
  onResetStockMemory,
  outOfStockItems = [],
  onRemoveOutOfStock,
  payments = [],
  onAddPayment,
  onTogglePaymentPaid,
  onDeletePayment,
  onNavigateTab,
}) {
  const freshness = useMemo(() => computeFreshnessStats(sisterGroupStatus), [sisterGroupStatus]);
  const [yokOpen, setYokOpen] = useState(false);
  const [stockUploading, setStockUploading] = useState(false);
  const [stockMemMsg, setStockMemMsg] = useState("");
  const stockFileInputRef = React.useRef(null);

  const handleStockMemoryFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !onUploadStockMemory) return;
    setStockUploading(true);
    setStockMemMsg("");
    try {
      const res = await onUploadStockMemory(file);
      if (res?.message) setStockMemMsg(res.message);
    } catch (err) {
      setStockMemMsg(err?.message || "Stok raporu yüklenemedi.");
    } finally {
      setStockUploading(false);
    }
  };
  const [yokMatches, setYokMatches] = useState({});
  const [yokInGroup, setYokInGroup] = useState(null);
  const [dutyDate, setDutyDate] = useState(() => {
    try {
      return window.localStorage.getItem("eczane_next_duty_date") || "";
    } catch {
      return "";
    }
  });

  const handleDutyDateChange = (val) => {
    setDutyDate(val);
    try {
      if (val) window.localStorage.setItem("eczane_next_duty_date", val);
      else window.localStorage.removeItem("eczane_next_duty_date");
    } catch {
      // ignore storage errors
    }
  };

  const dutyInfo = useMemo(() => {
    if (!dutyDate || dutyDate.length < 10) return null;
    const now = new Date();
    const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const [y, m, d] = dutyDate.split("-").map(Number);
    const target = new Date(y, m - 1, d);
    const diffDays = Math.round((target - todayMid) / 86400000);
    return { diffDays, formatted: `${String(d).padStart(2, "0")}.${String(m).padStart(2, "0")}.${y}` };
  }, [dutyDate]);
  const [yokLoading, setYokLoading] = useState(false);

  useEffect(() => {
    if (!yokOpen || outOfStockItems.length === 0) return;
    let cancelled = false;
    setYokLoading(true);
    matchSisterStock(outOfStockItems.map((it) => ({ barcode: it.barcode, product_name: it.product_name })))
      .then((res) => {
        if (cancelled) return;
        setYokInGroup(Boolean(res?.in_group));
        setYokMatches(res?.matches || {});
      })
      .catch(() => {
        if (cancelled) return;
        setYokMatches({});
      })
      .finally(() => {
        if (!cancelled) setYokLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [yokOpen, outOfStockItems]);

  const attentionItems = useMemo(() => {
    const items = [];
    if (!analysis) {
      items.push({
        tone: "info",
        text: "Güncel stok ve satış dosyanızı Kardeş Eczaneler bölümünden paylaşarak grubunuzdaki stokları güncel tutabilirsiniz.",
        actionLabel: "Stok Paylaş",
        tab: "sister",
      });
    } else if ((analysis.summary?.zero_stock_count || 0) > 0) {
      items.push({
        tone: "danger",
        text: `Yüklenen raporda ${analysis.summary.zero_stock_count} adet sıfır stoklu ürün bulunuyor.`,
        actionLabel: "Listeyi Gör",
        tab: "daily",
      });
    }

    if (thresholdSuggestions.length > 0) {
      items.push({
        tone: "warning",
        text: `Sık biten ${thresholdSuggestions.length} ürün için yeni minimum stok eşiği önerisi bekliyor.`,
        actionLabel: "Önerilere Bak",
        tab: "daily",
      });
    }

    if (freshness.inGroup && freshness.stale > 0) {
      items.push({
        tone: "warning",
        text: `Kardeş eczane verisi eski kalanlar: ${freshness.staleNames.join(", ")}.`,
        actionLabel: "Kardeş Eczaneler",
        tab: "sister",
      });
    } else if (freshness.inGroup && freshness.none > 0) {
      items.push({
        tone: "info",
        text: `Kardeş grubunda henüz stok paylaşmamış ${freshness.none} eczane var.`,
        actionLabel: "Grubu Gör",
        tab: "sister",
      });
    }

    if (user?.plan === "trial" && typeof user?.trial_days_left === "number" && user.trial_days_left <= 5) {
      items.push({
        tone: "warning",
        text: `Ücretsiz deneme sürenizin bitmesine ${user.trial_days_left} gün kaldı.`,
        actionLabel: null,
        tab: null,
      });
    }
    const nowD = new Date();
    const todayStr = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, "0")}-${String(nowD.getDate()).padStart(2, "0")}`;
    const soonD = new Date(nowD);
    soonD.setDate(soonD.getDate() + 3);
    const soonStr = `${soonD.getFullYear()}-${String(soonD.getMonth() + 1).padStart(2, "0")}-${String(soonD.getDate()).padStart(2, "0")}`;
    const overduePays = payments.filter((p) => !p.is_paid && p.due_date < todayStr);
    const soonPays = payments.filter((p) => !p.is_paid && p.due_date >= todayStr && p.due_date <= soonStr);
    if (overduePays.length > 0) {
      items.push({
        tone: "danger",
        text: `Vadesi geçmiş ${overduePays.length} ödeme bulunuyor (Örn: ${overduePays[0].payee}).`,
        actionLabel: null,
        tab: null,
      });
    } else if (soonPays.length > 0) {
      items.push({
        tone: "warning",
        text: `3 gün içinde vadesi gelen ${soonPays.length} ödeme var (Örn: ${soonPays[0].payee}).`,
        actionLabel: null,
        tab: null,
      });
    }

    if (dutyInfo && dutyInfo.diffDays >= 0 && dutyInfo.diffDays <= 2) {
      const msg =
        dutyInfo.diffDays === 0
          ? `Bugün nöbet gününüz (${dutyInfo.formatted}).`
          : dutyInfo.diffDays === 1
          ? `Nöbete 1 gün kaldı (${dutyInfo.formatted}).`
          : `Nöbete 2 gün kaldı (${dutyInfo.formatted}).`;
      items.unshift({
        tone: "warning",
        text: msg,
        actionLabel: "Nöbet Hazırlığı",
        tab: "duty",
      });
    }

    return items;
  }, [analysis, thresholdSuggestions, freshness, user, payments, dutyInfo]);

  return (
    <div>
      <section className="panel" style={{ marginBottom: "16px", padding: "18px 20px" }}>
        <h2 className="table-title" style={{ marginTop: 0, marginBottom: "4px" }}>
          Hoş geldiniz{user?.pharmacy_name ? `, ${user.pharmacy_name}` : ""}
        </h2>
        <span className="card-hint">
          Sabah özeti ve sık kullanılan işlemler tek ekranda. Kartlara tıklayarak ilgili bölüme geçebilirsiniz.
        </span>
      </section>

      <section
        className="panel"
        aria-label="Satış Hafızası"
        style={{
          marginBottom: "16px",
          padding: "16px 20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h3 className="table-title" style={{ margin: "0 0 4px 0", fontSize: "1.05rem" }}>
            Satış Hafızası
          </h3>
          <span className="card-hint">
            {historyStatus?.is_ready
              ? `Kapsam: ${historyStatus.min_date} – ${historyStatus.max_date} • ${historyStatus.months_count} ay • ${historyStatus.unique_products} ürün • ${Number(historyStatus.total_units || 0).toLocaleString("tr-TR")} kutu`
              : "1 yıllık tarihli ürün hareketi raporu henüz yüklenmedi. Günlük, mevsimsel ve zam analizleri bu veriden beslenir."}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onNavigateTab("history")}
        >
          {historyStatus?.is_ready ? "Satış Hafızasını Aç" : "Rapor Yükle"}
        </button>
      </section>

      <section
        className="panel"
        aria-label="Stok Hafızası"
        style={{
          marginBottom: "16px",
          padding: "16px 20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
        }}
      >
        <div style={{ minWidth: 0, flex: "1 1 280px" }}>
          <h3 className="table-title" style={{ margin: "0 0 4px 0", fontSize: "1.05rem" }}>
            Stok Hafızası
          </h3>
          <span className="card-hint">
            {stockMemoryStatus?.is_ready
              ? `${Number(stockMemoryStatus.unique_products || 0).toLocaleString("tr-TR")} ürün • ${Number(stockMemoryStatus.total_units || 0).toLocaleString("tr-TR")} kutu${
                  stockMemoryStatus.last_filename ? ` • ${stockMemoryStatus.last_filename}` : ""
                }${
                  stockMemoryStatus.last_sales_applied_units > 0
                    ? ` • Son satış düşümü: ${Number(stockMemoryStatus.last_sales_applied_units).toLocaleString("tr-TR")} kutu`
                    : ""
                }`
              : "Güncel stok raporu henüz yüklenmedi. Günlük satış raporları yüklendikçe stok ve satış hafızası otomatik güncellenir; Hareketsiz Stok ve Hızlı Barkod Arama buradan beslenir."}
          </span>
          {stockMemMsg && (
            <div className="card-hint" style={{ marginTop: "6px", fontWeight: 600, color: "var(--navy)" }}>
              {stockMemMsg}
            </div>
          )}
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <input
            ref={stockFileInputRef}
            type="file"
            accept=".xlsx,.xls,.pdf"
            style={{ display: "none" }}
            onChange={handleStockMemoryFile}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={stockUploading}
            onClick={() => stockFileInputRef.current?.click()}
          >
            {stockUploading
              ? "Yükleniyor..."
              : stockMemoryStatus?.is_ready
              ? "Stok Raporunu Güncelle"
              : "Stok Raporu Yükle"}
          </button>
          {stockMemoryStatus?.is_ready && onResetStockMemory && (
            <button
              type="button"
              className="btn btn-outline"
              disabled={stockUploading}
              onClick={async () => {
                setStockMemMsg("");
                await onResetStockMemory();
              }}
            >
              Temizle
            </button>
          )}
        </div>
      </section>

      <section className="summary-grid" aria-label="Ana Pano Özet Kartları" style={{ marginBottom: "16px" }}>
        <div
          role="button"
          tabIndex={0}
          className={`summary-card ${analysis && (analysis.summary?.zero_stock_count || 0) > 0 ? "red" : "navy"}`}
          style={{ cursor: "pointer" }}
          onClick={() => onNavigateTab("daily")}
          onKeyDown={(e) => e.key === "Enter" && onNavigateTab("daily")}
        >
          <span className="card-label">Günlük Stok Durumu</span>
          <span className="card-value" style={{ fontSize: "1.35rem" }}>
            {analysis
              ? `${analysis.summary.zero_stock_count} sıfır / ${analysis.summary.low_stock_count ?? 0} azalan`
              : "Dosya bekliyor"}
          </span>
          <span className="card-hint">
            {analysis ? analysis.filename : "Günlük Excel / PDF yüklemek için tıklayın"}
          </span>
        </div>

        <div
          role="button"
          tabIndex={0}
          className={`summary-card ${thresholdSuggestions.length > 0 ? "amber" : "green"}`}
          style={{ cursor: "pointer" }}
          onClick={() => onNavigateTab("daily")}
          onKeyDown={(e) => e.key === "Enter" && onNavigateTab("daily")}
        >
          <span className="card-label">Akıllı Eşik Önerileri</span>
          <span className="card-value" style={{ fontSize: "1.35rem" }}>
            {thresholdSuggestions.length} öneri
          </span>
          <span className="card-hint">
            {thresholdSuggestions.length > 0
              ? "Sık biten ürünler için eşik yükseltme"
              : "Bekleyen öneri yok"}
          </span>
        </div>

        <div
          role="button"
          tabIndex={0}
          className={`summary-card ${
            !freshness.inGroup
              ? "navy"
              : freshness.stale > 0
              ? "red"
              : freshness.aging > 0
              ? "amber"
              : "green"
          }`}
          style={{ cursor: "pointer" }}
          onClick={() => onNavigateTab("sister")}
          onKeyDown={(e) => e.key === "Enter" && onNavigateTab("sister")}
        >
          <span className="card-label">Kardeş Eczane Canlılığı</span>
          <span className="card-value" style={{ fontSize: "1.35rem" }}>
            {freshness.inGroup ? `${freshness.fresh} / ${freshness.totalMembers} güncel` : "Grup yok"}
          </span>
          <span className="card-hint">
            {freshness.inGroup
              ? freshness.stale > 0
                ? `${freshness.stale} eczane eski veri`
                : "Son 24 saat durumu"
              : "Ortak alım grubu kurmak için tıklayın"}
          </span>
        </div>

        <div
          role="button"
          tabIndex={0}
          className="summary-card navy"
          style={{ cursor: "pointer" }}
          onClick={() => onNavigateTab("daily")}
          onKeyDown={(e) => e.key === "Enter" && onNavigateTab("daily")}
        >
          <span className="card-label">Gizlenen Ürünler</span>
          <span className="card-value" style={{ fontSize: "1.35rem" }}>
            {ignoredProducts.length} ürün
          </span>
          <span className="card-hint">&quot;Bir Daha Önerme&quot; listesi</span>
        </div>
      </section>

      <section className="panel" aria-label="Yok Listesi" style={{ marginBottom: "16px", padding: "14px 20px" }}>
        <div
          role="button"
          tabIndex={0}
          aria-expanded={yokOpen}
          onClick={() => setYokOpen((o) => !o)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setYokOpen((o) => !o);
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
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <h2 className="table-title" style={{ margin: 0 }}>
              Yok Listesi
            </h2>
            <span className={`stock-badge ${outOfStockItems.length > 0 ? "zero" : "neutral"}`}>
              {outOfStockItems.length} ürün
            </span>
          </div>
          <span style={{ fontSize: "0.9rem", fontWeight: 600, color: "var(--navy)" }}>
            {yokOpen ? "Kapat ▲" : "Listeyi Aç ▼"}
          </span>
        </div>

        {yokOpen && (
          <div style={{ marginTop: "14px" }}>
            {outOfStockItems.length === 0 ? (
              <div className="alert alert-success" style={{ marginBottom: 0 }}>
                Yok Listeniz boş. Günlük Sipariş bölümünden tek tıkla ürün ekleyebilirsiniz.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {outOfStockItems.map((it) => {
                  const k1 = `${(it.barcode || "-").toLowerCase()}||${(it.product_name || "").toLocaleLowerCase("tr-TR")}`;
                  const k2 = `${(it.barcode || "-").toLowerCase()}||${(it.product_name || "").toLowerCase()}`;
                  const list = yokMatches[k1] || yokMatches[k2] || [];
                  return (
                    <div
                      key={it.item_key}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "10px",
                        flexWrap: "wrap",
                        padding: "10px 12px",
                        borderRadius: "10px",
                        border: "1px solid var(--border)",
                        background: "var(--bg)",
                      }}
                    >
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0, flex: "1 1 200px" }}>
                        <strong style={{ fontSize: "0.92rem", color: "var(--text)" }}>{it.product_name}</strong>
                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                          {yokLoading ? (
                            <span className="card-hint">Kardeş eczane stokları kontrol ediliyor...</span>
                          ) : list.length > 0 ? (
                            list.map((m, mi) => (
                              <span key={`${m.pharmacy_id}-${mi}`} className="stock-badge recommended">
                                {m.pharmacy_name}: {m.stock} adet
                              </span>
                            ))
                          ) : yokInGroup === false ? (
                            <span className="card-hint">Kardeş eczane grubu yok</span>
                          ) : (
                            <span className="card-hint">Kardeş eczanelerde stok yok</span>
                          )}
                        </div>
                      </div>
                      {onRemoveOutOfStock && (
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: "4px 10px", fontSize: "0.78rem" }}
                          onClick={() => onRemoveOutOfStock(it.item_key)}
                        >
                          Çıkar
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="panel" aria-label="Dikkat Gerektirenler">
        <h2 className="table-title" style={{ marginTop: 0, marginBottom: "12px" }}>
          Dikkat Gerektirenler
        </h2>
        {attentionItems.length === 0 ? (
          <div className="alert alert-success" style={{ marginBottom: 0 }}>
            Her şey güncel görünüyor. Bekleyen kritik bir uyarı yok.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {attentionItems.map((it, idx) => (
              <div
                key={idx}
                className={`alert ${
                  it.tone === "danger"
                    ? "alert-error"
                    : it.tone === "warning"
                    ? "alert-warning"
                    : "alert-success"
                }`}
                style={{
                  marginBottom: 0,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "12px",
                  flexWrap: "wrap",
                }}
              >
                <span>{it.text}</span>
                {it.actionLabel && it.tab && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "4px 12px", fontSize: "0.82rem" }}
                    onClick={() => onNavigateTab(it.tab)}
                  >
                    {it.actionLabel}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Nöbet Günü Hatırlatıcısı */}
      <section className="panel duty-strip" aria-label="Nöbet Günü Hatırlatıcısı">
        <div className="duty-strip-left">
          <span className="duty-strip-title">Nöbet Günü Hatırlatıcısı</span>
          {dutyInfo ? (
            <span className={`duty-strip-status ${dutyInfo.diffDays >= 0 && dutyInfo.diffDays <= 2 ? "soon" : ""}`}>
              {dutyInfo.diffDays < 0
                ? `Seçili tarih geçti (${dutyInfo.formatted})`
                : dutyInfo.diffDays === 0
                ? `Nöbet bugün (${dutyInfo.formatted})`
                : dutyInfo.diffDays === 1
                ? `Nöbete 1 gün kaldı (${dutyInfo.formatted})`
                : `Nöbete ${dutyInfo.diffDays} gün kaldı (${dutyInfo.formatted})`}
            </span>
          ) : (
            <span className="duty-strip-status">Yaklaşan nöbet tarihinizi seçin, 2 gün kala uyarı alalım.</span>
          )}
        </div>
        <div className="duty-strip-controls">
          <TurkishDatePicker
            className="duty-date-input"
            ariaLabel="Nöbet tarihi"
            placeholder="Nöbet tarihi seç"
            value={dutyDate}
            onChange={(val) => handleDutyDateChange(val)}
          />
          {dutyDate && (
            <button
              type="button"
              className="btn btn-outline"
              style={{ padding: "6px 10px", fontSize: "0.8rem" }}
              onClick={() => handleDutyDateChange("")}
            >
              Temizle
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline"
            style={{ padding: "6px 12px", fontSize: "0.82rem" }}
            onClick={() => onNavigateTab("duty")}
          >
            Nöbet Hazırlığı
          </button>
        </div>
      </section>

      <BarcodeLookupPanel analysis={analysis} outOfStockItems={outOfStockItems} />

      <PaymentCalendarPanel
        payments={payments}
        onAddPayment={onAddPayment}
        onTogglePaid={onTogglePaymentPaid}
        onDeletePayment={onDeletePayment}
      />
    </div>
  );
}
