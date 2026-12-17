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
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [showAddGroup, setShowAddGroup] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [newGroupName, setNewGroupName] = useState("");
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [periodDays, setPeriodDays] = useState(30);
  const [searchQuery, setSearchQuery] = useState("");
  const [stockData, setStockData] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [copied, setCopied] = useState(false);

  const groups = status?.groups || (status?.group ? [status.group] : []);
  const activeGroup = groups.find((g) => g.group_id === selectedGroupId) || groups[0] || null;

  const loadGroupAndStock = async (query = searchQuery, preferredGroupId = selectedGroupId) => {
    setIsLoading(true);
    setError("");
    try {
      const grp = await fetchSisterGroupStatus();
      setStatus(grp);
      if (onGroupChange) onGroupChange(grp);
      const list = grp.groups || (grp.group ? [grp.group] : []);
      if (list.length > 0) {
        const chosenId =
          preferredGroupId && list.some((g) => g.group_id === preferredGroupId)
            ? preferredGroupId
            : list[0].group_id;
        setSelectedGroupId(chosenId);
        const st = await searchSisterGroupStock(query, chosenId);
        setStockData(st);
      } else {
        setSelectedGroupId("");
        setStockData(null);
      }
    } catch (err) {
      setError(err.message || "Kardeş eczane bilgileri yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadGroupAndStock("", "");
  }, []);

  const handleSelectGroup = async (groupId) => {
    setSelectedGroupId(groupId);
    setError("");
    setIsSearching(true);
    try {
      const st = await searchSisterGroupStock(searchQuery, groupId);
      setStockData(st);
    } catch (err) {
      setError(err.message || "Grup stoğu yüklenemedi.");
    } finally {
      setIsSearching(false);
    }
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    setError("");
    setSuccess("");
    try {
      const res = await createSisterGroup(newGroupName.trim());
      setNewGroupName("");
      setShowAddGroup(false);
      setSuccess(`"${res.group.name}" grubu kuruldu. Davet kodunuz: ${res.group.invite_code}`);
      await loadGroupAndStock(searchQuery, res.group.group_id);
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
      setInviteCodeInput("");
      setShowAddGroup(false);
      setSuccess(`"${res.group.name}" grubuna katıldınız.`);
      await loadGroupAndStock(searchQuery, res.group.group_id);
    } catch (err) {
      setError(err.message || "Gruba katılınamadı.");
    }
  };

  const handleLeaveGroup = async () => {
    if (!activeGroup) return;
    setError("");
    setSuccess("");
    try {
      await leaveSisterGroup(activeGroup.group_id);
      setSuccess(`"${activeGroup.name}" grubundan ayrıldınız.`);
      await loadGroupAndStock("", "");
    } catch (err) {
      setError(err.message || "Gruptan ayrılınamadı.");
    }
  };

  const handleCopyInvite = async () => {
    if (!activeGroup?.invite_code) return;
    try {
      await navigator.clipboard.writeText(activeGroup.invite_code);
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
      const res = await syncSisterStockExcel(file, periodDays);
      setSuccess(res.message);
      await loadGroupAndStock(searchQuery, activeGroup?.group_id || "");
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
      await loadGroupAndStock(searchQuery, activeGroup?.group_id || "");
    } catch (err) {
      setError(err.message || "Paylaşılan stok temizlenemedi.");
    }
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    setError("");
    setIsSearching(true);
    try {
      const st = await searchSisterGroupStock(searchQuery, activeGroup?.group_id || "");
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

  const groupFormCards = (
    <section className="summary-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", marginBottom: "16px" }}>
      <div className="panel" style={{ marginBottom: 0 }}>
        <h2 className="table-title" style={{ marginTop: 0 }}>
          Yeni Kardeş Eczane Grubu Kur
        </h2>
        <p className="card-hint" style={{ marginTop: 0, marginBottom: "14px" }}>
          Birlikte alım yaptığınız eczaneler için kapalı bir grup oluşturun. Sadece davet kodunu bilenler katılabilir.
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
          Kardeş eczanenizin paylaştığı <strong>KRD-XXXX</strong> kodunu girerek aynı anda birden fazla gruba katılabilirsiniz.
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
  );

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

      {!activeGroup ? (
        groupFormCards
      ) : (
        <>
          <section className="panel" aria-label="Grup Seçici" style={{ padding: "12px 16px", marginBottom: "14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <span className="card-hint" style={{ marginRight: "4px", fontWeight: 600 }}>Gruplarınız:</span>
                {groups.map((g) => (
                  <button
                    key={g.group_id}
                    type="button"
                    className={`tab-btn ${activeGroup.group_id === g.group_id ? "active" : ""}`}
                    onClick={() => handleSelectGroup(g.group_id)}
                  >
                    {g.name} ({g.members.length})
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: "6px 12px", fontSize: "0.85rem" }}
                onClick={() => setShowAddGroup((prev) => !prev)}
              >
                {showAddGroup ? "Kapat" : "+ Grup Kur / Katıl"}
              </button>
            </div>
          </section>

          {showAddGroup && groupFormCards}

          <section className="summary-grid" aria-label="Grup Özeti">
            <div className="summary-card navy">
              <span className="card-label">Seçili Grup</span>
              <span className="card-value" style={{ fontSize: "1.3rem" }}>{activeGroup.name}</span>
              <span className="card-hint">{activeGroup.members.length} kardeş eczane bağlı</span>
            </div>

            <div className="summary-card green">
              <span className="card-label">Davet Kodu</span>
              <span className="card-value mono" style={{ fontSize: "1.4rem" }}>{activeGroup.invite_code}</span>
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
              <span className="card-label">Toplam Grup Stoğu / Aylık Çıkış</span>
              <span className="card-value" style={{ fontSize: "1.3rem" }}>
                {stockData
                  ? `${Math.round(stockData.total_group_units)} / ${Math.round(stockData.total_group_monthly_sales || 0)}`
                  : "0 / 0"}
              </span>
              <span className="card-hint">{stockData ? `${stockData.total_unique_products} farklı ürün` : "Ortak alım özeti"}</span>
            </div>
          </section>

          <section className="panel" aria-label="Grup Üyeleri ve Stok Paylaşımı">
            <div className="table-header">
              <div>
                <h2 className="table-title">Grup Üyeleri &amp; Stok / Hareket Paylaşımı</h2>
                <span className="card-hint">
                  Gizlilik: Yalnızca <strong>Barkod, Ürün Adı, Stok Adedi ve varsa Aylık Ort. Çıkış</strong> paylaşılır. Fiyat, kâr veya hasta verisi asla paylaşılmaz.
                </span>
              </div>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <select
                  value={periodDays}
                  onChange={(e) => setPeriodDays(Number(e.target.value))}
                  aria-label="Satış raporu dönemi"
                  style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--border)" }}
                  title="Yüklediğiniz Excel'de Sat.Adet sütunu varsa aylık ortalamaya çevirmek için kullanılır"
                >
                  <option value={7}>7 Günlük Rapor</option>
                  <option value={30}>30 Günlük Rapor</option>
                  <option value={60}>60 Günlük Rapor</option>
                  <option value={90}>90 Günlük Rapor</option>
                </select>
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
                  {isSyncing ? "Paylaşılıyor..." : "Stok / Satış Paylaş (Excel)"}
                </button>
                <button type="button" className="btn btn-outline" onClick={handleClearStock}>
                  Paylaşımı Sil
                </button>
                <button type="button" className="btn btn-danger" onClick={handleLeaveGroup}>
                  Bu Gruptan Çık
                </button>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Eczane Adı</th>
                    <th style={{ textAlign: "center" }}>Paylaşılan Ürün</th>
                    <th style={{ textAlign: "center" }}>Aylık Çıkışlı</th>
                    <th style={{ textAlign: "center" }}>Son Güncelleme</th>
                  </tr>
                </thead>
                <tbody>
                  {activeGroup.members.map((m) => (
                    <tr key={m.pharmacy_id}>
                      <td style={{ fontWeight: 600 }}>{m.pharmacy_name}</td>
                      <td style={{ textAlign: "center" }}>
                        <span className={`stock-badge ${m.shared_items_count > 0 ? "recommended" : "neutral"}`}>
                          {m.shared_items_count}
                        </span>
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <span className={`stock-badge ${(m.sales_items_count || 0) > 0 ? "recommended" : "neutral"}`}>
                          {m.sales_items_count || 0}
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
                <h2 className="table-title">Ortak Arama, Aylık Çıkış &amp; Yeterlilik Süresi</h2>
                <span className="card-hint">
                  Stokla birlikte <strong>SATIŞ.xls</strong> yüklerseniz grubun aylık ortalama çıkışı ve stoğun kaç gün yeteceği otomatik hesaplanır.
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
                <strong>&quot;Stok / Satış Paylaş (Excel)&quot;</strong> butonuyla güncel dosyanızı yükleyebilirsiniz.
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Barkod</th>
                      <th>Ürün Adı</th>
                      <th style={{ textAlign: "center" }}>Grup Stoğu</th>
                      <th style={{ textAlign: "center" }}>Grup Aylık Çıkışı</th>
                      <th style={{ textAlign: "center" }}>Yeterlilik (Gün)</th>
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
                        <td style={{ textAlign: "center" }}>
                          {item.group_monthly_sales !== null && item.group_monthly_sales !== undefined ? (
                            <strong>{item.group_monthly_sales}/ay</strong>
                          ) : (
                            <span className="card-hint">-</span>
                          )}
                        </td>
                        <td style={{ textAlign: "center" }}>
                          {item.group_days_of_cover !== null && item.group_days_of_cover !== undefined ? (
                            <span
                              className={`stock-badge ${
                                item.group_days_of_cover <= 15
                                  ? "zero"
                                  : item.group_days_of_cover <= 45
                                  ? "neutral"
                                  : "recommended"
                              }`}
                            >
                              {item.group_days_of_cover} gün
                            </span>
                          ) : (
                            <span className="card-hint">-</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            {item.members.map((m) => (
                              <span
                                key={`${m.pharmacy_id}-${idx}`}
                                className={`stock-badge ${m.stock > 0 ? "neutral" : "zero"}`}
                                title={`Son güncelleme: ${formatRelativeTime(m.updated_at)}`}
                              >
                                {m.is_self ? "Siz" : m.pharmacy_name}: {m.stock}
                                {m.monthly_avg_sales !== null && m.monthly_avg_sales !== undefined
                                  ? ` (${m.monthly_avg_sales}/ay)`
                                  : ""}
                                {" • "}
                                {formatRelativeTime(m.updated_at)}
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
