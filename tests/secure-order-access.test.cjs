const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");
const { NextRequest } = require("next/server");

const root = path.resolve(__dirname, "..");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  return resolve.call(
    this,
    request.startsWith("@/") ? path.join(root, request.slice(2)) : request,
    ...args,
  );
};
require.extensions[".ts"] = (module, filename) => {
  module._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        esModuleInterop: true,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    filename,
  );
};

const origin = "https://orders.example";
// Keep this process-local test origin independent of the Next build environment.
process.env.NEXT_PUBLIC_SITE_URL = origin;
const a = "00000000-0000-0000-0000-000000000001";
const b = "00000000-0000-0000-0000-000000000002";
const orderA = "00000000-0000-0000-0000-000000000011";
const orderB = "00000000-0000-0000-0000-000000000012";
const courier = "00000000-0000-0000-0000-000000000099";
const token = "x".repeat(43);
const hash = createHash("sha256").update(token).digest("hex");
let rows;

const dbPath = path.join(root, "lib/supabaseAdmin.ts");
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    getSupabaseAdmin: () => ({
      auth: {
        getUser: async (key) => ({
          data: { user: key === "verified" ? { id: "verified-buyer" } : null },
        }),
      },
      from(table) {
        let found = rows[table] || [],
          patch;
        const q = {
          update(value) {
            patch = value;
            return q;
          },
          neq(key, val) {
            found = found.filter((row) => row[key] !== val);
            return q;
          },
          select: () => q,
          order: () => q,
          limit: () => q,
          eq(key, val) {
            found = found.filter((row) => row[key] === val);
            return q;
          },
          in(key, vals) {
            found = found.filter((row) => vals.includes(row[key]));
            return q;
          },
          gt(key, val) {
            found = found.filter((row) => row[key] > val);
            return q;
          },
          is(key, val) {
            return q.eq(key, val);
          },
          contains(key, vals) {
            found = found.filter((row) =>
              vals.every((val) => row[key].includes(val)),
            );
            return q;
          },
          maybeSingle: async () => {
            if (patch) found.forEach((row) => Object.assign(row, patch));
            return { data: found[0] || null };
          },
          then(ok) {
            return Promise.resolve({ data: found }).then(ok);
          },
          insert(record) {
            rows[table] = [...(rows[table] || []), record];
            return Promise.resolve({ error: null });
          },
        };
        return q;
      },
    }),
  },
};

const track = require("../app/api/track/[code]/route.ts");
const history = require("../app/api/orders/client-history/route.ts");

