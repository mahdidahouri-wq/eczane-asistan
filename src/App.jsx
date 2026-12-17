import React, { useEffect, useState } from "react";
import { clearAuthToken, fetchCurrentUser } from "./api/authApi";
import { analyzeStockExcel, downloadOrderExcel } from "./api/stockApi";
import { fetchSisterGroupStatus, matchSisterStock, syncSisterStockExcel } from "./api/sisterApi";
import Header from "./components/Header";
import AuthScreen from "./components/AuthScreen";
import SummaryCards from "./components/SummaryCards";
import FileUpload from "./components/FileUpload";
import OrderListModal from "./components/OrderListModal";
import LowStockList from "./components/LowStockList";
import NegativeStockAlert from "./components/NegativeStockAlert";
import SalesAnalysisTab from "./components/SalesAnalysisTab";
import PriceHikeTab from "./components/PriceHikeTab";
import DutyPrepTab from "./components/DutyPrepTab";
import RunoutTab from "./components/RunoutTab";
import SisterPharmaciesTab from "./components/SisterPharmaciesTab";
import AdminPanelTab from "./components/AdminPanelTab";

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [activeTab, setActiveTab] = useState("daily");
  const [analysis, setAnalysis] = useState(null);
  const [openSection, setOpenSection] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [lowStockThreshold, setLowStockThreshold] = useState(3);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingLow, setIsExportingLow] = useState(false);
  const [lastStockFile, setLastStockFile] = useState(null);
  const [sisterGroupStatus, setSisterGroupStatus] = useState({ in_group: false, group: null });
  const [sisterMatches, setSisterMatches] = useState({});
  const [isSharingSister, setIsSharingSister] = useState(false);
  const [shareMessage, setShareMessage] = useState("");
  const [error, setError] = useState("");
  const [installPrompt, setInstallPrompt] = useState(null);

  useEffect(() => {
    fetchCurrentUser()
      .then((u) => {
        setUser(u);
        if (u) fetchSisterGroupStatus().then(setSisterGroupStatus).catch(() => {});
      })
      .finally(() => setAuthChecking(false));

    const expiredHandler = () => {
      setUser(null);
      setAnalysis(null);
    };
    window.addEventListener("eczane-auth-expired", expiredHandler);
    return () => window.removeEventListener("eczane-auth-expired", expiredHandler);
  }, []);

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
      const result = await analyzeStockExcel(file, lowStockThreshold);
      setAnalysis(result);
      setLastStockFile(file);
      setShareMessage("");
      setOpenSection(null);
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
      setError(err.message || "Dosya işlenirken beklenmeyen bir hata oluştu.");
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
      fetchSisterGroupStatus().then(setSisterGroupStatus).catch(() => {});
    } catch (err) {
      setError(err.message || "Stok grupla paylaşılamadı.");
    } finally {
      setIsSharingSister(false);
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

  return (
    <div className="app-shell">
      <Header
        canInstallPwa={Boolean(installPrompt)}
        onInstallPwa={handleInstallPwa}
        user={user}
        onLogout={handleLogout}
      />

      <main className="main-content">
        {authChecking ? (
          <div className="panel" style={{ textAlign: "center" }}>
            Oturum kontrol ediliyor...
          </div>
        ) : !user ? (
          <AuthScreen onAuthenticated={(u) => { setUser(u); fetchSisterGroupStatus().then(setSisterGroupStatus).catch(() => {}); }} />
        ) : (
          <>
            <nav className="tab-bar" aria-label="Bölümler">
              <button
                type="button"
                className={`tab-btn ${activeTab === "daily" ? "active" : ""}`}
                onClick={() => setActiveTab("daily")}
              >
                Günlük Sipariş
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === "runout" ? "active" : ""}`}
                onClick={() => setActiveTab("runout")}
              >
                Bitmeden Yakala
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === "analysis" ? "active" : ""}`}
                onClick={() => setActiveTab("analysis")}
              >
                Haftalık &amp; Aylık Analiz
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === "hike" ? "active" : ""}`}
                onClick={() => setActiveTab("hike")}
              >
                Zam Öncesi Simülatör
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === "duty" ? "active" : ""}`}
                onClick={() => setActiveTab("duty")}
              >
                Nöbet Hazırlığı
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === "sister" ? "active" : ""}`}
                onClick={() => setActiveTab("sister")}
              >
                Kardeş Eczaneler
              </button>
              {user.role === "admin" && (
                <button
                  type="button"
                  className={`tab-btn ${activeTab === "admin" ? "active" : ""}`}
                  onClick={() => setActiveTab("admin")}
                >
                  Yönetici Paneli
                </button>
              )}
            </nav>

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
                    <div className="control-group" style={{ maxWidth: "240px" }}>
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
                  />
                )}

                {analysis && (
                  <NegativeStockAlert
                    items={analysis.negative_stock_items}
                    isOpen={openSection === "negative"}
                    onToggle={() => handleSelectSection("negative")}
                  />
                )}
              </>
            )}

            {activeTab === "runout" && <RunoutTab />}
            {activeTab === "analysis" && <SalesAnalysisTab />}
            {activeTab === "hike" && <PriceHikeTab />}
            {activeTab === "duty" && <DutyPrepTab />}
            {activeTab === "sister" && <SisterPharmaciesTab onGroupChange={setSisterGroupStatus} />}
            {activeTab === "admin" && user.role === "admin" && <AdminPanelTab />}
          </>
        )}
      </main>

      <footer className="footer">
        Eczane Asistan • Hasta ve reçete verisi toplanmaz • Dosyalarınız güvenle işlenir
      </footer>
    </div>
  );
}
