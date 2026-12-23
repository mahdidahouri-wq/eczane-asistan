import React, { useState } from "react";
import { uploadSalesHistoryFiles } from "../api/historyApi";

export default function SalesHistoryOnboarding({ user, onComplete, onLogout }) {
  const [year1File, setYear1File] = useState(null);
  const [year2File, setYear2File] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState([]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!year1File) {
      setError("Devam etmek için en az 1 yıllık tarihli ürün hareketi (satış) Excel / PDF dosyası seçmelisiniz.");
      return;
    }
    setError("");
    setWarnings([]);
    setIsUploading(true);
    try {
      const res = await uploadSalesHistoryFiles(year1File, year2File, {
        replace: true,
        requireOneYear: true,
      });
      if (res?.warnings?.length) setWarnings(res.warnings);
      onComplete(res.meta);
    } catch (err) {
      const msg = err?.message || "";
      if (/failed to fetch/i.test(msg)) {
        setError(
          "Sunucuya ulaşılamadı (bağlantı, CORS veya zaman aşımı). Dosya çok büyükse (.pdf) Excel (.xlsx) olarak dışa aktarıp ya da iki parçaya bölerek yüklemeyi deneyin."
        );
      } else {
        setError(msg || "Dosya işlenirken bir hata oluştu.");
      }
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div style={{ maxWidth: "760px", margin: "28px auto", padding: "0 16px" }}>
      <section className="panel" aria-label="İlk Kurulum: Yıllık Satış Hafızası">
        <div className="panel-header" style={{ flexDirection: "column", alignItems: "flex-start", gap: "6px" }}>
          <h2 className="table-title" style={{ fontSize: "1.35rem" }}>
            İlk Kurulum: Satış Hafızası
          </h2>
          <p className="upload-hint" style={{ margin: 0 }}>
            Merhaba <strong>{user?.pharmacy_name || "Eczane"}</strong>! Günlük analiz, mevsimsel analiz ve zam
            simülatörünün size özel çalışması için sisteme girmeden önce <strong>en az 1 yıllık tarihli ürün hareketi
            (satış)</strong> Excel / PDF dosyanızı bir kez yüklemeniz gerekiyor. Sistem bu veriyi kalıcı olarak saklar ve
            bir daha sormaz.
          </p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: "16px", marginTop: "12px" }}>
          <div
            style={{
              border: "1px solid #cbd5e1",
              borderRadius: "12px",
              padding: "16px",
              background: "var(--bg)",
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: "4px", color: "#0f172a" }}>
              1. Yıl Ürün Hareketi Raporu (Excel / PDF) <span style={{ color: "#b91c1c" }}>(Zorunlu)</span>
            </div>
            <p className="upload-hint" style={{ margin: "0 0 10px 0" }}>
              Dosyada <strong>Tarih</strong>, <strong>Ürün Adı / Barkod</strong> ve <strong>Satış Miktarı (Adet / Mik.)</strong> sütunları
              bulunmalı; en az 12 ay / 330 gün kapsamalıdır. Bilge Eczanem <em>SATIŞLARA AİT ÜRÜNLER RAPORU</em> desteklenir.
            </p>
            <input
              type="file"
              accept=".xlsx,.xls,.pdf"
              onChange={(e) => setYear1File(e.target.files?.[0] || null)}
            />
            {year1File && (
              <div style={{ marginTop: "6px", fontSize: "0.85rem", color: "#15803d" }}>
                Seçilen: <strong>{year1File.name}</strong> ({(year1File.size / (1024 * 1024)).toFixed(1)} MB)
              </div>
            )}
          </div>

          <div
            style={{
              border: "1px dashed #94a3b8",
              borderRadius: "12px",
              padding: "16px",
              background: "var(--white)",
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: "4px", color: "#0f172a" }}>
              2. Yıl / Devam Raporu (Excel / PDF) <span style={{ color: "#64748b", fontWeight: 500 }}>(Opsiyonel)</span>
            </div>
            <p className="upload-hint" style={{ margin: "0 0 10px 0" }}>
              Eski <code>.xls</code> dosyası 65.536 satırda kesildiyse yılın devam dosyasını veya daha isabetli
              mevsimsellik için 2. yıl raporunuzu buraya ekleyebilirsiniz.
            </p>
            <input
              type="file"
              accept=".xlsx,.xls,.pdf"
              onChange={(e) => setYear2File(e.target.files?.[0] || null)}
            />
            {year2File && (
              <div style={{ marginTop: "6px", fontSize: "0.85rem", color: "#15803d" }}>
                Seçilen: <strong>{year2File.name}</strong> ({(year2File.size / (1024 * 1024)).toFixed(1)} MB)
              </div>
            )}
          </div>

          {error && (
            <div className="alert-error" role="alert">
              <div className="alert-error-text">{error}</div>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="alert-warning" role="status">
              <ul className="warnings-list">
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div style={{ display: "flex", gap: "10px", justifyContent: "space-between", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-outline" onClick={onLogout} disabled={isUploading}>
              Çıkış Yap
            </button>
            <button type="submit" className="btn btn-primary" disabled={isUploading || !year1File}>
              {isUploading ? "İşleniyor ve Kaydediliyor..." : "Satış Hafızasını Kaydet ve Başla"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
