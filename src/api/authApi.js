const API_BASE = import.meta.env.VITE_API_URL || "/api";
const TOKEN_KEY = "eczane_asistan_token";

export function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setAuthToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearAuthToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export async function registerUser({ pharmacy_name, full_name, email, password, gln_number }) {
  const response = await fetch(`${API_BASE}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      pharmacy_name,
      full_name,
      email,
      password,
      gln_number: gln_number || null,
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || "Kayıt işlemi tamamlanamadı.");
  }
  setAuthToken(data.access_token);
  return data.user;
}

export async function loginUser({ email, password }) {
  const response = await fetch(`${API_BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || "Giriş yapılamadı.");
  }
  setAuthToken(data.access_token);
  return data.user;
}

export async function fetchCurrentUser() {
  const token = getAuthToken();
  if (!token) return null;

  const response = await fetch(`${API_BASE}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    clearAuthToken();
    return null;
  }
  return response.json();
}


export async function updateProfile({ pharmacy_name, full_name, gln_number }) {
  const token = getAuthToken();
  const response = await fetch(`${API_BASE}/auth/profile`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      pharmacy_name,
      full_name,
      gln_number: gln_number || null,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || "Profil bilgileri güncellenemedi.");
  }
  return data;
}

export async function changePassword({ current_password, new_password }) {
  const token = getAuthToken();
  const response = await fetch(`${API_BASE}/auth/change-password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ current_password, new_password }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || "Şifre güncellenemedi.");
  }
  return data;
}


export async function changeEmail({ new_email, current_password }) {
  const token = getAuthToken();
  const response = await fetch(`${API_BASE}/auth/change-email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ new_email, current_password }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || "E-posta adresi güncellenemedi.");
  }
  if (data.access_token) {
    setAuthToken(data.access_token);
  }
  return data;
}
