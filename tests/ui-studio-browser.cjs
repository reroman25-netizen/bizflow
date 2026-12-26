const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

const base = process.env.TIYIN_STUDIO_URL || "http://127.0.0.1:3001";
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    for (const width of [320, 375, 390, 430, 1280]) {
      const page = await browser.newPage({
        viewport: { width, height: width > 700 ? 850 : 812 }, isMobile: width <= 430,
        hasTouch: width <= 430, reducedMotion: width === 320 ? "reduce" : "no-preference",
      });
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.route("**/*", route => new URL(route.request().url()).origin === base
        ? route.continue() : route.abort());
      await page.goto(base + "/design-system");
      const select = name => page.getByRole("navigation", { name: "Разделы UI Studio" })
        .getByRole("button", { name, exact: true }).click();
      for (const name of ["Foundations","Typography","Buttons","Icons","Forms","Cards",
        "Navigation","Overlays","Feedback","Motion","Themes","Playground"]) {
        await select(name);
        await page.getByRole("heading", { name, exact: true }).waitFor();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
      }
      await page.getByRole("button", { name: "Витрина", exact: true }).click();
      await page.getByRole("button", { name: "Тёмная тема" }).click();
      assert.equal(await page.locator(".studio").getAttribute("data-ui-theme"), "dark");
      if (process.env.TIYIN_STUDIO_SHOTS && [390, 1280].includes(width))
        await page.screenshot({ path: process.env.TIYIN_STUDIO_SHOTS + "/studio-" + width + ".png", fullPage: true });

      await select("Overlays");
      const trigger = page.getByRole("button", { name: "Открыть Bottom Sheet" });
      await trigger.click();
      const sheet = page.getByRole("dialog", { name: "Настройки примера" });
      await sheet.getByRole("textbox", { name: "Название" }).fill("Қазақша");
      await page.keyboard.press("Escape");
      await sheet.getByRole("alert").waitFor();
      await sheet.getByRole("button", { name: "Открыть вложенную панель" }).click();
      const nested = page.getByRole("dialog", { name: "Дополнительные настройки" });
      await nested.getByRole("switch").check();
      await nested.getByRole("button", { name: "Вернуться" }).click();
      await nested.waitFor({ state: "hidden" });
      assert.equal(await page.evaluate(() => document.documentElement.style.overflow), "hidden");
      await sheet.getByRole("button", { name: "Выйти без сохранения" }).click();
      await sheet.waitFor({ state: "hidden" });
      assert(await trigger.evaluate(el => el === document.activeElement));

      await select("Buttons");
      await page.getByRole("button", { name: "Сохранить пример" }).click();
      assert(await page.getByRole("button", { name: "Сохранить пример" }).isDisabled());
      await page.getByRole("status").filter({ hasText: "Пример сохранён" }).waitFor();
      assert.deepEqual(errors, []);
      await page.close();
      console.log("PASS UI Studio", width);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
