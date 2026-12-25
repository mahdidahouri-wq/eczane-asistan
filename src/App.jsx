import React, { useEffect, useState } from "react";
import { clearAuthToken, fetchCurrentUser } from "./api/authApi";
import {
  analyzeStockExcel,
  applyThresholdSuggestion,
  getStockMemoryStatus,
  resetStockMemory,
  uploadStockMemory,
  dismissThresholdSuggestion,
  downloadOrderExcel,
  fetchIgnoredProducts,
  fetchThresholdSuggestions,
  addOutOfStockItem,
  fetchOutOfStockList,
  ignoreProduct,
  removeOutOfStockItem,
  unignoreProduct,
} from "./api/stockApi";
import { fetchSisterGroupStatus, fetchUnreadSisterNoteCounts, matchSisterStock, syncSisterStockExcel } from "./api/sisterApi";
import { fetchSalesHistoryStatus } from "./api/historyApi";
import { createPayment, deletePayment, fetchPayments, togglePaymentPaid } from "./api/paymentsApi";
import Header from "./components/Header";
import SidebarNav from "./components/SidebarNav";
import ToastHost from "./components/ToastHost";
import AuthScreen from "./components/AuthScreen";
import LandingPage from "./components/LandingPage";
import SummaryCards from "./components/SummaryCards";
import FileUpload from "./components/FileUpload";
import OrderListModal from "./components/OrderListModal";
import LowStockList from "./components/LowStockList";
import NegativeStockAlert from "./components/NegativeStockAlert";
import SalesAnalysisTab from "./components/SalesAnalysisTab";
import PriceHikeTab from "./components/PriceHikeTab";
import DutyPrepTab from "./components/DutyPrepTab";
import SisterPharmaciesTab from "./components/SisterPharmaciesTab";
import AdminPanelTab from "./components/AdminPanelTab";
import AccountSettingsTab from "./components/AccountSettingsTab";
import DailySmartPanels from "./components/DailySmartPanels";
import DashboardTab from "./components/DashboardTab";
import SalesHistoryOnboarding from "./components/SalesHistoryOnboarding";
import AnnualHistoryTab from "./components/AnnualHistoryTab";
import DeadStockTab from "./components/DeadStockTab";
import CapsuleLoader from "./components/CapsuleLoader";

