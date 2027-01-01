const assert = require("node:assert/strict");
const path = require("node:path");
const { Client } = require("pg");
const { chromium } = require("playwright-core");

const base = "http://127.0.0.1:3000";
const root = base + "/design-system/delivery-test";
const biz = "10000000-0000-4000-8000-000000000001";
const oil = "30000000-0000-4000-8000-000000000001";
const parts = "30000000-0000-4000-8000-000000000002";
const receipt = "60000000-0000-4000-8000-000000000001";

async function run() {
  const db = new Client({ host: path.resolve("../.cache/tiyin-delivery-unified"), port: 3193, user: "postgres", database: "postgres" });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || "/usr/bin/chromium",
    headless: true, args: ["--no-sandbox"] });
  await db.connect();
  let original, originalApp, before;
  try {
    const { rows } = await db.query("select name from businesses where id=$1", [biz]);
    assert.match(rows[0].name, /тест/);
    original = (await db.query("select settings,enabled from tiyin_apps.services where business_id=$1 and app_id=$2 and service='delivery'", [biz, oil])).rows[0];
    originalApp = (await db.query("select settings from tiyin_apps.apps where business_id=$1 and id=$2", [biz, oil])).rows[0].settings;
    before = (await db.query("select pickup,conditions,fee from order_delivery_terms where order_id=$1", [receipt])).rows[0];
    const points = (await db.query("select * from delivery_pickup_points where id=$1", [original.settings.pickupPoint])).rows[0];
    const partsBefore = (await db.query("select delivery_effective_config($1,$2) as config", [biz, parts])).rows[0].config;
    // An existing Yandex choice is kept even while the provider capability is unavailable.
    await db.query("update tiyin_apps.services set settings=settings || '{\"yandex\":true}' where business_id=$1 and app_id=$2 and service='delivery'", [biz, oil]);

    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    page.setDefaultTimeout(15000);
    await page.goto(root);
    await page.getByRole("button", { name: "Управление", exact: true }).click();
    const settings = page.getByRole("button", { name: "Настройки: Titan Oil" });
    await settings.waitFor();
    assert.equal(await page.getByText("Общие настройки курьеров").count(), 0);
    assert.equal(await page.getByRole("button", { name: "Настройки: Titan Parts" }).count(), 1);
    if (process.env.MANAGEMENT_SCREENSHOT) await page.screenshot({ path: process.env.MANAGEMENT_SCREENSHOT });
    await settings.click();
    await page.getByLabel("Стоимость доставки").fill("0");
    await page.getByLabel("Бесплатно от").fill("0");
    await page.getByLabel("Минимальный заказ").fill("");
    await page.getByRole("button", { name: /Адрес и контакты/ }).click();
    await page.getByLabel("Адрес", { exact: true }).fill("Тест · новый адрес");
    await page.getByLabel("Контактный телефон").fill("+77001112255");
    await page.getByLabel("Подъезд или вход").fill("Вход со двора");
    await page.getByLabel("Комментарий для курьера").fill("Тест сохранности точки");
    await page.locator(".leaflet-container").waitFor();
    assert.equal(await page.getByText("Координаты выбраны").count(), 1);
    await page.getByRole("button", { name: "Готово", exact: true }).click();
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    await settings.waitFor();

    const configured = (await db.query("select settings from tiyin_apps.services where business_id=$1 and app_id=$2 and service='delivery'", [biz, oil])).rows[0].settings;
    assert.equal(configured.yandex, true);
    assert.equal(configured.price, original.settings.price);
    assert.equal(configured.courierPrice, 0);
    assert.equal(configured.courierFree, 0);
    assert.equal(configured.courierMinimum, null);
    assert.notEqual(configured.pickupPoint, points.id);
    const config = (await db.query("select delivery_effective_config($1,$2) as config", [biz, oil])).rows[0].config;
    assert.deepEqual(config.conditions, { mode: "fixed", price: 0, minimum: 1200, free: 0 });
    assert.equal(config.pickup.address, "Тест · новый адрес");
    assert.equal(config.pickup.phone, "+77001112255");
    assert.equal(config.pickup.entrance, "Вход со двора");
    assert.equal(config.pickup.comment, "Тест сохранности точки");
    assert.equal(config.pickup.lat, points.lat);
    assert.equal(config.pickup.lng, points.lng);
    assert.deepEqual((await db.query("select * from delivery_pickup_points where id=$1", [points.id])).rows[0], points);
    assert.deepEqual((await db.query("select delivery_effective_config($1,$2) as config", [biz, parts])).rows[0].config, partsBefore);
    assert.deepEqual((await db.query("select pickup,conditions,fee from order_delivery_terms where order_id=$1", [receipt])).rows[0], before);

    await page.goto(root + "?view=app&app=" + oil);
    await page.getByRole("button", { name: "Настройки доставки" }).click();
    assert.equal(await page.getByLabel("Стоимость доставки").inputValue(), "0");
    await page.getByRole("button", { name: /Адрес и контакты/ }).click();
    await page.getByLabel("Адрес", { exact: true }).fill("Изменение без сохранения");
    await page.getByRole("button", { name: "Назад", exact: true }).click();
    await page.getByRole("button", { name: /Тест · новый адрес/ }).waitFor();
    await page.getByRole("switch", { name: "Доставка подключена" }).click();
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    await page.getByRole("button", { name: "Подключить доставку" }).waitFor();
    const disabled = (await db.query("select settings from tiyin_apps.services where business_id=$1 and app_id=$2 and service='delivery'", [biz, oil])).rows[0].settings;
    assert.equal(disabled.courier, false);
    assert.equal(disabled.pickup, false);
    assert.equal(disabled.yandex, true);
    assert.equal(disabled.pickupPoint, configured.pickupPoint);

    await page.goto(root);
    await page.getByRole("button", { name: "Управление", exact: true }).click();
    await page.getByRole("button", { name: "Подключить Titan Oil" }).click();
    await page.getByLabel("Стоимость доставки").waitFor();
    assert.equal(await page.getByLabel("Стоимость доставки").inputValue(), "0");
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    await settings.waitFor();
    const headers = {
      Authorization: "Bearer delivery-stand-owner-2",
      "X-Tiyin-Business": biz, "Content-Type": "application/json",
    };
    const foreign = await fetch(base + "/api/dashboard/apps?action=management&id=" + oil + "&deliveryPoint=1", { headers });
    assert.ok([403, 404].includes(foreign.status));
    const foreignWrite = await fetch(base + "/api/dashboard/apps", {
      method: "POST", headers, body: JSON.stringify({ action: "configure", id: oil, section: "delivery", expected: 0,
        value: { pickup: false, courier: false, yandex: false } }),
    });
    assert.ok([403, 404].includes(foreignWrite.status));
    const mini = await browser.newPage({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
    await mini.addInitScript(() => {
      const original = window.matchMedia.bind(window);
      window.matchMedia = query => query === "(display-mode: standalone)" ?
        new Proxy(original(query), { get: (value, key) => key === "matches" ? true : Reflect.get(value, key, value) }) :
        original(query);
      window.Telegram = { WebApp: { initData: "stand-mode", safeAreaInset: { top: 34, bottom: 16 },
        contentSafeAreaInset: { top: 11, bottom: 8 }, onEvent() {}, offEvent() {} } };
    });
    await mini.goto(root);
    await mini.getByRole("button", { name: "Управление", exact: true }).click();
    await mini.getByRole("button", { name: "Настройки: Titan Oil" }).waitFor();
    assert.equal(await mini.getByRole("button", { name: "Установить приложение" }).count(), 0);
    const header = await mini.locator(".ds-header").evaluate(node => parseInt(getComputedStyle(node).paddingTop));
    assert.ok(header >= 54);
    const dock = await mini.getByRole("navigation", { name: "Доставка" }).evaluate(node => parseInt(getComputedStyle(node).bottom));
    assert.ok(dock >= 32);
    console.log("Delivery management browser and isolation checks passed");
  } finally {
    if (original) {
      await db.query("update tiyin_apps.services set settings=$3,enabled=$4 where business_id=$1 and app_id=$2 and service='delivery'",
        [biz, oil, original.settings, original.enabled]);
      await db.query("update tiyin_apps.apps set settings=$3 where business_id=$1 and id=$2", [biz, oil, originalApp]);
      await db.query("delete from delivery_pickup_points where business_id=$1 and comment='Тест сохранности точки'", [biz]);
    }
    await browser.close();
    await db.end();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
