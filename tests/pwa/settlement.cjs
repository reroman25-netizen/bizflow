// Run after purchase.cjs in the same disposable instance.
const assert = require("node:assert/strict"),
  { request } = require("playwright-core"),
  { randomUUID, randomBytes } = require("node:crypto");
const host = process.env.A42_SOCKET;
assert.match(host, /^\/tmp\/a42-\w+$/);
const pg = new (require("pg").Client)({
  host,
  database: "postgres",
  user: "postgres",
  port: 5432,
  ssl: false,
});
const sql = async (s, p) => (await pg.query(s, p)).rows;
const origin = "https://localhost:3433",
  headers = { origin, "x-tiyin-csrf": "1" };
(async () => {
  await pg.connect();
  const ctx = await request.newContext({ ignoreHTTPSErrors: true });
  try {
    const base = origin + "/pwa51/";
    const { scope, products } = await (
      await ctx.get(base + "coffee/view")
    ).json();
    const { app, business: b } = scope;
    const [card] = await sql(
      "select id,user_id,bonus_balance from clients where business_id=$1 and phone='+77000000000'",
      [b],
    );
    const [paid] = await sql(
      "select * from orders where client_id=$1 and payment_status='paid' order by created_at desc limit 1",
      [card.id],
    );
    assert.equal(paid.total_price, 2065);
    assert.deepEqual(
      (
        await sql(
          "select amount from cashback_transactions where order_id=$1 order by amount",
          [paid.id],
        )
      ).map((r) => r.amount),
      [-885, 103],
    );
    const { confirmed } = require("../../app/dashboard/finance.ts");
    const orders = await sql("select * from orders where business_id=$1", [b]);
    const scoped = await sql(
      "select o.* from orders o join tiyin_apps.order_origins s on o.id=s.order_id and o.business_id=s.business_id where s.app_id=$1",
      [app],
    );
    const finance = confirmed([...orders, ...scoped], b);
    assert.equal(finance.filter((r) => r.id === paid.id).length, 1);
    assert.equal(
      finance.length,
      orders.filter((o) => o.payment_status === "paid").length,
    );
    assert.equal(
      confirmed(scoped, b).find((e) => e.id === paid.id).amount,
      2065,
    );
    assert.equal(
      (
        await sql(
          "select count(*) n from order_access_grants where pwa_only and cardinality(actions)>0",
        )
      )[0].n,
      "0",
    );
    await ctx.get(base + "workspace/" + process.env.PWA51_ENTRY);
    const auth = (op, data) =>
      ctx.post(origin + "/auth43/pwa-coffee/" + op, {
        headers: { ...headers, "x-pwa-app": app },
        data,
      });
    const { state, testCode } = await (
      await auth("start", { email: "demo@example.org" })
    ).json();
    assert.ok((await auth("finish", { state, code: testCode })).ok());
    const id = randomUUID(),
      lines = [
        { id: products.find((p) => p.name === "Флэт уайт").id, quantity: 1 },
      ];
    const submit = (action, extra = {}) =>
      ctx.post(base + "coffee/checkout", {
        headers,
        data: { action, id, lines, ...extra },
      });
    const { stamp } = await (await submit("quote")).json();
    const payload = {
      stamp,
      name: "Тест",
      phone: "+77000000000",
      comment: "",
      pay: "cash",
      receive: "pickup",
      use: true,
    };
    const { receipt } = await (await submit("confirm", payload)).json();
    assert.equal(receipt.bonus_spent, 435);
    assert.deepEqual(
      (await (await submit("confirm", payload)).json()).receipt,
      receipt,
    );
    const [o] = await sql(
      "select id from orders where order_code=$1 and business_id=$2",
      [receipt.order_code, b],
    );
    const cancel = () =>
      ctx.post(base + "manage", {
        headers,
        data: { id: o.id, action: "cancel" },
      });
    assert.ok((await cancel()).ok());
    assert.equal((await cancel()).status(), 409);
    assert.deepEqual(
      (
        await sql(
          "select amount from cashback_transactions where order_id=$1 order by amount",
          [o.id],
        )
      ).map((r) => r.amount),
      [-435, 435],
    );
    assert.equal(
      (await sql("select bonus_balance from clients where id=$1", [card.id]))[0]
        .bonus_balance,
      card.bonus_balance,
    );
    console.log(
      "PASS paid 2065, earn 103, spend 885, unique FINANCE, cancel refund exactly once",
    );
    await sql("begin");
    try {
      const session = randomBytes(32).toString("hex");
      await sql(
        "insert into order_guest_sessions values($1,$2,now()+interval '1 day')",
        [b, session],
      );
      const [old] = await sql(
        "select * from create_order_with_access($1,$2,$3,'test',$4,null)",
        [
          b,
          session,
          randomUUID(),
          {
            order_code: "LEGACY-TEST",
            client_name: "Test",
            client_phone: "+77000000012",
            wallet_scope: "buyer-v1",
            items: [],
            total_price: 100,
            bonus_earned: 0,
            bonus_spent: 0,
          },
        ],
      );
      assert.ok(old.client_id);
      const [g] = await sql(
        "select actions,pwa_only from order_access_grants where order_id=$1",
        [old.id],
      );
      assert.ok(!g.pwa_only && g.actions.includes("history"));
      console.log("PASS legacy branch and grants after migration");
    } finally {
      await sql("rollback");
    }
  } finally {
    await ctx.dispose();
  }
})()
  .catch((e) => {
    console.error(e.message, e.stack.split("\n").slice(-3));
    process.exitCode = 1;
  })
  .finally(() => pg.end());
