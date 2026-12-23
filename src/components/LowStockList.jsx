import React, { useMemo, useState } from "react";

export default function LowStockList({ items, threshold, isOpen, onToggle, onExport, isExporting, sisterMatches = {}, onIgnore, onAddOutOfStock, outOfStockKeys = new Set() }) {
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

  if (!items) {
    return null;
  }

  return (
    <section
      id="section-low-stock"
      className="panel"
      aria-label="Stoku Azalan Ürünler"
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
            Stoku Azalan Ürünler (1–{threshold} Kutu)
          </h2>
          <span className="stock-badge neutral">{items.length} ürün</span>
        </div>

        <span style={{ fontSize: "0.9rem", fontWeight: 600, color: "var(--navy)" }}>
          {isOpen ? "Kapat ▲" : "Listeyi Aç ▼"}
        </span>
      </div>

      {isOpen && (
        <div style={{ marginTop: "16px" }}>
          <div className="table-header" style={{ marginBottom: "12px" }}>
            <span className="card-hint">
              En az kalan üstte • Toplam {items.length} ürün
            </span>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
              <input
                type="search"
                className="search-input"
                placeholder="Barkod veya ürün adı ara..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Stoku azalan ürünlerde ara"
              />
              <button
                type="button"
                className="btn btn-outline"
                onClick={onExport}
                disabled={isExporting || items.length === 0}
              >
                {isExporting ? "Hazırlanıyor..." : "Azalanları Excel İndir"}
              </button>
            </div>
          </div>

          {items.length === 0 ? (
            <div className="alert alert-success" style={{ marginBottom: 0 }}>
              1–{threshold} kutu aralığında azalan ürün bulunamadı.
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="alert alert-warning" style={{ marginBottom: 0 }}>
              Aramanızla eşleşen ürün bulunamadı.
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Barkod</th>
                    <th>Ürün Adı</th>
                    <th style={{ textAlign: "center" }}>Mevcut Stok</th>
                    {Object.keys(sisterMatches).length > 0 && <th>Kardeş Eczane Stoğu</th>}
                    {onAddOutOfStock && <th style={{ textAlign: "center" }}>Yok Listesi</th>}
                    {onIgnore && <th style={{ textAlign: "center" }}>Gizle</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((item, idx) => (
                    <tr key={`${item.barcode}-${item.product_name}-${idx}`}>
                      <td className="mono">{item.barcode}</td>
                      <td>{item.product_name}</td>
                      <td style={{ textAlign: "center" }}>
                        <span className="stock-badge neutral">{item.stock}</span>
                      </td>
                      {Object.keys(sisterMatches).length > 0 && (
                        <td>
                          {(() => {
                            const k = `${(item.barcode || "-").toLowerCase()}||${(item.product_name || "").toLocaleLowerCase("tr-TR")}`;
                            const k2 = `${(item.barcode || "-").toLowerCase()}||${(item.product_name || "").toLowerCase()}`;
                            const list = sisterMatches[k] || sisterMatches[k2] || [];
                            if (!list.length) return <span className="card-hint">-</span>;
                            return (
                              <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                                {list.map((m, mi) => (
                                  <span key={`${m.pharmacy_id}-${mi}`} className="stock-badge recommended">
                                    {m.pharmacy_name}: {m.stock} adet
                                  </span>
                                ))}
                              </div>
                            );
                          })()}
                        </td>
                      )}
                      {onAddOutOfStock && (
                        <td style={{ textAlign: "center" }}>
                          {(() => {
                            const bc = (item.barcode || "-").trim().toLowerCase();
                            const nm = (item.product_name || "").trim().toLocaleLowerCase("tr-TR");
                            const key = bc && bc !== "-" ? `bc:${bc}` : `nm:${nm}`;
                            const added = outOfStockKeys.has(key);
                            return (
                              <button
                                type="button"
                                className={`btn ${added ? "btn-outline" : "btn-primary"}`}
                                style={{ padding: "3px 8px", fontSize: "0.75rem", whiteSpace: "nowrap" }}
                                disabled={added}
                                title={added ? "Zaten Yok Listesinde" : "Tek tıkla Yok Listesine ekle"}
                                onClick={() => onAddOutOfStock(item)}
                              >
                                {added ? "Listede ✓" : "+ Yok Listesi"}
                              </button>
                            );
                          })()}
                        </td>
                      )}
                      {onIgnore && (
                        <td style={{ textAlign: "center" }}>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "3px 8px", fontSize: "0.75rem" }}
                            title="Bir daha önerme (gizleme listesine ekle)"
                            onClick={() => onIgnore(item)}
                          >
                            Gizle
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
