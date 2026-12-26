/* TIYIN OS business Web Push. This worker does not intercept navigation or app data. */
const isBusiness = (pathname) => ["/dashboard", "/business", "/business/launch"].includes(pathname);
self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {
    title: "TIYIN OS",
    body: "Новое уведомление в бизнес-кабинете",
    url: "/dashboard?tab=orders",
    tag: "tiyin-order",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      data = {
        title: parsed.title || data.title,
        body: parsed.body || data.body,
        url: parsed.url || data.url,
        tag: parsed.tag || data.tag,
      };
    } catch {
      const text = event.data.text();
      if (text) data.body = text;
    }
  }

  const options = {
    body: data.body,
    icon: "/tiyin-mark-light.png",
    badge: "/tiyin-mark-light.png",
    tag: data.tag,
    renotify: true,
    silent: false,
    vibrate: [220, 100, 220],
    data: { url: data.url },
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title, options),
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((clientList) => {
          for (const client of clientList) {
            const path = new URL(client.url).pathname;
            if (!isBusiness(path)) continue;
            client.postMessage({
              type: "TIYIN_PUSH_RECEIVED",
              payload: data,
            });
          }
        }),
    ])
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) ||
    "/dashboard?tab=orders";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ("focus" in client && isBusiness(new URL(client.url).pathname)) {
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
