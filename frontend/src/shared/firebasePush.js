// Public Web SDK settings only.
// Never import a Firebase service-account file.

export const USE_FIREBASE_PUSH =
  (import.meta.env.VITE_ONTRACT_PUSH_PROVIDER || "firebase")
    .toLowerCase() === "firebase";

const APP_NAME = "ontract-b2c-fcm";
const WORKER = "/ontract-fcm-worker.js";
const SCOPE = "/ontract-fcm/";

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || "",
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || "",
  projectId: env.VITE_FIREBASE_PROJECT_ID || "",
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: env.VITE_FIREBASE_APP_ID || "",
};

const vapidKey = env.VITE_FIREBASE_VAPID_KEY || "";

export function browserSupportsPush() {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function configured() {
  return (
    firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.messagingSenderId &&
    firebaseConfig.appId &&
    vapidKey
  );
}

let clientPromise = null;

export function firebaseClient() {
  if (!USE_FIREBASE_PUSH || !configured()) {
    return Promise.reject(
      new Error(
        "Firebase web settings are missing. Check frontend/.env.local."
      )
    );
  }

  if (!browserSupportsPush()) {
    return Promise.reject(
      new Error(
        "This browser or connection does not support notifications."
      )
    );
  }

  if (!clientPromise) {
    clientPromise = (async () => {
      const appSdk = await import("firebase/app");
      const messagingSdk = await import("firebase/messaging");

      if (!(await messagingSdk.isSupported())) {
        throw new Error(
          "Firebase notifications are not supported by this browser."
        );
      }

      const existing = appSdk
        .getApps()
        .find((app) => app.name === APP_NAME);

      const app =
        existing ||
        appSdk.initializeApp(firebaseConfig, APP_NAME);

      return {
        messaging: messagingSdk.getMessaging(app),
        sdk: messagingSdk,
      };
    })().catch((error) => {
      clientPromise = null;
      throw error;
    });
  }

  return clientPromise;
}

// Only our dedicated scope is eligible.
// A root PWA or B2B worker is left alone.
async function ownWorker() {
  const scopeUrl = new URL(
    SCOPE,
    window.location.origin
  ).href;

  const worker =
    await navigator.serviceWorker.getRegistration(scopeUrl);

  return worker?.scope === scopeUrl ? worker : null;
}

async function prepareWorker() {
  const workerUrl = new URL(
    WORKER,
    window.location.origin
  );

  workerUrl.searchParams.set(
    "config",
    JSON.stringify(firebaseConfig)
  );

  workerUrl.searchParams.set(
    "version",
    "all-portals-v1"
  );

  const existing = await ownWorker();

  const active =
    existing?.active ||
    existing?.waiting ||
    existing?.installing;

  if (
    active &&
    new URL(active.scriptURL).pathname !== WORKER
  ) {
    throw new Error(
      "The dedicated Ontract FCM worker scope is already used by another worker."
    );
  }

  const registration =
    await navigator.serviceWorker.register(
      workerUrl.href,
      {
        scope: SCOPE,
        updateViaCache: "none",
      }
    );

  const started = Date.now();

  while (
    !(
      registration.active?.state === "activated" &&
      registration.active.scriptURL === workerUrl.href
    )
  ) {
    if (Date.now() - started > 15000) {
      throw new Error(
        "Firebase service worker did not activate. Check browser console and reload."
      );
    }

    await new Promise((resolve) =>
      setTimeout(resolve, 150)
    );
  }

  return registration;
}

export async function registerFirebaseInstallation() {
  const { messaging, sdk } = await firebaseClient();
  const worker = await prepareWorker();

  let stop = () => {};
  let timer;

  try {
    const fid = await new Promise((resolve, reject) => {
      timer = setTimeout(
        () => reject(
          new Error("Firebase registration timed out.")
        ),
        30000
      );

      stop = sdk.onRegistered(
        messaging,
        (id) => {
          if (
            typeof id === "string" &&
            /^[A-Za-z0-9_-]{22}$/.test(id)
          ) {
            resolve(id);
          } else {
            reject(
              new Error(
                "Firebase returned an invalid installation ID."
              )
            );
          }
        }
      );

      sdk.register(messaging, {
        vapidKey,
        serviceWorkerRegistration: worker,
      }).catch(reject);
    });

    return {
      fid,
      messaging,
      sdk,
    };

  } finally {
    clearTimeout(timer);
    stop();
  }
}

export async function unregisterFirebaseInstallation() {
  const { messaging, sdk } = await firebaseClient();

  await sdk.unregister(messaging);
}

// Keep lock-screen content generic;
// authenticated pages reveal details.

const ROLE_ALERTS = {

  customer: {
    test: [
      "Ontract customer notification test",
      "Firebase notifications are working on this device."
    ],

    booking_confirmed: [
      "Booking confirmed",
      "Your Ontract booking has been confirmed. Open My bookings for details."
    ],

    booking_assigned: [
      "Service professional assigned",
      "A professional has been assigned to your booking."
    ],

    booking_accepted: [
      "Your booking has been accepted!",
      "Your Ontract professional accepted your booking. Open My bookings for details."
    ],

    service_completed: [
      "Service completed",
      "Review the completed service in My bookings."
    ],
  },

  admin: {
    test: [
      "Ontract admin notification test",
      "Firebase notifications are working on this device."
    ],

    new_booking: [
      "New customer booking",
      "A new booking is waiting in the admin portal."
    ],

    booking_confirmed: [
      "Booking confirmed",
      "A customer booking has been confirmed."
    ],

    booking_accepted: [
      "Contractor accepted",
      "A professional accepted a booking. Open the admin portal for details."
    ],

    service_completed: [
      "Service completed",
      "A professional has completed a service."
    ],

    portal_update: [
      "Ontract admin update",
      "Open the admin notification bell for details."
    ],
  },

  contractor: {
    test: [
      "Ontract contractor notification test",
      "Firebase notifications are working on this device."
    ],

    job_assigned: [
      "New job assigned",
      "Open your contractor dashboard to review the new assignment."
    ],

    portal_update: [
      "Ontract service partner update",
      "Open the contractor notification bell for details."
    ],
  },
};

function alertInfo(payload) {
  const data = payload?.data;

  if (
    data?.source !== "ontract-b2c" ||
    !/^[a-f0-9]{32}$/.test(data.event_id || "")
  ) {
    return null;
  }

  // Accept previous customer-only messages.
  const role = data.role || "customer";

  if (
    !Object.prototype.hasOwnProperty.call(
      ROLE_ALERTS,
      role
    )
  ) {
    return null;
  }

  if (
    !Object.prototype.hasOwnProperty.call(
      ROLE_ALERTS[role],
      data.kind
    )
  ) {
    return null;
  }

  const [title, body] = ROLE_ALERTS[role][data.kind];

  return {
    title,
    body,
    role,
    tag: "ontract-fcm-" + data.event_id,
  };
}

// Start on every portal.
// No role is automatically subscribed.

export function startFirebaseForeground() {
  let cancelled = false;
  let stop = () => {};

  if (
    USE_FIREBASE_PUSH &&
    configured() &&
    browserSupportsPush()
  ) {
    firebaseClient()
      .then(({ messaging, sdk }) => {
        if (cancelled) return;

        stop = sdk.onMessage(
          messaging,
          async (payload) => {
            if (
              cancelled ||
              Notification.permission !== "granted"
            ) {
              return;
            }

            const info = alertInfo(payload);

            if (!info) return;

            try {
              const worker = await ownWorker();

              if (!worker?.active) return;

              // All tabs use the same tag to prevent
              // duplicate browser notifications.

              await worker.showNotification(
                info.title,
                {
                  body: info.body,
                  tag: info.tag,
                  renotify: false,
                  icon: "/ontract-push-icon-192.png",

                  data: {
                    ontractFcm: true,
                    role: info.role,
                  },
                }
              );

            } catch {
              console.warn(
                "Ontract could not display a received browser notification."
              );
            }
          }
        );
      })
      .catch(() => {});
  }

  return () => {
    cancelled = true;
    stop();
  };
}