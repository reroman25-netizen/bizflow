const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || "/usr/bin/chromium",
    headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, bypassCSP: true });
    page.setDefaultTimeout(12000);
    await page.addInitScript(() => {
      window.Telegram = { WebApp: { initData: "fixture", safeAreaInset: { top: 30, bottom: 16 },
        contentSafeAreaInset: { top: 10, bottom: 4 }, onEvent() {}, offEvent() {} } };
    });
    await page.route("**/*", route => route.request().url().startsWith("http://127.0.0.1:3000/") &&
      route.request().method() === "GET" ? route.continue() : route.abort());
    await page.goto("http://127.0.0.1:3000/design-system/business-preview?state=finance");
    await page.waitForFunction(() => Boolean(window.history.state?.__NA));
    await page.getByRole("navigation").getByRole("button", { name: /^Входящие/ }).click();
    const tabs = page.getByRole("group", { name: "Входящие", exact: true });
    assert.equal(await tabs.getByRole("button", { name: "Все", exact: true }).getAttribute("aria-pressed"), "true");
    await page.getByRole("button", { name: "Открыть DEMO-1048", exact: true }).waitFor();
    if (process.env.INBOX_SCREENSHOT) await page.screenshot({ path: process.env.INBOX_SCREENSHOT });
    await page.getByRole("button", { name: "Фильтры", exact: true }).click();
    await page.getByRole("dialog", { name: "Фильтры" }).getByRole("button", { name: "TIYIN PAY", exact: true }).click();
    await page.getByText("Источник · TIYIN PAY ×", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Открыть DEMO-1048", exact: true }).count(), 0);
    const invoice = page.locator(".inbox-order").first().getByRole("button", { name: /^Открыть TEST/ });
    await invoice.click();
    await page.getByRole("dialog").getByRole("button", { name: "Ещё", exact: true }).click();
    const more = page.getByRole("dialog", { name: "Ещё" });
    await more.getByRole("button", { name: "Скопировать ссылку на счёт" }).waitFor();
    await more.getByRole("button", { name: "Закрыть", exact: true }).click();
    await page.getByText("Источник · TIYIN PAY ×", { exact: true }).click();
    await tabs.getByRole("button", { name: "Заказы", exact: true }).click();
    await page.getByRole("button", { name: "Новые", exact: true }).click();
    const pending = page.getByRole("button", { name: "Открыть DEMO-1048", exact: true });
    await pending.scrollIntoViewIfNeeded();
    const scroll = await page.evaluate(() => window.scrollY);
    await pending.click();
    const review = page.getByRole("dialog", { name: "DEMO-1048", exact: true });
    await review.getByText("Состав заказа", { exact: true }).waitFor();
    await review.getByRole("button", { name: "Развернуть", exact: true }).click();
    assert.equal(await review.getAttribute("data-ui-sheet"), "full");
    assert.ok(await review.locator(".native-panel").evaluate(node => Number.parseInt(getComputedStyle(node).paddingTop)) >= 40);
    await review.getByRole("button", { name: "Проверить оплату", exact: true }).click();
    await page.getByRole("dialog", { name: "Оплата", exact: true }).getByRole("img", { name: "Чек DEMO-1048" }).waitFor();
    await page.getByRole("dialog", { name: "Оплата", exact: true }).getByRole("button", { name: "Закрыть", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(await page.getByRole("button", { name: "Новые", exact: true }).getAttribute("aria-pressed"), "true");
    assert.ok(Math.abs(await page.evaluate(() => window.scrollY) - scroll) < 12);
    await pending.click();
    await page.getByRole("dialog", { name: "DEMO-1048", exact: true }).getByRole("button", { name: "Ещё", exact: true }).click();
    await page.getByRole("dialog", { name: "Ещё" }).getByRole("button", { name: "Архивировать", exact: true }).click();
    await page.getByRole("dialog", { name: "Ещё" }).getByRole("button", { name: "Вернуть из архива", exact: true }).waitFor();
    await page.getByRole("dialog", { name: "Ещё" }).getByRole("button", { name: "Закрыть", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(await pending.count(), 0);
    await page.getByRole("button", { name: "Архив", exact: true }).click();
    await pending.waitFor();
    await page.setViewportSize({ width: 320, height: 700 });
    await tabs.getByRole("button", { name: "Сообщения", exact: true }).click();
    await page.getByText("Пока ничего нет", { exact: true }).waitFor();
    await tabs.getByRole("button", { name: "Уведомления", exact: true }).click();
    await page.getByRole("button", { name: "Настройки уведомлений", exact: true }).click();
    await page.getByText("Пуш-уведомления и звук на телефоне (PWA)", { exact: true }).waitFor();
    console.log("Inbox mobile navigation, archive controls, invoice, receipt and Telegram-safe overlay passed");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
