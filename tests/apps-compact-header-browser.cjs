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
    let newBot = false;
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
      if (apps.some(item => url.pathname === "/apps/" + item.id + "/192.png")) {
        return route.fulfill({ path: "public/tiyin-mark-light.png", contentType: "image/png" });
      }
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
      if (url.pathname === "/api/telegram/managed/settings") {
        const action = url.searchParams.get("action");
        const shop = (app, i) => ({ ...app, businessId: business.id, botId: i === 0 ? 1 : newBot ? 2 : null,
          username: i === 0 ? "FixtureShopBot" : newBot ? "BranchBot" : null, channel: i === 0 ? "Канал Titan" : null });
        if (action === "workspace") {
          const shops = apps.map(shop);
          const scoped = url.searchParams.get("businessId");
          if (scoped) {
            assert.equal(scoped, business.id);
            return route.fulfill({ json: { shops: [shops[0], {
              ...apps[1], businessId: "other", botId: 88, username: "OtherShopBot", channel: "Чужой канал",
            }] } });
          }
          return route.fulfill({ json: { shops: app ? shops.filter(item => item.id === app.id) : shops } });
        }
        const scoped = apps.find(item => item.id === url.searchParams.get("appId"));
        if (scoped) {
          assert.equal(url.searchParams.get("businessId"), business.id);
          const index = apps.indexOf(scoped);
          const username = shop(scoped, index).username;
          if (action === "workspace-overview") return route.fulfill({ json: {
            destinations: [], audience: 3, reachable: 4, history: [], enabled: true, miniApp: true,
          } });
          if (action === "profile") return route.fulfill({ json: {
            name: scoped.name, description: "", shortDescription: "", menuLabel: "Открыть магазин", hasPhoto: false,
          } });
          if (action === "commands" && request.method() === "GET") return route.fulfill({ json: { commands: [] } });
          if (request.method() === "POST") return route.fulfill({ json: { ok: true } });
          return route.fulfill({ json: { shop: scoped.name, username, settings: { welcome: { text: "Здравствуйте!" } },
            campaigns: [], audience: 3, reachable: 4 } });
        }
      }
      if (url.pathname === "/api/telegram/managed/connection") {
        const body = request.postDataJSON();
        assert.equal(body.appId, apps[1].id);
        assert.equal(body.businessId, business.id);
        assert.match(body.initData, /auth_date=/);
        return route.fulfill({ json: { telegramVerified: true, launchState: "verified",
          bots: [{ botId: 2, username: "BranchBot", active: false }], canRecover: false } });
      }
      if (url.pathname === "/api/telegram/managed/claim") {
        const body = request.postDataJSON();
        assert.equal(body.appId, apps[1].id);
        assert.equal(body.businessId, business.id);
        assert.equal(body.botId, 2);
        assert.match(body.initData, /auth_date=/);
        newBot = true;
        return route.fulfill({ json: { botId: 2, username: "BranchBot" } });
      }
      if (url.pathname === "/api/dashboard/tracking-links") return route.fulfill({ json: { storefronts: [], links: [] } });
      if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
      return route.continue();
    });

    if (width >= 1024) {
      await page.goto(base + "/business/telegram");
      await page.getByRole("heading", { name: "Выберите приложение" }).waitFor();
      await page.getByRole("button", { name: /Titan/ }).click();
      await page.getByRole("button", { name: /^Бот/ }).click();
      const management = page.getByRole("group", { name: "Управление ботом" });
      await management.waitFor();
      assert.equal(await management.locator("button, a").count(), 6);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.evaluate(() => {
        let onBack;
        window.Telegram = { WebApp: { initData: "auth_date=1798890000&hash=desktop-fixture",
          BackButton: { show() {}, hide() {}, onClick(callback) { onBack = callback; }, offClick() {} } } };
        window.dispatchEvent(new Event("tiyin-telegram-ready"));
        onBack();
      });
      await page.getByRole("button", { name: "Новая публикация" }).waitFor();
      await page.getByRole("button", { name: "Назад", exact: true }).click();
      await page.getByRole("heading", { name: "Выберите приложение" }).waitFor();
      console.log("PASS Telegram workspace and bot settings", width);
      return;
    }

    await page.goto(base + "/business");
    const dock = page.getByRole("navigation", { name: "Разделы кабинета" });
    const navigation = name => dock.getByRole("button", { name: name === "Входящие" ? /^Входящие/ : name, exact: name !== "Входящие" });
    await navigation("OS").waitFor();
    assert.deepEqual(await dock.getByRole("button").evaluateAll(buttons => buttons.map(button =>
      button.title || (button.textContent || "").replace(/\d+$/, "").trim())),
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

    const miniAppProof = "auth_date=1798890000&hash=test-fixture";
    await page.goto(base + "/business?service=apps#tgWebAppData=" + encodeURIComponent(miniAppProof));
    await page.getByRole("button", { name: "Открыть Titan" }).click();
    const workspace = page.locator(".ta-space");
    const os = page.getByRole("navigation", { name: "Разделы кабинета" });
    const back = () => workspace.getByRole("button", { name: "Назад", exact: true }).click();
    await workspace.locator(".ta-app-logo img").waitFor();
    const telegramLink = workspace.getByRole("link", { name: /Telegram Mini App.*Приложение подключено/ });
    await telegramLink.click();
    await page.getByText("@FixtureShopBot", { exact: true }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Выберите приложение" }).count(), 0);
    assert.equal(await page.getByRole("dialog").count(), 0);
    if (width === 390 && process.env.TIYIN_TELEGRAM_CAPTURE) {
      await page.screenshot({ path: process.env.TIYIN_TELEGRAM_CAPTURE, fullPage: true });
    }
    await page.getByRole("button", { name: /^Бот/ }).click();
    await page.getByRole("group", { name: "Управление ботом" }).waitFor();
    await page.getByRole("button", { name: "Приветствие", exact: true }).click();
    assert.equal(await page.getByRole("dialog", { name: "Приветствие" }).getByRole("textbox", { name: "Текст" }).inputValue(), "Здравствуйте!");
    await page.getByRole("dialog", { name: "Приветствие" }).getByRole("button", { name: "Закрыть" }).click();
    await page.getByRole("button", { name: "Назад", exact: true }).first().click();
    await page.getByRole("button", { name: "Новая публикация" }).click();
    await page.getByRole("heading", { name: "Новая публикация" }).waitFor();
    await page.getByRole("button", { name: "Назад", exact: true }).click();
    await page.getByRole("button", { name: "Новая публикация" }).waitFor();
    await page.getByRole("button", { name: "Назад", exact: true }).first().click();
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
    await page.goto(base + "/business/telegram#tgWebAppData=" + encodeURIComponent(miniAppProof));
    await page.getByRole("heading", { name: "Выберите приложение" }).waitFor();
    await page.getByRole("button", { name: /Филиал/ }).click();
    await page.getByRole("button", { name: "Создать Mini App", exact: true }).waitFor();
    await page.getByRole("button", { name: /@BranchBot/ }).click();
    await page.getByText("@BranchBot", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Новая публикация", exact: true }).waitFor();
    await page.getByRole("button", { name: "Назад", exact: true }).click();
    await page.getByRole("heading", { name: "Выберите приложение" }).waitFor();
    await page.goto(base + "/business/telegram/" + apps[0].id + "/1?from=apps&section=notifications");
    await page.waitForURL(/\/business\/telegram\?app=.*section=notifications/);
    await page.getByRole("dialog", { name: "Уведомления" }).waitFor();
    const csp = (await page.request.get(base + "/business/telegram")).headers()["content-security-policy"];
    assert.match(csp, /https:\/\/telegram\.org\/js\/telegram-web-app\.js/);
    console.log("PASS OS, app workspace, Telegram connections and navigation", width);
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    for (const width of [320, 390, 1280]) await check(browser, width);
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
