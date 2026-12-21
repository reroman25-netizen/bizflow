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
  const tap = (name) => p.getByText(name, { exact: true }).last().click();
  const sheet = p.locator("dialog");
  const shot = async (name) => {
    await p.waitForTimeout(350);
    await p.screenshot({ path: "docs/apps1/" + name + ".png" });
  };
  try {
    await p.goto(base + "workspace/" + process.env.PWA51_ENTRY);
    await tap("Создать приложение");
    await sheet.locator("input").fill("Alma Coffee");
    await tap("Создать черновик");
    await p.locator(".ta-name").waitFor();
    await p.locator("nav").getByText("Приложение", { exact: true }).click();
    await p.locator(".ta-studio-bar").getByText("Каталог").click();
    await p.getByText("Показ товаров в приложении").click();
    await sheet.getByRole("searchbox").fill("Капучино");
    await sheet.getByText("Показать", { exact: true }).first().click();
    await sheet.getByText("Скрыть", { exact: true }).first().waitFor();
    await p.getByLabel("Закрыть").click();
    await sheet.waitFor({ state: "detached" });
    await p.locator(".pw-edbar").last().getByText("Товар",{exact:true}).click();
    await p.locator("dialog").getByText("Взять из каталога").click();
    await sheet.getByText(/Капучино/).first().click();
    await sheet.getByText(/Добавить на витрину · 1/).click();
    await tap("Сохранить черновик");
    await p.getByText("Сохранено · версия 2").waitFor();
    await tap("Опубликовать");

    await tap("Опубликовать версию");
    await sheet.waitFor({ state: "detached" });
    await p.locator("nav").getByText("Управление").click();
    await tap("Ссылки и QR");
    const link = await sheet.locator("a").getAttribute("href");
    assert.ok(link.startsWith(base + "a"));
    await shot("qr");
    await p.goto(link);
    await p
      .locator(".pw-cell")
      .getByRole("button", { name: "Капучино", exact: true })
      .first()
      .click();
    await p.locator(".pc-panel .pc-main").click();
    await tap("Оформить заказ");
    await p.getByLabel("Имя", { exact: true }).fill("Гость");
    await p.getByLabel("Телефон", { exact: true }).fill("+77000000000");
    let lost = false;
    await p.route("**/checkout", async (route) => {
      if (!lost && route.request().postDataJSON().action === "confirm") {
        lost = true;
        await route.fetch();
        return route.abort();
      }
      return route.continue();
    });
    await tap("Подтвердить заказ");
    await p.getByText("Заказ принят").waitFor();
    const code = await p.locator(".pc-check strong").innerText();
    assert.ok(lost);
    console.log(
      "PASS UI create, catalog, publish, QR, guest lost response",
      code,
    );
    const manifest = await (
      await ctx.request.get(link + "/manifest.webmanifest")
    ).json();
    assert.equal(manifest.name, "Alma Coffee");
    assert.equal(manifest.start_url, new URL(link).pathname);
    for (const icon of manifest.icons)
      assert.ok((await ctx.request.get(new URL(icon.src, link).href)).ok());
    await p.goto(base + "dashboard");
    await p.locator(".tb-nav").getByText("Сервисы").click();
    await p.locator(".service-tile").getByText("Мои приложения").click();
    await p.getByLabel("Открыть Alma Coffee").last().click();
    await p.locator(".tb-nav").getByText("Заказы").click();
    const card = p.locator(".ui-order").filter({ hasText: code });
    await card.waitFor();
    await shot("app-orders");
    await card.locator("select").first().selectOption("in_progress");
    await card.getByText("Тест оплаты").click();
    await card.getByText("Тест оплаты").waitFor({ state: "detached" });
    await card.locator("select").first().selectOption("done");
    await p.waitForTimeout(600);
    await p.goto(link);
    await p.locator(".pc-cart").click();
    await tap("Последний заказ");
    await p.getByText(/Выполнен · Оплачен/).waitFor();
    console.log(
      "PASS scoped order, owner completion, private guest status and manifest",
    );
  } catch (e) {
    console.error((await p.locator("body").innerText()).slice(-480));
    throw e;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
