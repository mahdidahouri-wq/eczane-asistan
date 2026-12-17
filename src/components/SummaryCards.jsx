import React from "react";

export default function SummaryCards({ summary, openSection, onSelectSection }) {
  const total = summary ? summary.total_products : 0;
  const inStock = summary ? summary.in_stock_count : 0;
  const zeroStock = summary ? summary.zero_stock_count : 0;
  const lowStock = summary ? summary.low_stock_count : 0;
  const lowThreshold = summary ? summary.low_stock_threshold : 3;
  const negativeStock = summary ? summary.negative_stock_count : 0;

  const canInteract = Boolean(summary && onSelectSection);

  const cardStyle = (sectionKey, accent) => {
    if (!canInteract) return undefined;
    const isActive = openSection === sectionKey;
    return {
      cursor: "pointer",
      textAlign: "left",
      transition: "transform 0.15s ease, box-shadow 0.15s ease",
      boxShadow: isActive ? `0 0 0 2px ${accent}, 0 6px 18px rgba(15, 41, 74, 0.10)` : undefined,
      transform: isActive ? "translateY(-1px)" : undefined,
    };
  };

  const handleCardKeyDown = (e, sectionKey) => {
    if (canInteract && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      onSelectSection(sectionKey);
    }
  };

  return (
    <section className="summary-grid" aria-label="Stok Özeti">
      <div className="summary-card navy">
        <span className="card-label">Toplam Ürün Sayısı</span>
        <span className="card-value">{total}</span>
        <span className="card-hint">Tekilleştirilmiş kayıt</span>
      </div>

      <div className="summary-card green">
        <span className="card-label">Stokta Bulunan Ürünler</span>
        <span className="card-value">{inStock}</span>
        <span className="card-hint">Stok miktarı 0&apos;dan büyük</span>
      </div>

      <div
        className="summary-card red"
        role={canInteract ? "button" : undefined}
        tabIndex={canInteract ? 0 : undefined}
        aria-expanded={canInteract ? openSection === "zero" : undefined}
        style={cardStyle("zero", "#DC2626")}
        onClick={() => canInteract && onSelectSection("zero")}
        onKeyDown={(e) => handleCardKeyDown(e, "zero")}
      >
        <span className="card-label">Stoku Sıfır Olan Ürünler</span>
        <span className="card-value">{zeroStock}</span>
        <span className="card-hint">
          {canInteract
            ? openSection === "zero"
              ? "Açık • Gizlemek için tıklayın ▲"
              : "Listeyi açmak için tıklayın ▼"
            : "Sipariş listesine alınacak kritik ürünler"}
        </span>
      </div>

      <div
        className="summary-card amber"
        role={canInteract ? "button" : undefined}
        tabIndex={canInteract ? 0 : undefined}
        aria-expanded={canInteract ? openSection === "low" : undefined}
        style={cardStyle("low", "#D97706")}
        onClick={() => canInteract && onSelectSection("low")}
        onKeyDown={(e) => handleCardKeyDown(e, "low")}
      >
        <span className="card-label">Stoku Azalan Ürünler</span>
        <span className="card-value">{lowStock}</span>
        <span className="card-hint">
          {canInteract
            ? openSection === "low"
              ? `1–${lowThreshold} kutu • Gizlemek için tıklayın ▲`
              : `1–${lowThreshold} kutu • Listeyi aç ▼`
            : `1–${lowThreshold} kutu kalanlar`}
        </span>
      </div>

      {negativeStock > 0 && (
        <div
          className="summary-card amber"
          role={canInteract ? "button" : undefined}
          tabIndex={canInteract ? 0 : undefined}
          aria-expanded={canInteract ? openSection === "negative" : undefined}
          style={cardStyle("negative", "#B45309")}
          onClick={() => canInteract && onSelectSection("negative")}
          onKeyDown={(e) => handleCardKeyDown(e, "negative")}
        >
          <span className="card-label">Negatif Stoklu Ürünler</span>
          <span className="card-value">{negativeStock}</span>
          <span className="card-hint">
            {openSection === "negative"
              ? "Açık • Gizlemek için tıklayın ▲"
              : "Sayım kontrolü • Listeyi aç ▼"}
          </span>
        </div>
      )}
    </section>
  );
}