function req(url, { body, buyer, cookie = true, requestOrigin = origin } = {}) {
  const headers = { origin: requestOrigin, "Content-Type": "application/json" };
  if (cookie) headers.cookie = `__Host-tiyin-orders-${a}=${token}`;
  if (buyer) headers.authorization = "Bearer verified";
  return new NextRequest(origin + url, {
    headers,
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
}

test("tenant, order, permission, expiration, revocation and tracking disclosure", async () => {
  const grant = {
    business_id: a,
    order_id: orderA,
    session_hash: hash,
    buyer_id: "verified-buyer",
    revoked_at: null,
    actions: ["history", "track", "rate"],
  };
  const guestSession = { business_id: a, token_hash: hash, expires_at: "2099" };
  const order = {
    id: orderA,
    business_id: a,
    order_code: "ORD-1234",
    status: "new",
    items: [],
    created_at: "2020-01-01",
  };
  const delivery = {
    business_id: a,
    order_id: orderA,
    courier_id: courier,
    status: "picked_up",
    delivered_at: null,
  };
  rows = {
    businesses: [
      { id: a, slug: "a" },
      { id: b, slug: "b" },
    ],
    orders: [order, { ...order, id: orderB, business_id: b }],
    order_guest_sessions: [guestSession],
    order_access_grants: [grant],
    deliveries: [delivery],
    business_couriers: [
      {
        id: courier,
        business_id: a,
        phone: "synthetic",
        last_lat: 50,
        last_lng: 70,
      },
    ],
  };
  const get = (id, shop, options) =>
    track.GET(req(`/api/track/${id}?shop=${shop}`, options), {
      params: { code: id },
    });

  assert.equal((await get("ORD-1234", "a")).status, 404);
  assert.equal((await get(orderA, "b")).status, 404);
  assert.equal((await get(orderB, "a")).status, 404);
  assert.equal((await get(orderA, "a", { cookie: false })).status, 404);
  const own = await get(orderA, "a");
  assert.equal(own.status, 200);
  assert.match(own.headers.get("cache-control"), /no-store/);
  assert.equal((await own.json()).tracking.courier.phone, "synthetic");
  const forged = await history.POST(
    req("/api/orders/client-history", { body: { slug: "a", businessId: b } }),
  );
  assert.equal(forged.status, 404);
  const list = await history.POST(
    req("/api/orders/client-history", {
      body: { slug: "a", orderCodes: ["ORD-1234"] },
    }),
  );
  assert.deepEqual(
    (await list.json()).orders.map((row) => row.id),
    [orderA],
  );

  const rate = (options) =>
    track.POST(
      req(`/api/track/${orderA}?shop=a`, {
        body: { rating: 5 },
        ...options,
      }),
      { params: { code: orderA } },
    );
  assert.equal(
    (await rate({ requestOrigin: "https://foreign.example" })).status,
    403,
  );
  assert.equal((await rate()).status, 404);
  delivery.status = "delivered";
  order.status = "done";
  order.access_completed_at = new Date().toISOString();
  assert.equal((await (await get(orderA, "a")).json()).tracking.courier, null);
  assert.equal((await rate()).status, 200);
  grant.actions = ["track"];
  assert.equal((await rate()).status, 404);
  guestSession.expires_at = "2000";
  assert.equal((await get(orderA, "a")).status, 404);
  guestSession.expires_at = "2099";
  order.access_completed_at = "2020-01-01";
  assert.equal((await get(orderA, "a")).status, 404);
  assert.equal(
    (await get(orderA, "a", { buyer: true, cookie: false })).status,
    200,
  );
  grant.revoked_at = new Date().toISOString();
  assert.equal((await get(orderA, "a", { buyer: true })).status, 404);
});

for (const bank of ["halyk", "freedom"])
  test(
    bank + ": scoped re-entry, no second bank payment, closed orders rejected",
    async (t) => {
      const { POST } = require(
        "../app/api/payments/" + bank + "/init/route.ts",
      );
      const order = {
        business_id: a,
        id: orderA,
        order_code: "TEST",
        status: "new",
        payment_status: "unpaid",
        payment_method: bank === "halyk" ? "Halyk ePay" : "Freedom Pay",
        payment_provider: bank,
        payment_external_id: "",
        total_price: 500,
        source: "web",
      };
      rows = {
        businesses: [
          {
            id: a,
            slug: "a",
            halyk_api_enabled: true,
            freedom_api_enabled: true,
          },
        ],
        orders: [order],
        order_guest_sessions: [
          { business_id: a, token_hash: hash, expires_at: "2099" },
        ],
        order_access_grants: [
          {
            business_id: a,
            order_id: orderA,
            session_hash: hash,
            actions: ["history"],
            revoked_at: null,
          },
        ],
        business_payment_secrets: [
          {
            business_id: a,
            halyk_client_id: "fixture",
            halyk_client_secret: "fixture",
            halyk_terminal_id: "fixture",
            freedom_merchant_id: "fixture",
            freedom_secret_key: "fixture",
          },
        ],
      };
      const body = {
        businessId: a,
        slug: "a",
        orderId: orderA,
        orderCode: "TEST",
      };
      const send = (options = {}, cookie) => {
        const request = req("/init", { body, ...options });
        if (cookie) request.cookies.set(cookie.name, cookie.value);
        return POST(request);
      };
      const original = process.env.PAYMENT_SECRETS_ENCRYPTION_KEY;
      process.env.PAYMENT_SECRETS_ENCRYPTION_KEY = "synthetic";
      t.after(() => {
        if (original === undefined)
          delete process.env.PAYMENT_SECRETS_ENCRYPTION_KEY;
        else process.env.PAYMENT_SECRETS_ENCRYPTION_KEY = original;
      });
      let calls = 0, outage = false;
      t.mock.method(global, "fetch", async () => {
        calls++;
        if (outage) throw Error("timeout");
        return bank === "halyk"
          ? Response.json({ access_token: "test" })
          : new Response(
              "<response><pg_status>ok</pg_status><pg_payment_id>55</pg_payment_id><pg_redirect_url>https://bank.invalid/pay</pg_redirect_url></response>",
            );
      });
      for (const options of [
        { cookie: false },
        { requestOrigin: "https://other.invalid" },
        { body: { ...body, businessId: b } },
        { body: { ...body, orderId: orderB } },
        { body: { ...body, slug: undefined } },
      ]) {
        assert.equal((await send(options)).status, 403);
      }
      assert.equal(calls, 0);
      const first = await send();
      assert.equal(first.status, 200, await first.clone().text());
      const external = order.payment_external_id;
      assert.ok(external);
      const cookie = first.cookies.getAll()[0];
      const retry = await send({}, cookie);
      assert.equal(retry.status, 200);
      assert.equal(order.payment_external_id, external);
      if (bank === "freedom") {
        assert.equal(calls, 1);
        assert.equal((await send()).status, 409);
        assert.equal(
          (await retry.json()).redirectUrl,
          "https://bank.invalid/pay",
        );
      } else
        assert.equal((await retry.json()).paymentObject.invoiceId, external);
      order.payment_status = "paid";
      assert.equal((await send({}, cookie)).status, 403);
      order.payment_status = "unpaid";
      order.status = "cancelled";
      assert.equal((await send({}, cookie)).status, 403);
      order.status = "new";
      order.source = "invoice";
      rows.business_invoices = [
        {
          order_id: order.id,
          code: order.order_code,
          business_id: a,
          payment_status: "unpaid",
        },
      ];
      const invoice = {
        body: { orderId: order.id, orderCode: order.order_code },
        cookie: false,
      };
      assert.equal((await send(invoice)).status, 200);
      rows.business_invoices[0].business_id = b;
      assert.equal((await send(invoice)).status, 403);
      if (bank === "freedom") {
        order.source = "web";
        order.payment_external_id = "";
        outage = true;
        const before = calls;
        assert.equal((await send()).status, 500);
        assert.equal((await send()).status, 409);
        assert.equal(calls, before + 1);
      }
    },
  );

test("verified bank callbacks match invoice, amount and tenant; late failures cannot reverse paid", async (t) => {
  const halyk = require("../app/api/payments/halyk/webhook/route.ts");
  const freedom = require("../app/api/payments/freedom/webhook/route.ts");
  const order = {
    id: orderA,
    business_id: a,
    payment_provider: "halyk",
    payment_external_id: "123456",
    payment_status: "unpaid",
    order_code: "TEST",
    total_price: 5900,
    notified_at: "fixture",
  };
  rows = {
    orders: [order],
    business_payment_secrets: [
      {
        business_id: a,
        halyk_client_id: "fixture",
        halyk_client_secret: "fixture",
        freedom_secret_key: "fixture",
      },
    ],
  };
  let amount = 10;
  t.mock.method(global, "fetch", async (url) =>
    Response.json(
      String(url).includes("token")
        ? { access_token: "dummy" }
        : {
            transaction: {
              amount,
              statusName: "CHARGE",
              invoiceId: "123456",
              currency: "KZT",
            },
          },
    ),
  );
  const post = (invoiceId, query = "") =>
    halyk.POST(
      req("/callback?orderId=" + orderA + query, { body: { invoiceId } }),
    );
  assert.equal((await post("123457")).status, 409);
  assert.equal((await post("123456")).status, 400);
  amount = 5900;
  await post("123456");
  assert.equal(order.payment_status, "paid");
  await post("123456", "&failed=1");
  assert.equal(order.payment_status, "paid");
  order.payment_provider = "freedom";
  order.payment_status = "unpaid";
  const fp = async (id, result, amount) => {
    const body = {
      pg_payment_id: id,
      pg_order_id: "TEST",
      pg_amount: amount,
      pg_result: result,
    };
    body.pg_sig = createHash("md5")
      .update(
        [
          "webhook",
          ...Object.keys(body)
            .sort()
            .map((k) => body[k]),
          "fixture",
        ].join(";"),
      )
      .digest("hex");
    return freedom.POST(req("/callback", { body }));
  };
  await fp("123457", "1", "5900");
  await fp("123456", "1", "100");
  assert.equal(order.payment_status, "unpaid");
  await fp("123456", "1", "5900");
  await fp("123456", "0", "5900");
  assert.equal(order.payment_status, "paid");
});
