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
  return resolve.call(this, request.startsWith("@/") ? path.join(root, request.slice(2)) : request, ...args);
};
require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};

const origin = "https://orders.example";
const a = "00000000-0000-0000-0000-000000000001";
const b = "00000000-0000-0000-0000-000000000002";
const orderA = "00000000-0000-0000-0000-000000000011";
const orderB = "00000000-0000-0000-0000-000000000012";
const courier = "00000000-0000-0000-0000-000000000099";
const token = "x".repeat(43);
const hash = createHash("sha256").update(token).digest("hex");
let rows;

const dbPath = path.join(root, "lib/supabaseAdmin.ts");
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  getSupabaseAdmin: () => ({
    auth: { getUser: async key => ({ data: { user: key === "verified" ? { id: "verified-buyer" } : null } }) },
    from(table) {
      let found = rows[table] || [];
      const q = {
        select: () => q, order: () => q, limit: () => q,
        eq(key, val) { found = found.filter(row => row[key] === val); return q; },
        in(key, vals) { found = found.filter(row => vals.includes(row[key])); return q; },
        gt(key, val) { found = found.filter(row => row[key] > val); return q; },
        is(key, val) { return q.eq(key, val); },
        contains(key, vals) { found = found.filter(row => vals.every(val => row[key].includes(val))); return q; },
        maybeSingle: async () => ({ data: found[0] || null }),
        then(ok) { return Promise.resolve({ data: found }).then(ok); },
        insert(record) { rows[table] = [...(rows[table] || []), record]; return Promise.resolve({ error: null }); },
      };
      return q;
    },
  }),
} };

const track = require("../app/api/track/[code]/route.ts");
const history = require("../app/api/orders/client-history/route.ts");

function req(url, { body, buyer, cookie = true, requestOrigin = origin } = {}) {
  const headers = { origin: requestOrigin, "Content-Type": "application/json" };
  if (cookie) headers.cookie = `__Host-tiyin-orders-${a}=${token}`;
  if (buyer) headers.authorization = "Bearer verified";
  return new NextRequest(origin + url, {
    headers, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
}

test("tenant, order, permission, expiration, revocation and tracking disclosure", async () => {
  const grant = { business_id: a, order_id: orderA, session_hash: hash, buyer_id: "verified-buyer",
    revoked_at: null, actions: ["history", "track", "rate"] };
  const guestSession = { business_id: a, token_hash: hash, expires_at: "2099" };
  const order = { id: orderA, business_id: a, order_code: "ORD-1234", status: "new", items: [], created_at: "2020-01-01" };
  const delivery = { business_id: a, order_id: orderA, courier_id: courier, status: "picked_up", delivered_at: null };
  rows = {
    businesses: [{ id: a, slug: "a" }, { id: b, slug: "b" }],
    orders: [order, { ...order, id: orderB, business_id: b }],
    order_guest_sessions: [guestSession],
    order_access_grants: [grant],
    deliveries: [delivery],
    business_couriers: [{ id: courier, business_id: a, phone: "synthetic", last_lat: 50, last_lng: 70 }],
  };
  const get = (id, shop, options) => track.GET(req(`/api/track/${id}?shop=${shop}`, options), { params: { code: id } });

  assert.equal((await get("ORD-1234", "a")).status, 404);
  assert.equal((await get(orderA, "b")).status, 404);
  assert.equal((await get(orderB, "a")).status, 404);
  assert.equal((await get(orderA, "a", { cookie: false })).status, 404);
  const own = await get(orderA, "a");
  assert.equal(own.status, 200);
  assert.match(own.headers.get("cache-control"), /no-store/);
  assert.equal((await own.json()).tracking.courier.phone, "synthetic");
  const forged = await history.POST(req("/api/orders/client-history", { body: { slug: "a", businessId: b } }));
  assert.equal(forged.status, 404);
  const list = await history.POST(req("/api/orders/client-history", { body: { slug: "a", orderCodes: ["ORD-1234"] } }));
  assert.deepEqual((await list.json()).orders.map(row => row.id), [orderA]);

  const rate = options => track.POST(req(`/api/track/${orderA}?shop=a`, {
    body: { rating: 5 }, ...options,
  }), { params: { code: orderA } });
  assert.equal((await rate({ requestOrigin: "https://foreign.example" })).status, 403);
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
  assert.equal((await get(orderA, "a", { buyer: true, cookie: false })).status, 200);
  grant.revoked_at = new Date().toISOString();
  assert.equal((await get(orderA, "a", { buyer: true })).status, 404);
});
