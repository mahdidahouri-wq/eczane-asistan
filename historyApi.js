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

export async function fetchSalesHistoryStatus() {
  const response = await fetch(`${API_BASE}/history/status`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Satış hafızası durumu alınamadı.");
  }
  return response.json();
}

export async function uploadSalesHistoryFiles(year1File, year2File = null, { replace = false, requireOneYear = true } = {}) {
  const formData = new FormData();
  formData.append("year1_file", year1File);
  if (year2File) {
    formData.append("year2_file", year2File);
  }
  formData.append("replace", replace ? "true" : "false");
  formData.append("require_one_year", requireOneYear ? "true" : "false");

  const response = await fetch(`${API_BASE}/history/upload`, {
    method: "POST",
    headers: _authHeaders(),
    body: formData,
  });
  if (!response.ok) {
    await _handleError(response, "Yıllık satış dosyası yüklenemedi.");
  }
  return response.json();
}

export async function fetchAnnualHistoryAnalysis({ season = "all", q = "", ratioThreshold = 1.5, limit = 300 } = {}) {
  const params = new URLSearchParams();
  if (season) params.set("season", season);
  if (q) params.set("q", q);
  params.set("ratio_threshold", String(ratioThreshold));
  params.set("limit", String(limit));

  const response = await fetch(`${API_BASE}/history/analysis?${params.toString()}`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Yıllık satış analizi yüklenemedi.");
  }
  return response.json();
}

export async function simulateHikeFromMemory(payload) {
  const response = await fetch(`${API_BASE}/history/hike-from-memory`, {
    method: "POST",
    headers: _authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    await _handleError(response, "Hafızadan zam simülasyonu çalıştırılamadı.");
  }
  return response.json();
}

export async function resetSalesHistory() {
  const response = await fetch(`${API_BASE}/history/reset`, {
    method: "DELETE",
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Satış hafızası sıfırlanamadı.");
  }
  return response.json();
}

export async function fetchSeasonalPlanFromMemory({ months = [12, 1, 2], safetyMultiplier = 1.0, q = "", limit = 300 } = {}) {
  const params = new URLSearchParams();
  params.set("months", months.join(","));
  params.set("safety_multiplier", String(safetyMultiplier));
  if (q) params.set("q", q);
  params.set("limit", String(limit));

  const response = await fetch(`${API_BASE}/history/seasonal-plan?${params.toString()}`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Mevsimsel alım önerisi hesaplanamadı.");
  }
  return response.json();
}

export async function analyzeMfProduct({
  query = "",
  targetMode = "monthly",
  targetMonths = [12, 1, 2],
  excelPeriod = "auto",
  buyQty = 10,
  freeQty = 2,
  currentStock = "",
  file = null,
} = {}) {
  const formData = new FormData();
  formData.append("query", query);
  formData.append("target_mode", targetMode);
  formData.append("target_months", targetMonths.join(","));
  formData.append("excel_period", excelPeriod);
  formData.append("buy_qty", String(buyQty));
  formData.append("free_qty", String(freeQty));
  formData.append("current_stock", currentStock === null || currentStock === undefined ? "" : String(currentStock));
  if (file) {
    formData.append("file", file);
  }

  const response = await fetch(`${API_BASE}/history/mf-analyze`, {
    method: "POST",
    headers: _authHeaders(),
    body: formData,
  });
  if (!response.ok) {
    await _handleError(response, "MF analizi hesaplanamadı.");
  }
  return response.json();
}
