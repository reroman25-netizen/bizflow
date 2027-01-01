const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const path = require("node:path");
const { Client } = require("pg");
const { chromium } = require("playwright-core");

const base = "http://127.0.0.1:3000";
const endpoint = base + "/api/dashboard/couriers";
const teamBusiness = "10000000-0000-4000-8000-000000000001";
const seedCourier = "50000000-0000-4000-8000-000000000002";
const sha = value => createHash("sha256").update(value).digest("hex");

function call(owner, suffix = "", method = "GET", data) {
  return fetch(endpoint + suffix, {
    method, headers: { Authorization: "Bearer delivery-stand-owner-" + owner, "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
  });
}

async function run() {
  const db = new Client({ host: path.resolve("../.cache/tiyin-delivery-unified"), port: 3193, user: "postgres", database: "postgres" });
  await db.connect();
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_BIN || "/usr/bin/chromium", headless: true, args: ["--no-sandbox"],
  });
  const created = [];
  let oldRate;
  let archiveOrder;
  try {
    const { rows: [business] } = await db.query("SELECT name FROM businesses WHERE id=$1", [teamBusiness]);
    assert.match(business.name, /тест/);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    page.setDefaultTimeout(15000);
    await page.goto(base + "/design-system/delivery-test");
    await page.getByRole("button", { name: "Курьеры", exact: true }).click();
    await page.getByRole("heading", { name: "Работа курьеров" }).waitFor();
    const earningsResponse = page.waitForResponse(response => response.url().includes("resource=courier-earnings&period=30d"));
    await page.getByLabel("Период заработка").selectOption("30d");
    const team = await (await earningsResponse).json();
    const activeReceipts = team.couriers.find(courier => courier.id === seedCourier);
    assert.ok(activeReceipts.total >= 1000);
    assert.equal(team.total, team.couriers.reduce((sum, courier) => sum + courier.total, 0));
    const foreignHistory = await call(2, "?resource=courier-history&period=30d&courier=" + seedCourier);
    assert.deepEqual((await foreignHistory.json()).rows, []);
    const invalidPeriod = await call(1, "?resource=courier-earnings&period=invalid");
    assert.equal(invalidPeriod.status, 400);
    if (process.env.COURIER_SCREENSHOT) await page.screenshot({ path: process.env.COURIER_SCREENSHOT });

    await page.getByRole("button", { name: "Заработок курьеров" }).click();
    await page.getByRole("heading", { name: "Выполненные доставки" }).waitFor();
    await page.getByText("T-104", { exact: true }).waitFor();
    await page.getByRole("button", { name: /Айнур/ }).click();
    await page.getByText("T-104", { exact: true }).waitFor();
    await page.getByRole("button", { name: /Назад в разделе/ }).click();
    await page.getByRole("button", { name: /Назад в разделе/ }).click();

    await page.getByRole("button", { name: "Добавить курьера", exact: true }).click();
    await page.getByLabel("Имя", { exact: true }).fill("Проверка нового профиля");
    await page.getByLabel("Телефон", { exact: true }).fill("+77001112233");
    await page.getByLabel("Оплата за доставку, ₸").fill("325");
    const createdResponse = page.waitForResponse(response => response.url().endsWith("/api/dashboard/couriers") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.action === "create_courier");
    await page.getByRole("button", { name: "Добавить курьера", exact: true }).click();
    const createdBody = await (await createdResponse).json();
    const id = createdBody.courier.id;
    created.push(id);
    const personal = page.getByLabel("Персональная ссылка");
    await personal.waitFor();
    assert.match(await personal.inputValue(), /^https:\/\/t\.me\/[^?]+\?start=courier_/);
    assert.equal(createdBody.courier.payout_per_delivery, 325);
    assert.equal((await call(2, "", "PATCH", { courierId: id, name: "Чужое изменение" })).status, 404);

    const testCode = "a1b2c3d4e5";
    const claim = async (url) => {
      const token = new URL(url).searchParams.get("start").slice("courier_".length);
      const { rows } = await db.query("SELECT courier_id FROM claim_courier_invite($1,$2,$3)", [sha(token), "12345678", sha(testCode)]);
      return rows;
    };
    assert.equal((await claim(await personal.inputValue()))[0].courier_id, id);
    await page.getByRole("button", { name: "Обновить", exact: true }).click();
    await page.getByRole("button", { name: "Подтвердить код", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Подтверждение курьера" });
    await sheet.getByLabel("Код из Telegram").fill("1111111111");
    await sheet.getByRole("button", { name: "Подтвердить код" }).click();
    await sheet.getByRole("alert").filter({ hasText: "Код неверен" }).waitFor();
    await sheet.getByLabel("Код из Telegram").fill(testCode.slice(0,-1));
    await sheet.getByRole("group", { name: "Буквы кода" }).getByRole("button", { name: "E", exact: true }).click();
    await sheet.getByLabel("Код из Telegram").press("End");
    await sheet.getByLabel("Код из Telegram").press("Backspace");
    await sheet.getByLabel("Код из Telegram").press(testCode.at(-1));
    assert.equal(await sheet.getByLabel("Код из Telegram").inputValue(), testCode);
    await sheet.getByRole("button", { name: "Подтвердить код" }).click();
    await page.getByText("Подключён", { exact: true }).waitFor();
    const confirm = (owner, code, courierId = id) => call(owner, "", "PATCH", { courierId, action: "confirm_invite", confirmationCode: code });
    assert.equal((await confirm(1, testCode)).status, 409);

    const rate = await db.query("SELECT payout_per_delivery FROM business_couriers WHERE id=$1", [seedCourier]);
    oldRate = rate.rows[0].payout_per_delivery;
    assert.equal((await call(1, "", "PATCH", { courierId: seedCourier, payout_per_delivery: 0 })).status, 200);
    assert.equal((await call(1, "", "PATCH", { courierId: seedCourier, payout_per_delivery: -5 })).status, 400);
    const { rows: [unchanged] } = await db.query("SELECT courier_payout FROM deliveries WHERE order_id='60000000-0000-4000-8000-000000000004'");
    assert.equal(unchanged.courier_payout, 1000);

    archiveOrder = randomUUID();
    await db.query("INSERT INTO orders(id,business_id,source,order_code,status) VALUES($1,$2,'web','ARCHIVE-TEST','done')",
      [archiveOrder, teamBusiness]);
    await db.query(`INSERT INTO deliveries(business_id,order_id,provider,status,courier_id,courier_name,courier_payout,delivered_at)
      VALUES($1,$2,'own_courier','delivered',$3,'Проверка нового профиля',325,now())`, [teamBusiness, archiveOrder, id]);
    for (const action of ["Отключить доступ"]) {
      await page.getByRole("button", { name: action, exact: true }).click();
      await page.getByRole("dialog", { name: action }).getByRole("button", { name: action }).click();
    }
    await page.getByText("Доступ отключён", { exact: true }).waitFor();
    const back = page.getByRole("button", { name: /Назад в разделе/ });
    await back.click();
    await page.getByRole("button", { name: "Настройки курьера" }).click();
    await page.getByLabel("Имя", { exact: true }).fill("Проверка редактирования");
    const editResponse = page.waitForResponse(response => response.url().endsWith("/api/dashboard/couriers") &&
      response.request().method() === "PATCH" && response.request().postDataJSON()?.name === "Проверка редактирования");
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    assert.equal((await editResponse).ok(), true);
    await page.getByRole("heading", { name: "Проверка редактирования" }).waitFor();
    await page.getByRole("button", { name: "Настройки курьера" }).click();
    await page.getByRole("button", { name: "Удалить курьера" }).click();
    await page.getByRole("dialog", { name: "Удалить курьера" }).getByRole("button", { name: "Удалить курьера" }).click();
    await page.getByRole("heading", { name: "Работа курьеров" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Профиль: Проверка редактирования" }).count(), 0);
    assert.ok((await db.query("SELECT archived_at FROM business_couriers WHERE id=$1", [id])).rows[0].archived_at);
    const archived = await (await call(1, "?resource=courier-earnings&period=30d")).json();
    assert.deepEqual(archived.couriers.find(courier => courier.id === id),
      { id, name: "Проверка редактирования", count: 1, total: 325, archived: true });
    const kept = await (await call(1, "?resource=courier-history&period=30d&courier=" + id)).json();
    assert.equal(kept.rows[0].order.order_code, "ARCHIVE-TEST");
    assert.equal(kept.rows[0].courier_payout, 325);
    for (const period of ["today", "7d", "30d"]) {
      const item = await (await call(1, "?resource=courier-earnings&period=" + period)).json();
      assert.equal(item.couriers.find(courier => courier.id === id).total, 325);
    }
    await db.query("UPDATE deliveries SET delivered_at=now()-interval '9 days' WHERE order_id=$1 AND business_id=$2",
      [archiveOrder, teamBusiness]);
    for (const period of ["today", "7d", "30d"]) {
      const item = await (await call(1, "?resource=courier-earnings&period=" + period)).json();
      assert.equal(item.couriers.some(courier => courier.id === id), period === "30d");
    }


    const second = await (await call(1, "", "POST", {
      action: "create_courier", name: "Проверка одноразового кода", phone: "+77001114455", payout_per_delivery: 400,
    })).json();
    created.push(second.courier.id);
    assert.equal((await claim(second.invitation)).length, 1);
    assert.equal((await confirm(2, testCode, second.courier.id)).status, 409);
    assert.equal((await db.query("SELECT courier_confirmation_attempts FROM business_couriers WHERE id=$1",
      [second.courier.id])).rows[0].courier_confirmation_attempts, 0);
    for (let i = 0; i < 5; i++) assert.equal((await confirm(1, "1111111111", second.courier.id)).status, 409);
    assert.equal((await confirm(1, testCode, second.courier.id)).status, 409);
    const issue = await (await call(1, "", "PATCH", { courierId: second.courier.id, action: "issue_invite" })).json();
    assert.equal((await claim(second.invitation)).length, 0);
    assert.equal((await claim(issue.invitation)).length, 1);
    assert.equal((await call(1, "", "PATCH", { courierId: second.courier.id, action: "revoke_invite" })).status, 200);
    assert.equal((await confirm(1, testCode, second.courier.id)).status, 409);

    const other = await browser.newPage({ viewport: { width: 320, height: 700 }, isMobile: true });
    await other.goto(base + "/design-system/delivery-test?business=2");
    await other.getByRole("button", { name: "Курьеры", exact: true }).click();
    await other.getByText("Курьеров пока нет").waitFor();
    assert.equal(await other.getByRole("button", { name: "Добавить курьера" }).count(), 1);
    console.log("Couriers browser and API checks passed");
  } finally {
    if (oldRate !== undefined) await db.query("UPDATE business_couriers SET payout_per_delivery=$1 WHERE id=$2", [oldRate, seedCourier]);
    if (archiveOrder) {
      await db.query("DELETE FROM deliveries WHERE business_id=$1 AND order_id=$2", [teamBusiness, archiveOrder]);
      await db.query("DELETE FROM orders WHERE business_id=$1 AND id=$2", [teamBusiness, archiveOrder]);
    }
    if (created.length) await db.query("DELETE FROM business_couriers WHERE business_id=$1 AND id=ANY($2::uuid[])", [teamBusiness, created]);
    await browser.close();
    await db.end();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
