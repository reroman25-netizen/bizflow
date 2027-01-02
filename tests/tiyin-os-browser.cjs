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

    const nav = page.getByRole("navigation", { name: "Разделы кабинета" });
    for (const label of ["Главная", "Финансы", "Входящие", "Профиль"])
      await nav.getByRole("button", { name: new RegExp("^" + label) }).waitFor();
    assert.equal(await page.locator(".os-home").getByText("Установить приложение").count(), 0);
    assert.equal(await page.locator(".os-home").getByText("Требуют внимания").count(), 0);
    const home = () => nav.getByRole("button", { name: "Главная", exact: true }).click();
    await page.getByRole("button", { name: "Профиль пользователя", exact: true }).click();
    await page.getByRole("heading", { name: "Профиль", exact: true }).waitFor();
    await page.getByRole("button", { name: /База клиентов/ }).waitFor();
    await page.getByRole("button", { name: /Аналитика/ }).waitFor();
    await nav.getByRole("button", { name: /^Входящие/ }).click();
    await page.getByRole("group", { name: "Входящие", exact: true }).getByRole("button", { name: "Заказы", exact: true }).waitFor();
    await nav.getByRole("button", { name: "Финансы", exact: true }).click();
    await page.getByRole("heading", { name: "Финансы", exact: true }).waitFor();
    await home();
    assert.match(await page.locator(".os-turnover-amount").innerText(), /19\s700/);
    assert.match(await page.locator(".os-trend").innerText(), /12,8%/);
    for (const [service, expected] of [
      ["TIYIN APPS", ".ta-space h1"],
      ["TIYIN CATALOG", ".cv2"],
      ["TIYIN PAY", ".tb-content h1:text-is('TIYIN PAY')"],
      ["TIYIN DELIVERY", ".tb-content h1:text-is('Доставка')"],
    ]) {
      await page.locator(".os-home").getByRole("button", { name: new RegExp("^" + service) }).first().click();
      await page.locator(expected).first().waitFor();
      assert.equal(await page.locator(".os-header").count(), 0);
      await home();
    }
    for (const name of ["Tamyr", "Forma Studio"]) {
      await page.locator(".os-apps-rail").getByRole("button", { name, exact: true }).click();
      await page.locator(".ta-name").getByText(name, { exact: true }).waitFor();
      await page.locator(".ta-space").getByRole("button", { name: "Назад", exact: true }).click();
      await home();
    }
    await page.locator(".os-apps-rail").getByRole("button", { name: "Создать", exact: true }).click();
    const create = page.getByRole("dialog", { name: "Создать приложение" });
    await create.getByLabel("Название").fill("Пробная витрина");
    await create.getByRole("button", { name: "Создать черновик" }).click();
    await page.locator(".ta-name").getByText("Пробная витрина", { exact: true }).waitFor();
    await page.locator(".ta-space").getByRole("button", { name: "Назад", exact: true }).click();
    await home();
    await page.locator(".os-apps-rail").getByRole("button", { name: "Пробная витрина", exact: true }).waitFor();
    const bounds = await nav.boundingBox();
    assert(bounds.y + bounds.height <= 844 - 22);
    await page.goto(preview + "?state=create");
    await page.locator(".os-shell[style]").waitFor();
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
    const launchOrigin = process.env.TIYIN_OS_LAUNCH_TEST_ORIGIN ?? origin;
    const manifest = await (await desktop.request.get(launchOrigin + "/manifest.webmanifest")).json();
    assert.deepEqual([manifest.id, manifest.start_url, manifest.scope], ["/dashboard", "/business/os", "/business/"]);
    for (const entry of [manifest.start_url, "/business/launch"]) {
      await desktop.goto(launchOrigin + entry);
      await desktop.waitForURL(launchOrigin + "/business/os");
      await desktop.getByRole("link", { name: "Войти или создать бизнес" }).waitFor();
    }
    await desktop.getByRole("link", { name: /^TIYIN DELIVERY/ }).click();
    await desktop.waitForURL((url) => url.pathname === "/auth");
    assert.equal(new URL(desktop.url()).searchParams.get("returnTo"), "/business?service=delivery");
    const previousOrderLink = await desktop.request.get(launchOrigin + "/business/launch?tab=orders", { maxRedirects: 0 });
    assert.equal(previousOrderLink.headers().location, "/business?tab=orders");
    const ownerPage = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    const owner = { id: "10000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {} };
    const business = { id: "20000000-0000-4000-8000-000000000001", owner_id: owner.id,
      name: "Тестовый бизнес", slug: "os-fixture", is_active: true };
    const current = (id, amount, source, days = 1) => ({
      id, total_price: amount, source, created_at: new Date(Date.now() - days * 86400000).toISOString(),
      business_id: business.id, order_code: id, payment_status: "paid",
    });
    const pageCalls = [];
    await ownerPage.addInitScript((user) => {
      Object.defineProperty(navigator, "standalone", { value: true });
      localStorage.setItem("sb-identity-auth-token", JSON.stringify({
        user, access_token: "fixture-user", refresh_token: "fixture-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600,
      }));
    }, owner);
    await ownerPage.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === "https://identity.invalid") {
        if (url.pathname === "/auth/v1/user") return route.fulfill({ json: owner });
        if (url.pathname === "/rest/v1/businesses") return route.fulfill({ json: [business] });
        if (url.pathname === "/rest/v1/orders" && url.searchParams.get("payment_status") === "eq.paid") {
          if (url.searchParams.get("business_id") !== "eq." + business.id) return route.abort();
          const cursor = url.searchParams.get("id");
          pageCalls.push(cursor);
          return route.fulfill({ json: cursor === null
            ? [current("a", 12000, "web"), current("b", 7700, "invoice")]
            : cursor === "gt.b" ? [current("c", 17465, "pwa", 32)] : [] });
        }
        return route.fulfill({ json: [] });
      }
      if (url.pathname === "/api/dashboard/apps") return route.fulfill({ json: [] });
      if (url.origin === launchOrigin && url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
      return route.continue();
    });
    await ownerPage.goto(launchOrigin + manifest.start_url);
    await ownerPage.locator(".os-turnover-amount").filter({ hasText: /19\s700/ }).waitFor();
    assert.deepEqual(pageCalls.slice(0, 3), [null, "gt.b", "gt.c"]);
    assert.match(await ownerPage.locator(".os-trend").innerText(), /12,8%/);
    assert.equal(await ownerPage.locator(".os-home").getByText(business.name, { exact: true }).count(), 0);
    console.log("PASS: unified navigation, scoped paginated turnover, apps, creation, Telegram insets, 320–1440px, and signed-out PWA launch");
  } finally {
    await browser.close();
  }
}

verify().catch((error) => { console.error(error); process.exitCode = 1; });
