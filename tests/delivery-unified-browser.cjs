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
    await page.getByText("Titan Oil, Titan Parts", { exact: true }).waitFor();
    await page.getByRole("button", { name: /^Диспетчерская/ }).click();
    await page.getByText("T-101", { exact: true }).waitFor();
    await page.getByText("T-102", { exact: true }).waitFor();
    assert.equal(await page.getByText("T-105", { exact: true }).count(), 0);
    await page.getByLabel("Источник заказа").selectOption({ label: "Titan Parts" });
    await page.getByText("T-102", { exact: true }).waitFor();
    assert.equal(await page.getByText("T-101", { exact: true }).count(), 0);
    await page.getByLabel("Статус", { exact: true }).selectOption({ label: "Доставлено" });
    await page.getByText("T-104", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Управление", exact: true }).click();
    await page.getByRole("button", { name: "Titan Oil", exact: true }).click();
    await page.getByRole("button", { name: "Указать адрес и контакты точки" }).click();
    assert.equal(await page.getByLabel("Адрес точки забора").inputValue(), "Алматы, Абая, 44");
    await page.goto(root + "?view=app&app=30000000-0000-4000-8000-000000000001");
    await page.getByRole("link", { name: "Открыть диспетчерскую" }).click();
    await page.getByText("T-101", { exact: true }).waitFor();
    assert.equal(await page.getByText("T-102", { exact: true }).count(), 0);
    if (process.env.DELIVERY_SCREENSHOT) await page.screenshot({ path: process.env.DELIVERY_SCREENSHOT, fullPage: true });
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
