import React, { useMemo, useState } from "react";

export default function NegativeStockAlert({ items, isOpen, onToggle }) {
  const [search, setSearch] = useState("");

  const filteredItems = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("tr-TR");
    if (!q) return items || [];
    return (items || []).filter(
      (item) =>
        item.product_name.toLocaleLowerCase("tr-TR").includes(q) ||
        item.barcode.toLocaleLowerCase("tr-TR").includes(q)
    );
  }, [items, search]);

  if (!items || items.length === 0) return null;

  return (
    <section
      id="section-negative-stock"
      className="panel"
      aria-label="Negatif Stok Uyarısı"
      style={{ padding: "14px 20px" }}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={isOpen}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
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
            Negatif Stoklu Ürünler (Sayım Kontrolü)
          </h2>
          <span className="stock-badge negative">{items.length} ürün</span>
        </div>

        <span style={{ fontSize: "0.9rem", fontWeight: 600, color: "var(--navy)" }}>
          {isOpen ? "Kapat ▲" : "Listeyi Aç ▼"}
        </span>
      </div>

      {isOpen && (
        <div style={{ marginTop: "14px" }}>
          <div className="alert alert-warning" style={{ marginBottom: "12px" }}>
            Bu ürünlerin stoğu 0&apos;ın altında görünüyor. Normal stok sayılmadı ve sıfır stok sipariş
            listesine eklenmedi; eczane otomasyonunda sayım kontrolü yapmanız önerilir.
          </div>

          <div className="table-header" style={{ marginBottom: "12px" }}>
            <span className="card-hint">Alfabetik sıralı • Toplam {items.length} ürün</span>
            <input
              type="search"
              className="search-input"
              placeholder="Barkod veya ürün adı ara..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Negatif stoklu ürünlerde ara"
            />
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Barkod</th>
                  <th>Ürün Adı</th>
                  <th style={{ textAlign: "center" }}>Mevcut Stok</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item, idx) => (
                  <tr key={`neg-${item.barcode}-${idx}`}>
                    <td className="mono">{item.barcode}</td>
                    <td>{item.product_name}</td>
                    <td style={{ textAlign: "center" }}>
                      <span className="stock-badge negative">{item.stock}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
