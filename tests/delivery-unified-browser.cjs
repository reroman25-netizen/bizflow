const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_BIN || "/usr/bin/chromium",
    headless: true,
    args: ["--no-sandbox"],
  });
  try {
    const root = "http://127.0.0.1:3000/design-system/delivery-test";
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    page.setDefaultTimeout(12000);
    await page.goto(root);
    const order = (code) => page.getByRole("button", { name: new RegExp("^Подробнее: " + code) });
    const sources = page.getByRole("group", { name: "Источник заказа" });
    const statuses = page.getByRole("group", { name: "Статус доставки" });
    await order("T-101").waitFor();
    await order("T-102").waitFor();
    assert.equal(await page.getByRole("navigation", { name: "Доставка" }).getByRole("button").count(), 3);
    assert.equal(await page.getByRole("button", { name: "Диспетчерская", exact: true }).getAttribute("aria-current"), "page");
    assert.equal(await order("T-105").count(), 0);
    await page.getByRole("img", { name: /Заказы по интервалам/ }).waitFor();
    const overview = page.waitForResponse(response => response.url().includes("resource=dispatch-overview&period=week"));
    await page.getByLabel("Период обзора").selectOption("week");
    assert.equal((await overview).ok(), true);
    if (process.env.DELIVERY_SCREENSHOT) await page.screenshot({ path: process.env.DELIVERY_SCREENSHOT });
    await order("T-101").click();
    await page.getByRole("dialog", { name: "T-101" }).getByText("Доставка", { exact: false }).first().waitFor();
    await page.getByRole("dialog", { name: "T-101" }).getByRole("button", { name: "Закрыть" }).click();
    await page.getByRole("button", { name: "Назначить", exact: true }).first().click();
    const picker = page.getByRole("dialog", { name: "Назначить курьера" });
    await picker.getByText("Рекомендуем").waitFor();
    await picker.getByRole("button", { name: "Закрыть" }).click();
    await sources.getByRole("button", { name: "TIYIN PAY" }).click();
    await order("T-145").waitFor();
    assert.equal(await order("T-101").count(), 0);
    await sources.getByRole("button", { name: "Titan Parts" }).click();
    await order("T-102").waitFor();
    assert.equal(await order("T-101").count(), 0);
    await statuses.getByRole("button", { name: "Завершённые" }).click();
    await order("T-104").waitFor();
    await page.getByRole("button", { name: "Карта", exact: true }).click();
    const map = page.getByRole("dialog", { name: "Карта доставок" });
    await map.locator(".leaflet-container").waitFor();
    assert.ok((await map.locator(".ds-map-dialog").boundingBox()).height > 600);
    await map.getByRole("button", { name: "К списку" }).click();
    assert.equal(await statuses.getByRole("button", { name: "Завершённые" }).getAttribute("aria-pressed"), "true");
    assert.equal(await sources.getByRole("button", { name: "Titan Parts" }).getAttribute("aria-pressed"), "true");
    await order("T-104").waitFor();
    await page.getByRole("button", { name: "Управление", exact: true }).click();
    await page.getByRole("button", { name: "Titan Oil", exact: true }).click();
    await page.getByRole("button", { name: "Указать адрес и контакты точки" }).click();
    assert.equal(await page.getByLabel("Адрес точки забора").inputValue(), "Алматы, Абая, 44");
    await page.goto(root + "?view=app&app=30000000-0000-4000-8000-000000000001");
    await page.getByRole("link", { name: "Открыть диспетчерскую" }).click();
    await order("T-101").waitFor();
    assert.equal(await order("T-102").count(), 0);
    await page.setViewportSize({ width: 320, height: 700 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const last = await page.locator(".ds-order").last().boundingBox();
    const dock = await page.getByRole("navigation", { name: "Доставка" }).boundingBox();
    assert.ok(last.y + last.height < dock.y, "The floating menu leaves the last card reachable");
    const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await desktop.goto(root + "?business=2");
    await desktop.getByRole("button", { name: "Управление", exact: true }).click();
    await desktop.getByRole("button", { name: "Подключить", exact: true }).click();
    await desktop.getByRole("button", { name: "Отдельная витрина", exact: true }).waitFor();
    assert.equal(await desktop.getByRole("button", { name: "Titan Oil", exact: true }).count(), 0);
    console.log("Mobile and desktop delivery browser checks passed");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
