import React, { useEffect, useRef, useState } from "react";
import {
  browserSupportsPush,
  firebaseClient,
  firebaseConfig,
  registerFirebaseInstallation,
  startFirebaseForeground,
} from "./firebasePush";

import "./portal-notifications.css";


function readPreference(key) {
  try {
    return localStorage.getItem(key) === "yes";
  } catch {
    return false;
  }
}

function savePreference(key, value) {
  try {
    if (value) localStorage.setItem(key, "yes");
    else localStorage.removeItem(key);
  } catch {
    /* Registration still works until session changes */
  }
}


export default function FirebaseCustomerPushPermission({
  user,
  api,
  showSettings = false,
  role = "customer",
  compact = false
}) {

  const isCustomer = role === "customer";

  const identity =
    user?.id ??
    user?.username ??
    (isCustomer ? null : role);

  // Separate API endpoints for each portal.

  const ENDPOINT = isCustomer
    ? "notifications/fcm/"
    : role + "/notifications/fcm/";

  const preference = useRef(null);

  const keyFor = id => isCustomer
    ? "ontract-fcm-opt-in:" +
      firebaseConfig.projectId + ":" + id
    : "ontract-fcm-opt-in:" +
      firebaseConfig.projectId + ":" + role + ":" + id;

  const [ready, setReady] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [testEnabled, setTestEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const [permission, setPermission] = useState(() =>
    typeof Notification !== "undefined"
      ? Notification.permission
      : "unsupported"
  );

  const generation = useRef(0);
  const working = useRef(false);
  const stopWatch = useRef(() => {});


  // Customer foreground listener.
  // Admin and Contractor listeners are started by NotificationBell.

  useEffect(() => {
    if (isCustomer) {
      return startFirebaseForeground();
    }
  }, [isCustomer]);


  function current(version) {
    return version === generation.current;
  }


  // Monitor Firebase installation changes.

  function observeInstallation(registration, version) {

    stopWatch.current();

    let savedFid = registration.fid;

    stopWatch.current = registration.sdk.onRegistered(
      registration.messaging,

      async (fid) => {

        if (
          !current(version) ||
          working.current ||
          !readPreference(preference.current) ||
          Notification.permission !== "granted" ||
          fid === savedFid
        ) return;

        try {

          working.current = true;
          setBusy(true);

          await api(ENDPOINT, {
            action: "enable",
            fid
          });

          if (current(version)) {
            savedFid = fid;
            setEnabled(true);
            setError("");
          }

        } catch {

          if (current(version)) {
            setError(
              "Could not refresh Firebase registration. Reload and try again."
            );
          }

        } finally {

          if (current(version)) {
            working.current = false;
            setBusy(false);
          }

        }
      }
    );
  }


  // Enable Firebase notifications.

  async function connect(version, askPermission) {

    if (working.current || !current(version)) return;

    working.current = true;

    setBusy(true);
    setStatus("");
    setError("");

    try {

      // Browser permission must be requested from a user click.

      const result = askPermission
        ? await Notification.requestPermission()
        : Notification.permission;

      if (!current(version)) return;

      setPermission(result);

      if (result !== "granted") {

        setError(
          "Allow notifications in the browser settings and then try again."
        );

        return;
      }

      const registration =
        await registerFirebaseInstallation();

      if (!current(version)) return;

      const response = await api(ENDPOINT, {
        action: "enable",
        fid: registration.fid
      });

      if (!current(version)) return;

      if (!response?.subscribed) {

        throw new Error(
          "The server did not save the Firebase registration."
        );
      }

      savePreference(preference.current, true);

      setEnabled(true);

      observeInstallation(registration, version);

    } catch (err) {

      if (current(version)) {
        setError(
          err.message ||
          "Could not enable Firebase notifications."
        );
      }

    } finally {

      if (current(version)) {
        working.current = false;
        setBusy(false);
      }

    }
  }


  // Load notification configuration for the active portal.

  useEffect(() => {

    const version = ++generation.current;

    working.current = false;
    preference.current = null;

    setEnabled(false);
    setReady(false);
    setTestEnabled(false);
    setBusy(false);
    setError("");
    setStatus("");

    if (identity != null && browserSupportsPush()) {

      (async () => {

        try {

          const config = await api(ENDPOINT);

          if (!current(version)) return;

          if (!config?.enabled) {

            throw new Error(
              "Firebase is not configured on the server."
            );
          }

          if (config.project_id !== firebaseConfig.projectId) {

            throw new Error(
              "Frontend and backend Firebase project IDs do not match."
            );
          }

          if (config.user_id == null && !isCustomer) {

            throw new Error(
              "Sign in again to enable notifications."
            );
          }

          // Preserve the existing customer preference.
          // Admin and contractor use separate account-specific keys.

          preference.current = keyFor(
            isCustomer ? identity : config.user_id
          );

          await firebaseClient();

          if (!current(version)) return;

          setReady(true);

          setTestEnabled(
            Boolean(config.test_enabled)
          );

          setPermission(Notification.permission);

          // Rebind previously enabled notifications after login or reload.

          if (
            Notification.permission === "granted" &&
            readPreference(preference.current)
          ) {

            await connect(version, false);

          } else if (config.registered) {

            await api(ENDPOINT, {
              action: "disable"
            });

          }

        } catch (err) {

          if (current(version)) {
            setError(
              err.message ||
              "Could not prepare Firebase notifications."
            );
          }

        }

      })();
    }

    return () => {

      generation.current++;

      working.current = false;

      stopWatch.current();

      stopWatch.current = () => {};

    };

  }, [identity, role, api]);


  function enable() {

    if (ready && !busy) {

      void connect(generation.current, true);

    }

  }


  // Disable only the current portal registration.

  async function disable() {

    if (working.current) return;

    const version = ++generation.current;

    working.current = true;

    setBusy(true);
    setError("");
    setStatus("");

    stopWatch.current();

    try {

      await api(ENDPOINT, {
        action: "disable"
      });

      if (!current(version)) return;

      savePreference(preference.current, false);

      setEnabled(false);

      // Do NOT unregister the browser Firebase installation.
      // Other enabled portals might share the same installation.

    } catch (err) {

      if (current(version)) {
        setError(
          err.message ||
          "Could not disable notifications."
        );
      }

    } finally {

      if (current(version)) {
        working.current = false;
        setBusy(false);
      }

    }
  }


  // Send test notification to the active portal.

  async function sendTest() {

    if (working.current || !enabled) return;

    const version = generation.current;

    working.current = true;

    setBusy(true);
    setError("");
    setStatus("");

    try {

      const result = await api(ENDPOINT, {
        action: "test"
      });

      if (current(version)) {

        setStatus(
          result?.detail ||
          "Test submitted. Check this device."
        );

      }

    } catch (err) {

      if (current(version)) {

        setError(
          err.message ||
          "Test notification failed."
        );

      }

    } finally {

      if (current(version)) {
        working.current = false;
        setBusy(false);
      }

    }
  }


  if (identity == null) return null;

  if (enabled && !showSettings) return null;


  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (
      navigator.platform === "MacIntel" &&
      navigator.maxTouchPoints > 1
    );

  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    navigator.standalone;


  const compactStyle = compact
    ? {
        flexDirection: "column",
        alignItems: "stretch",
        margin: 8,
        padding: 10
      }
    : undefined;


  // Unsupported browser handling.

  if (!browserSupportsPush()) {

    if (!showSettings && !(ios && !standalone))
      return null;

    return (

      <div
        className="oc-customer-push"
        style={compactStyle}
      >

        <div>

          <strong>
            {isCustomer
              ? "Booking alerts"
              : "Push notifications"}
          </strong>

          <small>
            {ios && !standalone
              ? "Add Ontract to your Home Screen and open it there to enable notifications."
              : "Use a supported browser and HTTPS. Email updates will continue."}
          </small>

        </div>

      </div>

    );
  }


  // Notification permission interface.

  return (

    <div
      className="oc-customer-push"
      style={compactStyle}
    >

      <div>

        <strong>

          {enabled

            ? (
                isCustomer
                  ? "Booking alerts enabled"
                  : "Push notifications enabled"
              )

            : (
                isCustomer
                  ? "Receive booking alerts"
                  : "Receive push notifications"
              )

          }

        </strong>

        <small>

          {enabled

            ? "Firebase is registered on this device."

            : (
                isCustomer

                  ? "Receive updates when your booking is confirmed, assigned or accepted."

                  : "Receive activity alerts even when this portal is not visible."
              )

          }

        </small>


        {permission === "denied" && (

          <small>
            Allow notifications in your browser settings,
            then reload.
          </small>

        )}


        {error && (

          <small
            className="oc-customer-push-error"
            role="alert"
          >
            {error}
          </small>

        )}


        {status && (

          <small role="status">
            {status}
          </small>

        )}

      </div>


      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8
        }}
      >

        <button
          type="button"

          disabled={
            busy ||
            (
              !enabled &&
              (!ready || permission === "denied")
            )
          }

          onClick={enabled ? disable : enable}
        >

          {busy
            ? "Please wait…"

            : enabled
              ? "Turn off"

              : permission === "denied"
                ? "Notifications blocked"

                : "Enable notifications"
          }

        </button>


        {showSettings && enabled && testEnabled && (

          <button
            type="button"
            disabled={busy}
            onClick={sendTest}
          >
            Send test notification
          </button>

        )}

      </div>

    </div>

  );

}