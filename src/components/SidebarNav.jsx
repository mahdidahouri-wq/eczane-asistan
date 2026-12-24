import React, { useEffect, useState } from "react";

const NAV_GROUPS = [
  {
    title: "Genel",
    items: [
      { id: "dashboard", label: "Ana Pano", icon: "grid" },
    ],
  },
  {
    title: "Sipariş",
    items: [
      { id: "daily", label: "Günlük Sipariş", icon: "list" },
      { id: "duty", label: "Nöbet Hazırlığı", icon: "clock" },
      { id: "sister", label: "Kardeş Eczaneler", icon: "users" },
    ],
  },
  {
    title: "Analiz",
    items: [
      { id: "analysis", label: "Dönem Analizi", icon: "chart" },
      { id: "hike", label: "Zam Simülatörü", icon: "trend" },
      { id: "deadstock", label: "Hareketsiz Stok", icon: "archive" },
    ],
  },
];

const EXTRA_LABELS = {
  history: "Satış Hafızası",
  account: "Hesap Ayarları",
  admin: "Yönetim Paneli",
};

function NavIcon({ name }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
    className: "sidebar-icon",
  };
  switch (name) {
    case "grid":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "list":
      return (
        <svg {...common}>
          <path d="M9 6h11" />
          <path d="M9 12h11" />
          <path d="M9 18h11" />
          <circle cx="4.5" cy="6" r="1" />
          <circle cx="4.5" cy="12" r="1" />
          <circle cx="4.5" cy="18" r="1" />
        </svg>
      );
    case "clock":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case "users":
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M3 19c0-3 2.7-5 6-5s6 2 6 5" />
          <path d="M16 7.5a3 3 0 0 1 0 5.5" />
          <path d="M17.5 14.5c2 .6 3.5 2.1 3.5 4.5" />
        </svg>
      );
    case "chart":
      return (
        <svg {...common}>
          <path d="M4 19V5" />
          <path d="M4 19h16" />
          <rect x="7" y="11" width="3" height="5" rx="0.5" />
          <rect x="12" y="8" width="3" height="8" rx="0.5" />
          <rect x="17" y="13" width="3" height="3" rx="0.5" />
        </svg>
      );
    case "trend":
      return (
        <svg {...common}>
          <path d="M3 17l6-6 4 4 7-8" />
          <path d="M14 7h6v6" />
        </svg>
      );
    case "archive":
    default:
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="4" rx="1" />
          <path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" />
          <path d="M10 12h4" />
        </svg>
      );
  }
}

export default function SidebarNav({ activeTab, onNavigate, unreadTotal = 0 }) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const activeLabel = (() => {
    for (const group of NAV_GROUPS) {
      const found = group.items.find((it) => it.id === activeTab);
      if (found) return found.label;
    }
    return EXTRA_LABELS[activeTab] || "Menü";
  })();

  const handleSelect = (id) => {
    onNavigate(id);
    setDrawerOpen(false);
  };

  const navContent = (
    <div className="sidebar-groups">
      {NAV_GROUPS.map((group) => (
        <div key={group.title} className="sidebar-group">
          <div className="sidebar-group-title">{group.title}</div>
          <div className="sidebar-group-list">
            {group.items.map((item) => {
              const isActive = activeTab === item.id;
              const showBadge = item.id === "sister" && unreadTotal > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`sidebar-item ${isActive ? "active" : ""}`}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => handleSelect(item.id)}
                >
                  <NavIcon name={item.icon} />
                  <span className="sidebar-item-label">{item.label}</span>
                  {showBadge && (
                    <span className="unread-badge" aria-label={`${unreadTotal} okunmamış grup mesajı`}>
                      {unreadTotal > 99 ? "99+" : unreadTotal}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <>
      {/* Mobile trigger row */}
      <div className="mobile-nav-bar">
        <button
          type="button"
          className="mobile-menu-trigger"
          aria-expanded={drawerOpen}
          aria-label="Menüyü aç"
          onClick={() => setDrawerOpen(true)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16" />
            <path d="M4 12h16" />
            <path d="M4 17h16" />
          </svg>
          <span>Menü</span>
          {unreadTotal > 0 && (
            <span className="unread-badge" aria-label={`${unreadTotal} okunmamış grup mesajı`}>
              {unreadTotal > 99 ? "99+" : unreadTotal}
            </span>
          )}
        </button>
        <span className="mobile-nav-current">{activeLabel}</span>
      </div>

      {/* Desktop persistent left sidebar */}
      <aside className="sidebar-nav" aria-label="Bölümler">
        {navContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {drawerOpen && (
        <div className="sidebar-drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <aside
            className="sidebar-drawer"
            aria-label="Bölümler"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sidebar-drawer-header">
              <span className="sidebar-drawer-title">Menü</span>
              <button
                type="button"
                className="sidebar-drawer-close"
                aria-label="Menüyü kapat"
                onClick={() => setDrawerOpen(false)}
              >
                ×
              </button>
            </div>
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
