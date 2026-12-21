const assert = require("node:assert/strict");
module.exports = async ({ routes, get, query, call, req, entry, base, b }) => {
  const { chromium } = require("playwright-core");
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: [
      "--no-sandbox",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
    ],
  });
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 880 },
    hasTouch: true,
  });
  const errors = [];
  ctx.on("page", (page) =>
    page.on("pageerror", (err) => errors.push(err.message)),
  );
  ctx.on("request", (r) => {
    if (/checkout|api\/orders|payments|bonus/.test(r.url()))
      errors.push(r.url());
  });
  ctx.setDefaultTimeout(14000);
  const url = (slug) => base + "/pwa51/" + slug;
  const check = async (slug, input) =>
    fetch(url(slug + "/cart"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  const cart = async (slug, items) => {
    const r = await check(slug, items);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("cache-control"), /no-store/);
    return r.json();
  };
  const snapshot = async () => {
    await query("reset role");
    const rows = [];
    try {
      for (const t of [
        "orders",
        "clients",
        "businesses",
        "business_payment_secrets",
        "tiyin_apps.order_origins",
        "tiyin_apps.services",
      ])
        rows.push(await query("select * from " + t + " order by 1,2"));
    } finally {
      await query("set role service_role");
    }
    return rows;
  };
  const original = await snapshot();
  const coffee = routes.get("coffee"),
    bakery = routes.get("bakery"),
    before = await get(coffee);
  const product = before.products.at(-1),
    line = { id: product.id, quantity: 2 };
  const sum = async (slug) => (await cart(slug, [line])).total;
  const p = await ctx.newPage();
  const visit = async (page, k) => {
    await page.goto(url(k));
    await page.locator(".pw header").waitFor();
  };
  const open = async (page, title) =>
    page
      .locator(".pw-list")
      .getByRole("button", { name: title, exact: true })
      .click();
  const basket = async (page) => {
    await page.bringToFront();
    await page.locator(".pc-cart").click();
  };
  const done = async (page) => {
    await page.locator(".pc-panel").getByText("Вернуться в каталог").click();
    await page.locator(".pc-panel").waitFor({ state: "detached" });
  };
  const count = async (page, n) =>
    page
      .locator(".pc-total")
      .getByText("Итого · " + n + " шт.")
      .waitFor();
  const add = async (page) => page.locator(".pc-panel .pc-main").click();
  const shot = async (page, k) => {
    await page.waitForTimeout(450);
    await page.screenshot({
      path: "docs/pwa52/" + k + ".png",
      animations: "disabled",
    });
  };
  const fit = async (page) =>
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll(".pc-panel")].every(
            (x) => x.scrollWidth <= x.clientWidth + 1,
          ),
      ),
    );
  try {
    assert.equal(await sum("coffee"), 3300);
    assert.equal(await sum("bakery"), 3300);
    assert.equal(await sum("shop"), 0);
    for (const bad of [
      { price: 1 },
      { app: bakery.app },
      { business: b },
      { quantity: 0 },
      { quantity: 1.1 },
      { quantity: -2 },
      { quantity: "2" },
      { quantity: 100 },
      { quantity: null },
      { id: "<script>" },
    ])
      assert.equal((await check("coffee", [{ ...line, ...bad }])).status, 404);
    for (const key of ["info", "salon", "unknown"])
      assert.equal((await check(key, [])).status, 404);
    const remote = async (action, options) => {
      const r = await call(action, options, "two", b);
      assert.ok(r.status < 300);
      return r.data;
    };
    const { id } = await remote("create", {
      name: "Другой бизнес",
      shop: true,
    });
    routes.set("other", { business: b, app: id, enabled: true });
    assert.equal((await check("other", [])).status, 404);
    const [foreign] = await query(
      "select id from products where business_id=$1",
      [b],
    );
    await remote("arrange", { id, expected: [], selected: [foreign.id] });
    await remote("publish", { id, expected: 1 });
    assert.equal(await sum("other"), 0);
    const denied = await cart("coffee", [{ id: foreign.id, quantity: 1 }]);
    assert.deepEqual(denied.items, [{ id: foreign.id, quantity: 1 }]);
    console.log(
      "PASS scope, spoofed price, unavailable, foreign, unlisted, unpublished, invalid quantities",
    );
    const storeKey = "tiyin:pwa:cart:1:" + coffee.business + ":" + coffee.app;
    for (const width of [320, 390, 768, 1280]) {
      await p.setViewportSize({ width, height: 880 });
      await p.emulateMedia({ colorScheme: width === 768 ? "dark" : "light" });
      await visit(p, "shop");
      await fit(p);
      if (width === 390) await shot(p, "shop");
      await p.getByRole("searchbox").fill("несуществующая");
      await p.getByText("Ничего не найдено").waitFor();
      await p.getByRole("searchbox").fill("orbit");
      await open(p, "Сумка Orbit");
      await p.locator(".pc-price em").last().waitFor();
      await fit(p);
      if (width === 390 || width === 768) await shot(p, "detail-" + width);
      await p.getByLabel("Следующее фото").click();
      await p.locator(".pc-panel .pc-step button").last().click();
      await add(p);
      await count(p, 2);
      await fit(p);
      await p
        .locator(".pc-step")
        .getByLabel(/Уменьшить/)
        .click();
      await count(p, 1);
      await p.getByLabel(/Удалить ·/).click();
      await p.getByText("В корзине пока пусто").waitFor();
      await done(p);
      console.log("PASS catalog, search, gallery, add, minus, remove", width);
    }
    await p.setViewportSize({ width: 390, height: 880 });
    await p.route("**/files/**", (r) => r.abort());
    await visit(p, "shop");
    await open(p, "Сумка Orbit");
    await p.waitForFunction(
      () =>
        document.querySelector(".pc-panel") &&
        !document.querySelector(".pc-panel img"),
    );
    await p.unroute("**/files/**");
    await visit(p, "salon");
    await open(p, "Уход и увлажнение");
    assert.equal(await p.locator(".pc-main,.pc-cart").count(), 0);
    await shot(p, "service");
    await visit(p, "info");
    assert.equal(await p.locator(".pc-cart,.pw-list").count(), 0);
    await visit(p, "coffee");
    await shot(p, "catalog");
    await open(p, product.name);
    await add(p);
    await count(p, 1);
    await done(p);
    await open(p, "Флэт уайт");
    await add(p);
    await count(p, 2);
    await shot(p, "cart");
    await p.reload();
    await basket(p);
    await count(p, 2);
    const saved = await p.evaluate(
      (k) => JSON.parse(localStorage.getItem(k)),
      storeKey,
    );
    assert.deepEqual(Object.keys(saved[0]).sort(), ["id", "quantity", "seen"]);
    await visit(p, "other");
    await basket(p);
    await p.getByText("В корзине пока пусто").waitFor();
    await visit(p, "bakery");
    await basket(p);
    await p.getByText("В корзине пока пусто").waitFor();
    await done(p);
    await open(p, product.name);
    await add(p);
    await count(p, 1);
    await visit(p, "coffee");
    await basket(p);
    await count(p, 2);
    const twin = await ctx.newPage();
    await visit(twin, "coffee");
    await basket(twin);
    await count(twin, 2);
    await Promise.all(
      [p, twin].map((t) =>
        t
          .locator(".pc-step")
          .first()
          .getByLabel(/Добавить ещё/)
          .click(),
      ),
    );
    await count(p, 4);
    await count(twin, 4);
    await twin.close();
    await done(p);
    console.log(
      "PASS persistence, app + business isolation and concurrent tabs",
    );
    const e = await ctx.newPage();
    await e.goto(base + entry);
    await e.getByText("Tamyr Coffee", { exact: true }).click();
    await e.locator("nav").getByText("Приложение", { exact: true }).click();
    await e.getByLabel("Клиентский предпросмотр").click();
    await e
      .locator("dialog .pw-list")
      .getByRole("button", { name: product.name })
      .click();
    await add(e);
    await count(e, 1);
    await e.getByText("Демонстрационная корзина").waitFor();
    await basket(p);
    await count(p, 4);
    await done(p);
    await e.goto(base + entry);
    await e.getByText("Tamyr Coffee", { exact: true }).click();
    await e.locator("nav").getByText("Приложение", { exact: true }).click();
    await e.locator(".ta-studio-bar").getByText("Каталог").click();
    await e.getByText("Показ товаров в приложении").click();
    const dlg = e.locator("dialog");
    const edit = async (price, availability) => {
      await e.bringToFront();
      await dlg.getByText(product.name, { exact: true }).first().click();
      await dlg.getByPlaceholder("15000").fill(String(price));
      if (availability)
        await dlg.getByText(/В наличии \(видно на витрине\)/).click();
      const response = e.waitForResponse((r) =>
        r.url().endsWith("/fixture/products"),
      );
      await dlg.getByRole("button", { name: "Сохранить", exact: true }).click();
      assert.equal((await response).status(), 200);
      await dlg.getByRole("searchbox").waitFor();
    };
    await edit(1900, false);
    await basket(p);
    await p.getByText(/Цена изменилась/).waitFor();
    await shot(p, "price");
    await done(p);
    assert.equal(await sum("bakery"), 3800);
    const ids = before.products.map((x) => x.id);
    await req("arrange", {
      id: coffee.app,
      expected: ids,
      selected: ids.slice(0, -1),
    });
    assert.equal(await sum("coffee"), 0);
    assert.equal(await sum("bakery"), 3800);
    await req("arrange", {
      id: coffee.app,
      expected: ids.slice(0, -1),
      selected: ids,
    });
    await edit(1900, true);
    assert.equal(await sum("coffee"), 0);
    assert.equal(await sum("bakery"), 0);
    await basket(p);
    await p.getByText(/Позиция недоступна/).waitFor();
    await count(p, 1);
    await shot(p, "unavailable");
    await p.getByText("Очистить корзину").click();
    await p.getByText("В корзине пока пусто").waitFor();
    await p.evaluate((k) => localStorage.setItem(k, "not-json"), storeKey);
    await p.reload();
    await basket(p);
    await p.getByText(/Повреждённая корзина/).waitFor();
    await p.evaluate(
      (k) =>
        localStorage.setItem(
          k,
          JSON.stringify([{ id: "x", price: 0, quantity: 1 }]),
        ),
      storeKey,
    );
    await p.reload();
    await basket(p);
    await p.getByText("В корзине пока пусто").waitFor();
    await p.evaluate(
      ({ k, id }) =>
        localStorage.setItem(k, JSON.stringify([{ id, quantity: 1, seen: 1 }])),
      { k: storeKey, id: before.products[0].id },
    );
    await p.reload();
    await basket(p);
    await count(p, 1);
    assert.equal(
      (await p.locator(".pc-total b").innerText()).replace(/\D/g, ""),
      "1450",
    );
    coffee.enabled = false;
    assert.equal((await check("coffee", [])).status, 404);
    await p.evaluate(() => window.dispatchEvent(new Event("focus")));
    await p.getByText("Приложение недоступно").waitFor();
    assert.equal((await p.reload()).status(), 404);
    assert.equal(await p.locator(".pw").count(), 0);
    await e.close();
    await query("reset role");
    await query("delete from products where id=$1", [product.id]);
    await query("set role service_role");
    assert.equal(await sum("bakery"), 0);
    assert.deepEqual(await snapshot(), original);
    assert.deepEqual(errors, []);
    console.log(
      "PASS preview isolation, dashboard price, placements, global availability, deletion, clear, corrupt storage, disabled, unchanged financial and order records",
    );
  } catch (e) {
    await p.screenshot({ path: "/tmp/pc-debug.png" });
    console.log(errors);
    throw e;
  } finally {
    await browser.close();
  }
};
