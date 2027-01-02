import React, { useEffect, useRef, useState } from "react";
import "./portal-notifications.css";
import FirebaseCustomerPushPermission from "./FirebaseCustomerPushPermission";
import { USE_FIREBASE_PUSH } from "./firebasePush";

const WORKER = "/ontract-push-worker.js";
const MANIFEST = "/ontract-push.webmanifest";

function keyBytes(value) {
  const padded = value + "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(padded.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
}

function supported() {
  return window.isSecureContext && "serviceWorker" in navigator
    && "PushManager" in window && "Notification" in window;
}

function waitForActive(registration) {
  if (registration.active?.state === "activated") return Promise.resolve(registration);
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = window.setInterval(() => {
      if (registration.active?.state === "activated") {
        window.clearInterval(timer);
        resolve(registration);
      } else if (Date.now() - start > 10000) {
        window.clearInterval(timer);
        reject(new Error("Notification service is not ready. Reload and try again."));
      }
    }, 100);
  });
}

async function prepareWorker() {
  const existing = await navigator.serviceWorker.getRegistration("/");
  const worker = existing?.active || existing?.waiting || existing?.installing;
  if (worker && new URL(worker.scriptURL).pathname !== WORKER) {
    throw new Error("An existing service worker must be integrated before enabling push.");
  }
  return waitForActive(await navigator.serviceWorker.register(WORKER, { scope: "/" }));
}

function getOptIn(key) {
  try { return localStorage.getItem(key) === "yes"; } catch (_) { return false; }
}
function remember(key, enabled) {
  try {
    if (enabled) localStorage.setItem(key, "yes");
    else localStorage.removeItem(key);
  } catch (_) { /* this session still works */ }
}

export default function CustomerPushPermission({ user, api, showSettings = false }) {
  const [prepared, setPrepared] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [permission, setPermission] = useState(() => "Notification" in window ? Notification.permission : "unsupported");
  const active = useRef(false);
  const identity = user?.id || user?.username;
  const optIn = "ontract-customer-web-push:" + identity;

  // Do not replace an existing manifest: the application may already be a PWA.
  useEffect(() => {
    if (!document.querySelector('link[rel="manifest"]')) {
      const link = document.createElement("link");
      link.rel = "manifest";
      link.href = MANIFEST;
      document.head.appendChild(link);
    }
  }, []);

  useEffect(() => {
    if (USE_FIREBASE_PUSH) return;
    active.current = true;
    let cancelled = false;
    setEnabled(false);
    setPrepared(null);
    setError("");
    if (!identity || !supported()) return () => { active.current = false; };
    setPermission(Notification.permission);
    (async () => {
      try {
        const config = await api("notifications/push/");
        if (cancelled) return;
        if (!config?.enabled || !config.public_key) {
          setError("Push notifications are not configured yet.");
          return;
        }
        const registration = await prepareWorker();
        if (cancelled) return;
        setPrepared({ registration, key: keyBytes(config.public_key) });
        // Reconnect an existing subscription on a new login only if this
        // customer previously opted in on this browser. Never prompt here.
        if (Notification.permission === "granted" && getOptIn(optIn)) {
          const subscription = await registration.pushManager.getSubscription();
          if (!cancelled && subscription) {
            await api("notifications/push/", { action: "enable", subscription: subscription.toJSON() });
            if (!cancelled) setEnabled(true);
          }
        }
      } catch (e) {
        if (!cancelled) setError(e.message || "Unable to prepare push notifications.");
      }
    })();
    return () => { cancelled = true; active.current = false; };
  }, [api, identity, optIn]);

  async function enable() {
    if (!prepared || busy) return;
    setBusy(true);
    setError("");
    try {
      // Called directly from the user's click, never automatically at load.
      const result = await Notification.requestPermission();
      if (!active.current) return;
      setPermission(result);
      if (result !== "granted") {
        setError("Allow notifications in your browser or device settings to receive booking alerts.");
        return;
      }

      let subscription = await prepared.registration.pushManager.getSubscription();
      if (!active.current) return;
      if (subscription?.options?.applicationServerKey) {
        const current = new Uint8Array(subscription.options.applicationServerKey);
        if (current.length !== prepared.key.length || current.some((value, i) => value !== prepared.key[i])) {
          await subscription.unsubscribe();
          subscription = null;
        }
      }
      if (!subscription) subscription = await prepared.registration.pushManager.subscribe({
        userVisibleOnly: true, applicationServerKey: prepared.key,
      });
      if (!active.current) return;
      await api("notifications/push/", { action: "enable", subscription: subscription.toJSON() });
      if (!active.current) return;
      remember(optIn, true);
      setEnabled(true);
    } catch (e) {
      if (active.current) setError(e.message || "Unable to enable notifications.");
    } finally {
      if (active.current) setBusy(false);
    }
  }

  async function disable() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api("notifications/push/", { action: "disable" });
      if (!active.current) return;
      remember(optIn, false);
      setEnabled(false);
      // Server binding is already removed; don't interrupt it if the browser
      // fails to unsubscribe the local device.
      if (prepared) {
        try { await (await prepared.registration.pushManager.getSubscription())?.unsubscribe(); }
        catch (_) { /* No server subscription remains. */ }
      }
    } catch (e) {
      if (active.current) setError(e.message || "Unable to disable notifications.");
    } finally {
      if (active.current) setBusy(false);
    }
  }

  if (USE_FIREBASE_PUSH) return <FirebaseCustomerPushPermission user={user} api={api} showSettings={showSettings} />;
  if (!identity) return null;
  if (enabled && !showSettings) return null;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const supportedHere = supported();

  if (!supportedHere) {
    if (!showSettings && !(ios && !standalone)) return null;
    return <div className="oc-customer-push">
      <div><strong>Booking alerts</strong><small>{ios && !standalone
        ? "On iPhone or iPad, add Ontract to your Home Screen and open it there to enable push alerts."
        : "Push alerts are not supported in this browser or connection. Email updates will still work."}</small></div>
    </div>;
  }
  return <div className="oc-customer-push">
    <div>
      <strong>{enabled ? "Booking alerts enabled" : "Receive a booking alert"}</strong>
      <small>{enabled ? "We'll notify this device when your contractor accepts your booking."
        : "Enable notifications to receive an alert when your contractor accepts."}</small>
      {permission === "denied" && <small>Allow notifications in your browser settings, then reload.</small>}
      {error && <small className="oc-customer-push-error" role="status">{error}</small>}
    </div>
    <button type="button" disabled={busy || (!enabled && (!prepared || permission === "denied"))}
      onClick={enabled ? disable : enable}>
      {busy ? "Please wait…" : enabled ? "Turn off" : permission === "denied" ? "Notifications blocked" : "Enable notifications"}
    </button>
  </div>;
}
