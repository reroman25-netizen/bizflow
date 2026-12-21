const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
(async () => {
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    for (const width of [390, 320, 1280]) {
      const base = process.env.STATIC
        ? "http://127.0.0.1:3000"
        : "http://127.0.0.1:3001";
      const p = await browser.newPage({
        bypassCSP: !process.env.STATIC,
        viewport: { width, height: 844 },
        colorScheme: width === 320 ? "dark" : "light",
      });
      p.setDefaultTimeout(5200);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.route("**/*", (r) =>
        r
          .request()
          .url()
          .startsWith(base + "/") && r.request().method() === "GET"
          ? r.continue()
          : r.abort(),
      );
      await p.goto(
        base +
          "/design-system/business-preview" +
          (process.env.STATIC ? "/" : "") +
          "?tab=services",
      );
      if (!process.env.STATIC)
        await p.addStyleTag({
          content: "nextjs-portal{display:none!important}",
        });
      const tap = (t) => p.getByText(t, { exact: true }).last().click();
      const btn = (t) =>
        p.getByRole("button", { name: t, exact: true }).first().click();
      const nav = (t) =>
        p.locator(".ta-dock").getByText(t, { exact: true }).click();
      const shot = async (name) => {
        await p.waitForTimeout(450);
        assert.deepEqual(errors, []);
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          name,
        );
        if (
          process.env.CAPTURE &&
          (width === 390 || ["list", "design"].includes(name))
        )
          await p.screenshot({ path: "docs/apps/3a/" + name + width + ".png" });
      };
      await p.locator(".service-tile").first().waitFor();
      await shot("services");
      await tap("Мои приложения");
      await shot("list");
      await tap("Tamyr");
      await shot("home");
      assert.equal(await p.locator(".tb-nav").count(), 1);
      await nav("Заказы");
      await shot("orders");
      assert.equal(await p.locator("#business-order-notifications").count(), 0);
      assert.equal(await p.getByText(/tiyinapp_bot/).count(), 0);
      await tap("Посмотреть чек");
      await shot("receipt");
      await btn("Закрыть");
      await p.locator("dialog").waitFor({ state: "detached" });
      await p.getByLabel("Поиск заказов").fill("1047");
      assert.equal(await p.getByText(/DEMO-1048/).count(), 0);
      await p.getByLabel("Поиск заказов").fill("");
      await tap("Счета");
      assert.equal(await p.getByText(/DEMO-1048/).count(), 0);
      await tap("Все");
      await nav("Приложение");
      await shot("design");
      await tap("Добавить блок");
      await shot("blocks");
      await tap("Товары");
      await tap("Листать");
      await tap("Маленькие");
      await p
        .locator("dialog input:not([type=checkbox])")
        .fill("Коллекция весны");
      await tap("Создать и наполнить");
      await btn("Закрыть");
      await tap("Коллекция весны");
      await p.locator("dialog input[type=checkbox]").uncheck();
      await tap("Сохранить");
      await shot("collection");
      await tap("Опубликовать");
      await shot("publish");
      await tap("Опубликовать в демо");
      await nav("Управление");
      await shot("manage");
      await p.locator(".ta-name").click();
      await shot("switch");
      await tap("Forma Studio");
      await nav("Заказы");
      assert.equal(await p.getByText(/DEMO-1048/).count(), 0);
      await nav("Приложение");
      await btn("Клиентский предпросмотр");
      await shot("client");
      await btn("Закрыть");
      await p.locator("dialog").waitFor({ state: "detached" });
      await p.evaluate(() => history.back());
      await p.locator(".ta-space .finance").waitFor();
      await btn("Назад");
      await p.locator(".ta-space .tb-primary").click();
      await shot("create");
      await p.locator("dialog input").fill("Весна");
      await tap("Создать черновик");
      await p.getByText("Весна", { exact: true }).waitFor();
      await btn("Назад");
      await btn("Назад");
      await p.locator(".service-tile").first().waitFor();
      assert.deepEqual(errors, []);
      console.log("PASS", width);
      await p.close();
    }
  } finally {
    await browser.close();
  }
})();
