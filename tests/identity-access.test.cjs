// Synthetic signatures only, no network or real keys.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
function compile(path, imports = {}) {
  const js = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText;
  const out = {};
  new Function("exports", "require", js)(
    out,
    (id) => imports[id] ?? require(id),
  );
  return out;
}
test("Bonus account requires the same business, client and authenticated buyer", async () => {
  const row = { id: "card", business_id: "a", user_id: "buyer" };
  const admin = {
    from(table) {
      assert.equal(table, "clients");
      const where = {};
      return {
        select() {
          return this;
        },
        eq(k, v) {
          where[k] = v;
          return this;
        },
        async maybeSingle() {
          assert.deepEqual(Object.keys(where).sort(), Object.keys(row).sort());
          return {
            data: Object.keys(row).every((k) => row[k] === where[k])
              ? row
              : null,
          };
        },
      };
    },
  };
  const { ownsBonusAccount } = compile("lib/cashback.ts", {
    "@/lib/supabaseAdmin": { getSupabaseAdmin: () => admin },
  });
  assert.equal(await ownsBonusAccount("a", "card", "buyer"), true);
  for (const args of [
    ["a", "card", null],
    ["a", "card", "other"],
    ["b", "card", "buyer"],
    ["a", "other", "buyer"],
    ["a", null, "buyer"],
  ])
    assert.equal(await ownsBonusAccount(...args), false);
});
test("Account role and verified operator are independent from business ownership", async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:3221";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture";
  process.env.ADMIN_EMAIL = "operator@example.test";
  const user = { id: "buyer", email: process.env.ADMIN_EMAIL };
  let role = "client";
  const admin = {
    auth: { getUser: async () => ({ data: { user } }) },
    from(t) {
      return {
        select() {
          return this;
        },
        eq(k, v) {
          assert.equal(v, user.id);
          assert.equal(k, t === "profiles" ? "id" : "owner_id");
          return this;
        },
        maybeSingle() {
          return { data: t === "profiles" ? { role } : null };
        },
      };
    },
  };
  const { verifyAdminRequest, verifyBusinessOwnerRequest } = compile(
    "lib/supabaseAdmin.ts",
    { "@supabase/supabase-js": { createClient: () => admin } },
  );
  for (role of ["client", "business"]) {
    assert.equal((await verifyAdminRequest("Bearer fixture")).ok, false);
    assert.equal(
      (await verifyBusinessOwnerRequest("Bearer fixture")).ok,
      false,
    );
  }
  user.email_confirmed_at = "2026-01-01";
  assert.equal((await verifyAdminRequest("Bearer fixture")).ok, true);
  user.is_anonymous = true;
  assert.equal((await verifyAdminRequest("Bearer fixture")).ok, false);
});
test("Mailbox change uses the caller session and never sets confirmation flags", async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:3221";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "public";
  process.env.ADMIN_EMAIL = "operator@example.test";
  const user = { id: "buyer", email: "tg_123@telegram.tiyin.kz" };
  const { POST } = compile("app/api/auth/link-email/route.ts", {
    "@supabase/supabase-js": {
      createClient: () => ({
        auth: { getUser: async () => ({ data: { user } }) },
      }),
    },
  });
  const run = (email) =>
    POST(
      new Request("https://example.test/api/auth/link-email", {
        method: "POST",
        headers: { authorization: "Bearer dummy" },
        body: JSON.stringify({ email, password: "test-only-123" }),
      }),
    );
  const old = global.fetch;
  let sent = 0;
  global.fetch = async (url, opts) => {
    assert.equal(url.pathname, "/auth/v1/user");
    assert.equal(opts.headers.Authorization, "Bearer dummy");
    assert.deepEqual(Object.keys(JSON.parse(opts.body)).sort(), [
      "email",
      "password",
    ]);
    sent++;
    return Response.json({});
  };
  try {
    assert.equal((await run(process.env.ADMIN_EMAIL)).status, 403);
    assert.equal((await (await run("test@example.test")).json()).pending, true);
    user.email = "existing@example.test";
    assert.equal((await run("other@example.test")).status, 403);
    assert.equal(sent, 1);
  } finally {
    global.fetch = old;
  }
});
test("A paid order keeps its business and original client without a phone merge", async () => {
  let settled = false;
  const admin = {
    from(table) {
      assert.ok(["orders", "businesses"].includes(table));
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        maybeSingle() {
          return {
            data: {
              client_id: "original",
              client_phone: "fixture",
              payment_status: "paid",
              order_code: "ORD",
            },
          };
        },
        single() {
          return { data: { cashback_enabled: true } };
        },
      };
    },
    async rpc(name, args) {
      assert.equal(name, "settle_order_bonus");
      assert.deepEqual(args, {
        p_business: "a",
        p_order: "order",
        p_action: "award",
        p_client: "original",
      });
      settled = true;
      return { data: { awarded: 10 } };
    },
  };
  const { awardCashbackForPaidOrder } = compile("lib/cashback.ts", {
    "@/lib/supabaseAdmin": { getSupabaseAdmin: () => admin },
  });
  await awardCashbackForPaidOrder("order", "a");
  assert.ok(settled);
});

