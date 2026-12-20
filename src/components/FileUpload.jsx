import React, { useRef, useState } from "react";

export default function FileUpload({ isLoading, onFileSelected }) {
  const inputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);

  const handleFiles = (files) => {
    if (!files || files.length === 0 || isLoading) return;
    onFileSelected(files[0]);
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      className={`upload-zone ${dragActive ? "drag-active" : ""} ${isLoading ? "disabled" : ""}`}
      onDragEnter={handleDrag}
      onDragLeave={handleDrag}
      onDragOver={handleDrag}
      onDrop={handleDrop}
      onClick={() => !isLoading && inputRef.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !isLoading) {
          inputRef.current?.click();
        }
      }}
      aria-label="Excel / PDF stok dosyası yükleme alanı"
    >
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/pdf"
        style={{ display: "none" }}
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <div className="upload-icon" aria-hidden="true">
        <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="12" y1="18" x2="12" y2="12" />
          <polyline points="9 15 12 12 15 15" />
        </svg>
      </div>

      <h2 className="upload-title">
        {isLoading ? "Stok Dosyası Analiz Ediliyor..." : "Bilge Eczanem Excel / PDF Dosyasını Yükleyin"}
      </h2>
      <p className="upload-subtitle">
        Günlük stok listenizi (.xlsx, .xls veya .pdf) buraya sürükleyip bırakın ya da cihazınızdan seçin.
      </p>

      <button
        type="button"
        className="btn btn-primary"
        disabled={isLoading}
        onClick={(e) => {
          e.stopPropagation();
          inputRef.current?.click();
        }}
      >
        {isLoading ? "İşleniyor..." : "Excel / PDF Dosyası Seç"}
      </button>
    </div>
  );
}