const TAB_LABELS = {
  dashboard: "Ana Pano",
  daily: "Günlük Sipariş",
  analysis: "Dönem Analizi",
  duty: "Nöbet Hazırlığı",
  hike: "Zam Öncesi Simülatör",
  deadstock: "Hareketsiz Stok",
  sister: "Kardeş Eczaneler",
  history: "Yıllık Satış Hafızası",
  admin: "Yönetici",
  account: "Hesabım",
};

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authView, setAuthView] = useState(null); // null | "login" | "register"
  const [historyStatus, setHistoryStatus] = useState(null);
  const [stockMemoryStatus, setStockMemoryStatus] = useState(null);
  const [historyChecking, setHistoryChecking] = useState(false);
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return localStorage.getItem("eczane_theme") === "dark";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", darkMode ? "dark" : "light");
    try {
      localStorage.setItem("eczane_theme", darkMode ? "dark" : "light");
    } catch {}
  }, [darkMode]);
  const [activeTab, setActiveTab] = useState("dashboard");
  const [tabHistory, setTabHistory] = useState([]);

  const navigateToTab = (nextTab) => {
    setActiveTab((current) => {
      if (current === nextTab) return current;
      setTabHistory((hist) => [...hist.slice(-19), current]);
      return nextTab;
    });
  };

  const handleGoBack = () => {
    setTabHistory((hist) => {
      if (hist.length === 0) return hist;
      const prevTab = hist[hist.length - 1];
      setActiveTab(prevTab);
      return hist.slice(0, -1);
    });
  };

  const previousTab = tabHistory.length > 0 ? tabHistory[tabHistory.length - 1] : null;
  const [minMonthlySales, setMinMonthlySales] = useState(0);
  const [analysis, setAnalysis] = useState(null);
  const [openSection, setOpenSection] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [lowStockThreshold, setLowStockThreshold] = useState(3);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingLow, setIsExportingLow] = useState(false);
  const [lastStockFile, setLastStockFile] = useState(null);
  const [sisterGroupStatus, setSisterGroupStatus] = useState({ in_group: false, group: null });
  const [sisterMatches, setSisterMatches] = useState({});
  const [unreadNotes, setUnreadNotes] = useState({ total_unread: 0, by_group: {} });
  const [isSharingSister, setIsSharingSister] = useState(false);
  const [shareMessage, setShareMessage] = useState("");
  const [toasts, setToasts] = useState([]);
  const dismissToast = (id) => setToasts((prev) => prev.filter((t) => t.id !== id));
  const notify = (message, type = "success") => {
    if (!message) return;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  };
  const [ignoredProducts, setIgnoredProducts] = useState([]);
  const [outOfStockItems, setOutOfStockItems] = useState([]);
  const [payments, setPayments] = useState([]);
  const [thresholdSuggestions, setThresholdSuggestions] = useState([]);
  const [error, setError] = useState("");
  const [installPrompt, setInstallPrompt] = useState(null);

  useEffect(() => {
    fetchCurrentUser()
      .then((u) => {
        setUser(u);
        if (u) {
          fetchSisterGroupStatus().then(setSisterGroupStatus).catch(() => {});
          fetchIgnoredProducts().then((r) => setIgnoredProducts(r.items || [])).catch(() => {});
          fetchOutOfStockList().then((r) => setOutOfStockItems(r.items || [])).catch(() => {});
          fetchPayments().then((r) => setPayments(r.items || [])).catch(() => {});
          fetchThresholdSuggestions(lowStockThreshold).then((r) => setThresholdSuggestions(r.items || [])).catch(() => {});
          setHistoryChecking(true);
          fetchSalesHistoryStatus().then(setHistoryStatus).catch(() => setHistoryStatus({ is_ready: false })).finally(() => setHistoryChecking(false));
          getStockMemoryStatus().then(setStockMemoryStatus).catch(() => setStockMemoryStatus({ is_ready: false }));
        }
      })
      .finally(() => setAuthChecking(false));

    const expiredHandler = () => {
      setUser(null);
      setAnalysis(null);
    };
    window.addEventListener("eczane-auth-expired", expiredHandler);
    return () => window.removeEventListener("eczane-auth-expired", expiredHandler);
  }, []);


  const refreshUnreadNotes = () => {
    fetchUnreadSisterNoteCounts()
      .then((res) => setUnreadNotes({ total_unread: res?.total_unread || 0, by_group: res?.by_group || {} }))
      .catch(() => {});
  };

  useEffect(() => {
    if (!user) {
      setUnreadNotes({ total_unread: 0, by_group: {} });
      document.title = "Eczane Asistan";
      return;
    }
    refreshUnreadNotes();
    const timer = setInterval(refreshUnreadNotes, 30000);
    return () => clearInterval(timer);
  }, [user]);

  useEffect(() => {
    const count = unreadNotes.total_unread || 0;
    document.title = count > 0 ? `(${count}) Eczane Asistan` : "Eczane Asistan";
  }, [unreadNotes.total_unread]);

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const handleLogout = () => {
    clearAuthToken();
    setUser(null);
    setAnalysis(null);
    setOpenSection(null);
    setSisterMatches({});
    setLastStockFile(null);
    setShareMessage("");
    setSisterGroupStatus({ in_group: false, group: null });
    setUnreadNotes({ total_unread: 0, by_group: {} });
    setIgnoredProducts([]);
    setOutOfStockItems([]);
    setPayments([]);
    setThresholdSuggestions([]);
    setHistoryStatus(null);
    setStockMemoryStatus(null);
    setHistoryChecking(false);
    setTabHistory([]);
    setActiveTab("dashboard");
  };

  const handleSelectSection = (sectionKey) => {
    setOpenSection((prev) => {
      const next = prev === sectionKey ? null : sectionKey;
      if (next) {
        const idMap = {
          zero: "section-zero-stock",
          low: "section-low-stock",
          negative: "section-negative-stock",
        };
        setTimeout(() => {
          const el = document.getElementById(idMap[next]);
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 50);
      }
      return next;
    });
  };

  const handleFileSelected = async (file) => {
    setError("");
    setIsLoading(true);
    try {
      const result = await analyzeStockExcel(file, lowStockThreshold, minMonthlySales);
      setAnalysis(result);
      setLastStockFile(file);
      getStockMemoryStatus().then(setStockMemoryStatus).catch(() => {});
      setShareMessage("");
      setOpenSection(null);
      fetchThresholdSuggestions(lowStockThreshold).then((r) => setThresholdSuggestions(r.items || [])).catch(() => {});
      fetchIgnoredProducts().then((r) => setIgnoredProducts(r.items || [])).catch(() => {});
      const checkItems = [...(result.order_list || []), ...(result.low_stock_items || [])];
      if (checkItems.length > 0) {
        matchSisterStock(checkItems)
          .then((res) => {
            if (res?.in_group) setSisterGroupStatus((prev) => ({ ...prev, in_group: true }));
            setSisterMatches(res?.matches || {});
          })
          .catch(() => setSisterMatches({}));
      } else {
        setSisterMatches({});
      }
    } catch (err) {
      setAnalysis(null);
      setOpenSection(null);
      const msg = err.message || "Dosya işlenirken beklenmeyen bir hata oluştu.";
      setError(msg);
      notify(msg, "error");
    } finally {
      setIsLoading(false);
    }
  };

  const handleShareCurrentStock = async () => {
    if (!lastStockFile) return;
    setError("");
    setShareMessage("");
    setIsSharingSister(true);
    try {
      const res = await syncSisterStockExcel(lastStockFile);
      setShareMessage(res.message);
      notify(res.message, "success");
      fetchSisterGroupStatus().then(setSisterGroupStatus).catch(() => {});
    } catch (err) {
      const msg = err.message || "Stok grupla paylaşılamadı.";
      setError(msg);
      notify(msg, "error");
    } finally {
      setIsSharingSister(false);
    }
  };


  const _matchesItem = (a, b) => {
    const ba = (a.barcode || "-").trim().toLowerCase();
    const bb = (b.barcode || "-").trim().toLowerCase();
    if (ba && ba !== "-" && bb && bb !== "-") return ba === bb;
    return (a.product_name || "").trim().toLocaleLowerCase("tr-TR") === (b.product_name || "").trim().toLocaleLowerCase("tr-TR");
  };

  const handleIgnoreProduct = async (item) => {
    setError("");
    setShareMessage("");
    try {
      const res = await ignoreProduct(item.barcode, item.product_name);
      setShareMessage(res.message);
      notify(res.message, "success");
      setAnalysis((prev) => {
        if (!prev) return prev;
        const nextZero = (prev.order_list || []).filter((x) => !_matchesItem(x, item));
        const nextLow = (prev.low_stock_items || []).filter((x) => !_matchesItem(x, item));
        return {
          ...prev,
          order_list: nextZero,
          low_stock_items: nextLow,
          summary: {
            ...prev.summary,
            zero_stock_count: nextZero.length,
            low_stock_count: nextLow.length,
          },
        };
      });
      fetchIgnoredProducts().then((r) => setIgnoredProducts(r.items || [])).catch(() => {});
      fetchThresholdSuggestions(lowStockThreshold).then((r) => setThresholdSuggestions(r.items || [])).catch(() => {});
    } catch (err) {
      setError(err.message || "Ürün gizlenemedi.");
    }
  };


  const outOfStockKeys = React.useMemo(
    () => new Set(outOfStockItems.map((x) => x.item_key)),
    [outOfStockItems]
  );

  const handleAddOutOfStock = async (item) => {
    setError("");
    setShareMessage("");
    try {
      const res = await addOutOfStockItem(item.barcode, item.product_name);
      setShareMessage(res.message);
      notify(res.message, "success");
      fetchOutOfStockList().then((r) => setOutOfStockItems(r.items || [])).catch(() => {});
    } catch (err) {
      const msg = err.message || "Ürün Yok Listesine eklenemedi.";
      setError(msg);
      notify(msg, "error");
    }
  };


  const handleAddPayment = async (payload) => {
    const res = await createPayment(payload);
    if (res?.item) {
      setPayments((prev) =>
        [...prev, res.item].sort((a, b) => a.due_date.localeCompare(b.due_date))
      );
    }
  };

  const handleTogglePaymentPaid = async (paymentId, isPaid) => {
    setError("");
    try {
      const res = await togglePaymentPaid(paymentId, isPaid);
      if (res?.item) {
        setPayments((prev) => prev.map((p) => (p.id === paymentId ? res.item : p)));
      }
    } catch (err) {
      const msg = err.message || "Ödeme durumu güncellenemedi.";
      setError(msg);
      notify(msg, "error");
    }
  };

  const handleDeletePayment = async (paymentId) => {
    setError("");
    try {
      await deletePayment(paymentId);
      setPayments((prev) => prev.filter((p) => p.id !== paymentId));
      notify("Ödeme silindi.", "info");
    } catch (err) {
      const msg = err.message || "Ödeme silinemedi.";
      setError(msg);
      notify(msg, "error");
    }
  };

  const handleRemoveOutOfStock = async (itemKey) => {
    setError("");
    setShareMessage("");
    try {
      const res = await removeOutOfStockItem(itemKey);
      setShareMessage(res.message);
      notify(res.message, "success");
      setOutOfStockItems((prev) => prev.filter((x) => x.item_key !== itemKey));
    } catch (err) {
      const msg = err.message || "Ürün Yok Listesinden çıkarılamadı.";
      setError(msg);
      notify(msg, "error");
    }
  };

  const handleRestoreIgnored = async (itemKey) => {
    setError("");
    setShareMessage("");
    try {
      const res = await unignoreProduct(itemKey);
      setShareMessage(res.message);
      notify(res.message, "success");
      fetchIgnoredProducts().then((r) => setIgnoredProducts(r.items || [])).catch(() => {});
      fetchThresholdSuggestions(lowStockThreshold).then((r) => setThresholdSuggestions(r.items || [])).catch(() => {});
    } catch (err) {
      setError(err.message || "Ürün geri alınamadı.");
    }
  };

  const handleApplyThreshold = async (itemKey, threshold) => {
    setError("");
    setShareMessage("");
    try {
      const res = await applyThresholdSuggestion(itemKey, threshold);
      setShareMessage(res.message);
      notify(res.message, "success");
      fetchThresholdSuggestions(lowStockThreshold).then((r) => setThresholdSuggestions(r.items || [])).catch(() => {});
    } catch (err) {
      setError(err.message || "Eşik kaydedilemedi.");
    }
  };

  const handleDismissSuggestion = async (itemKey) => {
    setError("");
    setShareMessage("");
    try {
      const res = await dismissThresholdSuggestion(itemKey);
      setShareMessage(res.message);
      notify(res.message, "success");
      fetchThresholdSuggestions(lowStockThreshold).then((r) => setThresholdSuggestions(r.items || [])).catch(() => {});
    } catch (err) {
      setError(err.message || "Öneri yoksayılamadı.");
    }
  };

  const handleExport = async () => {
    if (!analysis || analysis.order_list.length === 0) return;
    setError("");
    setIsExporting(true);
    try {
      await downloadOrderExcel(analysis.order_list);
    } catch (err) {
      setError(err.message || "Excel dosyası indirilemedi.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportLowStock = async () => {
    if (!analysis || !analysis.low_stock_items || analysis.low_stock_items.length === 0) return;
    setError("");
    setIsExportingLow(true);
    try {
      await downloadOrderExcel(analysis.low_stock_items);
    } catch (err) {
      setError(err.message || "Excel dosyası indirilemedi.");
    } finally {
      setIsExportingLow(false);
    }
  };

  const canGoBackBrowser = typeof window !== "undefined" && window.history.length > 1;
  const backButtonConfig = (() => {
    if (!user) {
      if (authView) {
        return {
          disabled: false,
          label: "Tanıtım",
          title: "Tanıtım sayfasına dön",
          onClick: () => setAuthView(null),
        };
      }
      return {
        disabled: !canGoBackBrowser,
        label: null,
        title: canGoBackBrowser ? "Önceki sayfaya dön" : "Henüz geri gidilecek sayfa yok",
        onClick: () => {
          if (window.history.length > 1) window.history.back();
        },
      };
    }
    return {
      disabled: !previousTab,
      label: previousTab ? TAB_LABELS[previousTab] || previousTab : null,
      title: previousTab
        ? `Önceki sekmeye dön: ${TAB_LABELS[previousTab] || previousTab}`
        : "Henüz önceki sekme yok",
      onClick: handleGoBack,
    };
  })();

  return (
    <div className="app-shell">
      <CapsuleLoader />
      <Header
        canInstallPwa={Boolean(installPrompt)}
        onInstallPwa={handleInstallPwa}
        user={user}
        onLogout={handleLogout}
        onOpenAccount={() => navigateToTab("account")}
        onOpenAdmin={() => navigateToTab("admin")}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        onOpenAuth={(mode) => { setAuthView(mode); window.scrollTo({ top: 0, behavior: "smooth" }); }}
      />

      <main className="main-content">
        <div className="tab-back-row">
          <button
            type="button"
            className="tab-back-btn"
            disabled={backButtonConfig.disabled}
            onClick={backButtonConfig.onClick}
            title={backButtonConfig.title}
            aria-label={backButtonConfig.title}
          >
            <span aria-hidden="true">←</span> Geri

          </button>
        </div>
        {authChecking ? (
          <div className="panel" style={{ textAlign: "center" }}>
            Oturum kontrol ediliyor...
          </div>
        ) : !user ? (
          authView ? (
            <AuthScreen
              initialMode={authView}
              onBack={null}
              onAuthenticated={(u) => { setAuthView(null); setUser(u); fetchSisterGroupStatus().then(setSisterGroupStatus).catch(() => {}); fetchOutOfStockList().then((r) => setOutOfStockItems(r.items || [])).catch(() => {}); fetchPayments().then((r) => setPayments(r.items || [])).catch(() => {}); setHistoryChecking(true); fetchSalesHistoryStatus().then(setHistoryStatus).catch(() => setHistoryStatus({ is_ready: false })).finally(() => setHistoryChecking(false)); getStockMemoryStatus().then(setStockMemoryStatus).catch(() => setStockMemoryStatus({ is_ready: false })); }}
            />
          ) : (
            <LandingPage onOpenAuth={(mode) => { setAuthView(mode); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
          )
        ) : historyChecking ? (
          <div className="panel" style={{ textAlign: "center" }}>
            Satış hafızası kontrol ediliyor...
          </div>
        ) : user.role !== "admin" && !historyStatus?.is_ready ? (
          <SalesHistoryOnboarding
            user={user}
            onComplete={(meta) => { setHistoryStatus(meta); setActiveTab("history"); }}
            onLogout={handleLogout}
          />
        ) : (
          <div className="workspace-layout">
            <SidebarNav
              activeTab={activeTab}
              onNavigate={navigateToTab}
              unreadTotal={unreadNotes.total_unread || 0}
            />
            <div className="workspace-body">

            {activeTab === "dashboard" && (
              <DashboardTab
                user={user}
                analysis={analysis}
                thresholdSuggestions={thresholdSuggestions}
                ignoredProducts={ignoredProducts}
                sisterGroupStatus={sisterGroupStatus}
                historyStatus={historyStatus}
                stockMemoryStatus={stockMemoryStatus}
                onUploadStockMemory={async (file) => {
                  const res = await uploadStockMemory(file, 30);
                  if (res?.meta) setStockMemoryStatus(res.meta);
                  else getStockMemoryStatus().then(setStockMemoryStatus).catch(() => {});
                  showToast(res?.message || "Stok Hafızası güncellendi.", "success");
                  return res;
                }}
                onResetStockMemory={async () => {
                  await resetStockMemory();
                  setStockMemoryStatus({ is_ready: false, unique_products: 0, total_units: 0 });
                  showToast("Stok Hafızası temizlendi.", "info");
                }}
                outOfStockItems={outOfStockItems}
                onRemoveOutOfStock={handleRemoveOutOfStock}
                payments={payments}
                onAddPayment={handleAddPayment}
                onTogglePaymentPaid={handleTogglePaymentPaid}
                onDeletePayment={handleDeletePayment}
                onNavigateTab={(tab) => {
                  navigateToTab(tab === "runout" ? "daily" : tab);
                }}
              />
            )}

            {activeTab === "daily" && (
              <>
                <SummaryCards summary={analysis?.summary} openSection={openSection} onSelectSection={handleSelectSection} />

                {error && (
                  <div className="alert alert-error" role="alert">
                    <strong>Hata:</strong> {error}
                  </div>
                )}
                {shareMessage && (
                  <div className="alert alert-success" role="status">
                    {shareMessage}
                  </div>
                )}

                <section className="panel" aria-label="Dosya Yükleme ve İşlemler">
                  <div className="sales-controls" style={{ marginBottom: "14px" }}>
                    <div className="control-group">
                      <label htmlFor="low-stock-threshold">Azalan Stok Eşiği (Kutu)</label>
                      <select
                        id="low-stock-threshold"
                        value={lowStockThreshold}
                        onChange={(e) => setLowStockThreshold(Number(e.target.value))}
                        disabled={isLoading}
                      >
                        <option value={2}>1–2 kutu kalanlar</option>
                        <option value={3}>1–3 kutu kalanlar</option>
                        <option value={5}>1–5 kutu kalanlar</option>
                        <option value={10}>1–10 kutu kalanlar</option>
                      </select>
                    </div>
                    <div className="control-group">
                      <label htmlFor="min-monthly-sales-daily">Min. Aylık Satış (Tek Kutu Filtresi)</label>
                      <select
                        id="min-monthly-sales-daily"
                        value={minMonthlySales}
                        onChange={(e) => setMinMonthlySales(Number(e.target.value))}
                        disabled={isLoading}
                      >
                        <option value={0}>Filtre yok (tümü göster)</option>
                        <option value={3}>Ayda ≥ 3 kutu satılanlar</option>
                        <option value={5}>Ayda ≥ 5 kutu satılanlar</option>
                        <option value={10}>Ayda ≥ 10 kutu satılanlar</option>
                      </select>
                    </div>
                  </div>
                  <FileUpload isLoading={isLoading} onFileSelected={handleFileSelected} />

                  {analysis && (
                    <div className="action-bar">
                      <div className="file-meta">
                        Yüklenen dosya: <strong>{analysis.filename}</strong>
                        {analysis.detected_columns && (
                          <span>
                            {" "}
                            (Stok sütunu: <strong>{analysis.detected_columns.stock_column}</strong>)
                          </span>
                        )}
                      </div>

                      <div className="action-buttons">
                        {sisterGroupStatus?.in_group && lastStockFile && (
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={handleShareCurrentStock}
                            disabled={isSharingSister}
                          >
                            {isSharingSister ? "Paylaşılıyor..." : "Stokumu Grupla Paylaş"}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-success"
                          onClick={handleExport}
                          disabled={isExporting || analysis.order_list.length === 0}
                        >
                          {isExporting ? "İndiriliyor..." : "Excel Olarak İndir"}
                        </button>
                      </div>
                    </div>
                  )}
                </section>

                {analysis && (
                  <OrderListModal
                    items={analysis.order_list}
                    isOpen={openSection === "zero"}
                    onToggle={() => handleSelectSection("zero")}
                    onExport={handleExport}
                    isExporting={isExporting}
                    sisterMatches={sisterMatches}
                    onIgnore={handleIgnoreProduct}
                    onAddOutOfStock={handleAddOutOfStock}
                    outOfStockKeys={outOfStockKeys}
                  />
                )}

                {analysis && (
                  <LowStockList
                    items={analysis.low_stock_items}
                    threshold={analysis.summary.low_stock_threshold ?? lowStockThreshold}
                    isOpen={openSection === "low"}
                    onToggle={() => handleSelectSection("low")}
                    onExport={handleExportLowStock}
                    isExporting={isExportingLow}
                    sisterMatches={sisterMatches}
                    onIgnore={handleIgnoreProduct}
                    onAddOutOfStock={handleAddOutOfStock}
                    outOfStockKeys={outOfStockKeys}
                  />
                )}

                {analysis && (
                  <NegativeStockAlert
                    items={analysis.negative_stock_items}
                    isOpen={openSection === "negative"}
                    onToggle={() => handleSelectSection("negative")}
                  />
                )}

                <DailySmartPanels
                  suggestions={thresholdSuggestions}
                  ignoredItems={ignoredProducts}
                  onApplyThreshold={handleApplyThreshold}
                  onDismissSuggestion={handleDismissSuggestion}
                  onRestoreIgnored={handleRestoreIgnored}
                />
              </>
            )}
            {activeTab === "history" && <AnnualHistoryTab onStatusChange={setHistoryStatus} />}
            {activeTab === "analysis" && <SalesAnalysisTab />}
            {activeTab === "hike" && <PriceHikeTab />}
            {activeTab === "duty" && <DutyPrepTab />}
            {activeTab === "deadstock" && <DeadStockTab />}
            {activeTab === "sister" && (
              <SisterPharmaciesTab
                onGroupChange={setSisterGroupStatus}
                unreadByGroup={unreadNotes.by_group || {}}
                onNotesRead={(gid) => {
                  setUnreadNotes((prev) => {
                    const nextBy = { ...(prev.by_group || {}) };
                    delete nextBy[gid];
                    const nextTotal = Object.values(nextBy).reduce((a, b) => a + (b || 0), 0);
                    return { total_unread: nextTotal, by_group: nextBy };
                  });
                }}
              />
            )}
            {activeTab === "admin" && user.role === "admin" && <AdminPanelTab />}
            {activeTab === "account" && <AccountSettingsTab user={user} onUserUpdated={setUser} />}
            </div>
          </div>
        )}
      </main>

      <ToastHost toasts={toasts} onDismiss={dismissToast} />

      <footer className="footer">
        Eczane Asistan • Hasta ve reçete verisi toplanmaz • Dosyalarınız güvenle işlenir
      </footer>
    </div>
  );
}
