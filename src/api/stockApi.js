import { clearAuthToken, getAuthToken } from "./authApi";

const API_BASE = import.meta.env.VITE_API_URL || "/api";

function _authHeaders(extra = {}) {
  const token = getAuthToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

async function _handleError(response, fallbackMsg) {
  if (response.status === 401) {
    clearAuthToken();
    window.dispatchEvent(new Event("eczane-auth-expired"));
  }
  let errorMessage = fallbackMsg;
  try {
    const errData = await response.json();
    if (errData?.detail) errorMessage = errData.detail;
  } catch {}
  throw new Error(errorMessage);
}

export async function analyzeStockExcel(file, lowStockThreshold = 3, minMonthlySales = 0) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("low_stock_threshold", String(lowStockThreshold));
  formData.append("min_monthly_sales", String(minMonthlySales));

  const response = await fetch(`${API_BASE}/stock/analyze`, {
    method: "POST",
    headers: _authHeaders(),
    body: formData,
  });

  if (!response.ok) {
    await _handleError(response, "Dosya analiz edilirken bir hata oluştu.");
  }
  return response.json();
}

export async function analyzeStandaloneSales(file, periodDays, targetDays) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("period_days", String(periodDays));
  formData.append("target_days", String(targetDays));

  const response = await fetch(`${API_BASE}/stock/analyze-sales`, {
    method: "POST",
    headers: _authHeaders(),
    body: formData,
  });

  if (!response.ok) {
    await _handleError(response, "Satış raporu analiz edilirken bir hata oluştu.");
  }
  return response.json();
}

export async function simulatePriceHike(
  file,
  periodDays,
  budgetTl,
  expectedHikePct,
  maxStockDays,
  defaultUnitCost,
  strategy = "velocity",
  minMonthlySales = 3,
  excludedItems = [],
  targetMonths = []
) {
  const formData = new FormData();
  if (file) formData.append("file", file);
  formData.append("period_days", String(periodDays));
  formData.append("budget_tl", String(budgetTl));
  formData.append("expected_hike_pct", String(expectedHikePct));
  formData.append("max_stock_days", String(maxStockDays));
  formData.append("default_unit_cost", String(defaultUnitCost));
  formData.append("strategy", strategy);
  formData.append("min_monthly_sales", String(minMonthlySales));
  formData.append("excluded_items", JSON.stringify(excludedItems || []));
  formData.append("target_months", JSON.stringify(targetMonths || []));

  const response = await fetch(`${API_BASE}/stock/simulate-hike`, {
    method: "POST",
    headers: _authHeaders(),
    body: formData,
  });

  if (!response.ok) {
    await _handleError(response, "Zam simülasyonu hesaplanırken bir hata oluştu.");
  }
  return response.json();
}

export async function analyzeDutyPrep(day1File, day2File, stockFile, safetyMultiplier) {
  const formData = new FormData();
  formData.append("day1_file", day1File);
  if (day2File) formData.append("day2_file", day2File);
  if (stockFile) formData.append("stock_file", stockFile);
  formData.append("safety_multiplier", String(safetyMultiplier));

  const response = await fetch(`${API_BASE}/stock/analyze-duty`, {
    method: "POST",
    headers: _authHeaders(),
    body: formData,
  });

  if (!response.ok) {
    await _handleError(response, "Nöbet raporu analiz edilirken bir hata oluştu.");
  }
  return response.json();
}

export async function analyzeRunout(
  stockFile,
  salesFile,
  periodDays,
  alertThresholdDays,
  targetDays
) {
  const formData = new FormData();
  formData.append("stock_file", stockFile);
  formData.append("sales_file", salesFile);
  formData.append("period_days", String(periodDays));
  formData.append("alert_threshold_days", String(alertThresholdDays));
  formData.append("target_days", String(targetDays));

  const response = await fetch(`${API_BASE}/stock/analyze-runout`, {
    method: "POST",
    headers: _authHeaders(),
    body: formData,
  });

  if (!response.ok) {
    await _handleError(response, "Tükenme analizi yapılırken bir hata oluştu.");
  }
  return response.json();
}

async function _downloadExcel(endpoint, payload, defaultFilename) {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    method: "POST",
    headers: _authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    await _handleError(response, "Excel dosyası oluşturulamadı.");
  }

  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="?([^"]+)"?/);
  const filename = match ? match[1] : defaultFilename;

  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

