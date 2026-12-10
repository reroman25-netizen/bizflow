// Each storefront registers its own scope. Navigations stay network-only.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", event => {
  if (event.request.mode === "navigate" && event.request.method === "GET" &&
      event.request.url.startsWith(self.registration.scope)) {
    event.respondWith(fetch(event.request));
  }
});

self.addEventListener("push", event => {
  if (!event.data) return;
  let data;
  try { data=event.data.json(); } catch { return; }
  if (!data.tag?.startsWith("connect-") || typeof data.url !== "string") return;
  const url=new URL(data.url,self.location.origin);
  if (url.origin!==self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  event.waitUntil(self.registration.showNotification(data.title,{
    body:data.body,tag:data.tag,data:{url:url.href},
  }));
});

self.addEventListener("notificationclick",event=>{
  const href=event.notification.data?.url;
  if (!href || !href.startsWith(self.registration.scope)) return;
  event.notification.close();
  event.waitUntil(self.clients.openWindow(href));
});
