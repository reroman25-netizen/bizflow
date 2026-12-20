const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox", "--ignore-certificate-errors"],
  });
  try {
    const ctx = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 320, height: 700 },
      colorScheme: "dark",
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    const base = "https://localhost:3433/pwa51/";
    for (const key of ["coffee", "bakery", "info"]) {
      await page.goto(base + key);
      await page.locator(".pw header").waitFor();
      await page.waitForFunction(
        async () =>
          !!(await navigator.serviceWorker.getRegistration(location.href))
            ?.active,
      );
      const scope = await page.evaluate(
        async () => (await navigator.serviceWorker.ready).scope,
      );
      assert.equal(scope, base + key);
      const manifest = await page.evaluate(
        async () =>
          await (
            await fetch(document.querySelector("link[rel=manifest]").href)
          ).json(),
      );
      assert.equal(manifest.name, await page.title());
      assert.equal(manifest.start_url, new URL(scope).pathname);
      if (key === "info")
        assert.equal(await page.locator(".pc-cart").count(), 0);
    }
    assert.equal(
      await page.evaluate(
        async () => (await navigator.serviceWorker.getRegistrations()).length,
      ),
      3,
    );
    assert.deepEqual(await page.evaluate(() => caches.keys()), []);
    await ctx.setOffline(true);
    await page.reload();
    await page.getByText(/Нет соединения/).waitFor();
    console.log(
      "PASS three independent manifest and service worker scopes, dark mobile, offline response, zero private caches",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