export async function downloadOrderExcel(items) {
  return _downloadExcel("/stock/export", { items }, "eczane_siparis_listesi.xlsx");
}

export async function downloadSalesAnalysisExcel(items) {
  return _downloadExcel("/stock/export-sales", { items }, "eczane_satis_analizi.xlsx");
}

export async function downloadHikeSimulationExcel(items) {
  return _downloadExcel("/stock/export-hike", { items }, "eczane_zam_oncesi_stok_plani.xlsx");
}

export async function downloadDutyPrepExcel(items) {
  return _downloadExcel("/stock/export-duty", { items }, "eczane_nobet_hazirlik_listesi.xlsx");
}

export async function downloadRunoutExcel(items) {
  return _downloadExcel("/stock/export-runout", { items }, "eczane_bitmeden_yakala.xlsx");
}

export async function fetchIgnoredProducts() {
  const response = await fetch(`${API_BASE}/stock/ignored`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Gizlenen ürünler yüklenemedi.");
  }
  return response.json();
}

export async function ignoreProduct(barcode, productName) {
  const response = await fetch(`${API_BASE}/stock/ignored`, {
    method: "POST",
    headers: _authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ barcode: barcode || "-", product_name: productName }),
  });
  if (!response.ok) {
    await _handleError(response, "Ürün gizlenemedi.");
  }
  return response.json();
}

export async function unignoreProduct(itemKey) {
  const params = new URLSearchParams({ item_key: itemKey });
  const response = await fetch(`${API_BASE}/stock/ignored?${params.toString()}`, {
    method: "DELETE",
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Ürün geri alınamadı.");
  }
  return response.json();
}

export async function fetchThresholdSuggestions(defaultThreshold = 3) {
  const params = new URLSearchParams({ default_threshold: String(defaultThreshold) });
  const response = await fetch(`${API_BASE}/stock/threshold-suggestions?${params.toString()}`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Akıllı eşik önerileri yüklenemedi.");
  }
  return response.json();
}

export async function applyThresholdSuggestion(itemKey, threshold) {
  const response = await fetch(`${API_BASE}/stock/threshold-suggestions/apply`, {
    method: "POST",
    headers: _authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ item_key: itemKey, threshold }),
  });
  if (!response.ok) {
    await _handleError(response, "Minimum eşik kaydedilemedi.");
  }
  return response.json();
}

export async function dismissThresholdSuggestion(itemKey) {
  const response = await fetch(`${API_BASE}/stock/threshold-suggestions/dismiss`, {
    method: "POST",
    headers: _authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ item_key: itemKey }),
  });
  if (!response.ok) {
    await _handleError(response, "Öneri yoksayılamadı.");
  }
  return response.json();
}

export async function fetchLatestHikeSimulation() {
  const response = await fetch(`${API_BASE}/stock/hike-simulation/latest`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    return { found: false, params: null, result: null, updated_at: null };
  }
  return response.json();
}

