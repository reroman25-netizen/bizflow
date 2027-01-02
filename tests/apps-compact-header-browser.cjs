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
].map((app) => ({ ...app, logoUrl: "/tiyin-mark-light.png", business: business.id, shop: true, blocksWorkspace: true, published: 1, revision: 1 }));
const settings = { background: "#fff", accent: "#db4545", padding: 8, gap: 12, nav: "floating", navLabels: true, header: "compact", search: true };
const logo = "/tiyin-mark-light.png";
const fixtureOrder = "40000000-0000-4000-8000-000000000001";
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
        if (["/rest/v1/orders", "/rest/v1/clients"].includes(url.pathname)) {
          assert.equal(url.searchParams.get("business_id"), "eq." + business.id);
          const isOrder = url.pathname.endsWith("/orders");
          if (request.method() === "HEAD") return route.fulfill({
            status: 200, headers: { "Access-Control-Expose-Headers": "Content-Range", "Content-Range": "*/" + (isOrder ? "1" : "2") },
          });
          if (isOrder && !url.searchParams.has("id")) return route.fulfill({ json: [{
            id: fixtureOrder, business_id: business.id, order_code: "TITAN-42",
            client_name: "Асель", client_phone: "+77001234567", total_price: 700, items: [],
            status: "new", payment_status: "paid", created_at: new Date(Date.now() - 60000).toISOString(),
          }] });
        }
        return route.fulfill({ json: [] });
      }
      if (url.origin !== base) return route.abort();
      const app = apps.find(({ id }) => id === (url.searchParams.get("app") ?? url.searchParams.get("id")));
      if (url.pathname === "/api/dashboard/apps") {
        const action = url.searchParams.get("action");
        if (action === "list") return route.fulfill({ json: apps });
        if (action === "get" && app) return route.fulfill({ json: app });
        if (action === "orders" && app) {
          assert.equal(request.headers()["x-tiyin-business"], business.id);
          const orders = app === apps[0] ? [{
            id: "order-1", business_id: business.id, order_code: "TITAN-42", client_name: "Асель",
            client_phone: "+77001234567", items: [], comment: "", status: "new", payment_status: "paid",
            payment_method: "cash", source: "telegram", total_price: 700, created_at: new Date().toISOString(),
          }] : [];
          return route.fulfill({ json: { business: business.id, id: app.id, orders } });
        }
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
      if (url.pathname === "/api/dashboard/inbox") return route.fulfill({ json: {
        origins: [], events: [{ key: "payment:" + fixtureOrder, order_id: fixtureOrder, kind: "payment_paid", at: new Date().toISOString() }],
        marks: {},
      } });
      if (url.pathname === "/api/telegram/managed/settings" && url.searchParams.get("action") === "workspace") {
        assert.equal(url.searchParams.get("businessId"), business.id);
        return route.fulfill({ json: { shops: [
          { ...apps[0], businessId: business.id, botId: 1, username: "FixtureShopBot", channel: "Канал Titan" },
          { ...apps[1], businessId: "other", botId: 2, username: "OtherShopBot", channel: "Чужой канал" },
        ] } });
      }
      if (url.pathname === "/api/dashboard/tracking-links") return route.fulfill({ json: { storefronts: [], links: [] } });
      if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
      return route.continue();
    });

    await page.goto(base + "/business");
    const dock = page.getByRole("navigation", { name: "Разделы кабинета" });
    const navigation = name => dock.getByRole("button", { name: name === "Входящие" ? /^Входящие/ : name, exact: name !== "Входящие" });
    await navigation("OS").waitFor();
    assert.deepEqual((await dock.getByRole("button").allTextContents()).map(label => label.replace(/\d+$/, "").trim()),
      ["Главная", "OS", "Финансы", "Входящие"]);
    assert.equal(await page.getByRole("heading", { name: "Мои приложения", exact: true }).count(), 0);
    await navigation("OS").click();
    await page.getByRole("heading", { name: "Рабочие показатели", exact: true }).waitFor();
    assert.equal(await navigation("OS").locator("svg rect").count(), 3);
    assert.equal(await navigation("OS").locator("svg circle").count(), 1);
    assert.equal(await dock.getByRole("button").evaluateAll(buttons => new Set(buttons.map(b =>
      Math.round(b.getBoundingClientRect().width) + ":" + b.getBoundingClientRect().height)).size), 1);
    await page.getByRole("button", { name: /Клиенты 2/ }).waitFor();
    await page.getByRole("button", { name: /Новые события 1/ }).waitFor();
    await page.getByRole("button", { name: "7 дней", exact: true }).click();
    await page.getByRole("button", { name: /Заказы 1/ }).waitFor();
    await page.getByRole("button", { name: /Оборот 700\s*₸/ }).waitFor();
    await page.getByText("@FixtureShopBot · Канал Titan").waitFor();
    assert.equal(await page.getByText(/Чужой канал/).count(), 0);
    assert.match(await page.getByRole("link", { name: "История" }).getAttribute("href"), /#publications$/);
    if (process.env.TIYIN_OS_CAPTURE && width === 390) {
      await page.screenshot({ path: process.env.TIYIN_OS_CAPTURE, fullPage: true });
    }
    await page.getByRole("button", { name: "Профиль пользователя" }).click();
    await page.getByRole("heading", { name: "Профиль", exact: true }).waitFor();
    await page.getByRole("link", { name: /Данные аккаунта/ }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Сервисы и инструменты" }).count(), 0);
    await navigation("Финансы").click();
    await page.locator(".finance").waitFor();
    await navigation("Входящие").click();
    await page.getByRole("group", { name: "Входящие", exact: true }).waitFor();

    await page.goto(base + "/business?service=apps");
    await page.getByRole("button", { name: "Открыть Titan" }).click();
    const workspace = page.locator(".ta-space");
    const os = page.getByRole("navigation", { name: "Разделы кабинета" });
    const back = () => workspace.getByRole("button", { name: "Назад", exact: true }).click();
    await workspace.locator(".ta-app-logo img").waitFor();
    await os.waitFor({ state: "visible" });
    assert.equal(await page.getByRole("navigation", { name: "Кабинет приложения" }).count(), 0);

    await workspace.getByRole("button", { name: /^Заказы/ }).click();
    await page.getByText("TITAN-42", { exact: true }).waitFor();
    assert.match(page.url(), /view=orders/);
    await page.reload();
    await page.getByText("TITAN-42", { exact: true }).waitFor();
    await os.waitFor({ state: "hidden" });
    await back();
    await workspace.getByRole("button", { name: /^Аналитика/ }).click();
    await page.getByRole("heading", { name: "Аналитика приложения" }).waitFor();
    await workspace.getByText(/700\s*₸/).first().waitFor();
    await back();

    await workspace.getByRole("button", { name: "Вид покупателя", exact: true }).click();
    const header = page.locator("[data-workspace]:visible .app-header");
    await header.getByRole("button", { name: "Редактировать", exact: true }).waitFor();
    await os.waitFor({ state: "hidden" });
    const share = header.getByRole("button", { name: "Поделиться" });
    await share.click();
    assert.equal(await page.evaluate(() => window.shared), base + "/titan-shop");
    await back();

    await workspace.getByRole("button", { name: /Информация о приложении/ }).click();
    const profile = page.getByRole("dialog", { name: "Информация о приложении" });
    await profile.getByRole("textbox", { name: /Короткий адрес витрины/ }).fill("titan-new");
    await profile.getByRole("button", { name: "Сохранить адрес" }).click();
    await profile.getByText("Адрес сохранён.").waitFor();
    await profile.getByRole("button", { name: "Закрыть" }).click();
    await profile.waitFor({ state: "hidden" });

    await workspace.getByRole("button", { name: "Поделиться", exact: true }).click();
    const links = page.getByRole("dialog", { name: "Поделиться" });
    await links.getByRole("button", { name: "Скопировать ссылку" }).click();
    assert.equal(await page.evaluate(() => window.copied), base + "/titan-new");
    await links.getByRole("button", { name: "Закрыть" }).click();
    await workspace.getByRole("button", { name: "Titan", exact: true }).click();
    await page.getByRole("dialog", { name: "Мои приложения" }).getByRole("button", { name: /Филиал/ }).click();
    await workspace.getByRole("button", { name: "Филиал", exact: true }).waitFor();
    await workspace.getByRole("button", { name: /^Заказы/ }).click();
    await page.getByRole("searchbox", { name: "Поиск заказов" }).waitFor();
    assert.equal(await page.getByText("TITAN-42", { exact: true }).count(), 0);
    await back();
    await workspace.getByRole("button", { name: "Редактировать", exact: true }).click();
    await header.getByRole("button", { name: "Вид покупателя", exact: true }).waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log("PASS app context after reload, orders, editor, address and sharing", width);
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
