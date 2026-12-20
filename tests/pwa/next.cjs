// Only against next start and local GoTrue with a disposable database.
const assert = require("node:assert/strict"),
  fs = require("node:fs");
const origin = process.env.TIYIN_APPS_ORIGIN,
  socket = process.env.TIYIN_APPS_LOCAL_SOCKET;
assert.match(socket, /^\/tmp\/a42-\w+$/);
const { coffee, bakery } = JSON.parse(fs.readFileSync(socket + "/bindings"));
const local = "http://127.0.0.1:3007/apps/";
const jar = new Map();
async function call(
  action,
  body,
  expected = 200,
  app = coffee.app,
  site = origin,
) {
  const r = await fetch(local + app + "/" + action, {
    method: body ? "POST" : "GET",
    redirect: "error",
    headers: {
      origin: site,
      "content-type": "application/json",
      "x-pwa-app": app,
      "x-tiyin-csrf": "1",
      cookie: [...jar.values()].join("; "),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  for (const c of r.headers.getSetCookie()) {
    assert.match(c, /HttpOnly/i);
    assert.match(c, /Secure/i);
    jar.set(c.split("=")[0], c.split(";")[0]);
  }
  assert.equal(r.status, expected, action + " " + r.status);
  if (r.ok) {
    assert.match(r.headers.get("cache-control"), /no-store/);
    return r.json();
  }
}
(async () => {
  const v = await call("view");
  assert.equal(v.scope.app, coffee.app);
  assert.ok(v.checkout);
  await call("view", null, 404, crypto.randomUUID());
  const manifest = await call("manifest.webmanifest");
  assert.equal(manifest.start_url, "/apps/" + coffee.app);
  await call(
    "start",
    { email: "demo@example.org" },
    404,
    coffee.app,
    "https://foreign.invalid",
  );
  await call("manage", {}, 404);
  const lines = [{ id: v.products[0].id, quantity: 1 }];
  assert.equal((await call("cart", lines)).total, v.products[0].price);
  async function buy(use) {
    const draft = { id: crypto.randomUUID(), action: "quote", lines };
    const offer = await call("checkout", draft);
    assert.deepEqual(offer.payments, ["cash"]);
    const order = {
      ...draft,
      action: "confirm",
      name: "Алия",
      phone: "+77000000000",
      address: "",
      comment: "",
      pay: "cash",
      receive: "pickup",
      use,
      stamp: offer.stamp,
    };
    await call("checkout", { ...order, pay: "kaspi" }, 409);
    const [a, b] = await Promise.all([
      call("checkout", order),
      call("checkout", order),
    ]);
    assert.ok(a.receipt.order_code);
    assert.equal(a.receipt.order_code, b.receipt.order_code);
    await call("checkout", { action: "status", id: draft.id }, 409, bakery.app);
    return a.receipt;
  }
  const guest = await buy(false);
  assert.equal(guest.bonus_spent, 0);
  console.log("PASS Next guest, cash, isolation, replay, origin, manifest");
  const email = "demo@example.org";
  const { state, testCode } = await call("start", { email });
  assert.ok(state);
  assert.equal(testCode, undefined);
  const code = await (await fetch("http://127.0.0.1:18126/" + email)).text();
  await call("finish", { state, code }, 400, bakery.app);
  await call("finish", { state, code });
  await call("finish", { state, code }, 400);
  await call("check", {}, 400, bakery.app);
  assert.equal((await call("check", {})).status, "registered");
  const paid = await buy(true);
  assert.ok(paid.bonus_spent > 0);
  const buyer = JSON.stringify(await call("buyer", { operation: "overview" }));
  assert.ok(buyer.includes(paid.order_code));
  assert.ok(!buyer.includes(guest.order_code));
  await call("logout", {});
  await call("check", {}, 400);
  console.log("PASS Next GoTrue, OTP, history, loyalty, logout");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
