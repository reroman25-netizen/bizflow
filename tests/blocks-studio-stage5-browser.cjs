const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { mkdirSync, readFileSync } = require("node:fs");
const { chromium } = require("playwright-core");
const { Client } = require("pg");

const origin = "https://localhost:3445";
const cabinet = "http://127.0.0.1:3008";
const supabase = "http://127.0.0.1:3233";
const db = new Client({ connectionString: "postgresql://postgres@127.0.0.1:55463/blocks_stage3" });
const fixtures = JSON.parse(readFileSync(process.env.BLOCKS_STAGE3_FIXTURE, "utf8"));
const [cafe, fashion, beauty] = ["cafe", "fashion", "beauty"].map((key) =>
  fixtures.businesses.find((business) => business.key === key));
const evidence = process.env.BLOCKS_STAGE5_EVIDENCE;
const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true };
const button = (page, name) => page.getByRole("button", { name, exact: typeof name === "string" });
const heading = (page, name) => page.getByRole("heading", { name, exact: true });
const path = (business) => "/apps/" + business.app;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const screenshot = (page, name) => evidence && page.screenshot({ path: evidence + "/" + name + ".jpg", type: "jpeg", quality: 83 });

async function mailCode(email, send) {
  const latest = async () => (await (await fetch("http://127.0.0.1:8025/api/v1/messages")).json()).messages;
  const old = new Set((await latest()).map((item) => item.ID));
  await send();
  for (let attempt = 0; attempt < 40; attempt++) {
    const mail = (await latest()).find((item) => !old.has(item.ID) && item.To.some((to) => to.Address === email));
    if (mail) {
      const message = await (await fetch("http://127.0.0.1:8025/api/v1/message/" + mail.ID)).json();
      const code = (message.Text + message.HTML).match(/\b\d{6}\b/)?.[0];
      if (code) return code;
    }
    await pause(250);
  }
  throw Error("No OTP delivered to local Mailpit");
}

async function api(context, business, action, data, status = 200) {
  const response = await context.request.post(origin + path(business) + "/" + action, {
    headers: { origin, "x-tiyin-csrf": "1", "x-pwa-app": business.app },
    data,
  });
  assert.equal(response.status(), status, action + ": " + await response.text());
  return response.ok() ? response.json() : null;
}

async function openShop(page, business) {
  const response = await page.goto(origin + path(business));
  assert.equal(response.status(), 200);
  await page.locator(".phone").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
}

async function checkout(page, courier = false) {
  await button(page, "Оформить заказ").click();
  await page.locator('[name="name"]').fill("Покупатель TIYIN");
  await page.locator('[name="phone"]').fill("+7 700 555 10 20");
  if (courier) {
    await page.getByLabel("Получение").selectOption("courier");
    await page.getByLabel("Адрес доставки").fill("Тестовый адрес, Алматы");
  } else {
    await page.getByLabel("Получение").selectOption("pickup");
  }
}

async function buyerLogin(page, context, business, email) {
  await button(page, "Профиль").last().click();
  await button(page.locator(".info"), "Профиль").click();
  await page.getByLabel("Электронная почта").fill(email);
  const code = await mailCode(email, () => button(page, "Получить код").click());
  // An already verified fixture customer card for the loyalty scenario.
  await db.query(`with card as (
    insert into clients(business_id,user_id,name,phone,bonus_balance,bonus_expires_at)
    select $1,id,'Покупатель QARA','+77005551020',600,now()+interval '30 days'
    from auth.users where email=$3 returning id,user_id
  )
  insert into tiyin_apps.registrations(business_id,app_id,actor,client_id)
  select $1,$2,user_id,id from card`, [business.id, business.app, email]);
  await page.getByLabel("Код из письма").fill(code);
  await button(page, "Подтвердить").click();
  for (let i = 0; i < 30; i++) {
    const response = await context.request.post(origin + path(business) + "/check", {
      headers: { origin, "x-tiyin-csrf": "1", "x-pwa-app": business.app }, data: {},
    });
    if (response.ok()) return;
    await pause(150);
  }
  throw Error("Buyer session did not start");
}

