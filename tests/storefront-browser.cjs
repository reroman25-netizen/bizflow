const assert = require("node:assert/strict");
const { chromium } = require(
  process.env.TIYIN_PLAYWRIGHT_MODULE || "playwright-core",
);
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    for (const width of [390, 320, 768]) {
      const page = await browser.newPage({
        viewport: { width, height: width === 320 ? 568 : 844 },
        hasTouch: true,
        isMobile: true,
        reducedMotion: width === 320 ? "reduce" : "no-preference",
      });
      const errors = [],
        orders = [];
      let docs = 0,
        fail = width === 320;
      page.on("pageerror", (e) => errors.push(e.message));
      page.setDefaultTimeout(6000);
      if (width === 390)
        await page.addInitScript(() => {
          window.events = [];
          window.Telegram = {
            WebApp: {
              initData: "fixture",
              HapticFeedback: {
                selectionChanged: () => events.push("selection"),
                impactOccurred: (x) => events.push(x),
                notificationOccurred: (x) => events.push(x),
              },
              BackButton: {
                show() {},
                hide() {},
                onClick(fn) {
                  window.backAction = fn;
                },
                offClick(fn) {
                  if (window.backAction === fn) window.backAction = null;
                },
              },
            },
          };
        });
      await page.route("**/*", async (r) => {
        const req = r.request(),
          url = new URL(req.url());
        if (url.hostname !== "127.0.0.1") return r.abort();
        if (req.resourceType() === "document") docs++;
        if (
          fail &&
          url.pathname.endsWith("/products") &&
          req.method() === "GET"
        ) {
          fail = false;
          return r.fulfill({
            status: 403,
            headers: { "access-control-allow-origin": "*" },
            json: { message: "fixture" },
          });
        }
        if (
          width === 320 &&
          url.pathname.endsWith("/businesses") &&
          req.method() === "GET"
        ) {
          const response = await r.fetch();
          return r.fulfill({
            response,
            json: (await response.json()).map((b) => ({
              ...b,
              brand_color: "#ffe300",
            })),
          });
        }
        if (url.pathname === "/api/orders") {
          orders.push(req.postDataJSON());
          await new Promise((resolve) => setTimeout(resolve, 250));
          return r.fulfill({ status: 409, json: { error: "Тестовая ошибка" } });
        }
        if (url.pathname.startsWith("/api/")) return r.fulfill({ json: {} });
        return r.continue();
      });
      const button = (name) =>
        page.getByRole("button", { name, exact: true }).first();
      const dialog = page.locator("dialog[open]");
      const closed = () => dialog.waitFor({ state: "detached" });
      const shot = async (name) => {
        await page.waitForTimeout(550);
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        if (width === 390 && process.env.STORE_SHOTS)
          await page.screenshot({
            path: process.env.STORE_SHOTS + "/" + name + ".png",
          });
      };
      await page.goto("http://127.0.0.1:3000/atelier");
      if (width === 320) await button("Повторить").click();
      await button("Вечер в Алматы").waitFor();
      await shot("home");
      await button("Список товаров").tap();
      await shot("list");
      if (width === 320) {
        const last = button("Охра");
        await last.evaluate(el => el.scrollIntoView({ block: "center" }));
        const before = await page.evaluate(() => window.scrollY);
        assert(before > 0);
        await last.tap();
        await dialog.waitFor();
        assert.equal(await page.evaluate(() => window.scrollY), before);
        await page.keyboard.press("Escape");
        await closed();
        assert.equal(await page.evaluate(() => window.scrollY), before);
        await button("Каталог").tap();
        assert.equal(await page.evaluate(() => window.scrollY), 0);
        await button("Магазин").tap();
        assert.equal(await page.evaluate(() => window.scrollY), before);
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      await button("Список товаров").tap();
      await button("Поиск по магазину").tap();
      const field = page.locator("#store-query");
      assert(await field.evaluate((el) => el === document.activeElement));
      await field.fill("Ботаника");
      await button("Ботаника").waitFor();
      assert.equal(await button("Вечер в Алматы").count(), 0);
      await button("Очистить поиск").click();
      await button("Магазин").tap();

      await button("Вечер в Алматы").tap();
      await shot("product");
      if (width === 320)
        assert.equal(
          await page
            .locator(".store-actions>button")
            .first()
            .evaluate((el) => getComputedStyle(el).color),
          "rgb(0, 0, 0)",
        );
      await button("Следующее фото").click();
      await page.getByText("2 / 2", { exact: true }).waitFor();
      if (width === 390) {
        const box = await page.locator(".grip").boundingBox();
        await page.mouse.move(180, box.y + 12);
        await page.mouse.down();
        await page.mouse.move(180, box.y + 265, { steps: 10 });
        await page.mouse.up();
      } else await page.keyboard.press("Escape");
      await closed();
      await button("Добавить в корзину").tap();
      await button("Добавить ещё").tap();
      await button("Уменьшить количество").tap();
      await button("Каталог").tap();
      await shot("catalog");
      await page
        .locator(".store-list button")
        .filter({ hasText: "Постеры" })
        .click();
      await button("Вечер в Алматы").tap();
      if (width === 390) {
        await page.evaluate(() => window.backAction());
        await closed();
        await button("Вечер в Алматы").tap();
      }
      await button("Перейти в корзину").click();
      await shot("cart");
      await page.getByLabel("Ваше имя", { exact: true }).fill("Тест");
      await page.getByLabel("Телефон", { exact: true }).fill("+77000000000");
      await page.locator("#checkout-form input[type=checkbox]").check();
      const submit = page.locator("button[form=checkout-form]");
      await submit.dblclick({ delay: 20 });
      await page.getByText("Тестовая ошибка").waitFor();
      await submit.click();
      await page.getByText("Тестовая ошибка").waitFor();
      assert.equal(orders.length, 2);
      assert.ok(orders[0].requestId);
      assert.equal(orders[0].requestId, orders[1].requestId);
      assert.deepEqual(orders[0].items, [{ productId: "p0", quantity: 1 }]);
      if (width === 768) {
        await page.route("**/api/orders", (r) =>
          r.fulfill({
            json: { orderCode: "TEST-1", orderId: "fixture", totalPrice: 5900 },
          }),
        );
        await submit.click();
        await page.getByText("Заказ TEST-1 принят!").waitFor();
      } else await button("Закрыть").click();
      await closed();
      if (width === 390)
        assert.deepEqual(
          await page.evaluate(() => events.filter((e) => e !== "selection")),
          ["light", "light", "light", "error", "error"],
        );
      assert.equal(docs, 1);
      assert.deepEqual(errors, []);
      console.log("PASS", width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
