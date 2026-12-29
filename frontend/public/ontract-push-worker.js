/* Ontract customer push notification service worker */

self.addEventListener("push", (event) => {
  let data = {};

  try {
    data = event.data?.json() || {};
  } catch (_) {
    // Use default notification content.
  }

  const title =
    typeof data.title === "string"
      ? data.title.slice(0, 100)
      : "Ontract booking update";

  const body =
    typeof data.body === "string"
      ? data.body.slice(0, 240)
      : "Open Ontract to view your booking.";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/ontract-push-icon-192.png",
      data: {
        url: "/my-bookings",
      },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const url = new URL(
    "/my-bookings",
    self.location.origin
  ).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      const customer = windows.find((client) => {
        const path = new URL(client.url).pathname;

        return (
          !/^\/(admin|contractor)(\/|$)/.test(path) &&
          new URL(client.url).origin === self.location.origin
        );
      });

      if (customer) {
        try {
          await customer.navigate(url);
          return await customer.focus();
        } catch (_) {
          // Open a new window if navigation fails.
        }
      }

      return self.clients.openWindow(url);
    })()
  );
});