async function ownerLogin(page, business) {
  await page.goto(cabinet + "/business");
  await button(page, "Продолжить по электронной почте").click();
  await page.getByPlaceholder("Электронная почта").fill(business.email);
  await page.getByRole("checkbox").first().check();
  const code = await mailCode(business.email, () => button(page, "Получить код").click());
  await page.getByLabel("Код из письма").fill(code);
  await button(page, "Подтвердить код").click();
  await page.waitForFunction(() => Boolean(localStorage.getItem("sb-127-auth-token")));
  return page.evaluate(() => JSON.parse(localStorage.getItem("sb-127-auth-token")).access_token);
}

async function run() {
  await db.connect();
  assert((await db.query("select to_regprocedure('public.blocks_test_uid()') as fixture")).rows[0].fixture);
  const q = async (s, p) => (await db.query(s, p)).rows;
  const variant = randomUUID();
  const size = randomUUID();
  const hoodie = fashion.products[0];
  await q("update products set price=2900,old_price=3500,is_available=true where id=$1", [cafe.products[0]]);
  await q("update clients set phone=null where business_id=$1 and name='Покупатель QARA'", [fashion.id]);
  await q(`insert into tiyin_apps.catalog_product_options(business_id,product_id,available,variants)
    values($1,$2,true,$3) on conflict(business_id,product_id) do update set variants=excluded.variants`, [
    fashion.id, hoodie, {
      parameters: [{ id: randomUUID(), name: "Размер", values: [{ id: size, label: "Размер M" }] }],
      variants: [{ id: variant, values: [size], price: 4200, available: true }],
    },
  ]);

  const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] });
  const buyer = await browser.newContext({ ...mobile, ...(evidence && { recordVideo: { dir: evidence, size: mobile.viewport } }) });
  const merchant = await browser.newContext(mobile);
  const independent = await browser.newContext(mobile);
  try {
    for (const context of [buyer, merchant, independent]) {
      await context.route("**/*", (route) => [origin, cabinet, supabase].includes(new URL(route.request().url()).origin)
        ? route.continue() : route.abort());
    }
    const page = await buyer.newPage();
    page.setDefaultTimeout(12000);
    await openShop(page, cafe);
    await page.locator(".item-card .discount").first().waitFor();
    await button(page, "В корзину: Донер").first().click();
    await button(page, "Корзина").last().click();
    const doner = () => page.locator(".pc-line").filter({ hasText: "Донер" });
    await doner().waitFor();
    await button(page, "Добавить ещё · Донер").click();
    await doner().getByText(/× 2/).waitFor();
    await button(page, "Уменьшить количество · Донер").click();
    await doner().getByText(/× 1/).waitFor();
    await button(page, "Удалить · Донер").click();
    await page.getByText("В корзине пока пусто").waitFor();
    await button(page, "Вернуться в каталог").click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.evaluate(() => scrollTo(0, 180));
    await page.waitForFunction(() => scrollY > 0);
    const savedTop = await page.evaluate(() => scrollY);
    await button(page, "Корзина").last().click();
    await page.getByRole("dialog").waitFor();
    await page.goBack();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert(Math.abs(await page.evaluate(() => scrollY) - savedTop) < 6);
    await button(page, "В корзину: Донер").first().click();
    await page.locator(".cart-bar").waitFor();
    await page.reload();
    await page.locator(".cart-bar").waitFor();
    await openShop(page, fashion);
    assert.equal(await page.locator(".cart-bar").count(), 0);
    const foreign = await api(buyer, fashion, "cart", [{ id: cafe.products[0], quantity: 1 }]);
    assert.equal(foreign.items[0].price, undefined);
    await openShop(page, cafe);
    await page.locator(".cart-bar").click();
    await checkout(page, true);
    await screenshot(page, "01-cafe-delivery");
    await q("update products set price=3100 where id=$1", [cafe.products[0]]);
    const url = origin + path(cafe) + "/checkout";
    const [repriced] = await Promise.all([
      page.waitForResponse((r) => r.url() === url && r.request().postDataJSON().action === "confirm"),
      button(page, "Подтвердить заказ").click(),
    ]);
    const changed = await repriced.json();
    assert.equal(changed.changed, true, JSON.stringify(changed));
    await page.getByText(/Условия изменились/).waitFor();
    await page.getByLabel("Получение").selectOption("courier");
    await page.getByLabel("Адрес доставки").fill("Тестовый адрес, Алматы");
    let lost = false;
    await page.route(url, async (route) => {
      if (!lost && route.request().postDataJSON().action === "confirm") {
        const accepted = await route.fetch();
        assert((await accepted.json()).receipt);
        lost = true;
        return route.abort("connectionreset");
      }
      return route.fallback();
    });
    await button(page, "Подтвердить заказ").click();
    await heading(page, "Заказ принят").waitFor();
    assert(lost);
    const cafeCode = await page.locator(".pc-check strong").first().innerText();
    const [sale] = await q("select o.*,src.app_id from orders o join tiyin_apps.order_origins src on src.order_id=o.id where order_code=$1", [cafeCode]);
    assert.equal(sale.app_id, cafe.app);
    assert.equal(sale.total_price, 3750);
    assert.equal(sale.delivery_fee, 650);
    assert.equal(sale.items[0].price, 3100);
    console.log("PASS cafe cash, courier, quantity/removal, persistence, price refresh, recovered lost confirmation");

    await openShop(page, fashion);
    const email = "buyer-" + randomUUID().slice(0, 8) + "@example.test";
    await buyerLogin(page, buyer, fashion, email);
    await openShop(page, fashion);
    await button(page, "В корзину: Худи").first().click();
    await button(page, "Размер M").click();
    await button(page, /В корзину$/).click();
    await page.locator(".cart-bar").click();
    await page.locator(".pc-line").getByText("Худи · Размер M", { exact: true }).waitFor();
    await checkout(page);
    const before = await api(buyer, fashion, "buyer", { operation: "overview" });
    assert(!JSON.stringify(before).includes(cafeCode));
    assert.equal(before.wallet.balance, 600);
    await page.getByRole("checkbox", { name: /Использовать бонусы/ }).check();
    await screenshot(page, "02-fashion-variant");
    await button(page, "Подтвердить заказ").click();
    await heading(page, "Заказ принят").waitFor();
    const fashionCode = await page.locator(".pc-check strong").first().innerText();
    const [fashionOrder] = await q("select * from orders where order_code=$1", [fashionCode]);
    assert.equal(fashionOrder.total_price, 3600);
    assert.equal(fashionOrder.bonus_spent, 600);
    assert(fashionOrder.client_id);
    assert.equal(fashionOrder.items[0].variantId, variant);
    assert.deepEqual(fashionOrder.items[0].values, ["Размер M"]);
    const overview = await api(buyer, fashion, "buyer", { operation: "overview" });
    assert(JSON.stringify(overview).includes(fashionCode));
    await api(buyer, cafe, "buyer", { operation: "order", id: fashionOrder.id }, 400);
    await api(independent, fashion, "buyer", { operation: "order", id: fashionOrder.id }, 400);
    console.log("PASS fashion variant price/parameters, actual email OTP, isolated history");

    await openShop(page, beauty);
    await page.locator(".services .cta").first().click();
    await button(page, /Купить ·/).click();
    await page.locator(".cart-bar").click();
    await checkout(page);
    await button(page, "Подтвердить заказ").click();
    await heading(page, "Заказ принят").waitFor();
    await screenshot(page, "03-beauty-receipt");
    const serviceCode = await page.locator(".pc-check strong").first().innerText();
    const [serviceOrder] = await q("select * from orders where order_code=$1", [serviceCode]);
    assert.equal(serviceOrder.items[0].id, beauty.products[0]);

    const owner = await merchant.newPage();
    const token = await ownerLogin(owner, cafe);
    const fashionOwner = await independent.newPage();
    const fashionToken = await ownerLogin(fashionOwner, fashion);
    const fashionHeaders = { Authorization: "Bearer " + fashionToken, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
    const markPaid = await fashionOwner.request.patch(supabase + "/rest/v1/orders", {
      headers: { ...fashionHeaders, Prefer: "return=representation" },
      params: { id: "eq." + fashionOrder.id }, data: { payment_status: "paid" },
    });
    assert(markPaid.ok(), await markPaid.text());
    assert.equal((await markPaid.json())[0].payment_status, "paid");
    const award = await fashionOwner.request.post(cabinet + "/api/dashboard/cashback", {
      headers: fashionHeaders, data: { action: "award_order", orderId: fashionOrder.id },
    });
    assert(award.ok(), await award.text());
    assert.equal((await award.json()).awarded, 180);
    const wallet = await api(buyer, fashion, "buyer", { operation: "overview" });
    assert.equal(wallet.wallet.balance, 180);
    const ledger = await q("select type,amount from cashback_transactions where business_id=$1 and order_id=$2 order by type", [fashion.id, fashionOrder.id]);
    assert.deepEqual(ledger, [{ type: "earn", amount: 180 }, { type: "spend", amount: -600 }]);
    console.log("PASS loyalty balance, redeemed bonus, owner cash confirmation and financial ledger");
    const requestId = randomUUID();
    const lines = [{ id: cafe.products[0], quantity: 1 }];
    const fresh = await api(independent, cafe, "checkout", { action: "quote", id: requestId, lines });
    const confirm = { action: "confirm", id: requestId, lines, name: "Тест", phone: "+77005551107",
      pay: "cash", receive: "pickup", comment: "", use: false, stamp: fresh.stamp };
    const [a, b] = await Promise.all([api(independent, cafe, "checkout", confirm), api(independent, cafe, "checkout", confirm)]);
    assert.equal(a.receipt.id, b.receipt.id);
    const auth = { Authorization: "Bearer " + token, "apikey": process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
    const ownerOrders = await owner.request.get(cabinet + "/api/dashboard/apps", {
      headers: { ...auth, "X-Tiyin-Business": cafe.id },
      params: { action: "orders", id: cafe.app },
    });
    assert(ownerOrders.ok(), await ownerOrders.text());
    const orders = await ownerOrders.text();
    assert(orders.includes(cafeCode) && !orders.includes(fashionCode));
    await heading(owner, "Кафе SARY").or(button(owner, "Сервисы").last()).first().waitFor();
    await button(owner, "Сервисы").last().click();
    await button(owner, /Мои приложения/).click();
    await heading(owner, "Мои приложения").waitFor();
    await button(owner, /Кафе SARY/).first().click();
    await owner.getByRole("navigation", { name: "Кабинет приложения" }).getByRole("button", {
      name: "Заказы", exact: true,
    }).click();
    await owner.getByText(new RegExp(cafeCode)).first().waitFor();
    await screenshot(owner, "04-business-orders");
    const move = async (id, status) => {
      const response = await owner.request.patch(supabase + "/rest/v1/orders", {
        headers: { ...auth, Prefer: "return=representation" }, params: { id: "eq." + id }, data: { status },
      });
      assert(response.ok(), await response.text());
      return response.json();
    };
    assert.equal((await move(sale.id, "in_progress"))[0].status, "in_progress");
    assert.equal((await move(a.receipt.id, "cancelled"))[0].status, "cancelled");
    assert.deepEqual(await move(fashionOrder.id, "cancelled"), []);
    const cancelled = await api(independent, cafe, "checkout", { action: "status", id: requestId });
    assert.equal(cancelled.receipt.status, "cancelled");
    console.log("PASS salon priced service, single order on concurrent retry, cabinet listing, status/cancel, cross-company denial");

    await q("update products set is_available=false where id=$1", [cafe.products[0]]);
    try {
      const stale = await api(independent, cafe, "cart", lines);
      assert.equal(stale.items[0].price, undefined);
      await api(independent, cafe, "checkout", { action: "quote", id: randomUUID(), lines }, 409);
    } finally {
      await q("update products set is_available=true,price=2900 where id=$1", [cafe.products[0]]);
    }
    console.log("PASS unavailable product denied at checkout");
  } finally {
    await buyer.close();
    await merchant.close();
    await independent.close();
    await browser.close();
  }
}

module.exports = { ownerLogin };
if (require.main === module) {
  if (evidence) mkdirSync(evidence, { recursive: true });
  run().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => db.end());
}
