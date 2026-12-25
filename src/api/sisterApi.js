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

export async function fetchSisterGroupStatus() {
  const response = await fetch(`${API_BASE}/sister/group`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Grup bilgileri yüklenemedi.");
  }
  return response.json();
}

export async function createSisterGroup(name) {
  const response = await fetch(`${API_BASE}/sister/group`, {
    method: "POST",
    headers: _authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ name }),
  });
  if (!response.ok) {
    await _handleError(response, "Grup oluşturulamadı.");
  }
  return response.json();
}

export async function joinSisterGroup(inviteCode) {
  const response = await fetch(`${API_BASE}/sister/group/join`, {
    method: "POST",
    headers: _authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ invite_code: inviteCode }),
  });
  if (!response.ok) {
    await _handleError(response, "Gruba katılınamadı.");
  }
  return response.json();
}

export async function leaveSisterGroup(groupId) {
  const params = new URLSearchParams();
  if (groupId) params.set("group_id", groupId);
  const response = await fetch(`${API_BASE}/sister/group/leave?${params.toString()}`, {
    method: "DELETE",
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Gruptan ayrılınamadı.");
  }
  return response.json();
}

export async function syncSisterStockExcel(file, periodDays = 30) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("period_days", String(periodDays));

  const response = await fetch(`${API_BASE}/sister/stock/sync`, {
    method: "POST",
    headers: _authHeaders(),
    body: formData,
  });
  if (!response.ok) {
    await _handleError(response, "Stok paylaşımı başarısız oldu.");
  }
  return response.json();
}

export async function clearSisterSharedStock() {
  const response = await fetch(`${API_BASE}/sister/stock`, {
    method: "DELETE",
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Paylaşılan stok temizlenemedi.");
  }
  return response.json();
}

export async function searchSisterGroupStock(query = "", groupId = "") {
  const params = new URLSearchParams();
  if (query.trim()) params.set("q", query.trim());
  if (groupId) params.set("group_id", groupId);
  const response = await fetch(`${API_BASE}/sister/stock/search?${params.toString()}`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Ortak stok sorgulanamadı.");
  }
  return response.json();
}

export async function matchSisterStock(items, options = {}) {
  const payload = items.map((item) => ({
    barcode: item.barcode || "-",
    product_name: item.product_name || "",
  }));
  const response = await fetch(`${API_BASE}/sister/stock/match`, {
    method: "POST",
    headers: _authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ items: payload, include_self: Boolean(options.includeSelf) }),
  });
  if (!response.ok) {
    return { in_group: false, matches: {} };
  }
  return response.json();
}

export async function downloadSisterStockExcel(items) {
  const response = await fetch(`${API_BASE}/sister/stock/export`, {
    method: "POST",
    headers: _authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ items }),
  });
  if (!response.ok) {
    await _handleError(response, "Excel dosyası indirilemedi.");
  }
  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "kardes_eczane_ortak_stok.xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

export async function downloadJointOrderExcel(targetDays, items) {
  const response = await fetch(`${API_BASE}/sister/stock/export-joint-order`, {
    method: "POST",
    headers: _authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ target_days: targetDays, items }),
  });
  if (!response.ok) {
    await _handleError(response, "Ortak alım Excel dosyası indirilemedi.");
  }
  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `kardes_eczane_ortak_alim_${targetDays}gun.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}


export async function fetchSisterGroupNotes(groupId) {
  const response = await fetch(
    `${API_BASE}/sister/notes?group_id=${encodeURIComponent(groupId)}`,
    { headers: _authHeaders() }
  );
  if (!response.ok) {
    await _handleError(response, "Grup notları yüklenemedi.");
  }
  return response.json();
}

export async function postSisterGroupNote(groupId, message) {
  const response = await fetch(`${API_BASE}/sister/notes`, {
    method: "POST",
    headers: _authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ group_id: groupId, message }),
  });
  if (!response.ok) {
    await _handleError(response, "Mesaj gönderilemedi.");
  }
  return response.json();
}

export async function deleteSisterGroupNote(noteId, groupId) {
  const response = await fetch(
    `${API_BASE}/sister/notes/${encodeURIComponent(noteId)}?group_id=${encodeURIComponent(groupId)}`,
    { method: "DELETE", headers: _authHeaders() }
  );
  if (!response.ok) {
    await _handleError(response, "Not silinemedi.");
  }
  return response.json();
}


export async function fetchUnreadSisterNoteCounts() {
  const response = await fetch(`${API_BASE}/sister/notes/unread`, {
    headers: _authHeaders(),
  });
  if (!response.ok) {
    await _handleError(response, "Okunmamış mesaj sayısı alınamadı.");
  }
  return response.json();
}

export async function markSisterGroupNotesRead(groupId) {
  const response = await fetch(`${API_BASE}/sister/notes/read`, {
    method: "POST",
    headers: _authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ group_id: groupId }),
  });
  if (!response.ok) {
    await _handleError(response, "Okundu bilgisi kaydedilemedi.");
  }
  return response.json();
}