export async function deleteLatestHikeSimulation() {
  const response = await fetch(`${API_BASE}/stock/hike-simulation/latest`, {
    method: "DELETE",
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Kayıtlı simülasyon silinemedi.");
  }
  return response.json();
}


export async function analyzeSeasonalSales(files, targetSeason = "winter", targetDays = 30, safetyMultiplier = 1.0) {
  const formData = new FormData();
  if (files?.winter) formData.append("winter_file", files.winter);
  if (files?.spring) formData.append("spring_file", files.spring);
  if (files?.summer) formData.append("summer_file", files.summer);
  if (files?.autumn) formData.append("autumn_file", files.autumn);
  formData.append("target_season", targetSeason);
  formData.append("target_days", String(targetDays));
  formData.append("safety_multiplier", String(safetyMultiplier));

  const response = await fetch(`${API_BASE}/stock/analyze-seasonal`, {
    method: "POST",
    headers: _authHeaders(),
    body: formData,
  });
  if (!response.ok) {
    await _handleError(response, "Mevsimsel analiz yapılırken hata oluştu.");
  }
  return response.json();
}

export async function fetchLatestSeasonalAnalysis() {
  const response = await fetch(`${API_BASE}/stock/seasonal/latest`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    return { found: false, params: null, result: null, updated_at: null };
  }
  return response.json();
}

export async function deleteLatestSeasonalAnalysis() {
  const response = await fetch(`${API_BASE}/stock/seasonal/latest`, {
    method: "DELETE",
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Kayıtlı mevsimsel analiz temizlenemedi.");
  }
  return response.json();
}

export async function downloadSeasonalExcel(items) {
  return _downloadExcel("/stock/export-seasonal", { items }, "eczane_mevsimsel_analiz.xlsx");
}

export async function analyzePreseasonInvestment({
  file = null,
  season = "winter",
  budgetTl = 150000,
  expectedHikePct = 20,
  coverageDays = 90,
  defaultUnitCost = 120,
  minMonthlySales = 3,
  minPeakRatio = 1.25,
} = {}) {
  const formData = new FormData();
  if (file) formData.append("file", file);
  formData.append("season", season);
  formData.append("budget_tl", String(budgetTl));
  formData.append("expected_hike_pct", String(expectedHikePct));
  formData.append("coverage_days", String(coverageDays));
  formData.append("default_unit_cost", String(defaultUnitCost));
  formData.append("min_monthly_sales", String(minMonthlySales));
  formData.append("min_peak_ratio", String(minPeakRatio));

  const response = await fetch(`${API_BASE}/stock/preseason-investment`, {
    method: "POST",
    headers: _authHeaders(),
    body: formData,
  });
  if (!response.ok) {
    await _handleError(response, "Sezon öncesi yatırım analizi yapılırken hata oluştu.");
  }
  return response.json();
}

export async function analyzeDeadStock({
  file = null,
  inactiveDays = 180,
  slowCoverDays = 180,
  defaultUnitCost = 120,
  altAnnualRatePct = 40,
} = {}) {
  const formData = new FormData();
  if (file) formData.append("file", file);
  formData.append("inactive_days", String(inactiveDays));
  formData.append("slow_cover_days", String(slowCoverDays));
  formData.append("default_unit_cost", String(defaultUnitCost));
  formData.append("alt_annual_rate_pct", String(altAnnualRatePct));

  const response = await fetch(`${API_BASE}/stock/dead-stock`, {
    method: "POST",
    headers: _authHeaders(),
    body: formData,
  });
  if (!response.ok) {
    await _handleError(response, "Hareketsiz stok analizi yapılırken hata oluştu.");
  }
  return response.json();
}

export async function downloadDeadStockExcel(items) {
  return _downloadExcel("/stock/export-dead-stock", { items }, "eczane_hareketsiz_stok.xlsx");
}



export async function fetchOutOfStockList() {
  const response = await fetch(`${API_BASE}/stock/out-of-stock`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Yok Listesi yüklenirken hata oluştu.");
  }
  return response.json();
}

export async function addOutOfStockItem(barcode, productName) {
  const response = await fetch(`${API_BASE}/stock/out-of-stock`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ..._authHeaders(),
    },
    body: JSON.stringify({
      barcode: barcode || "-",
      product_name: productName,
    }),
  });
  if (!response.ok) {
    await _handleError(response, "Ürün Yok Listesine eklenemedi.");
  }
  return response.json();
}

export async function removeOutOfStockItem(itemKey) {
  const response = await fetch(
    `${API_BASE}/stock/out-of-stock?item_key=${encodeURIComponent(itemKey)}`,
    {
      method: "DELETE",
      headers: _authHeaders(),
    }
  );
  if (!response.ok) {
    await _handleError(response, "Ürün Yok Listesinden çıkarılamadı.");
  }
  return response.json();
}


export async function getStockMemoryStatus() {
  const response = await fetch(`${API_BASE}/stock/memory/status`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Stok hafızası durumu alınamadı.");
  }
  return response.json();
}

export async function uploadStockMemory(file, periodDays = 30) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("period_days", String(periodDays));
  const response = await fetch(`${API_BASE}/stock/memory/upload`, {
    method: "POST",
    headers: _authHeaders(),
    body: formData,
  });
  if (!response.ok) {
    await _handleError(response, "Stok raporu yüklenirken hata oluştu.");
  }
  return response.json();
}

export async function resetStockMemory() {
  const response = await fetch(`${API_BASE}/stock/memory/reset`, {
    method: "DELETE",
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Stok hafızası temizlenemedi.");
  }
  return response.json();
}

export async function barcodeLookup(query) {
  const params = new URLSearchParams({ q: String(query || "").trim() });
  const response = await fetch(`${API_BASE}/stock/barcode-lookup?${params.toString()}`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Barkod sorgusu yapılamadı.");
  }
  return response.json();
}
