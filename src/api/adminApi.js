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


export async function fetchAdminVisitStats() {
  const response = await fetch(`${API_BASE}/admin/visits`, {
    headers: { Authorization: `Bearer ${getAuthToken()}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || "Ziyaretçi sayıları alınamadı.");
  }
  return data;
}

export async function trackSiteVisit() {
  try {
    const STORAGE_KEY = "eczane_asistan_vid";
    const TODAY_KEY = "eczane_asistan_vid_day";
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    if (window.localStorage.getItem(TODAY_KEY) === today) return;

    let vid = window.localStorage.getItem(STORAGE_KEY) || "";
    if (!vid || vid.length < 8) {
      vid = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
      window.localStorage.setItem(STORAGE_KEY, vid);
    }
    const res = await fetch(`${API_BASE}/visits/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitor_key: vid }),
    });
    if (res.ok) {
      window.localStorage.setItem(TODAY_KEY, today);
    }
  } catch {
    // Sessiz takip — kullanıcı deneyimini etkilemez
  }
}
