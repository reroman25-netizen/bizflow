const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

const base = process.env.TIYIN_LAYOUT_URL || "http://127.0.0.1:3001";
const app = "837d18ac-c00f-4f45-89b4-d3d30861ec5d";
const business = "b543a526-1093-4d00-ac97-c2953bbe4054";
const root = "/apps/" + app;
const title = "Фильтр для масла";
const item = {
  id: "bd4299d5-317d-4580-83b0-339c28d8eee9", name: title, price: 700, description: "Описание товара",
  available: true, categoryId: "parts", images: [], icon: "🔧",
};
const block = {
  kind: "product", ids: [item.id], title: "Популярное", visible: true,
  layout: "grid", size: "M", radius: 12, ratio: "1:1", gap: 8, showAll: true, actionStyle: "plus",
};
const quote = {
  total: item.price, methods: ["pickup"], payments: ["cash"],
  labels: { pickup: "Самовывоз", cash: "Наличные" }, fees: {},
  pickup: "Ұзын".repeat(40), balance: 0, delivery: 0,
};
const view = (nav) => ({
  name: "TIYIN", products: [item], shop: true, checkout: true, design: {},
  scope: { app, business },
  blocksStudio: {
    plan: {
      settings: { nav, navLabels: true, header: "compact", search: true, background: "#fff", accent: "#db4545", padding: 8, gap: 12 },
      blocks: [
        ...Array.from({ length: 9 }, (_, i) => ({ ...block, id: "block-" + i })),
        { ...block, id: "overview-1", page: "overview", title: "Подборка обзора" },
      ],
    },
    storefront: {
      company: { name: "Витрина", logo: "T" }, products: [item],
      services: [], categories: [{ id: "parts", name: "Запчасти", image: "" }], media: [], socials: [],
    },
  },
});

async function check(browser, width, nav) {
  const height = width === 320 ? 568 : 844;
  const page = await browser.newPage({ viewport: { width, height }, isMobile: width <= 430, hasTouch: width <= 430, serviceWorkers: "block" });
  page.setDefaultTimeout(8000);
  try {
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (url.pathname === root + "/view") return route.fulfill({ json: view(nav) });
      if (url.pathname === root + "/cart") return route.fulfill({ json: {
        items: [{ id: item.id, productId: item.id, quantity: 1, name: title, price: item.price }],
        total: item.price, count: 1,
      } });
      if (url.pathname === root + "/checkout") {
        assert.equal(route.request().postDataJSON().action, "quote");
        return route.fulfill({ json: quote });
      }
      return route.continue();
    });
    await page.goto(base + root);
    const dock = page.getByRole("navigation", { name: "Меню витрины" });
    const tab = (name) => dock.getByRole("button", { name, exact: true });
    const dockY = async () => (await dock.boundingBox()).y;

    await dock.waitFor();
    const firstDock = await dockY();
    assert.equal(await dock.getAttribute("class"), "floating");
    assert.deepEqual(await dock.getByRole("button").allTextContents(), ["Главная", "Обзор", "Корзина", "Профиль"]);
    assert.equal(await tab("Главная").evaluate((node) => getComputedStyle(node).color), "rgb(8, 104, 222)");
    for (const tabName of ["Обзор", "Корзина", "Профиль", "Главная"]) {
      await tab(tabName).click();
      assert.equal(await tab(tabName).getAttribute("aria-current"), "page");
      assert.equal(await dockY(), firstDock, "dock moves on " + tabName);
    }

    assert.equal(await page.getByText("Подборка обзора", { exact: true }).count(), 0);
    await tab("Обзор").click();
    await page.getByText("Подборка обзора", { exact: true }).waitFor();
    await page.getByRole("button", {name: "Запчасти", exact: true}).click();
    assert.equal(await page.getByText("Подборка обзора", { exact: true }).count(), 0);
    await page.getByRole("button", {name: title, exact: true}).first().waitFor();
    await tab("Главная").click();

    const card = page.getByRole("button", { name: title, exact: true }).nth(4);
    await card.scrollIntoViewIfNeeded();
    const anchor = await card.evaluate((el) => ({ y: el.getBoundingClientRect().y, scroll: scrollY }));
    assert(anchor.scroll > 0);
    await card.evaluate((el) => el.click());
    const detail = page.getByRole("dialog");
    await detail.waitFor();
    assert(Math.abs((await card.boundingBox()).y - anchor.y) <= 1);
    await detail.getByRole("button", { name: "Закрыть" }).click();
    await detail.waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => scrollY), anchor.scroll);

    await page.getByRole("button", { name: "В корзину: " + title, exact: true }).first().click();
    await tab("Корзина").click();
    await page.getByRole("button", { name: /Оформить/ }).click();
    await page.getByRole("heading", { name: "Оформление заказа" }).waitFor();
    const panel = page.locator(".pc-panel");
    const form = page.locator(".pc-check");
    const field = form.locator("input[name=name]");
    const confirm = form.getByRole("button", { name: "Подтвердить заказ" });
    const box = await field.boundingBox();
    const bounds = await panel.boundingBox();
    assert(box.x - bounds.x >= 17 && bounds.x + bounds.width - box.x - box.width >= 17);
    assert(await form.evaluate((el) => el.scrollWidth <= el.clientWidth));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    await field.focus();
    await field.fill("Имя покупателя");
    // Reduce the visible height while editing to exercise the overlay's
    // resize and internal scrolling without requiring a software keyboard.
    await page.setViewportSize({ width, height: 380 });
    await confirm.scrollIntoViewIfNeeded();
    const button = await confirm.boundingBox();
    assert(button.y >= 0 && button.y + button.height <= 381);
    assert(await confirm.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }));
    await page.getByRole("button", { name: "Закрыть" }).click();
    await page.locator(".native-dialog").waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => document.documentElement.style.overflow), "");
    console.log("PASS mobile layout", width, nav);
  } finally {
    await page.close();
  }
}

