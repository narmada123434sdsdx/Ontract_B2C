import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import "./portal-notifications.css";
import { startFirebaseForeground } from "./firebasePush";
import FirebaseCustomerPushPermission from "./FirebaseCustomerPushPermission";


function BellIcon() {
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
  </svg>;
}

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit"
  }).format(date);
}

export default function NotificationBell({ role, api, onNavigate }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [count, setCount] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const container = useRef(null);
  const button = useRef(null);
  const serial = useRef(0);
  const alive = useRef(false);
  const writing = useRef(false);
  const panelId = useId();
  const path = role + "/notifications/";

  useEffect(() => startFirebaseForeground(), []);

  const update = useCallback((result) => {
    setItems(Array.isArray(result?.items) ? result.items : []);
    setCount(Math.max(0, Number(result?.unread_count) || 0));
    setLoaded(true);
    setError("");
  }, []);

  const refresh = useCallback(async () => {
    if (!alive.current || writing.current) return;
    const version = ++serial.current;
    try {
      const result = await api(path);
      if (alive.current && version === serial.current) update(result);
    } catch (e) {
      if (alive.current && version === serial.current) setError(e.message || "Unable to load notifications.");
    }
  }, [api, path, update]);

  useEffect(() => {
    alive.current = true;
    refresh();
    const check = () => { if (!document.hidden) refresh(); };
    window.addEventListener("ontract:portal-data-changed", check);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      alive.current = false;
      serial.current++;
      window.removeEventListener("ontract:portal-data-changed", check);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    function outside(event) {
      if (container.current && !container.current.contains(event.target)) setOpen(false);
    }
    function escape(event) {
      if (event.key === "Escape") { setOpen(false); button.current?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  async function mark(data, item = null) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError("");
    const version = ++serial.current;
    try {
      const result = await api(path + "read/", data);
      if (!alive.current || serial.current !== version) return;
      update(result);
      if (item) {
        setOpen(false);
        onNavigate?.(item);
      }
    } catch (e) {
      if (alive.current && serial.current === version) setError(e.message || "Unable to mark notification as read.");
    } finally {
      writing.current = false;
      if (alive.current) setBusy(false);
    }
  }

  function choose(item) {
    if (item.read_at) { setOpen(false); onNavigate?.(item); }
    else mark({ id: item.id }, item);
  }

  return (
    <div className="oc-notification-bell" ref={container}>
      <button type="button" ref={button} className="oc-notification-trigger"
        aria-label={count ? `Notifications, ${count} unread` : "Notifications"}
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => { setOpen(value => !value); if (!open) refresh(); }}>
        <BellIcon />
        {count > 0 && <span className="oc-notification-count" aria-hidden="true">{count > 99 ? "99+" : count}</span>}
      </button>

      <section
        id={panelId}
        className="oc-notification-popover"
        aria-label="Notifications"
        hidden={!open}
        style={open ? undefined : { display: "none" }}
      >
        <header className="oc-notification-heading">
          <div><h2>Notifications</h2><small>{!loaded ? "Checking…" : count ? `${count} unread` : "You're all caught up"}</small></div>
          <button type="button" className="oc-notification-link" disabled={!count || busy} onClick={() => mark({ all: true })}>Mark all read</button>
        </header>

        {/* ===================================================
            ADMIN AND CONTRACTOR FIREBASE PUSH NOTIFICATIONS
        =================================================== */}

        {(role === "admin" || role === "contractor") && (
          <FirebaseCustomerPushPermission
            role={role}
            api={api}
            showSettings={true}
            compact={true}
          />
        )}

        {/* Existing error handling */}

        {error && <div className="oc-notification-error" role="alert">{error} <button type="button" onClick={refresh}>Retry</button></div>}

        {/* Existing notification list */}

        <div className="oc-notification-list">
          {!loaded && !error && <p className="oc-notification-empty" role="status">Loading notifications…</p>}
          {loaded && items.length === 0 && <p className="oc-notification-empty">No notifications yet.</p>}
          {items.map(item => <button type="button" key={item.id} disabled={busy}
            className={"oc-notification-item" + (item.read_at ? "" : " is-unread")}
            onClick={() => choose(item)}>
            <span className="oc-notification-dot" aria-hidden="true" />
            <span className="oc-notification-copy">
              <strong>{item.title}</strong>
              <span>{item.message}</span>
              <small>{formatTime(item.created_at)}{!item.read_at ? " · Unread" : ""}</small>
            </span>
          </button>)}
        </div>
      </section>
    </div>
  );
}