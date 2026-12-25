// Tüm /api/ isteklerini otomatik takip eden hafif global yükleme sayacı
let activeCount = 0;
let installed = false;
const listeners = new Set();

function notify() {
  for (const fn of listeners) {
    try {
      fn(activeCount);
    } catch {}
  }
}

export function subscribeLoading(listener) {
  listeners.add(listener);
  listener(activeCount);
  return () => listeners.delete(listener);
}

export function beginLoading() {
  activeCount += 1;
  notify();
}

export function endLoading() {
  activeCount = Math.max(0, activeCount - 1);
  notify();
}

export function installFetchLoadingTracker() {
  if (installed || typeof window === "undefined" || typeof window.fetch !== "function") {
    return;
  }
  installed = true;
  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input?.url || "";
    const isApiCall = url.includes("/api/") && !url.includes("/sister/notes/unread") && !url.includes("/sister/notes/read") && !url.includes("/visits/track");
    if (!isApiCall) {
      return originalFetch(input, init);
    }

    beginLoading();
    try {
      return await originalFetch(input, init);
    } finally {
      endLoading();
    }
  };
}