async function checkEditor(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(8000);
  try {
    await page.route("**/*", (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await page.goto(base + "/design-system/blocks-studio");
    const button = (name) => page.getByRole("button", { name, exact: true });
    const dock = page.getByRole("navigation", { name: "Меню витрины" });
    const tab = (name) => dock.getByRole("button", { name, exact: true });
    const ids = () => page.locator("main [data-block-id]").evaluateAll((nodes) => nodes.map((node) => node.dataset.blockId));
    const add = async (title) => {
      await button("Добавить блок").click();
      await button("Добавить Сетка товаров").click();
      const editor = page.getByRole("dialog");
      await editor.getByLabel("Название", { exact: true }).fill(title);
      await editor.getByRole("button", { name: "Сохранить изменения" }).click();
      await editor.waitFor({ state: "hidden" });
    };

    await button("Редактировать").click();
    await button("Вид покупателя").waitFor();
    await tab("Обзор").click();
    await tab("Главная").click();
    const home = await ids();
    assert(home.length > 0);
    await tab("Обзор").click();
    await button("Вид покупателя").waitFor();
    assert.deepEqual(await ids(), []);
    await add("Витрина недели");
    await add("Ещё одна подборка");
    const overview = page.locator("main [data-block-id]");
    const initialOrder = await ids();
    await overview.last().getByRole("button", { name: "Вверх" }).click();
    await overview.first().getByRole("button", { name: "Видимость" }).click();
    const order = initialOrder.toReversed();
    assert.deepEqual(await ids(), order);
    for (const tabName of ["Корзина", "Профиль"]) {
      await tab(tabName).click();
      await button("Вид покупателя").waitFor();
      assert.equal(await button("Добавить блок").count(), 0);
    }
    await tab("Главная").click();
    assert.deepEqual(await ids(), home);
    await tab("Обзор").click();
    assert.deepEqual(await ids(), order);
    await button("Вид покупателя").click();
    assert.deepEqual(await ids(), [order[1]]);
    await page.reload();
    await tab("Обзор").click();
    await page.getByText("Витрина недели", { exact: true }).waitFor();
    assert.deepEqual(await ids(), [order[1]]);
    await button("Редактировать").first().click();
    assert.deepEqual(await ids(), order);
    console.log("PASS overview editor, independent blocks, system pages and reload");
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    for (const [width, nav] of [[320, "fixed"], [390, "none"], [1280, "floating"]]) await check(browser, width, nav);
    await checkEditor(browser);
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
