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
    // Exercise provider binding without contacting any bank.
    const { verifiedPurchase } = require("../../lib/appPayment.server.ts");
    const old = process.env.TIYIN_APPS_PAYMENTS;
    process.env.TIYIN_APPS_PAYMENTS = "1";
    try {
      const req = new Request(origin, {
        headers: {
          origin,
          "x-tiyin-csrf": "1",
          cookie: [...jar.values()].join("; "),
        },
      });
      const valid = (app, key, provider = "cash") =>
        verifiedPurchase(
          req,
          app,
          key,
          a.receipt.id,
          a.receipt.order_code,
          provider,
        );
      assert.equal(await valid(coffee.app, draft.id), coffee.business);
      assert.equal(await valid(coffee.app, draft.id, "halyk"), null);
      assert.equal(await valid(bakery.app, draft.id), null);
      assert.equal(await valid(coffee.app, crypto.randomUUID()), null);
    } finally {
      if (old === undefined) delete process.env.TIYIN_APPS_PAYMENTS;
      else process.env.TIYIN_APPS_PAYMENTS = old;
    }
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
  if (process.env.TIYIN_TEST_OWNER_PASSWORD) {
    const localOwner = "http://127.0.0.1:3000/local-supabase";
    const login = await fetch(
      localOwner + "/auth/v1/token?grant_type=password",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "ownerapps@example.org",
          password: process.env.TIYIN_TEST_OWNER_PASSWORD,
        }),
      },
    );
    assert.ok(login.ok);
    const { access_token } = await login.json();
    const headers = {
      Authorization: "Bearer " + access_token,
      "content-type": "application/json",
      "x-tiyin-business": coffee.business,
    };
    const patch = async (id, body) => {
      const r = await fetch(localOwner + "/rest/v1/orders?id=eq." + id, {
        method: "PATCH",
        headers,
        body: JSON.stringify(body),
      });
      assert.ok(r.ok);
    };
    const settle = async (orderId, action) => {
      const r = await fetch("http://127.0.0.1:3007/api/dashboard/cashback", {
        method: "POST",
        headers,
        body: JSON.stringify({ orderId, action }),
      });
      assert.equal(r.status, 200);
      return r.json();
    };
    const list = async (app) => {
      const r = await fetch(
        "http://127.0.0.1:3007/api/dashboard/apps?action=orders&id=" + app,
        { headers },
      );
      assert.equal(r.status, 200);
      return (await r.json()).orders;
    };
    await patch(paid.id, { status: "in_progress", payment_status: "paid" });
    const grant = await settle(paid.id, "award_order");
    assert.ok(grant.awarded > 0);
    assert.equal((await settle(paid.id, "award_order")).awarded, 0);
    await patch(paid.id, { status: "done" });
    const orders = (await list(coffee.app)).filter((o) => o.id === paid.id);
    assert.equal(orders.length, 1);
    assert.equal(orders[0].status, "done");
    assert.equal(
      (await list(bakery.app)).filter((o) => o.id === paid.id).length,
      0,
    );
    const current = await call("buyer", { operation: "overview" });
    assert.equal(
      current.wallet.balance,
      JSON.parse(buyer).wallet.balance + grant.awarded,
    );
    const cancel = await buy(true);
    await patch(cancel.id, { status: "cancelled" });
    await settle(cancel.id, "refund_order");
    await settle(cancel.id, "refund_order");
    assert.equal(
      (await call("buyer", { operation: "overview" })).wallet.balance,
      current.wallet.balance,
    );
    console.log(
      "PASS owner, app orders, completion, award and cancellation with repeated settlement",
    );
  }
  await call("logout", {});
  await call("check", {}, 400);
  console.log("PASS Next GoTrue, OTP, history, loyalty, logout");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
