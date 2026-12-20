const assert = require("node:assert/strict"),
  { randomUUID: uuid } = require("crypto"),
  { request } = require("playwright-core");
const origin = "https://localhost:3433",
  base = origin + "/pwa51/",
  headers = { origin, "x-tiyin-csrf": "1" };
const socket = process.env.A42_SOCKET;
assert.match(socket, /^\/tmp\/a42-\w+$/);
const pg = new (require("pg").Client)({
  host: socket,
  user: "postgres",
  database: "postgres",
  port: 5432,
  ssl: false,
});
const q = async (s, p) => (await pg.query(s, p)).rows;
const contexts = [];
async function context() {
  const c = await request.newContext({ ignoreHTTPSErrors: true });
  contexts.push(c);
  return c;
}
(async () => {
  await pg.connect();
  const admin = await context(),
    guest = await context(),
    stranger = await context();
  const info = async (key) => (await guest.get(base + key + "/view")).json();
  const coffee = await info("coffee"),
    bakery = await info("bakery"),
    b = coffee.scope.business,
    x = coffee.scope.app;
  const product = coffee.products[0];
  await admin.get(base + "workspace/" + process.env.PWA51_ENTRY);
  const manage = async (action, fields = {}, read = false) => {
    const url = base + "api/dashboard/apps";
    const opts = {
      headers: { origin, authorization: "Bearer one", "x-tiyin-business": b },
    };
    const r = read
      ? await admin.get(url, { ...opts, params: { action, ...fields } })
      : await admin.post(url, { ...opts, data: { action, ...fields } });
    assert.ok(
      r.ok(),
      action + " " + r.status() + " " + (r.ok() ? "" : await r.text()),
    );
    return r.json();
  };
  const { id } = await manage("create", { name: "Апрель", shop: true });
  const key = "a" + id.replaceAll("-", "");
  assert.equal((await guest.get(base + key)).status(), 404);
  await manage("arrange", { id, expected: [], selected: [product.id] });
  await manage("save", {
    id,
    expected: 1,
    document: {
      version: 1,
      theme: "forest",
      menu: true,
      catalog: true,
      pages: [
        { title: "Главная", blocks: [{ kind: "text", text: "Закажите кофе" }] },
      ],
    },
  });
  await manage("publish", { id, expected: 2 });
  assert.equal((await info(key)).products.length, 1);
  const config = async (section, value) => {
    const { revision } = await manage("management", { id }, true);
    await manage("configure", { id, section, value, expected: revision });
  };
  await config("payments", {
    cash: true,
    halyk: true,
    freedom: true,
    kaspi: true,
    manual: false,
  });
  await config("delivery", {
    pickup: true,
    courier: false,
    yandex: true,
    price: 1234,
    mode: "fixed",
  });
  console.log("PASS create, configure, publish, placement", key);
  const call = async (data, k = key, c = guest, h = headers) => {
    const r = await c.post(base + k + "/checkout", { headers: h, data });
    assert.match(r.headers()["cache-control"], /no-store/);
    return { status: r.status(), ...(await r.json()) };
  };
  const lines = [{ id: product.id, quantity: 1 }];
  const quote = async () => {
    const args = { action: "quote", lines, id: uuid() };
    const offer = await call(args);
    assert.equal(offer.status, 200, JSON.stringify(offer));
    return {
      ...args,
      action: "confirm",
      name: "Гость",
      phone: "+77000000000",
      address: "Тестовый адрес",
      receive: "pickup",
      pay: "cash",
      use: false,
      comment: "",
      stamp: offer.stamp,
    };
  };
  const order = await quote();
  for (const patch of [
    { business_id: b },
    { client_id: uuid() },
    { actor: uuid() },
    { source: "web" },
    { app_id: x },
    { total: 0 },
    { lines: [{ ...lines[0], price: 1 }] },
    { lines: [{ ...lines[0], quantity: 0 }] },
    { lines: [{ id: uuid(), quantity: 1 }] },
    { use: true },
  ])
    assert.notEqual((await call({ ...order, ...patch })).status, 200);
  for (const h of [
    { origin },
    { ...headers, origin: "https://example.invalid" },
    { ...headers, authorization: "Bearer old" },
  ])
    assert.notEqual((await call(order, key, guest, h)).status, 200);
  const snapshot = () =>
    q(
      "select (select count(*) from orders) o,(select count(*) from order_checkout_requests) r,(select count(*) from tiyin_apps.order_origins) src,(select count(*) from order_access_grants) g,(select count(*) from cashback_transactions) l,(select count(*) from tiyin_outbox) outbox",
    );
  const before = await snapshot();
  await q(
    "create function public.test_failure() returns trigger language plpgsql as $$begin raise exception 'test';end$$;create trigger test_failure before insert on tiyin_apps.order_origins for each row execute function public.test_failure()",
  );
  try {
    assert.equal((await call(order)).status, 409);
  } finally {
    await q(
      "drop trigger test_failure on tiyin_apps.order_origins;drop function public.test_failure()",
    );
  }
  assert.deepEqual(await snapshot(), before);
  const [r1, r2] = await Promise.all([call(order), call(order)]);
  assert.ok(r1.receipt, JSON.stringify(r1));
  assert.deepEqual(r1, r2);
  const status = { action: "status", id: order.id };
  assert.deepEqual(await call(status), r1);
  assert.equal((await call({ ...order, comment: "изменён" })).status, 409);
  assert.ok(!(await call(status, key, stranger)).receipt);
  assert.ok(!(await call(status, "coffee")).receipt);
  const list = async (app) =>
    (await manage("orders", { id: app }, true)).orders;
  const rows = await list(id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].order_code, r1.receipt.order_code);
  assert.ok(!(await list(x)).some((o) => o.id === rows[0].id));
  assert.equal(
    (await q("select client_id from orders where id=$1", [rows[0].id]))[0]
      .client_id,
    null,
  );
  console.log(
    "PASS guest collision, spoofing, rollback, retry, concurrency, app isolation, receipt",
  );
  const stale = await quote();
  const current = await snapshot();
  await q("delete from tiyin_apps.purchase_gate");
  try {
    assert.equal((await call(stale)).status, 409);
  } finally {
    await q("insert into tiyin_apps.purchase_gate values(true)");
  }
  assert.deepEqual(await snapshot(), current);
  await q("update tiyin_apps.placements set published=false where app_id=$1", [
    id,
  ]);
  try {
    assert.notEqual((await call(stale)).status, 200);
  } finally {
    await q("update tiyin_apps.placements set published=true where app_id=$1", [
      id,
    ]);
  }
  await q("update tiyin_apps.apps set auth_enabled=false where id=$1", [id]);
  try {
    assert.notEqual((await call(stale)).status, 200);
  } finally {
    await q("update tiyin_apps.apps set auth_enabled=true where id=$1", [id]);
  }
  console.log("PASS checkout switch, hidden item, disabled app");
  await q("update products set price=price+1 where id=$1", [product.id]);
  try {
    assert.equal((await call(stale)).changed, true);
  } finally {
    await q("update products set price=price-1 where id=$1", [product.id]);
  }
  await q("update products set is_available=false where id=$1", [product.id]);
  try {
    assert.equal((await call(stale)).status, 409);
  } finally {
    await q("update products set is_available=true where id=$1", [product.id]);
  }
  const act = async (action, id) =>
    (
      await admin.post(base + "manage", { headers, data: { action, id } })
    ).status();
  for (const pay of ["halyk", "freedom", "kaspi"]) {
    const draft = await quote();
    const result = await call({ ...draft, pay, receive: "yandex" });
    if (pay === "kaspi") {
      const proof = await call({ action: "receipt", id: draft.id });
      assert.equal(proof.receipt?.payment_status, "pending_review");
    }
    assert.equal(result.status, 200, JSON.stringify(result));
    assert.equal(result.receipt.total_price, product.price + 1234);
    const [o] = await list(id);
    assert.equal(await act("accept", o.id), 200);
    assert.equal(await act("paid", o.id), 200);
    assert.equal(await act("paid", o.id), 409);
    assert.equal(await act("done", o.id), 200);
    console.log("PASS", pay, "and Yandex test transport");
  }
  const email = "new" + Date.now() + "@example.org";
  const access = async (action, data = {}) =>
    guest.post(origin + "/auth43/pwa-" + key + "/" + action, {
      headers: { ...headers, "x-pwa-app": id },
      data,
    });
  const { state, testCode } = await (await access("start", { email })).json();
  assert.equal(
    (await access("finish", { state, code: testCode })).status(),
    200,
  );
  const pending = await call(await quote());
  assert.ok(pending.receipt);
  const profile = await (
    await access("buyer", { operation: "overview" })
  ).json();
  assert.equal(profile.state, "unlinked");
  assert.equal(profile.wallet, null);
  assert.deepEqual(
    profile.orders.map((o) => o.order_code),
    [pending.receipt.order_code],
  );
  const revoked = await quote();
  await q("update tiyin_auth.sessions set revoked_at=now() where app_id=$1", [
    id,
  ]);
  assert.equal((await call(revoked)).status, 409);
  assert.equal(
    (await access("buyer", { operation: "overview" })).status(),
    403,
  );
  assert.equal((await snapshot())[0].outbox, before[0].outbox);
  console.log(
    "PASS pending buyer personal history without CRM, revocation, no outgoing jobs",
  );
})()
  .catch((e) => {
    console.error(e.message, e.stack.split("\n").slice(-4));
    process.exitCode = 1;
  })
  .finally(async () => {
    await pg.end();
    await Promise.all(contexts.map((c) => c.dispose()));
  });
