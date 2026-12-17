const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const base = "http://localhost:3001";
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    for (const width of [390, 320, 1280]) {
      const page = await browser.newPage({
        viewport: { width, height: 844 },
        bypassCSP: true,
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.setDefaultTimeout(15000);
      await page.route("**/*", (r) =>
        r
          .request()
          .url()
          .startsWith(base + "/") && r.request().method() === "GET"
          ? r.continue()
          : r.abort(),
      );
      await page.addInitScript(() => {
        window.Telegram = {
          WebApp: {
            initData: "test",
            BackButton: {
              show() {},
              hide() {},
              onClick(fn) {
                window.tgBack = fn;
              },
              offClick() {
                delete window.tgBack;
              },
            },
          },
        };
      });
      const load = async (state) => {
        await page.goto(
          base + "/design-system/business-preview?state=" + state,
        );
        await page.addStyleTag({
          content: "nextjs-portal{display:none!important}",
        });
        await page.waitForTimeout(1100);
      };
      await load("finance");
      const nav = page.locator(
        width < 768 ? ".tb-nav button" : "aside nav button",
      );
      const shot = async (name) => {
        await page.waitForTimeout(350);
        assert.deepEqual(errors, []);
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          name,
        );
        if (process.env.CAPTURE)
          await page.screenshot({
            path: "docs/finance/" + name + width + ".png",
          });
      };
      await nav.nth(1).click();
      await page.locator(".fin-chart").waitFor();
      await shot("overview");
      for (const d of ["1Д", "7Д", "90Д", "1Г", "30Д"])
        await page.getByText(d, { exact: true }).click();
      await page.locator(".fin-chart input").press("End");
      await page.emulateMedia({ colorScheme: "dark" });
      await shot("chart");
      await page.emulateMedia({ colorScheme: "light" });
      await page
        .locator(".fin-filters select")
        .last()
        .selectOption("Halyk ePay");
      await page.locator(".fin-filters select").first().selectOption("invoice");
      await shot("filters");
      await page.getByText("История платежей", { exact: true }).click();
      await page.locator(".finance .tb-link").first().waitFor();
      await shot("history");
      await page.locator(".finance .tb-link").first().click();
      await shot("detail");
      await page.evaluate(() => window.tgBack());
      await page.locator("dialog").waitFor({ state: "detached" });
      await page.goBack();
      await page.locator(".fin-banks").waitFor();
      await page.locator(".fin-banks button").first().click();
      await page.locator(".service-back").click();
      await page.locator(".finance .pay-actions button").first().click();
      await page.getByRole("dialog").waitFor();
      await page.keyboard.press("Escape");
      await page.locator("dialog").waitFor({ state: "detached" });
      await page.locator(".finance .tb-menu button").first().click();
      await shot("invoices");
      await page.locator(".service-back").click();
      await nav.nth(2).click();
      await shot("orders");
      if (width < 768)
        assert.equal(await nav.nth(2).locator("b").innerText(), "1");
      await page.locator(".inbox-tabs button").nth(1).click();
      await shot("messages");
      await page.locator(".inbox-tabs button").last().click();
      await shot("alerts");
      await page.evaluate(() => window.tgBack());
      await page
        .getByRole("heading", { name: "Заказы", exact: true })
        .waitFor();
      await nav.last().click();
      await page.locator(".service-grid").waitFor();
      await nav.first().click();
      await page.locator(".workspace-header").waitFor();
      await load("finance-empty");
      await nav.nth(1).click();
      await page.getByText("Нет подтверждённых оплат за период").waitFor();
      await shot("empty");
      console.log("PASS", width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
