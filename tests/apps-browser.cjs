const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    for (let width of [390, 320, 1280]) {
      let page = await browser.newPage({ viewport: { width, height: 844 } }),
        errors = [];
      page.on("pageerror", (e) => {
        console.log(e.message);
        errors.push(e.message);
      });
      page.on("request", (r) => {
        if (
          !r.url().startsWith("http://127.0.0.1:3000/") ||
          r.method() !== "GET"
        )
          errors.push(r.url());
      });
      page.setDefaultTimeout(4000);
      await page.goto("http://127.0.0.1:3000/");
      const click = (name) =>
        page.getByText(name, { exact: true }).last().click();
      const label = (name) =>
        page.getByRole("button", { name, exact: true }).first().click();
      const shot = async (name) => {
        await page.waitForTimeout(360);
        assert.deepEqual(errors, []);
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          name,
        );
        if (
          process.env.CAPTURE &&
          (width === 390 || name === "apps" || name === "editor")
        )
          await page.screenshot({ path: "docs/apps/" + name + width + ".png" });
      };
      await page.locator(".appCard").first().waitFor();
      await shot("apps");
      await click("Сервисы");
      await shot("services");
      await click("Мои приложения");
      await label("Создать");
      await shot("create");
      await label("Закрыть");
      await click("Tamyr");
      await shot("home");
      await click("Заказы");
      await shot("orders");
      await click("Приложение");
      await shot("application");
      await click("Редактировать");
      await shot("editor");
      await label("Править Керамика ручной работы");
      await shot("block");
      await page.locator("dialog input").fill("Коллекция лета");
      await click("Готово");
      for (const [t, n] of [
        ["Блоки", "blocks"],
        ["Каталог", "catalog"],
        ["Медиатека", "media"],
        ["Страницы", "pages"],
        ["Меню", "menu"],
      ]) {
        await click(t);
        await shot(n);
        await label("Закрыть");
      }
      await click("Опубликовать");
      await shot("publish");
      await click("Опубликованная версия");
      await page.getByText("Керамика ручной работы").waitFor();
      await click("Закрыть");
      await click("Опубликовать");
      await click("Опубликовать в демо");
      await click("Версии");
      await click("Опубликованная версия");
      await page.getByText("Коллекция лета").waitFor();
      await page.waitForTimeout(1800);
      await shot("shop");
      await click("В корзину");
      await shot("cart");
      await click("К оформлению");
      await shot("payment");
      await click("Оплатить в демо");
      await click("Закрыть");
      await click("Управление");
      await shot("manage");
      for (let t of [
        "Оплата",
        "Доставка",
        "Бонусы",
        "Клиенты",
        "Продвижение",
      ]) {
        await click(t);
        await shot(t);
        await label("Закрыть");
      }
      await page.locator("header div button").click();
      await shot("switch");
      await page.locator("dialog .row").nth(1).click();
      await click("Приложение");
      await label("Предпросмотр");
      await shot("company");
      assert.equal(await page.locator(".clientNav,.buy").count(), 0);
      await page.locator("video").evaluate((v) => v.play());
      await page.locator("video").scrollIntoViewIfNeeded();
      await shot("film");
      await label("Тема");
      await click("Закрыть");
      await shot("dark");
      await label("Назад");
      await label("Создать");
      await page.locator("dialog input").fill("Тест");
      await click("Создать черновик");
      await page.getByRole("button", {name:"Тест", exact: true }).waitFor();
      assert.deepEqual(errors, []);
      console.log("PASS", width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
