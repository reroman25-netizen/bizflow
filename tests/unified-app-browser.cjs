const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const base = process.env.TIYIN_UNIFIED_URL || "http://127.0.0.1:3002";
const business = {
  id: "10000000-0000-4000-8000-000000000001", slug: "atelier",
  name: "Atelier", city: "Алматы", category: "Товары", listed: true, is_active: true,
};
const product = { id: "p1", business_id: business.id, name: "Постер", price: 3500, is_available: true };
const consumer = { account: null, companies: [business], popular: [], items: [product],
  orders: [], chats: [], balances: [] };

(async () => {
  const manifest = await (await fetch(base + "/manifest.webmanifest")).json();
  assert.deepEqual([manifest.id, manifest.start_url, manifest.scope], ["/dashboard", "/business/launch", "/business/"]);
  for (const icon of manifest.icons) {
    const { width, height } = await require("sharp")(
      Buffer.from(await (await fetch(base + icon.src)).arrayBuffer())
    ).metadata();
    assert.equal(width + "x" + height, icon.sizes);
  }
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox"],
  });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: "block" });
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin === "https://identity.invalid") {
          if (url.pathname.endsWith("/businesses")) return route.fulfill({ json: business });
          if (url.pathname.endsWith("/products")) return route.fulfill({ json: [product] });
          return route.fulfill({ json: [] });
        }
        if (url.origin !== base) return route.abort();
        if (url.pathname === "/api/consumer") return route.fulfill({ json: consumer });
        if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
        return route.continue();
      });
      await page.goto(base);
      const appNavigation = page.getByRole("navigation", { name: "TIYIN" });
      assert.equal(await appNavigation.getAttribute("data-ui-navigation"), "compact");
      assert.equal(await appNavigation.evaluate(el => getComputedStyle(el).borderRadius), "0px");
      await appNavigation.getByRole("button", { name: "Компании" }).click();
      await page.getByRole("searchbox", { name: "Поиск" }).fill("Atelier");
      await page.getByRole("button", { name: /Atelier/ }).filter({ hasText: "Atelier" }).first().click();
      await page.getByRole("link", { name: "Открыть витрину" }).click();
      await page.waitForURL(base + "/company/atelier");
      await page.getByText("Постер", { exact: true }).first().waitFor();
      assert.equal(await appNavigation.count(), 0);
      const productCard = page.locator(".store-card").first();
      assert.equal(await productCard.evaluate(el => getComputedStyle(el).borderRadius), "6px");
      assert.equal(await productCard.locator(".store-open > div").first().evaluate(el => getComputedStyle(el).aspectRatio), "4 / 3");
      await page.getByRole("link", { name: "В TIYIN" }).click();
      await page.waitForURL(base + "/");
      assert.equal(await page.getByRole("searchbox", { name: "Поиск" }).inputValue(), "Atelier");
      await appNavigation.getByRole("button", { name: "Сервисы" }).click();
      await page.getByRole("link", { name: /Кабинет бизнеса/ }).click();
      await page.waitForURL(url => url.pathname === "/auth" && url.searchParams.get("returnTo") === "/business");
      await page.goto(base + "/atelier");
      await page.getByText("Постер", { exact: true }).first().waitFor();
      console.log("PASS Unified App", width, "guest, catalog context, business auth and direct storefront");
      await page.close();
    }
    for (const ownsCompany of [false, true]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      const user = {
        id: "20000000-0000-4000-8000-000000000001", email: "owner@example.test",
        aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {},
      };
      await page.addInitScript(user => localStorage.setItem("sb-identity-auth-token", JSON.stringify({
        user, access_token: "fixture-owner", refresh_token: "fixture-refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      })), user);
      let ownerFilter;
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin === "https://identity.invalid") {
          if (url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
          if (url.pathname === "/rest/v1/businesses") {
            ownerFilter = url.searchParams.get("owner_id");
            return route.fulfill({ json: ownsCompany ? [{ ...business, owner_id: user.id }] : [] });
          }
          return route.fulfill({ json: [] });
        }
        if (url.origin !== base) return route.abort();
        if (url.pathname === "/api/consumer")
          return route.fulfill({ json: { ...consumer, account: { id: user.id, name: "Тест", providers: ["email"] } } });
        if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
        return route.continue();
      });
      await page.goto(base);
      await page.getByRole("navigation", { name: "TIYIN" }).getByRole("button", { name: "Сервисы" }).click();
      await page.getByRole("link", { name: /Кабинет бизнеса/ }).click();
      await page.waitForURL(base + "/business");
      if (!ownsCompany) await page.getByRole("heading", { name: "Новая витрина" }).waitFor();
      else {
        await page.getByRole("button", { name: "Установить приложение" }).waitFor();
        const add = page.getByRole("button", { name: "Добавить", exact: true }).first();
        assert.equal(await add.evaluate(el => getComputedStyle(el).backgroundColor), "rgb(32, 33, 36)");
        assert.equal(await page.getByRole("navigation", { name: "Разделы кабинета" }).getAttribute("data-ui-navigation"), "compact");
      }
      assert.equal(ownerFilter, "eq." + user.id);
      assert.equal(await page.getByRole("navigation", { name: "TIYIN" }).count(), 0);
      await page.getByRole("link", { name: /В TIYIN/ }).click();
      await page.waitForURL(base + "/");
      console.log("PASS Unified App", ownsCompany ? "verified owner" : "authenticated onboarding");
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
