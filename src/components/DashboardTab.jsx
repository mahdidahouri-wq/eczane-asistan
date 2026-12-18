import React, { useMemo } from "react";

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
  onNavigateTab,
}) {
  const freshness = useMemo(() => computeFreshnessStats(sisterGroupStatus), [sisterGroupStatus]);

  const attentionItems = useMemo(() => {
    const items = [];
    if (!analysis) {
      items.push({
        tone: "info",
        text: "Bugün henüz günlük stok Excel'i yüklenmedi. Günlük Sipariş sekmesinden dosyanızı yükleyerek başlayabilirsiniz.",
        actionLabel: "Excel Yükle",
        tab: "daily",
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
    return items;
  }, [analysis, thresholdSuggestions, freshness, user]);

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
              : "Excel bekliyor"}
          </span>
          <span className="card-hint">
            {analysis ? analysis.filename : "Günlük Excel yüklemek için tıklayın"}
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

      <section className="panel" aria-label="Hızlı İşlemler" style={{ marginBottom: "16px" }}>
        <h2 className="table-title" style={{ marginTop: 0, marginBottom: "12px" }}>
          Hızlı İşlemler
        </h2>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" onClick={() => onNavigateTab("daily")}>
            Günlük Excel Yükle
          </button>
          <button type="button" className="btn btn-success" onClick={() => onNavigateTab("sister")}>
            Ortak Alım &amp; MF
          </button>
          <button type="button" className="btn btn-outline" onClick={() => onNavigateTab("runout")}>
            Bitmeden Yakala
          </button>
          <button type="button" className="btn btn-outline" onClick={() => onNavigateTab("analysis")}>
            Haftalık &amp; Aylık Analiz
          </button>
          <button type="button" className="btn btn-outline" onClick={() => onNavigateTab("hike")}>
            Zam Simülatörü
          </button>
          <button type="button" className="btn btn-outline" onClick={() => onNavigateTab("duty")}>
            Nöbet Hazırlığı
          </button>
        </div>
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
                    style={{ padding: "4px 12px", fontSize: "0.82rem", background: "#FFFFFF" }}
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
    </div>
  );
}