test("Manual bonus requests derive tenant from authorized owner and reject invalid actions", async () => {
  let calls = [];
  const { POST } = compile("app/api/dashboard/cashback/route.ts", {
    "@/lib/supabaseAdmin": {
      verifyBusinessOwnerRequest: async (auth) =>
        auth === "Bearer owner"
          ? {
              ok: true,
              business: { id: "a" },
              admin: {
                from() {
                  return {
                    select() {
                      return this;
                    },
                    eq() {
                      return this;
                    },
                    order() {
                      return this;
                    },
                    limit() {
                      return { data: [] };
                    },
                  };
                },
              },
            }
          : { ok: false },
    },
    "@/lib/cashback": {
      adjustClientBonusManually: async (input) => {
        calls.push(input);
        return { ok: true, balanceAfter: 10 };
      },
    },
  });
  const run = (auth, body = {}) =>
    POST(
      new Request("https://example.test/api/dashboard/cashback", {
        method: "POST",
        headers: { Authorization: "Bearer " + auth },
        body: JSON.stringify({
          businessId: "b",
          clientId: "card",
          amount: 10,
          mode: "add",
          action: "adjust_client",
          requestId: "00000000-0000-4000-8000-000000000001",
          ...body,
        }),
      }),
    );
  assert.equal((await run("buyer")).status, 401);
  for (const body of [
    { action: "wrong" },
    { mode: "wrong" },
    { requestId: "" },
  ])
    assert.equal((await run("owner", body)).status, 400);
  assert.equal((await run("owner")).status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].businessId, "a");
});
test("Invoice debit accepts server identity only and never requests another spend for a replay", async () => {
  let buyer = null,
    sent,
    posted = false;
  const invoice = {
    id: "invoice",
    business_id: "shop",
    client_id: "card",
    order_id: "order",
    code: "INV",
    amount: 100,
    bonus_spent: 0,
  };
  const admin = {
    from(table) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        lt() {
          return this;
        },
        limit() {
          return { data: posted ? [{ client_id: "card" }] : [] };
        },
        maybeSingle() {
          return {
            data:
              table === "business_invoices"
                ? invoice
                : { halyk_api_enabled: true },
          };
        },
      };
    },
    rpc: async (name, args) => {
      sent = args;
      return { data: { orderId: "order" } };
    },
  };
  const { POST } = compile("app/api/pay/[code]/route.ts", {
    "@/lib/supabaseAdmin": { getSupabaseAdmin: () => admin },
    "@/lib/deliveryPricing": {},
    "@/lib/orderAccess": {
      verifiedOrderBuyer: async () => buyer,
      accessJson: (body, status) => Response.json(body, { status }),
    },
    "@/lib/cashback": {
      ownsBonusAccount: async (biz, card, actor) =>
        biz === "shop" && card === "card" && actor === "owner",
    },
  });
  const run = () =>
    POST(
      new Request("https://example.test/api/pay/INV", {
        method: "POST",
        body: JSON.stringify({
          useBonus: true,
          provider: "halyk",
          verified_buyer: "forged",
          clientId: "wrong",
        }),
      }),
      { params: Promise.resolve({ code: "INV" }) },
    );
  assert.equal((await run()).status, 403);
  assert.equal(sent, undefined);
  buyer = "owner";
  assert.equal((await run()).status, 200);
  assert.equal(sent.p_order.verified_buyer, "owner");
  assert.equal(sent.p_client, "card");
  assert.equal(sent.p_use_bonus, true);
  buyer = null;
  posted = true;
  assert.equal((await run()).status, 200);
  assert.equal(sent.p_use_bonus, false);
  posted = false;
  invoice.bonus_spent = 20;
  assert.equal((await run()).status, 200);
  assert.equal(sent.p_use_bonus, false);
});
test("Historical card lookup prefers verified ownership and rejects ambiguous own matches", async () => {
  let rows = [{ id: "mine", phone: "+7 700 000 00 00" }];
  const admin = {
    from() {
      return {
        select() {
          return this;
        },
        eq(k, v) {
          if (k === "business_id") {
            assert.equal(v, "a");
            return this;
          }
          assert.equal(k, "user_id");
          assert.equal(v, "u");
          return { data: rows };
        },
      };
    },
  };
  const { findClientByPhone } = compile("lib/cashback.ts", {
    "@/lib/supabaseAdmin": { getSupabaseAdmin: () => admin },
  });
  const find = () =>
    findClientByPhone({ businessId: "a", buyer: "u", rawPhone: "87000000000" });
  assert.equal((await find()).id, "mine");
  rows.push({ id: "other", phone: "+77000000000" });
  assert.equal(await find(), null);
});
