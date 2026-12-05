self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  if (!event.data) return;
  try {
    const payload = event.data.json();
    const title = payload.title || "TIYIN";
    const options = {
      body: payload.body || "",
      icon: payload.icon || "/tiyin-mark-light.png",
      badge: payload.badge || "/tiyin-mark-light.png",
      tag: payload.tag || "tiyin-notif",
      data: { url: payload.url || "/" },
    };
    event.waitUntil(self.registration.showNotification(title, options));
  } catch {
    // ignore malformed push payload
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
