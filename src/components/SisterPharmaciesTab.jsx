import React, { useEffect, useMemo, useRef, useState } from "react";
import SisterGroupNotesBubble from "./SisterGroupNotesBubble";
import {
  clearSisterSharedStock,
  createSisterGroup,
  downloadJointOrderExcel,
  downloadSisterStockExcel,
  fetchSisterGroupStatus,
  joinSisterGroup,
  leaveSisterGroup,
  searchSisterGroupStock,
  syncSisterStockExcel,
} from "../api/sisterApi";

const MF_PRESETS = [
  { value: "", label: "MF Yok" },
  { value: "5+1", label: "5+1" },
  { value: "10+1", label: "10+1" },
  { value: "10+2", label: "10+2" },
  { value: "20+5", label: "20+5" },
  { value: "50+10", label: "50+10" },
  { value: "100+20", label: "100+20" },
  { value: "custom", label: "Özel..." },
];

function formatRelativeTime(isoStr) {
  if (!isoStr) return "Henüz paylaşılmadı";
  const normalized = isoStr.endsWith("Z") ? isoStr : `${isoStr}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return "Bilinmiyor";
  const diffMin = Math.floor((Date.now() - date.getTime()) / 60000);
  if (diffMin < 1) return "Az önce";
  if (diffMin < 60) return `${diffMin} dk önce`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} sa. önce`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} gün önce`;
}

function getFreshnessInfo(isoStr) {
  if (!isoStr) {
    return {
      level: "none",
      label: "Paylaşılmadı",
      dotColor: "#94A3B8",
      bg: "var(--navy-soft)",
      color: "var(--text-muted)",
      border: "var(--border)",
      relative: "Henüz dosya yüklenmedi",
    };
  }
  const normalized = isoStr.endsWith("Z") ? isoStr : `${isoStr}Z`;
  const date = new Date(normalized);
  const diffHours = (Date.now() - date.getTime()) / 3600000;
  const relative = formatRelativeTime(isoStr);

  if (Number.isNaN(diffHours)) {
    return {
      level: "none",
      label: "Bilinmiyor",
      dotColor: "#94A3B8",
      bg: "var(--navy-soft)",
      color: "var(--text-muted)",
      border: "var(--border)",
      relative,
    };
  }
  if (diffHours <= 24) {
    return {
      level: "fresh",
      label: "Güncel",
      dotColor: "#16A34A",
      bg: "var(--green-soft)",
      color: "var(--green)",
      border: "var(--green-border)",
      relative,
    };
  }
  if (diffHours <= 72) {
    return {
      level: "aging",
      label: "Orta",
      dotColor: "#D97706",
      bg: "var(--amber-soft)",
      color: "var(--amber)",
      border: "var(--amber-border)",
      relative,
    };
  }
  return {
    level: "stale",
    label: "Eski Veri",
    dotColor: "#DC2626",
    bg: "var(--red-soft)",
    color: "var(--red)",
    border: "var(--red-border)",
    relative,
  };
}

function parseMfRule(ruleObj) {
  if (!ruleObj) return null;
  if (ruleObj.preset === "custom") {
    const buy = Number(ruleObj.buy);
    const free = Number(ruleObj.free);
    if (buy > 0 && free > 0) return { buy: Math.floor(buy), free: Math.floor(free), label: `${Math.floor(buy)}+${Math.floor(free)}` };
    return null;
  }
  if (!ruleObj.preset) return null;
  const parts = ruleObj.preset.split("+");
  if (parts.length !== 2) return null;
  const buy = Number(parts[0]);
  const free = Number(parts[1]);
  if (buy > 0 && free > 0) return { buy, free, label: `${buy}+${free}` };
  return null;
}

function distributeMfShares(memberNeeds, totalMf) {
  const shares = memberNeeds.map(() => 0);
  if (totalMf <= 0) return shares;
  const totalNeed = memberNeeds.reduce((acc, n) => acc + (n > 0 ? n : 0), 0);
  if (totalNeed <= 0) return shares;

  const raw = memberNeeds.map((n, idx) => {
    const exact = n > 0 ? (n / totalNeed) * totalMf : 0;
    const base = Math.floor(exact);
    return { idx, base, rem: exact - base };
  });

  let assigned = 0;
  for (const r of raw) {
    shares[r.idx] = r.base;
    assigned += r.base;
  }

  let leftover = totalMf - assigned;
  raw.sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < raw.length && leftover > 0; i += 1) {
    if (memberNeeds[raw[i].idx] > 0) {
      shares[raw[i].idx] += 1;
      leftover -= 1;
    }
  }
  return shares;
}

export default function SisterPharmaciesTab({ onGroupChange, unreadByGroup = {}, onNotesRead }) {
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
  const [isExportingJoint, setIsExportingJoint] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [copied, setCopied] = useState(false);

  // Alt görünüm: Ortak Arama vs. Ortak Alım & MF
  const [viewMode, setViewMode] = useState("search");
  const [targetDays, setTargetDays] = useState(30);
  const [jointSearch, setJointSearch] = useState("");
  const [expandedRowKey, setExpandedRowKey] = useState(null);
  const [onlyNeeded, setOnlyNeeded] = useState(true);
  const [mfRules, setMfRules] = useState({});

  const groups = status?.groups || (status?.group ? [status.group] : []);
  const activeGroup = groups.find((g) => g.group_id === selectedGroupId) || groups[0] || null;

  const freshnessSummary = useMemo(() => {
    const members = activeGroup?.members || [];
    let fresh = 0;
    let aging = 0;
    let stale = 0;
    let none = 0;
    for (const m of members) {
      const info = getFreshnessInfo(m.last_synced_at);
      if (info.level === "fresh") fresh += 1;
      else if (info.level === "aging") aging += 1;
      else if (info.level === "stale") stale += 1;
      else none += 1;
    }
    return { total: members.length, fresh, aging, stale, none };
  }, [activeGroup]);

  const jointOrderRows = useMemo(() => {
    const items = stockData?.items || [];
    const rows = items.map((item) => {
      const rowKey = `${item.barcode}__${item.product_name}`;
      const memberCalcs = item.members.map((m) => {
        const hasSales = m.monthly_avg_sales !== null && m.monthly_avg_sales !== undefined;
        const rawNeed = hasSales ? (m.monthly_avg_sales * targetDays) / 30 - m.stock : 0;
        const need = hasSales ? Math.max(0, Math.round(rawNeed)) : 0;
        return {
          ...m,
          hasSales,
          need,
          mf_share: 0,
        };
      });

      const hasAnySales = memberCalcs.some((m) => m.hasSales);
      const totalNeed = memberCalcs.reduce((sum, m) => sum + m.need, 0);
      const parsedMf = parseMfRule(mfRules[rowKey]);

      let totalMf = 0;
      let missingForTier = 0;
      if (parsedMf && totalNeed > 0) {
        if (totalNeed >= parsedMf.buy) {
          totalMf = Math.floor(totalNeed / parsedMf.buy) * parsedMf.free;
          const shares = distributeMfShares(
            memberCalcs.map((m) => m.need),
            totalMf
          );
          shares.forEach((sh, idx) => {
            memberCalcs[idx].mf_share = sh;
          });
        } else {
          missingForTier = parsedMf.buy - totalNeed;
        }
      }

      return {
        rowKey,
        barcode: item.barcode,
        product_name: item.product_name,
        total_stock: item.total_stock,
        group_monthly_sales: item.group_monthly_sales,
        hasAnySales,
        totalNeed,
        mfRule: parsedMf,
        totalMf,
        missingForTier,
        members: memberCalcs,
      };
    });

    rows.sort((a, b) => b.totalNeed - a.totalNeed || (b.group_monthly_sales || 0) - (a.group_monthly_sales || 0));
    return rows;
  }, [stockData, targetDays, mfRules]);

  const totalNeededProductCount = useMemo(
    () => jointOrderRows.filter((r) => r.totalNeed > 0).length,
    [jointOrderRows]
  );

  const filteredJointRows = useMemo(() => {
    const q = jointSearch.trim().toLocaleLowerCase("tr-TR");
    return jointOrderRows.filter((row) => {
      if (onlyNeeded && row.totalNeed <= 0) return false;
      if (!q) return true;
      return (
        row.product_name.toLocaleLowerCase("tr-TR").includes(q) ||
        String(row.barcode || "").toLowerCase().includes(q)
      );
    });
  }, [jointOrderRows, jointSearch, onlyNeeded]);

  const jointTotals = useMemo(() => {
    let needBoxes = 0;
    let mfBoxes = 0;
    for (const r of filteredJointRows) {
      needBoxes += r.totalNeed;
      mfBoxes += r.totalMf;
    }
    return { products: filteredJointRows.length, needBoxes, mfBoxes };
  }, [filteredJointRows]);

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

  const handleExportJointOrder = async () => {
    if (!filteredJointRows.length) return;
    setError("");
    setIsExportingJoint(true);
    try {
      const payloadItems = filteredJointRows.map((row) => ({
        barcode: row.barcode,
        product_name: row.product_name,
        total_stock: row.total_stock,
        group_monthly_sales: row.group_monthly_sales ?? null,
        total_need: row.totalNeed,
        mf_rule: row.mfRule ? row.mfRule.label : null,
        total_mf: row.totalMf,
        members: row.members.map((m) => ({
          pharmacy_name: m.pharmacy_name,
          stock: m.stock,
          monthly_avg_sales: m.monthly_avg_sales ?? null,
          need: m.need,
          mf_share: m.mf_share,
          is_self: Boolean(m.is_self),
        })),
      }));
      await downloadJointOrderExcel(targetDays, payloadItems);
    } catch (err) {
      setError(err.message || "Ortak alım Excel dosyası indirilemedi.");
    } finally {
      setIsExportingJoint(false);
    }
  };

  const updateMfPreset = (rowKey, preset) => {
    setMfRules((prev) => {
      if (!preset) {
        const next = { ...prev };
        delete next[rowKey];
        return next;
      }
      const existing = prev[rowKey] || {};
      return {
        ...prev,
        [rowKey]: {
          preset,
          buy: preset === "custom" ? existing.buy || "" : "",
          free: preset === "custom" ? existing.free || "" : "",
        },
      };
    });
  };

  const updateMfCustomField = (rowKey, field, val) => {
    setMfRules((prev) => ({
      ...prev,
      [rowKey]: {
        ...(prev[rowKey] || { preset: "custom" }),
        preset: "custom",
        [field]: val,
      },
    }));
  };

  if (isLoading && !status) {
    return (
      <section className="panel" style={{ textAlign: "center" }}>
        Kardeş eczane bilgileri yükleniyor...
      </section>
    );
  }

  const groupFormCards = (
    <section className="summary-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(280px, 100%), 1fr))", marginBottom: "16px" }}>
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

            <div
              className={`summary-card ${
                freshnessSummary.stale > 0 || freshnessSummary.none === freshnessSummary.total
                  ? "red"
                  : freshnessSummary.aging > 0
                  ? "amber"
                  : "green"
              }`}
            >
              <span className="card-label">Veri Tazeliği &amp; Canlılık</span>
              <span className="card-value" style={{ fontSize: "1.3rem" }}>
                {freshnessSummary.fresh} / {freshnessSummary.total} güncel
              </span>
              <span className="card-hint">
                {freshnessSummary.aging > 0 ? `${freshnessSummary.aging} orta • ` : ""}
                {freshnessSummary.stale > 0 ? `${freshnessSummary.stale} eski • ` : ""}
                {freshnessSummary.none > 0 ? `${freshnessSummary.none} yüklenmedi` : "Son 24 saat aktif"}
              </span>
            </div>

            <div className="summary-card navy">
              <span className="card-label">Grup Stoğu / Aylık Çıkış</span>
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
                  title="Yüklediğiniz Excel / PDF dosyasında Sat.Adet sütunu varsa aylık ortalamaya çevirmek için kullanılır"
                >
                  <option value={7}>7 Günlük Rapor</option>
                  <option value={30}>30 Günlük Rapor</option>
                  <option value={60}>60 Günlük Rapor</option>
                  <option value={90}>90 Günlük Rapor</option>
                </select>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.pdf"
                  onChange={handleSyncFile}
                  style={{ display: "none" }}
                />
                <button
                  type="button"
                  className="btn btn-success"
                  disabled={isSyncing}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {isSyncing ? "Paylaşılıyor..." : "Stok / Satış Paylaş (Excel / PDF)"}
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
                    <th style={{ textAlign: "center" }}>Veri Tazeliği</th>
                    <th style={{ textAlign: "center" }}>Paylaşılan Ürün</th>
                    <th style={{ textAlign: "center" }}>Aylık Çıkışlı</th>
                    <th style={{ textAlign: "center" }}>Son Güncelleme</th>
                  </tr>
                </thead>
                <tbody>
                  {activeGroup.members.map((m) => {
                    const fresh = getFreshnessInfo(m.last_synced_at);
                    return (
                      <tr key={m.pharmacy_id}>
                        <td style={{ fontWeight: 600 }}>{m.pharmacy_name}</td>
                        <td style={{ textAlign: "center" }}>
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "4px 10px",
                              borderRadius: "999px",
                              fontSize: "0.78rem",
                              fontWeight: 600,
                              background: fresh.bg,
                              color: fresh.color,
                              border: `1px solid ${fresh.border}`,
                            }}
                          >
                            <span
                              style={{
                                width: "8px",
                                height: "8px",
                                borderRadius: "50%",
                                background: fresh.dotColor,
                                display: "inline-block",
                              }}
                            />
                            {fresh.label}
                          </span>
                        </td>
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
                        <td style={{ textAlign: "center" }}>{fresh.relative}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel" aria-label="Grup Görünüm Seçici" style={{ padding: "10px 14px", marginBottom: "14px" }}>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className={`tab-btn ${viewMode === "search" ? "active" : ""}`}
                onClick={() => setViewMode("search")}
              >
                Ortak Arama &amp; Stok
              </button>
              <button
                type="button"
                className={`tab-btn ${viewMode === "joint" ? "active" : ""}`}
                onClick={() => setViewMode("joint")}
              >
                Ortak Alım &amp; MF ({totalNeededProductCount} ürün)
              </button>
            </div>
          </section>

          {viewMode === "search" ? (
            <section className="panel" aria-label="Ortak Stok Arama ve Birleştirilmiş Grup Stoğu">
              <div className="table-header">
                <div>
                  <h2 className="table-title">Ortak Arama, Aylık Çıkış &amp; Yeterlilik Süresi</h2>
                  <span className="card-hint">
                    Renkli noktalar eczane verisinin tazeliğini gösterir (yeşil: ≤24 sa, sarı: 1-3 gün, kırmızı: &gt;3 gün).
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
                  <strong>&quot;Stok / Satış Paylaş (Excel / PDF)&quot;</strong> butonuyla güncel dosyanızı yükleyebilirsiniz.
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
                      {stockData.items.map((item, idx) => {
                        const rowKey = `${item.barcode}-${item.product_name}-${idx}`;
                        const isExpanded = expandedRowKey === rowKey;
                        const toggleExpand = () => setExpandedRowKey((prev) => (prev === rowKey ? null : rowKey));
                        return (
                          <React.Fragment key={rowKey}>
                            <tr>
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
                                <div
                                  role="button"
                                  tabIndex={0}
                                  onClick={toggleExpand}
                                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && toggleExpand()}
                                  title="Her eczanenin stok ve ürün hareketini görmek için tıklayın"
                                  style={{
                                    display: "flex",
                                    gap: "6px",
                                    flexWrap: "wrap",
                                    alignItems: "center",
                                    cursor: "pointer",
                                  }}
                                >
                                  {item.members.map((m) => {
                                    const fresh = getFreshnessInfo(m.updated_at);
                                    return (
                                      <span
                                        key={`${m.pharmacy_id}-${idx}`}
                                        className={`stock-badge ${m.stock > 0 ? "neutral" : "zero"}`}
                                        style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}
                                      >
                                        <span
                                          style={{
                                            width: "7px",
                                            height: "7px",
                                            borderRadius: "50%",
                                            background: fresh.dotColor,
                                            display: "inline-block",
                                          }}
                                        />
                                        {m.is_self ? "Siz" : m.pharmacy_name}: {m.stock}
                                        {m.monthly_avg_sales !== null && m.monthly_avg_sales !== undefined
                                          ? ` (${m.monthly_avg_sales}/ay)`
                                          : ""}
                                        {" • "}
                                        {fresh.relative}
                                      </span>
                                    );
                                  })}
                                  <span style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginLeft: "4px" }}>
                                    {isExpanded ? "▲ Gizle" : "▼ Detay"}
                                  </span>
                                </div>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr>
                                <td colSpan={6} style={{ background: "var(--bg)", padding: "12px 16px" }}>
                                  <div style={{ fontWeight: 600, fontSize: "0.86rem", marginBottom: "8px", color: "var(--text)" }}>
                                    {item.product_name} ({item.barcode}) — Eczane Bazlı Stok ve Satış Hareketi
                                  </div>
                                  <div style={{ overflowX: "auto" }}>
                                    <table className="data-table" style={{ fontSize: "0.84rem", margin: 0 }}>
                                      <thead>
                                        <tr>
                                          <th>Eczane</th>
                                          <th style={{ textAlign: "center" }}>Mevcut Stok</th>
                                          <th style={{ textAlign: "center" }}>Günlük Rapordan Hız</th>
                                          <th style={{ textAlign: "center" }}>1 Yıllık Hafıza Hızı</th>
                                          <th style={{ textAlign: "center" }}>Yıllık Toplam Satış</th>
                                          <th style={{ textAlign: "center" }}>Yeterlilik</th>
                                          <th style={{ textAlign: "center" }}>Son Güncelleme</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {item.members.map((m) => {
                                          const fresh = getFreshnessInfo(m.updated_at);
                                          return (
                                            <tr key={`detail-${rowKey}-${m.pharmacy_id}`}>
                                              <td style={{ fontWeight: m.is_self ? 700 : 500 }}>
                                                <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                                                  <span
                                                    style={{
                                                      width: "7px",
                                                      height: "7px",
                                                      borderRadius: "50%",
                                                      background: fresh.dotColor,
                                                      display: "inline-block",
                                                    }}
                                                  />
                                                  {m.is_self ? `${m.pharmacy_name} (Siz)` : m.pharmacy_name}
                                                </span>
                                              </td>
                                              <td style={{ textAlign: "center" }}>
                                                <span className={`stock-badge ${m.stock > 0 ? "recommended" : "zero"}`}>
                                                  {m.stock} kutu
                                                </span>
                                              </td>
                                              <td style={{ textAlign: "center" }}>
                                                {m.daily_monthly_avg !== null && m.daily_monthly_avg !== undefined
                                                  ? `${m.daily_monthly_avg}/ay`
                                                  : "—"}
                                              </td>
                                              <td style={{ textAlign: "center" }}>
                                                {m.annual_monthly_avg !== null && m.annual_monthly_avg !== undefined
                                                  ? `${m.annual_monthly_avg}/ay`
                                                  : "—"}
                                              </td>
                                              <td style={{ textAlign: "center" }}>
                                                {m.annual_total_sold !== null && m.annual_total_sold !== undefined
                                                  ? `${m.annual_total_sold} kutu (${m.annual_months_count || 12} ay)`
                                                  : "—"}
                                              </td>
                                              <td style={{ textAlign: "center" }}>
                                                {m.days_of_cover !== null && m.days_of_cover !== undefined ? (
                                                  <span
                                                    className={`stock-badge ${
                                                      m.days_of_cover <= 15
                                                        ? "zero"
                                                        : m.days_of_cover <= 45
                                                        ? "neutral"
                                                        : "recommended"
                                                    }`}
                                                  >
                                                    {m.days_of_cover} gün
                                                  </span>
                                                ) : (
                                                  "—"
                                                )}
                                              </td>
                                              <td style={{ textAlign: "center", color: "var(--text-muted)" }}>
                                                {fresh.relative}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : (
            <section className="panel" aria-label="Ortak Alım ve Mal Fazlası Birleştirici">
              <div className="table-header">
                <div>
                  <h2 className="table-title">Ortak Alım &amp; MF (Mal Fazlası) Birleştirici</h2>
                  <span className="card-hint">
                    Her eczanenin <strong>{targetDays} günlük hedef stok</strong> ihtiyacı otomatik çıkarılır. MF baremi seçtiğinizde bedava kutular pay oranına göre dağıtılır.
                  </span>
                </div>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                  <div style={{ display: "inline-flex", gap: "4px", background: "var(--navy-soft)", padding: "4px", borderRadius: "8px" }}>
                    {[30, 60, 90].map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={`tab-btn ${targetDays === d ? "active" : ""}`}
                        style={{ padding: "5px 10px", fontSize: "0.82rem" }}
                        onClick={() => setTargetDays(d)}
                      >
                        {d} Gün
                      </button>
                    ))}
                  </div>
                  <input
                    type="search"
                    className="search-input"
                    style={{ maxWidth: "200px" }}
                    placeholder="Ürün veya barkod filtrele..."
                    value={jointSearch}
                    onChange={(e) => setJointSearch(e.target.value)}
                  />
                  <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.85rem", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={onlyNeeded}
                      onChange={(e) => setOnlyNeeded(e.target.checked)}
                    />
                    Sadece ihtiyacı olanlar
                  </label>
                  <button
                    type="button"
                    className="btn btn-success"
                    onClick={handleExportJointOrder}
                    disabled={isExportingJoint || !filteredJointRows.length}
                  >
                    {isExportingJoint ? "Hazırlanıyor..." : "Ortak Alım Excel İndir"}
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  gap: "12px",
                  flexWrap: "wrap",
                  marginBottom: "14px",
                  fontSize: "0.88rem",
                }}
              >
                <span className="stock-badge neutral">
                  Listelenen: <strong>{jointTotals.products} ürün</strong>
                </span>
                <span className="stock-badge recommended">
                  Toplam İhtiyaç: <strong>{jointTotals.needBoxes} kutu</strong>
                </span>
                <span className="stock-badge recommended">
                  Kazanılan MF: <strong>{jointTotals.mfBoxes} bedava kutu</strong>
                </span>
              </div>

              {filteredJointRows.length === 0 ? (
                <div className="alert alert-warning" style={{ marginBottom: 0 }}>
                  <strong>{targetDays} günlük hedefe göre</strong> sipariş ihtiyacı çıkan ürün bulunamadı. Eczanelerin{" "}
                  <strong>SATIŞ.xls</strong> (satış adedi içeren) dosyalarını paylaştığından emin olun veya{" "}
                  <em>&quot;Sadece ihtiyacı olanlar&quot;</em> filtresini kaldırın.
                </div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Barkod</th>
                        <th>Ürün Adı</th>
                        <th style={{ textAlign: "center" }}>Mevcut / Aylık</th>
                        <th style={{ textAlign: "center" }}>Grup İhtiyaç ({targetDays}G)</th>
                        <th style={{ textAlign: "center" }}>MF Baremi</th>
                        <th>Eczane Bazlı Dağılım (Alım + MF)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredJointRows.map((row) => {
                        const ruleState = mfRules[row.rowKey] || { preset: "", buy: "", free: "" };
                        return (
                          <tr key={row.rowKey}>
                            <td className="mono">{row.barcode}</td>
                            <td style={{ fontWeight: 500 }}>{row.product_name}</td>
                            <td style={{ textAlign: "center" }}>
                              <span>{row.total_stock}</span>
                              {" / "}
                              <span className="card-hint">
                                {row.group_monthly_sales !== null && row.group_monthly_sales !== undefined
                                  ? `${row.group_monthly_sales}`
                                  : "-"}
                              </span>
                            </td>
                            <td style={{ textAlign: "center" }}>
                              <span className={`stock-badge ${row.totalNeed > 0 ? "zero" : "neutral"}`}>
                                {row.totalNeed} kutu
                              </span>
                            </td>
                            <td style={{ textAlign: "center" }}>
                              <div style={{ display: "inline-flex", flexDirection: "column", gap: "4px", alignItems: "center" }}>
                                <select
                                  value={ruleState.preset || ""}
                                  onChange={(e) => updateMfPreset(row.rowKey, e.target.value)}
                                  aria-label={`${row.product_name} MF baremi`}
                                  style={{ padding: "4px 6px", borderRadius: "6px", border: "1px solid var(--border)", fontSize: "0.8rem" }}
                                >
                                  {MF_PRESETS.map((p) => (
                                    <option key={p.value || "none"} value={p.value}>
                                      {p.label}
                                    </option>
                                  ))}
                                </select>
                                {ruleState.preset === "custom" && (
                                  <div style={{ display: "inline-flex", gap: "4px", alignItems: "center" }}>
                                    <input
                                      type="number"
                                      min="1"
                                      placeholder="Alım"
                                      value={ruleState.buy || ""}
                                      onChange={(e) => updateMfCustomField(row.rowKey, "buy", e.target.value)}
                                      style={{ width: "48px", padding: "3px 4px", fontSize: "0.78rem", borderRadius: "4px", border: "1px solid var(--border)" }}
                                    />
                                    <span>+</span>
                                    <input
                                      type="number"
                                      min="1"
                                      placeholder="MF"
                                      value={ruleState.free || ""}
                                      onChange={(e) => updateMfCustomField(row.rowKey, "free", e.target.value)}
                                      style={{ width: "44px", padding: "3px 4px", fontSize: "0.78rem", borderRadius: "4px", border: "1px solid var(--border)" }}
                                    />
                                  </div>
                                )}
                                {row.totalMf > 0 && (
                                  <span className="stock-badge recommended" style={{ fontSize: "0.74rem" }}>
                                    +{row.totalMf} MF
                                  </span>
                                )}
                                {row.missingForTier > 0 && (
                                  <span className="stock-badge neutral" style={{ fontSize: "0.72rem", color: "var(--amber)", background: "var(--amber-soft)" }}>
                                    Bareme {row.missingForTier} kutu
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                                {row.members.map((m) => {
                                  if (!m.hasSales) {
                                    return (
                                      <span key={m.pharmacy_id} className="stock-badge neutral" style={{ fontSize: "0.76rem" }}>
                                        {m.is_self ? "Siz" : m.pharmacy_name}: satış verisi yok
                                      </span>
                                    );
                                  }
                                  return (
                                    <span
                                      key={m.pharmacy_id}
                                      className={`stock-badge ${m.need > 0 ? "recommended" : "neutral"}`}
                                      style={{ fontSize: "0.78rem" }}
                                    >
                                      {m.is_self ? "Siz" : m.pharmacy_name}:{" "}
                                      <strong>{m.need} al</strong>
                                      {m.mf_share > 0 ? ` + ${m.mf_share} MF` : ""}
                                    </span>
                                  );
                                })}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}
      {activeGroup && (
        <SisterGroupNotesBubble
          groupId={activeGroup.group_id}
          groupName={activeGroup.name}
          unreadCount={unreadByGroup[activeGroup.group_id] || 0}
          onNotesRead={onNotesRead}
        />
      )}
    </div>
  );
}
