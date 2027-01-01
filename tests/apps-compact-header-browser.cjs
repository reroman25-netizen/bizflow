const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

const base = process.env.TIYIN_HEADER_URL || "http://127.0.0.1:3011";
const identity = "https://identity.invalid";
const owner = {
  id: "20000000-0000-4000-8000-000000000001", email: "owner@example.test",
  aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {},
};
const business = {
  id: "10000000-0000-4000-8000-000000000001", owner_id: owner.id, slug: "fixture",
  name: "Контрольная компания", city: "Алматы", category: "Товары", is_active: true,
};
const apps = [
  { id: "30000000-0000-4000-8000-000000000001", name: "Titan" },
  { id: "30000000-0000-4000-8000-000000000002", name: "Филиал" },
].map((app) => ({ ...app, business: business.id, shop: true, blocksWorkspace: true, published: 1, revision: 1 }));
const settings = { background: "#fff", accent: "#db4545", padding: 8, gap: 12, nav: "floating", navLabels: true, header: "compact", search: true };
const logo = "/tiyin-mark-light.png";
const studioPath = "/design-system/blocks-studio/catalog-live/data";

async function check(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  page.setDefaultTimeout(10000);
  try {
    const slugs = new Map([[apps[0].id, "titan-shop"], [apps[1].id, null]]);
    await page.addInitScript((user) => {
      localStorage.setItem("sb-identity-auth-token", JSON.stringify({
        user, access_token: "fixture-owner", refresh_token: "fixture-refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      }));
      Object.defineProperty(navigator, "share", { configurable: true, value: async ({ url }) => { window.shared = url; } });
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
        writeText: async (url) => { window.copied = url; },
      } });
    }, owner);
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === identity) {
        if (url.pathname === "/auth/v1/user") return route.fulfill({ json: owner });
        if (url.pathname === "/rest/v1/businesses") return route.fulfill({ json: [business] });
        return route.fulfill({ json: [] });
      }
      if (url.origin !== base) return route.abort();
      const app = apps.find(({ id }) => id === (url.searchParams.get("app") ?? url.searchParams.get("id")));
      if (url.pathname === "/api/dashboard/apps") {
        const action = url.searchParams.get("action");
        if (action === "list") return route.fulfill({ json: apps });
        if (action === "get" && app) return route.fulfill({ json: app });
        if (action === "management" && app) return route.fulfill({ json: {
          ...app, revision: 1, caps: {}, defaults: {}, profile: {}, payments: {}, delivery: {}, bonuses: {},
        } });
      }
      if (url.pathname === "/api/dashboard/storefront-address" && app) {
        if (request.method() === "PUT") slugs.set(app.id, request.postDataJSON().slug);
        return route.fulfill({ json: { slug: slugs.get(app.id) } });
      }
      if (url.pathname === studioPath && app) {
        const catalog = {
          company: { name: app.name, logo: app.name[0], logoImage: logo },
          products: [], services: [], categories: [], media: [], socials: [],
        };
        return route.fulfill({ json: {
          owner: { business, catalog, products: [] }, storefront: catalog,
          plan: { settings, blocks: [] }, published: true, revision: 1,
        } });
      }
      if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
      return route.continue();
    });

    await page.goto(base + "/business");
    await page.getByRole("navigation", { name: "Разделы кабинета" }).getByRole("button", { name: "Сервисы", exact: true }).click();
    await page.getByRole("button", { name: /Мои приложения/ }).click();
    await page.getByRole("button", { name: "Открыть Titan" }).click();
    const dock = page.getByRole("navigation", { name: "Кабинет приложения" });
    const openEditor = () => dock.getByRole("button", { name: "Витрина", exact: true }).click();
    await openEditor();

    const top = page.locator(".ta-app-header");
    const header = page.locator("[data-workspace]:visible .app-header");
    const share = header.getByRole("button", { name: "Поделиться" });
    await top.getByRole("button", { name: "Назад", exact: true }).waitFor();
    await top.getByText("TIYIN APPS", { exact: true }).waitFor();
    await top.locator(".ta-app-logo img").waitFor();
    assert.equal(await page.getByRole("button", { name: "Клиентский предпросмотр" }).count(), 0);
    assert.equal(await page.getByPlaceholder("Поиск по каталогу").count(), 0);
    assert.equal(await page.locator("[data-workspace]:visible").locator("xpath=..").locator(".studio").count(), 0);
    await header.getByRole("button", { name: "Редактировать" }).click();
    await header.getByRole("button", { name: "Вид покупателя" }).waitFor();
    await page.getByRole("navigation", { name: "Меню витрины" }).getByRole("button", { name: "Обзор" }).click();
    await header.getByRole("button", { name: "Вид покупателя" }).click();
    await header.getByRole("button", { name: "Редактировать" }).waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await share.click();
    assert.equal(await page.evaluate(() => window.shared), base + "/titan-shop");

    await dock.getByRole("button", { name: "Управление", exact: true }).click();
    await page.getByRole("button", { name: /Информация о приложении/ }).click();
    const profile = page.getByRole("dialog", { name: "Информация о приложении" });
    await profile.getByRole("textbox", { name: /Короткий адрес витрины/ }).fill("titan-new");
    await profile.getByRole("button", { name: "Сохранить адрес" }).click();
    await profile.getByText("Адрес сохранён.").waitFor();
    await profile.getByRole("button", { name: "Закрыть" }).click();
    await profile.waitFor({ state: "hidden" });
    await openEditor();
    await page.evaluate(() => { Object.defineProperty(navigator, "share", { value: undefined }); });
    await share.click();
    assert.equal(await page.evaluate(() => window.copied), base + "/titan-new");

    await top.getByRole("button", { name: "Titan", exact: true }).click();
    await page.getByRole("dialog", { name: "Мои приложения" }).getByRole("button", { name: /Филиал/ }).click();
    await page.getByRole("dialog", { name: "Мои приложения" }).waitFor({ state: "hidden" });
    await openEditor();
    await top.getByRole("button", { name: "Филиал", exact: true }).waitFor();
    await share.click();
    assert.equal(await page.evaluate(() => window.copied), base + "/apps/" + apps[1].id);
    await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { value: undefined }); });
    await share.click();
    const manualLink = page.getByRole("dialog", { name: "Поделиться" }).getByRole("textbox", { name: "Ссылка на витрину" });
    assert.equal(await manualLink.inputValue(), base + "/apps/" + apps[1].id);
    console.log("PASS compact header, update and storefront switch", width);
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    for (const width of [320, 390]) await check(browser, width);
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
