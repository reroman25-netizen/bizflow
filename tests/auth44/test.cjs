const assert = require("node:assert/strict");
const sleep = (n) => new Promise((r) => setTimeout(r, n));
module.exports = async ({ q, origin, legacy, fixture, a, b, x, y, z }) => {
  const { actors, orders, clients } = fixture;
  const snapshot = async () => {
    const out = {};
    for (const table of [
      "clients",
      "orders",
      "cashback_transactions",
      "order_access_grants",
      "deliveries",
      "tiyin_apps.order_origins",
    ])
      out[table] = await q("select * from " + table + " order by 1");
    return out;
  };
  const before = await snapshot();
  const browser = await require("playwright-core").chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: [
      "--no-sandbox",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
    ],
  });
  try {
    const device = () =>
      browser.newContext({
        ignoreHTTPSErrors: true,
        viewport: { width: 390, height: 880 },
        hasTouch: true,
      });
    const first = await device(),
      second = await device();
    const p = await first.newPage();
    p.setDefaultTimeout(12000);
    p.on("pageerror", (e) =>
      console.error("browser error", e.message.slice(0, 130)),
    );
    const visit = (k) => p.goto(origin + "/auth43/" + k);
    const post = async (ctx, key, action, data = {}, headers = {}) => {
      const r = await ctx.request.post(
        origin + "/auth43/" + key + "/" + action,
        { data, headers: { origin, "x-tiyin-csrf": "1", ...headers } },
      );
      assert.equal(r.headers()["cache-control"].includes("no-store"), true);
      if (!r.ok()) {
        assert.equal(r.status(), 403);
        return null;
      }
      return r.json();
    };
    const call = (k, operation = "overview", args = {}, ctx = first) =>
      post(ctx, k, "buyer", { operation, ...args });
    const login = async (key, user = "demo", ctx = first) => {
      await sleep(1600);
      const t = await post(ctx, key, "start", { email: user + "@example.org" });
      assert.ok(t?.testCode, "otp " + user);
      assert.ok(
        (await post(ctx, key, "finish", { state: t.state, code: t.testCode }))
          ?.ok,
        "login " + key,
      );
    };
    const shot = async (name, text) => {
      await p.getByText(text, { exact: false }).first().waitFor();
      await sleep(350);
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await p.screenshot({
        path: "docs/auth44/" + name + ".png",
        fullPage: true,
        animations: "disabled",
      });
    };
    const wallet = async (k, amount) => {
      const data = await call(k);
      assert.equal(data?.wallet?.balance, amount);
      return data;
    };
    const denied = async (k) => assert.equal(await call(k), null);
    await visit("coffee");
    await shot("guest", "Гостевой просмотр");
    await denied("coffee");
    await p.getByRole("button", { name: "Войти в Tamyr Coffee" }).click();
    await p.getByText("Получить код").click();
    await p.locator(".hint").click();
    await p.getByRole("button", { name: "Подтвердить", exact: true }).click();
    await shot("coffee", "TC-204");
    const coffee = await wallet("coffee", 3500);
    assert.deepEqual(coffee.orders.map((o) => o.order_code).sort(), [
      "TC-204",
      "TC-205",
    ]);
    assert.ok(!JSON.stringify(coffee).includes("hidden"));
    const detail = await call("coffee", "order", { id: orders["TC-205"] });
    assert.equal(detail.delivery_status, "delivered");
    assert.equal(detail.bonus_spent, 50);
    assert.equal(detail.bonus_earned, 100);
    for (const code of [
      "TB-451",
      "FS-820",
      "GUEST",
      "OTHER",
      "NO-GRANT",
      "REVOKED",
      "OLD",
    ])
      assert.equal(await call("coffee", "order", { id: orders[code] }), null);
    for (const field of [
      "business_id",
      "client_id",
      "app_id",
      "customer_id",
      "actor",
      "order_id",
    ])
      assert.equal(await call("coffee", "overview", { [field]: b }), null);
    assert.equal(await call("coffee", "cancel"), null);
    assert.equal(
      await post(
        first,
        "coffee",
        "buyer",
        { operation: "overview" },
        { authorization: "Bearer " + legacy },
      ),
      null,
    );
    console.log(
      "PASS guest, confirmed history, grant and source, detail, duplicate grants, deny unrelated IDs and old JWT",
    );
    await login("bakery");
    await visit("bakery");
    await shot("connect", "Подключить профиль");
    assert.deepEqual(await call("bakery"), { state: "pending", canLink: true });
    assert.equal(
      await call("bakery", "link", { client_id: clients.other }),
      null,
    );
    await login("bakery", "demo", second);
    const race = await Promise.all(
      [first, second].map((ctx) => call("bakery", "link", {}, ctx)),
    );
    assert.equal(race.filter((r) => r?.state === "reauthenticate").length, 1);
    await denied("bakery");
    assert.equal(await call("bakery", "overview", {}, second), null);
    await login("bakery");
    await visit("bakery");
    await shot("disabled", "Бонусная программа отключена");
    const bakery = await wallet("bakery", undefined);
    assert.equal(bakery.wallet, null);
    assert.deepEqual(
      bakery.orders.map((o) => o.order_code),
      ["TB-451"],
    );
    await q(
      "update tiyin_apps.services set enabled=true,settings=jsonb_build_object('bonuses',true) where app_id=$1",
      [y],
    );
    await wallet("bakery", 3500);
    await wallet("coffee", 3500);
    assert.equal(
      (
        await q(
          "select count(distinct client_id) n from tiyin_apps.registrations where actor=$1 and business_id=$2",
          [actors.demo, a],
        )
      )[0].n,
      "1",
    );
    await login("studio");
    await visit("studio");
    await shot("studio", "FS-820");
    await wallet("studio", 8200);
    await q("update businesses set cashback_enabled=false where id=$1", [b]);
    assert.equal((await call("studio")).wallet, null);
    console.log(
      "PASS concurrent link, two old sessions revoked, business wallet shared, app and business switches, separate wallets",
    );
    await post(first, "coffee", "logout");
    await denied("coffee");
    await login("coffee");
    await wallet("coffee", 3500);
    assert.equal(
      (
        await q(
          "select count(*) n from tiyin_apps.registrations where actor=$1",
          [actors.demo],
        )
      )[0].n,
      "3",
    );
    await q(
      "update tiyin_apps.registrations set client_id=null where actor=$1 and app_id=$2",
      [actors.demo, x],
    );
    await denied("coffee");
    await q("update tiyin_apps.apps set auth_enabled=false where id=$1", [y]);
    await denied("bakery");
    await q(
      "update auth.users set banned_until=now()+interval '1 hour' where id=$1",
      [actors.demo],
    );
    await denied("studio");
    await login("coffee", "empty");
    await visit("coffee");
    await shot("empty", "Заказов пока нет");
    assert.equal((await wallet("coffee", 0)).orders.length, 0);
    await post(first, "coffee", "logout");
    for (const user of ["double", "guest", "newuser"]) {
      await login("coffee", user);
      assert.deepEqual(await call("coffee"), {
        state: "pending",
        canLink: false,
      });
      assert.equal(await call("coffee", "link"), null);
      if (user === "guest") {
        await visit("coffee");
        await shot("pending", "Подтверждённой связи");
      }
      await post(first, "coffee", "logout");
    }
    await login("coffee", "other");
    await visit("coffee");
    await p.getByText("Подключить профиль").click();
    await p.getByText("Профиль подключён.", { exact: false }).waitFor();
    await denied("coffee");
    await login("coffee", "other");
    await wallet("coffee", 450);
    assert.equal(await call("coffee", "order", { id: orders["TC-204"] }), null);
    await login("os", "owner");
    await denied("os");
    await login("app", "empty");
    await denied("app");
    assert.deepEqual(await snapshot(), before);
    console.log(
      "PASS empty, ambiguous, pending, re-login, OS and consumer isolation, logout, ban, registration and app revocations",
    );
    console.log(
      "PASS unchanged clients/orders/ledger/grants/deliveries/origins",
      Object.values(before).map((rows) => rows.length),
    );
  } finally {
    await browser.close();
  }
};
