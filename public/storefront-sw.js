// Each storefront registers its own scope. Navigations stay network-only.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", event => {
  if (event.request.mode === "navigate" && event.request.method === "GET" &&
      event.request.url.startsWith(self.registration.scope)) {
    event.respondWith(fetch(event.request));
  }
});
