import React, { useEffect, useRef, useState } from "react";
import {
  clearSisterSharedStock,
  createSisterGroup,
  downloadSisterStockExcel,
  fetchSisterGroupStatus,
  joinSisterGroup,
  leaveSisterGroup,
  searchSisterGroupStock,
  syncSisterStockExcel,
} from "../api/sisterApi";

function formatRelativeTime(isoStr) {
  if (!isoStr) return "Henüz paylaşılmadı";
  const normalized = isoStr.endsWith("Z") ? isoStr : `${isoStr}Z`;
  const date = new Date(normalized);
  const diffMin = Math.floor((Date.now() - date.getTime()) / 60000);
  if (diffMin < 1) return "Az önce";
  if (diffMin < 60) return `${diffMin} dk önce`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} sa. önce`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} gün önce`;
}

export default function SisterPharmaciesTab({ onGroupChange }) {
  const fileInputRef = useRef(null);
  const [status, setStatus] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [newGroupName, setNewGroupName] = useState("");
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [stockData, setStockData] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadGroupAndStock = async (query = searchQuery) => {
    setIsLoading(true);
    setError("");
    try {
      const grp = await fetchSisterGroupStatus();
      setStatus(grp);
      if (onGroupChange) onGroupChange(grp);
      if (grp.in_group) {
        const st = await searchSisterGroupStock(query);
        setStockData(st);
      } else {
        setStockData(null);
      }
    } catch (err) {
      setError(err.message || "Kardeş eczane bilgileri yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadGroupAndStock("");
  }, []);

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    setError("");
    setSuccess("");
    try {
      const res = await createSisterGroup(newGroupName.trim());
      setStatus(res);
      setNewGroupName("");
      setSuccess(`"${res.group.name}" grubu kuruldu. Davet kodunuz: ${res.group.invite_code}`);
      if (onGroupChange) onGroupChange(res);
      await loadGroupAndStock("");
    } catch (err) {
      setError(err.message || "Grup oluşturulamadı.");
    }
  };

  const handleJoinGroup = async (e) => {
    e.preventDefault();
    if (!inviteCodeInput.trim()) return;
    setError("");
    setSuccess("");
    try {
      const res = await joinSisterGroup(inviteCodeInput.trim());
      setStatus(res);
      setInviteCodeInput("");
      setSuccess(`"${res.group.name}" grubuna katıldınız.`);
      if (onGroupChange) onGroupChange(res);
      await loadGroupAndStock("");
    } catch (err) {
      setError(err.message || "Gruba katılınamadı.");
    }
  };

  const handleLeaveGroup = async () => {
    setError("");
    setSuccess("");
    try {
      await leaveSisterGroup();
      setStatus({ in_group: false, group: null });
      setStockData(null);
      setSuccess("Kardeş eczane grubundan ayrıldınız.");
      if (onGroupChange) onGroupChange({ in_group: false, group: null });
    } catch (err) {
      setError(err.message || "Gruptan ayrılınamadı.");
    }
  };

  const handleCopyInvite = async () => {
    if (!status?.group?.invite_code) return;
    try {
      await navigator.clipboard.writeText(status.group.invite_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const handleSyncFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    setSuccess("");
    setIsSyncing(true);
    try {
      const res = await syncSisterStockExcel(file);
      setSuccess(res.message);
      await loadGroupAndStock(searchQuery);
    } catch (err) {
      setError(err.message || "Stok paylaşılamadı.");
    } finally {
      setIsSyncing(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleClearStock = async () => {
    setError("");
    setSuccess("");
    try {
      const res = await clearSisterSharedStock();
      setSuccess(res.message);
      await loadGroupAndStock(searchQuery);
    } catch (err) {
      setError(err.message || "Paylaşılan stok temizlenemedi.");
    }
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    setError("");
    setIsSearching(true);
    try {
      const st = await searchSisterGroupStock(searchQuery);
      setStockData(st);
    } catch (err) {
      setError(err.message || "Arama yapılamadı.");
    } finally {
      setIsSearching(false);
    }
  };

  const handleExport = async () => {
    if (!stockData?.items?.length) return;
    setError("");
    setIsExporting(true);
    try {
      await downloadSisterStockExcel(stockData.items);
    } catch (err) {
      setError(err.message || "Excel dosyası indirilemedi.");
    } finally {
      setIsExporting(false);
    }
  };

  if (isLoading && !status) {
    return (
      <section className="panel" style={{ textAlign: "center" }}>
        Kardeş eczane bilgileri yükleniyor...
      </section>
    );
  }

  return (
    <div>
      {error && (
        <div className="alert alert-error" role="alert">
          <strong>Hata:</strong> {error}
        </div>
      )}
      {success && (
        <div className="alert alert-success" role="status">
          {success}
        </div>
      )}

      {!status?.in_group ? (
        <section className="summary-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
          <div className="panel" style={{ marginBottom: 0 }}>
            <h2 className="table-title" style={{ marginTop: 0 }}>
              Yeni Kardeş Eczane Grubu Kur
            </h2>
            <p className="card-hint" style={{ marginTop: 0, marginBottom: "14px" }}>
              Birlikte alım yaptığınız eczaneler için kapalı bir grup oluşturun. Sadece sizin verdiğiniz davet kodunu bilenler katılabilir.
            </p>
            <form onSubmit={handleCreateGroup} style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <input
                type="text"
                className="search-input"
                style={{ flex: "1 1 180px" }}
                placeholder="Ör: Kadıköy Ortak Alım"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                required
              />
              <button type="submit" className="btn btn-success">
                Grup Oluştur
              </button>
            </form>
          </div>

          <div className="panel" style={{ marginBottom: 0 }}>
            <h2 className="table-title" style={{ marginTop: 0 }}>
              Davet Kodu ile Gruba Katıl
            </h2>
            <p className="card-hint" style={{ marginTop: 0, marginBottom: "14px" }}>
              Kardeş eczanenizin paylaştığı <strong>KRD-XXXX</strong> şeklindeki davet kodunu girerek mevcut gruba bağlanın.
            </p>
            <form onSubmit={handleJoinGroup} style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <input
                type="text"
                className="search-input mono"
                style={{ flex: "1 1 160px", textTransform: "uppercase" }}
                placeholder="KRD-4821"
                value={inviteCodeInput}
                onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                required
              />
              <button type="submit" className="btn btn-outline">
                Gruba Katıl
              </button>
            </form>
          </div>
        </section>
      ) : (
        <>
          <section className="summary-grid" aria-label="Grup Özeti">
            <div className="summary-card navy">
              <span className="card-label">Grup Adı</span>
              <span className="card-value" style={{ fontSize: "1.35rem" }}>{status.group.name}</span>
              <span className="card-hint">{status.group.members.length} kardeş eczane bağlı</span>
            </div>

            <div className="summary-card green">
              <span className="card-label">Davet Kodu</span>
              <span className="card-value mono" style={{ fontSize: "1.45rem" }}>{status.group.invite_code}</span>
              <button
                type="button"
                className="btn btn-outline"
                style={{ marginTop: "6px", padding: "4px 10px", fontSize: "0.78rem" }}
                onClick={handleCopyInvite}
              >
                {copied ? "Kopyalandı!" : "Kodu Kopyala"}
              </button>
            </div>

            <div className="summary-card navy">
              <span className="card-label">Birleştirilmiş Ürün / Toplam Kutu</span>
              <span className="card-value" style={{ fontSize: "1.35rem" }}>
                {stockData ? `${stockData.total_unique_products} / ${Math.round(stockData.total_group_units)}` : "0 / 0"}
              </span>
              <span className="card-hint">Ortak alım ve grup stoğu</span>
            </div>
          </section>

          <section className="panel" aria-label="Grup Üyeleri ve Stok Paylaşımı">
            <div className="table-header">
              <div>
                <h2 className="table-title">Grup Üyeleri &amp; Stok Paylaşımı</h2>
                <span className="card-hint">
                  Gizlilik: Yalnızca <strong>Barkod, Ürün Adı ve Stok Adedi</strong> paylaşılır. Fiyat, maliyet, ciro veya hasta verisi asla paylaşılmaz.
                </span>
              </div>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleSyncFile}
                  style={{ display: "none" }}
                />
                <button
                  type="button"
                  className="btn btn-success"
                  disabled={isSyncing}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {isSyncing ? "Paylaşılıyor..." : "Stokumu Grupla Paylaş (Excel)"}
                </button>
                <button type="button" className="btn btn-outline" onClick={handleClearStock}>
                  Paylaşımı Sil
                </button>
                <button type="button" className="btn btn-danger" onClick={handleLeaveGroup}>
                  Gruptan Çık
                </button>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Eczane Adı</th>
                    <th style={{ textAlign: "center" }}>Paylaşılan Ürün</th>
                    <th style={{ textAlign: "center" }}>Son Güncelleme</th>
                  </tr>
                </thead>
                <tbody>
                  {status.group.members.map((m) => (
                    <tr key={m.pharmacy_id}>
                      <td style={{ fontWeight: 600 }}>{m.pharmacy_name}</td>
                      <td style={{ textAlign: "center" }}>
                        <span className={`stock-badge ${m.shared_items_count > 0 ? "recommended" : "neutral"}`}>
                          {m.shared_items_count}
                        </span>
                      </td>
                      <td style={{ textAlign: "center" }}>{formatRelativeTime(m.last_synced_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel" aria-label="Ortak Stok Arama ve Birleştirilmiş Grup Stoğu">
            <div className="table-header">
              <div>
                <h2 className="table-title">Ortak Arama &amp; Birleştirilmiş Grup Stoğu</h2>
                <span className="card-hint">
                  İlaç adı veya barkod arayın; gruptaki her eczanenin elindeki adedi ve toplam grup stoğunu tek tabloda görün.
                </span>
              </div>

              <form onSubmit={handleSearch} style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <input
                  type="search"
                  className="search-input"
                  placeholder="Barkod veya ilaç adı ara..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <button type="submit" className="btn btn-outline" disabled={isSearching}>
                  {isSearching ? "Aranıyor..." : "Ara"}
                </button>
                <button
                  type="button"
                  className="btn btn-success"
                  onClick={handleExport}
                  disabled={isExporting || !stockData?.items?.length}
                >
                  {isExporting ? "Hazırlanıyor..." : "Excel İndir"}
                </button>
              </form>
            </div>

            {!stockData || stockData.items.length === 0 ? (
              <div className="alert alert-warning" style={{ marginBottom: 0 }}>
                Henüz paylaşılan stok kaydı bulunmuyor veya aramanızla eşleşen ürün yok. Yukarıdaki{" "}
                <strong>&quot;Stokumu Grupla Paylaş (Excel)&quot;</strong> butonuyla güncel stok dosyanızı yükleyebilirsiniz.
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Barkod</th>
                      <th>Ürün Adı</th>
                      <th style={{ textAlign: "center" }}>Toplam Grup Stoğu</th>
                      <th>Eczane Bazlı Dağılım</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stockData.items.map((item, idx) => (
                      <tr key={`${item.barcode}-${item.product_name}-${idx}`}>
                        <td className="mono">{item.barcode}</td>
                        <td style={{ fontWeight: 500 }}>{item.product_name}</td>
                        <td style={{ textAlign: "center" }}>
                          <span className={`stock-badge ${item.total_stock > 0 ? "recommended" : "zero"}`}>
                            {item.total_stock}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            {item.members.map((m) => (
                              <span
                                key={`${m.pharmacy_id}-${idx}`}
                                className={`stock-badge ${m.stock > 0 ? "neutral" : "zero"}`}
                                title={`Son güncelleme: ${formatRelativeTime(m.updated_at)}`}
                              >
                                {m.is_self ? "Siz" : m.pharmacy_name}: {m.stock} • {formatRelativeTime(m.updated_at)}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
