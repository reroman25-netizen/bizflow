const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      isMobile: true,
      viewport: { width: 390, height: 844 },
    });
    const base = "http://127.0.0.1:3000";
    await page.route("**/*", (r) => {
      const url = new URL(r.request().url());
      if (url.hostname !== "127.0.0.1") return r.abort();
      if (
        url.pathname.startsWith("/api/") &&
        !url.pathname.startsWith("/api/pwa/")
      )
        return r.fulfill({ json: {} });
      return r.continue();
    });
    const response = await page.request.get(base + "/api/pwa/manifest/atelier");
    assert.equal(response.status(), 200);
    const manifest = await response.json();
    assert.equal(manifest.scope, "/atelier/");
    assert.equal(manifest.start_url, "/atelier/pwa?business=demo");
    for (const icon of manifest.icons) {
      const png = await page.request.get(base + icon.src);
      assert.equal(png.headers()["content-type"], "image/png");
    }
    await page.goto(base + manifest.start_url);
    await page.getByText("Поиск по магазину").waitFor();
    await page.waitForFunction(async () =>
      (await navigator.serviceWorker.getRegistrations()).some(
        (r) => r.scope === location.origin + "/atelier/",
      ),
    );
    await page.goto(base + "/atelier/pwa?business=other");
    assert.equal(await page.getByText("Поиск по магазину").count(), 0);
    console.log("PASS manifest, icons, launch, scoped worker, stale shortcut");
  } finally {
    await browser.close();
  }
})();
