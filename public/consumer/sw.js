// No shared caches. Only the launch page gets a network failure fallback.
self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (
    request.mode !== "navigate" ||
    new URL(request.url).pathname !== "/consumer/home"
  )
    return;
  event.respondWith(
    fetch(request).catch(
      () =>
        new Response(
          '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TIYIN</title><body style="font:16px system-ui;text-align:center;padding:25vh 16px;background:#f1f3f8"><h1>TIYIN</h1><p>Нет подключения к интернету</p><a href="/consumer/home">Повторить</a></body></html>',
          {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
            },
          },
        ),
    ),
  );
});
