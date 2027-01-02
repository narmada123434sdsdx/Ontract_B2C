// Isolated Ontract B2C FCM worker. No existing root service worker or cache
// handlers are replaced. Only public config is present in the script URL.
const APP_NAME = "ontract-b2c-fcm";
const appConfig = JSON.parse(new URL(self.location.href).searchParams.get("config") || "{}");

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));

// Register click behavior before importing Firebase's own handlers.
self.addEventListener("notificationclick", (event) => {
  if (!event.notification.data?.ontractFcm) return;
  event.stopImmediatePropagation();
  event.notification.close();

  const role = event.notification.data?.role || "customer";

  const routes = {
    customer: "/my-bookings",
    admin: "/admin/bookings",
    contractor: "/contractor/dashboard"
  };

  if (!Object.prototype.hasOwnProperty.call(routes, role)) return;

  const target = new URL(routes[role], self.location.origin).href;

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    });

    const customer = windows.find((client) => {
      const url = new URL(client.url);

      if (url.origin !== self.location.origin) return false;

      if (role === "admin")
        return /^\/admin(\/|$)/.test(url.pathname);

      if (role === "contractor")
        return /^\/contractor(\/|$)/.test(url.pathname);

      return !/^\/(admin|contractor)(\/|$)/.test(url.pathname);
    });

    if (customer) {
      try {
        if (customer.url !== target) await customer.navigate(target);
        return await customer.focus();
      } catch {
        /* Open a fresh customer tab */
      }
    }

    return self.clients.openWindow(target);
  })());
});

importScripts("https://www.gstatic.com/firebasejs/13.5.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/13.5.0/firebase-messaging-compat.js");

const app = firebase.initializeApp(appConfig, APP_NAME);
const messaging = app.messaging();

// Keep lock-screen content generic; authenticated pages reveal details.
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
  ) return null;

  const role = data.role || "customer";

  if (!Object.prototype.hasOwnProperty.call(ROLE_ALERTS, role))
    return null;

  if (!Object.prototype.hasOwnProperty.call(ROLE_ALERTS[role], data.kind))
    return null;

  const [title, body] = ROLE_ALERTS[role][data.kind];

  return {
    title,
    body,
    role,
    tag: "ontract-fcm-" + data.event_id
  };
}

messaging.onBackgroundMessage((payload) => {
  const info = alertInfo(payload);

  if (!info) return;

  return self.registration.showNotification(info.title, {
    body: info.body,
    tag: info.tag,
    renotify: false,
    icon: "/ontract-push-icon-192.png",
    data: {
      ontractFcm: true,
      role: info.role
    },
  });
});