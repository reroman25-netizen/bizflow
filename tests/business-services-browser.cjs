// Development preview only. Block all external requests and writes.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const base = "http://localhost:3001";
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    for (const width of [320, 390, 768, 1280]) {
      const page = await browser.newPage({
        viewport: { width, height: width === 320 ? 568 : 844 },
        colorScheme: width === 390 || width === 768 ? "dark" : "light",
        reducedMotion: width === 768 ? "reduce" : "no-preference",
        bypassCSP: true,
      });
      page.setDefaultTimeout(20000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", (r) =>
        new URL(r.request().url()).origin === base &&
        r.request().method() === "GET"
          ? r.continue()
          : r.abort(),
      );
      await page.goto(base + "/design-system/business-preview");
      await page.addStyleTag({
        content: "nextjs-portal{display:none!important}",
      });
      const nav = page.locator(
        width < 768 ? ".tb-nav button" : "aside nav button",
      );
      const back = page.locator(".service-back");
      const grid = page.locator(".service-tile");
      const row = (text) =>
        page.locator(".tb-link:visible").filter({ hasText: text }).first();
      const check = async () => {
        assert.deepEqual(errors, []);
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          await page.locator("main").innerText(),
        );
      };
      await page.locator(".workspace-header").waitFor();
      assert.equal(await nav.count(), 4);
      await nav.last().click();
      await grid.first().waitFor();
      assert.equal(await grid.count(), 8);
      const motion = await grid.evaluateAll((cards) =>
        cards.flatMap((c) =>
          c
            .getAnimations({ subtree: true })
            .map((a) => a.effect.getTiming().iterations),
        ),
      );
      assert(motion.every((n) => n === 1));
      if (width === 768) assert.equal(motion.length, 0);
      console.log(width, "finite entrance animations", motion.length);
      for (const label of [
        "Каталог",
        "Витрина",
        "Оплаты",
        "Доставка",
        "Клиенты",
        "Аналитика",
        "Лояльность",
        "Интеллект",
      ]) {
        const tile = grid.filter({ hasText: label });
        await tile.evaluate((e) =>
          e.scrollIntoView({ block: "center", behavior: "instant" }),
        );
        const before = await page.evaluate(() => scrollY);
        await tile.click();
        await back.waitFor();
        await check();
        if (label === "Каталог") {
          assert(
            await page
              .locator(".service-summary .service-art")
              .evaluate((el) => el.getBoundingClientRect().width > 60),
          );
          await page.getByRole("searchbox").fill("abc");
          await page.getByText(/Ничего не найдено/).waitFor();
          await page.getByRole("searchbox").clear();
        }
        if (label === "Оплаты") {
          await page.getByRole("heading", { name: "TIYIN PAY" }).waitFor();
          const contrast = await page
            .locator(".pay-layout .ui-segments")
            .evaluate((el) => {
              function luminance(color) {
                const rgb = color
                  .match(/\d+/g)
                  .slice(0, 3)
                  .map((x) => Number(x) / 255)
                  .map((x) =>
                    x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4,
                  );
                return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
              }
              const bg = luminance(getComputedStyle(el).backgroundColor);
              const fg = luminance(
                getComputedStyle(el.querySelector('[aria-pressed="false"]'))
                  .color,
              );
              return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
            });
          assert(contrast >= 4.5, "Period contrast " + contrast);
          assert.match(
            await page.locator(".pay-layout .tb-amount").innerText(),
            /34\s?500/,
          );
          await page
            .locator(".pay-layout")
            .getByText("День", { exact: true })
            .click();
          await page.getByText(/За период нет/).waitFor();
          await page
            .locator(".pay-layout")
            .getByText("Всё", { exact: true })
            .click();
          for (const name of [
            "Kaspi Pay",
            "Halyk ePay",
            "Freedom Pay",
            "Страница счёта",
            "История оплат",
            "Выставленные счета",
            "Аналитика заказов",
          ]) {
            await row(name).click();
            await page.locator(".pay-layout").waitFor({ state: "detached" });
            await check();
            await back.click();
            await page.locator(".pay-layout").waitFor();
          }
          await page.locator(".pay-actions button").first().click();
          await page.getByRole("dialog").waitFor();
          await page.keyboard.press("Escape");
          await page.getByRole("dialog").waitFor({ state: "detached" });
        }
        if (label === "Доставка") {
          for (const name of ["Яндекс Доставка", "Тарифы для покупателей"]) {
            await row(name).click();
            await check();
            await back.click();
            await row(name).waitFor();
          }
        }
        await back.click();
        await grid.first().waitFor();
        const after = await page.evaluate(() => scrollY);
        assert(
          Math.abs(after - before) < 3,
          label + " " + before + " -> " + after,
        );
      }
      await nav.nth(2).click();
      await page
        .getByRole("heading", { name: "Заказы", exact: true })
        .waitFor();
      await nav.nth(2).click();
      await page.locator(".inbox-tabs button").nth(1).click();
      await page.getByTestId("demo-connect").waitFor();
      assert.equal(await nav.count(), 4);
      await nav.first().click();
      await page.locator(".workspace-header").waitFor();
      await check();
      await page.close();
      console.log("PASS", width);
    }
  } finally {
    await browser.close();
  }
})();
