const assert = require("node:assert/strict");
const { chromium, devices } = require("playwright-core");

const origin = process.env.TIYIN_OS_TEST_ORIGIN ?? "http://127.0.0.1:3000";
const preview = origin + "/design-system/tiyin-os";

async function verify() {
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const mobile = await browser.newContext({ ...devices["iPhone 13"], serviceWorkers: "block" });
    const page = await mobile.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => {
      window.Telegram = { WebApp: { initData: "fixture", safeAreaInset: { top: 47, bottom: 22 }, contentSafeAreaInset: { top: 44 } } };
    });
    await page.goto(preview);
    await page.getByRole("heading", { name: "TIYIN OS", exact: true }).waitFor();
    assert.equal(await page.locator(".tb-nav").count(), 0);
    await page.waitForFunction(() => document.querySelector(".os-header h1")?.getBoundingClientRect().top >= 91);
    assert(await page.locator(".os-banner-art").evaluate((node) => node.decode().then(() => node.naturalWidth > 0)));
    const carousel = page.locator(".os-banners-track");
    const area = await carousel.boundingBox();
    const cdp = await mobile.newCDPSession(page);
    const y = area.y + 50;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 320, y }] });
    for (let x = 290; x >= 80; x -= 30)
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.getByRole("button", { name: "Баннер 2" }).and(page.locator("[aria-current]")).waitFor();
    await page.getByRole("button", { name: "Баннер 1" }).click();
    await page.getByRole("button", { name: "Баннер 1" }).and(page.locator("[aria-current]")).waitFor();

    await page.getByRole("button", { name: "Обучение и инструкции" }).click();
    const sheet = page.getByRole("dialog", { name: "Обучение и инструкции" });
    await sheet.getByRole("link", { name: "Добавьте товары и услуги" }).waitFor();
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden" });

    for (const [service, expected] of [
      ["TIYIN APPS", ".ta-space h1"],
      ["TIYIN CATALOG", ".cv2"],
      ["TIYIN PAY", ".tb-content h1:text-is('TIYIN PAY')"],
      ["TIYIN DELIVERY", ".tb-content h1:text-is('Доставка')"],
    ]) {
      await page.getByRole("link", { name: new RegExp("^" + service) }).first().click();
      await page.locator(expected).first().waitFor();
      assert.equal(await page.locator(".os-header").count(), 0);
      if (service === "TIYIN APPS") {
        await page.locator(".ta-space").getByRole("button", { name: "Назад", exact: true }).click();
      } else {
        await page.locator(".tb-mobile-header").getByRole("link", { name: "На главную TIYIN OS" }).click();
      }
      await page.waitForURL(preview);
      await page.getByRole("heading", { name: "TIYIN OS", exact: true }).waitFor();
    }
    await page.getByRole("link", { name: /Tamyr Studio/ }).click();
    await page.getByRole("heading", { name: "Tamyr Studio", exact: true }).waitFor();
    await page.getByRole("link", { name: "На главную TIYIN OS", exact: true }).click();
    await page.waitForURL(preview);
    await page.goto(preview + "?state=create");
    await page.getByRole("link", { name: /Создать бизнес/ }).click();
    await page.getByRole("heading", { name: "Новая витрина", exact: true }).waitFor();
    assert.deepEqual(errors, []);

    const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    for (const width of [320, 390, 768, 1440]) {
      await desktop.setViewportSize({ width, height: 900 });
      await desktop.goto(preview);
      await desktop.locator(".os-header").waitFor();
      assert(await desktop.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    const manifest = await (await desktop.request.get(origin + "/manifest.webmanifest")).json();
    assert.deepEqual([manifest.id, manifest.start_url, manifest.scope], ["/dashboard", "/business/os", "/business/"]);
    for (const entry of [manifest.start_url, "/business/launch"]) {
      await desktop.goto(origin + entry);
      await desktop.waitForURL(origin + "/business/os");
      await desktop.getByRole("link", { name: "Войти или создать бизнес" }).waitFor();
    }
    await desktop.getByRole("link", { name: /^TIYIN DELIVERY/ }).click();
    await desktop.waitForURL((url) => url.pathname === "/auth");
    assert.equal(new URL(desktop.url()).searchParams.get("returnTo"), "/business?service=delivery");
    const previousOrderLink = await desktop.request.get(origin + "/business/launch?tab=orders", { maxRedirects: 0 });
    assert.equal(previousOrderLink.headers().location, "/business?tab=orders");
    console.log("PASS: mobile swipe, Telegram insets, service navigation, layout, and signed-out PWA launch from both addresses");
  } finally {
    await browser.close();
  }
}

verify().catch((error) => { console.error(error); process.exitCode = 1; });
