import { getAuthToken } from "./authApi";

const API_BASE = import.meta.env.VITE_API_URL || "/api";

export async function fetchAdminPharmacies() {
  const response = await fetch(`${API_BASE}/admin/pharmacies`, {
    headers: { Authorization: `Bearer ${getAuthToken()}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || "Üye eczaneler listelenemedi.");
  }
  return data;
}

export async function updateAdminPharmacy(pharmacyId, payload) {
  const response = await fetch(`${API_BASE}/admin/pharmacies/${pharmacyId}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getAuthToken()}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || "Eczane bilgileri güncellenemedi.");
  }
  return data;
}


export async function deleteAdminPharmacy(pharmacyId) {
  const response = await fetch(`${API_BASE}/admin/pharmacies/${encodeURIComponent(pharmacyId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${getAuthToken()}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || "Eczane hesabı silinemedi.");
  }
  return data;
}
