import React, { useMemo, useState } from "react";

export default function DailySmartPanels({
  suggestions = [],
  ignoredItems = [],
  onApplyThreshold,
  onDismissSuggestion,
  onRestoreIgnored,
}) {
  const [openSuggestions, setOpenSuggestions] = useState(false);
  const [openIgnored, setOpenIgnored] = useState(false);
  const [ignoredSearch, setIgnoredSearch] = useState("");

  const filteredIgnored = useMemo(() => {
    const q = ignoredSearch.trim().toLocaleLowerCase("tr-TR");
    if (!q) return ignoredItems;
    return ignoredItems.filter(
      (item) =>
        (item.product_name || "").toLocaleLowerCase("tr-TR").includes(q) ||
        (item.barcode || "").toLocaleLowerCase("tr-TR").includes(q)
    );
  }, [ignoredItems, ignoredSearch]);

  if (suggestions.length === 0 && ignoredItems.length === 0) {
    return null;
  }

  return (
    <>
      {suggestions.length > 0 && (
        <section
          className="panel"
          aria-label="Akıllı Minimum Eşik Önerileri"
          style={{ padding: "14px 20px" }}
        >
          <div
            role="button"
            tabIndex={0}
            aria-expanded={openSuggestions}
            onClick={() => setOpenSuggestions((p) => !p)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setOpenSuggestions((p) => !p);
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
                Akıllı Minimum Eşik Önerileri
              </h2>
              <span
                className="stock-badge neutral"
                style={{ background: "var(--amber-soft)", color: "var(--amber)", border: "1px solid var(--amber-border)" }}
              >
                {suggestions.length} öneri
              </span>
            </div>
            <span style={{ fontSize: "0.9rem", fontWeight: 600, color: "var(--navy)" }}>
              {openSuggestions ? "Kapat ▲" : "Önerileri Gör ▼"}
            </span>
          </div>

          {openSuggestions && (
            <div style={{ marginTop: "14px" }}>
              <p className="card-hint" style={{ marginTop: 0, marginBottom: "10px" }}>
                Tekrarlanan Excel / PDF kontrollerinde sık sık biten veya azalan ürünler için önerilen minimum stok eşikleri.
              </p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Barkod</th>
                      <th>Ürün Adı</th>
                      <th>Gerekçe</th>
                      <th style={{ textAlign: "center" }}>Mevcut → Önerilen</th>
                      <th style={{ textAlign: "center" }}>İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {suggestions.map((s) => (
                      <tr key={s.item_key}>
                        <td className="mono">{s.barcode}</td>
                        <td style={{ fontWeight: 500 }}>{s.product_name}</td>
                        <td>{s.reason}</td>
                        <td style={{ textAlign: "center" }}>
                          <span className="stock-badge neutral">{s.current_threshold}</span>
                          {" → "}
                          <span className="stock-badge recommended">{s.suggested_threshold} kutu</span>
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <div style={{ display: "inline-flex", gap: "6px", flexWrap: "wrap", justifyContent: "center" }}>
                            <button
                              type="button"
                              className="btn btn-success"
                              style={{ padding: "4px 10px", fontSize: "0.78rem" }}
                              onClick={() => onApplyThreshold(s.item_key, s.suggested_threshold)}
                            >
                              Eşiği {s.suggested_threshold} Yap
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: "4px 10px", fontSize: "0.78rem" }}
                              onClick={() => onDismissSuggestion(s.item_key)}
                            >
                              Yoksay
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {ignoredItems.length > 0 && (
        <section
          className="panel"
          aria-label="Gizlenen Ürünler"
          style={{ padding: "14px 20px" }}
        >
          <div
            role="button"
            tabIndex={0}
            aria-expanded={openIgnored}
            onClick={() => setOpenIgnored((p) => !p)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setOpenIgnored((p) => !p);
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
                Gizlenen Ürünler (&quot;Bir Daha Önerme&quot;)
              </h2>
              <span className="stock-badge neutral">{ignoredItems.length} ürün</span>
            </div>
            <span style={{ fontSize: "0.9rem", fontWeight: 600, color: "var(--navy)" }}>
              {openIgnored ? "Kapat ▲" : "Listeyi Aç ▼"}
            </span>
          </div>

          {openIgnored && (
            <div style={{ marginTop: "14px" }}>
              <div className="table-header" style={{ marginBottom: "10px" }}>
                <span className="card-hint">
                  Bu ürünler Günlük Sipariş ve Azalan Stok listelerinden otomatik çıkarılır.
                </span>
                <input
                  type="search"
                  className="search-input"
                  placeholder="Gizlenenlerde ara..."
                  value={ignoredSearch}
                  onChange={(e) => setIgnoredSearch(e.target.value)}
                />
              </div>

              {filteredIgnored.length === 0 ? (
                <div className="alert alert-warning" style={{ marginBottom: 0 }}>
                  Aramanızla eşleşen gizli ürün bulunamadı.
                </div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Barkod</th>
                        <th>Ürün Adı</th>
                        <th style={{ textAlign: "center" }}>İşlem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredIgnored.map((item) => (
                        <tr key={item.item_key}>
                          <td className="mono">{item.barcode}</td>
                          <td>{item.product_name}</td>
                          <td style={{ textAlign: "center" }}>
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: "4px 10px", fontSize: "0.78rem" }}
                              onClick={() => onRestoreIgnored(item.item_key)}
                            >
                              Geri Al
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
