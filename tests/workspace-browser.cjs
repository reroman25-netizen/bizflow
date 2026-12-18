// Development-only dashboard with synthetic props. No session or writes.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
(async () => {
  const base = "http://localhost:3001";
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    for (const width of [320, 390, 430]) {
      const page = await browser.newPage({
        viewport: { width, height: width === 320 ? 568 : 844 },
        hasTouch: true,
        isMobile: true,
        // Local Next dev HMR uses a websocket blocked by the production policy.
        bypassCSP: true,
      });
      page.setDefaultTimeout(12000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", (r) =>
        new URL(r.request().url()).origin === base &&
        r.request().method() === "GET"
          ? r.continue()
          : r.abort(),
      );
      const check = async () => {
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        assert.deepEqual(errors, []);
      };
      await page.goto(base + "/design-system/business-preview");
      await page.addStyleTag({
        content: "nextjs-portal{display:none!important}",
      });
      const dock = page.locator(".tb-nav");
      await page.locator(".tb-period button").first().tap();
      await page
        .locator(".tb-period button[aria-pressed=true]")
        .first()
        .waitFor();
      await page
        .locator(".tb-link")
        .filter({ hasText: "Новые заказы" })
        .first()
        .tap();
      await page.getByText("Сбросить", { exact: true }).first().waitFor();
      for (const [trigger, title] of [
        ["Посмотреть чек", "Просмотр чека"],
        ["Выставить счёт", "Счёт на оплату"],
      ]) {
        await page.getByRole("button", { name: trigger }).first().tap();
        const dialog = page.getByRole("dialog", { name: title });
        await dialog.waitFor();
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached" });
      }
      await check();
      await dock.getByText("Сервисы").tap();
      await page.getByRole("button", { name: "Профиль и настройки" }).tap();
      await page.locator(".tb-link").filter({ hasText: "Лояльность" }).tap();
      await page.getByText("Назад", { exact: true }).first().waitFor();
      await check();
      await dock.getByText("Главная").tap();
      await page.getByText("Мой QR").tap();
      await page.getByText("Вернуться к редактору витрины").waitFor();
      await check();
      await page.goto(base + "/auth");
      await page.getByText("Продолжить по электронной почте").tap();
      await page.getByText("Получить код").waitFor();
      await page.getByRole("button", { name: "Войти по паролю", exact: true }).tap();
      await page.getByRole("heading",{name:"Вход по паролю"}).waitFor();
      await check();
      await page.close();
      console.log("PASS workspace and auth", width);
    }
  } finally {
    await browser.close();
  }
})();
