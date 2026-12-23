import { getAuthToken } from "./authApi";

const API_BASE = import.meta.env.VITE_API_URL || "/api";

function _headers(extra = {}) {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}`, ...extra } : { ...extra };
}

async function _handleError(response, fallback) {
  let msg = fallback;
  try {
    const data = await response.json();
    if (data?.detail) msg = data.detail;
  } catch {}
  throw new Error(msg);
}

export async function fetchPayments() {
  const response = await fetch(`${API_BASE}/payments`, { headers: _headers() });
  if (!response.ok) await _handleError(response, "Ödeme takvimi yüklenemedi.");
  return response.json();
}

export async function createPayment(payload) {
  const response = await fetch(`${API_BASE}/payments`, {
    method: "POST",
    headers: _headers({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  if (!response.ok) await _handleError(response, "Ödeme eklenemedi.");
  return response.json();
}

export async function togglePaymentPaid(paymentId, isPaid) {
  const response = await fetch(`${API_BASE}/payments/${encodeURIComponent(paymentId)}`, {
    method: "PATCH",
    headers: _headers({ "Content-Type": "application/json" }),
    body: JSON.stringify({ is_paid: isPaid }),
  });
  if (!response.ok) await _handleError(response, "Ödeme durumu güncellenemedi.");
  return response.json();
}

export async function deletePayment(paymentId) {
  const response = await fetch(`${API_BASE}/payments/${encodeURIComponent(paymentId)}`, {
    method: "DELETE",
    headers: _headers(),
  });
  if (!response.ok) await _handleError(response, "Ödeme silinemedi.");
  return response.json();
}
