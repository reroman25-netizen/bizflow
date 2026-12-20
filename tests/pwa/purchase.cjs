const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
const base = "https://localhost:3433/pwa51/";
(async () => {
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 860 },
    hasTouch: true,
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(5000);
  p.on("pageerror", (e) => console.log(e.message));
  p.on("response", async (r) => {
    if (r.url().endsWith("/checkout") && !r.ok())
      console.log(r.status(), await r.text().catch(() => ""));
  });
  const click = (name) => p.getByRole("button", { name, exact: true }).click(),
    see = (name) => p.getByText(name).first().waitFor();
  const shot = async (name) => {
    await p.waitForTimeout(350);
    await p.screenshot({ path: "docs/apps1/" + name + ".png" });
  };
  try {
    await p.goto(base + "coffee");
    await click("Профиль");
    await click("Получить код");
    await p.getByText("Тестовая почта").click();
    await click("Подтвердить");
    await see("Мои бонусы");
    await click("Закрыть");
    await p
      .locator(".pw-list")
      .getByRole("button", { name: "Флэт уайт", exact: true })
      .click();
    await p.locator(".pc-panel .pc-main").click();
    await click("Оформить заказ");
    await p.getByLabel("Имя", { exact: true }).fill("Алия");
    await p.getByLabel("Телефон", { exact: true }).fill("+77000000000");
    await p.getByLabel("Получение").selectOption("courier");
    await p.getByLabel("Адрес доставки").fill("Тестовый адрес");
    await p.getByLabel("Использовать бонусы").check();
    await shot("checkout");
    await click("Подтвердить заказ");
    await see("Заказ принят");
    const code = await p.locator(".pc-check strong").innerText();
    console.log("PASS checkout", code);
    await shot("receipt");
    await click("Готово");
    await click("Профиль");
    await see(code);
    await shot("history");
    await p.goto(base + "workspace/" + process.env.PWA51_ENTRY);
    await see("Мои приложения");
    await shot("editor");
    await p.goto(base + "control");
    await see(code);
    const order = p.locator("article").filter({ hasText: code });
    for (const label of ["Принять", "Тест оплаты", "Завершить"]) {
      await Promise.all([
        p.waitForEvent("load"),
        order.getByText(label).click(),
      ]);
    }
    await see("done · paid");
    await shot("control");
    await p.goto(base + "coffee");
    await click("Профиль");
    await see(code);
    await see("Оплачено");
    await shot("paid");
    console.log("PASS payment delivery history");
    await p.goto(base + "dashboard");
    await see("Входящие");
    await p.locator(".tb-nav").getByText("Входящие").click();
    await see(code);
    await shot("dashboard");
    console.log("PASS inbox");
  } catch (e) {
    console.error(
      (await p.locator("body").innerText())
        .slice(-550)
        .replace(/\d{6}/g, "***"),
    );
    throw e;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
