import React, { useEffect, useRef, useState } from "react";
import {
  deleteSisterGroupNote,
  fetchSisterGroupNotes,
  markSisterGroupNotesRead,
  postSisterGroupNote,
} from "../api/sisterApi";

function formatTime(iso) {
  if (!iso) return "";
  const normalized = iso.endsWith("Z") ? iso : `${iso}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function SisterGroupNotesBubble({ groupId, groupName, unreadCount = 0, onNotesRead }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef(null);

  const loadNotes = async () => {
    if (!groupId) return;
    setError("");
    setLoading(true);
    try {
      const res = await fetchSisterGroupNotes(groupId);
      setNotes(res?.items || []);
      await markSisterGroupNotesRead(groupId).catch(() => {});
      if (onNotesRead) onNotesRead(groupId);
    } catch (err) {
      setError(err.message || "Notlar yüklenemedi.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && groupId) {
      loadNotes();
    }
  }, [open, groupId]);

  useEffect(() => {
    if (open && endRef.current) {
      endRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [open, notes.length]);

  const handleSend = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !groupId) return;
    setSending(true);
    setError("");
    try {
      const res = await postSisterGroupNote(groupId, text);
      if (res?.item) {
        setNotes((prev) => [...prev, res.item]);
      } else {
        await loadNotes();
      }
      setDraft("");
    } catch (err) {
      setError(err.message || "Mesaj gönderilemedi.");
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (noteId) => {
    if (!groupId) return;
    setError("");
    try {
      await deleteSisterGroupNote(noteId, groupId);
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
    } catch (err) {
      setError(err.message || "Not silinemedi.");
    }
  };

  if (!groupId) return null;

  return (
    <>
      {open && (
        <div
          className="group-notes-backdrop"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}

      {open && (
        <div
          className="group-notes-panel"
          role="dialog"
          aria-label="Grup Notları ve Mesajlar"
        >
          <div className="group-notes-header">
            <div style={{ minWidth: 0 }}>
              <div className="group-notes-title">Grup Notları</div>
              <div className="group-notes-sub">{groupName || "Kardeş Grup"}</div>
            </div>
            <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
              <button
                type="button"
                className="group-notes-icon-btn"
                onClick={loadNotes}
                disabled={loading}
                title="Yenile"
                aria-label="Yenile"
              >
                ↻
              </button>
              <button
                type="button"
                className="group-notes-icon-btn"
                onClick={() => setOpen(false)}
                title="Kapat"
                aria-label="Kapat"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="group-notes-body">
            {error && (
              <div className="alert alert-error" style={{ marginBottom: "8px", padding: "8px 10px", fontSize: "0.82rem" }}>
                {error}
              </div>
            )}
            {loading && notes.length === 0 ? (
              <div className="card-hint" style={{ textAlign: "center", padding: "18px 0" }}>
                Yükleniyor...
              </div>
            ) : notes.length === 0 ? (
              <div className="card-hint" style={{ textAlign: "center", padding: "18px 8px" }}>
                Henüz grup notu yok. İlk mesajı aşağıdan yazabilirsiniz.
              </div>
            ) : (
              notes.map((n) => (
                <div
                  key={n.id}
                  className={`group-notes-msg ${n.is_mine ? "mine" : ""}`}
                >
                  <div className="group-notes-msg-meta">
                    <strong>{n.is_mine ? "Siz" : n.pharmacy_name}</strong>
                    <span className="group-notes-time">{formatTime(n.created_at)}</span>
                  </div>
                  <div className="group-notes-msg-text">{n.message}</div>
                  {n.is_mine && (
                    <button
                      type="button"
                      className="group-notes-del-btn"
                      onClick={() => handleDelete(n.id)}
                    >
                      Sil
                    </button>
                  )}
                </div>
              ))
            )}
            <div ref={endRef} />
          </div>

          <form className="group-notes-form" onSubmit={handleSend}>
            <input
              type="text"
              className="group-notes-input"
              placeholder="Gruba not veya mesaj yaz..."
              value={draft}
              maxLength={1000}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-primary group-notes-send-btn"
              disabled={sending || !draft.trim()}
            >
              Gönder
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        className="group-notes-fab"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Grup notlarını aç veya kapat"
      >
        <span aria-hidden="true">{open ? "✕" : "💬"}</span>
        <span>{open ? "Kapat" : "Grup Notları"}</span>
        {!open && unreadCount > 0 && (
          <span className="unread-badge" aria-label={`${unreadCount} okunmamış mesaj`}>
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>
    </>
  );
}
