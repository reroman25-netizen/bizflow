const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test, beforeEach, after } = require("node:test");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  return resolveFilename.call(this, request.startsWith("@/") ? path.join(root, request.slice(2)) : request, ...args);
};
require.extensions[".ts"] = (module, filename) => {
  const result = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  module._compile(result.outputText, filename);
};

const courierId = "11111111-1111-4111-8111-111111111111";
const businessId = "22222222-2222-4222-8222-222222222222";
const authVersion = "33333333-3333-4333-8333-333333333333";
let rows, writes, adminCalls, outbound, beforeDeliveryUpdate, claims;
function mock(relativePath, exports) {
  const filename = require.resolve(path.join(root, relativePath));
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
function query(table) {
  const filters = [];
  let patch, limit = Infinity;
  const execute = () => {
    if (patch && table === "deliveries" && beforeDeliveryUpdate) beforeDeliveryUpdate();
    const matches = (rows[table] || []).filter(row => filters.every(filter => filter(row))).slice(0, limit);
    if (patch) for (const row of matches) {
      Object.assign(row, patch);
      writes.push([table, { ...patch }]);
    }
    return { data: matches.map(row => ({ ...row })), error: null };
  };
  return {
    select() { return this; },
    eq(key, value) { filters.push(row => row[key] === value); return this; },
    in(key, values) { filters.push(row => values.includes(row[key])); return this; },
    not(key, operator, value) { assert.equal(operator, "is"); filters.push(row => row[key] !== value); return this; },
    is(key, value) { filters.push(row => row[key] === value); return this; },
    order() { return this; },
    limit(value) { limit = value; return this; },
    update(value) { patch = value; return this; },
    async insert(value) { writes.push([table, value]); return { error: null }; },
    async maybeSingle() { const result = execute(); return { ...result, data: result.data[0] || null }; },
    async single() { return this.maybeSingle(); },
    then(resolve, reject) { return Promise.resolve().then(execute).then(resolve, reject); },
  };
}
mock("lib/supabaseAdmin.ts", {
  getSupabaseAdmin() {
    adminCalls++;
    return {
      from: query,
      auth: { async getUser(token) { return { data: { user: token === "owner-fixture" ? { id: "owner" } : null } }; } },
      rpc(name, args) {
        claims.push([name, args]);
        return { async maybeSingle() { return { data: { courier_id: courierId, telegram_id: "100" } }; } };
      },
    };
  },
});
mock("lib/telegramNotify.ts", { resolveOrderRecipientChatIds: () => [], notifyDeliveryStatusUpdate: async () => {} });

const webhook = require("../app/api/telegram/webhook/courier-webhook/route.ts");
const notificationWebhook = require("../app/api/telegram/webhook/route.ts");
const dashboard = require("../app/api/dashboard/couriers/route.ts");
const cabinet = require("../app/api/courier/route.ts");
const { advanceOwnCourierDeliveryStatus } = require("../lib/courierDispatch.ts");
const savedEnv = Object.fromEntries(["TELEGRAM_COURIER_BOT_TOKEN", "TELEGRAM_NOTIFY_BOT_TOKEN",
  "TELEGRAM_BOT_TOKEN", "TELEGRAM_COURIER_WEBHOOK_SECRET", "NEXT_PUBLIC_SITE_URL", "COURIER_SESSION_SECRET"].map(key => [key, process.env[key]]));
const realFetch = global.fetch;
beforeEach(() => {
  rows = {
    businesses: [{ id: businessId, owner_id: "owner" }],
    business_couriers: [{ id: courierId, business_id: businessId, is_active: true,
      telegram_chat_id: "100", courier_verified_at: "2026-12-01", courier_auth_version: authVersion, completed_count: 0, total_earned: 0 }],
    deliveries: [{ id: "delivery-a", business_id: businessId, provider: "own_courier",
      courier_id: courierId, order_id: "order-a", status: "request_sent", courier_payout: 100 }],
    orders: [{ id: "order-a", business_id: businessId, status: "new", order_code: "test-order" }],
  };
  claims = []; writes = []; adminCalls = 0; outbound = []; beforeDeliveryUpdate = null;
  process.env.NEXT_PUBLIC_SITE_URL = "https://courier.example";
  process.env.COURIER_SESSION_SECRET = "ab".repeat(32);
  process.env.TELEGRAM_COURIER_BOT_TOKEN = "synthetic-courier-bot";
  process.env.TELEGRAM_NOTIFY_BOT_TOKEN = "synthetic-notify-bot";
  delete process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_COURIER_WEBHOOK_SECRET = "synthetic-webhook-secret";
  global.fetch = async url => {
    outbound.push(new URL(url).pathname.split("/").at(-1));
    return new Response(null, { status: 200 });
  };
});
after(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  global.fetch = realFetch;
});

function req(body, header = "synthetic-webhook-secret", cookie, origin = "https://courier.example") {
  return {
    headers: new Headers({ origin, ...(header === null ? {} : { "x-telegram-bot-api-secret-token": header }) }),
    cookies: { get: () => cookie ? { value: cookie } : undefined },
    json: async () => body,
  };
}
function callback(action, actor = 100, chatId = actor, chatType = "private") {
  return { callback_query: { id: "example-callback", from: { id: actor }, data: `courier_act:${action}:delivery-a`,
    message: { chat: { id: chatId, type: chatType }, message_id: 123 } } };
}

test("rejects absent, wrong and unconfigured webhook credentials before parsing or privileged access", async () => {
  for (const header of [null, "invalid"]) {
    const request = req(null, header);
    request.json = () => assert.fail("body parsed before authorization");
    assert.equal((await webhook.POST(request)).status, 403);
  }
  delete process.env.TELEGRAM_COURIER_WEBHOOK_SECRET;
  assert.equal((await webhook.POST(req(callback("accept")))).status, 403);
  assert.equal(adminCalls, 0);
  assert.deepEqual(outbound, []);
  assert.equal(webhook.GET, undefined);
});

test("rejects an invalid body and a shared notification bot configuration", async () => {
  assert.equal((await webhook.POST(req(null))).status, 400);
  process.env.TELEGRAM_COURIER_BOT_TOKEN = process.env.TELEGRAM_NOTIFY_BOT_TOKEN;
  assert.equal((await webhook.POST(req(callback("accept")))).status, 503);
  assert.equal(adminCalls, 0);
});

test("only the assigned courier in a private chat can advance through the workflow", async () => {
  for (const update of [callback("accept", 200), callback("accept", 100, 200, "group"), callback("deliver")]) {
    assert.equal((await webhook.POST(req(update))).status, 200);
    assert.deepEqual(writes, []);
    assert.equal(rows.deliveries[0].status, "request_sent");
  }
  for (const [action, status] of [["accept", "courier_found"], ["pickup", "picked_up"], ["deliver", "delivered"]]) {
    assert.equal((await webhook.POST(req(callback(action)))).status, 200);
    assert.equal(rows.deliveries[0].status, status);
  }
  const count = writes.length;
  await webhook.POST(req(callback("deliver")));
  await webhook.POST(req(callback("accept")));
  assert.equal(writes.length, count);
  assert.equal(rows.business_couriers[0].completed_count, 1);
  assert.equal(rows.orders[0].status, "done");
  assert.ok(outbound.includes("editMessageReplyMarkup"));
  assert.ok(!outbound.includes("setWebhook"));
});

test("enforces business, active courier, assignment, order tenant and provider", async () => {
  const delivery = rows.deliveries[0], courier = rows.business_couriers[0], order = rows.orders[0];
  const action = () => advanceOwnCourierDeliveryStatus({
    deliveryId: delivery.id, actor: { courierId: courier.id, businessId, authVersion }, action: "accept",
  });
  for (const [row, field, denied] of [[delivery, "business_id", "other"], [courier, "business_id", "other"],
    [courier, "is_active", false], [delivery, "courier_id", null], [order, "business_id", "other"],
    [delivery, "provider", "yandex"]]) {
    const stored = row[field];
    row[field] = denied;
    await assert.rejects(action);
    row[field] = stored;
  }
  assert.deepEqual(writes, []);
});

test("does not overwrite a concurrent status change", async () => {
  beforeDeliveryUpdate = () => { rows.deliveries[0].status = "cancelled"; };
  await assert.rejects(advanceOwnCourierDeliveryStatus({
    deliveryId: "delivery-a", actor: { telegramUserId: "100" }, action: "accept",
  }));
  assert.equal(rows.deliveries[0].status, "cancelled");
  assert.deepEqual(writes, []);
});

test("the bot submits a hashed invitation claim without binding the profile", async () => {
  const invite = "A".repeat(32);
  await webhook.POST(req({ message: {
    from: { id: 200 }, chat: { id: 200, type: "private" }, text: `/start courier_${invite}`,
  } }));
  assert.equal(claims.length, 1);
  const [name, args] = claims[0];
  assert.equal(name, "claim_courier_invite");
  assert.equal(args.p_telegram_id, "200");
  assert.match(args.p_invite_hash, /^[a-f0-9]{64}$/);
  assert.match(args.p_confirmation_hash, /^[a-f0-9]{64}$/);
  assert.deepEqual(writes, []);
});

function signedInitData(actor = 100, age = 0) {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000) - age), user: JSON.stringify({ id: actor }),
  });
  const check = Array.from(params).map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("synthetic-courier-bot").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params;
}

test("cabinet issues a protected cookie only for a verified Telegram profile", async () => {
  const unsigned = await cabinet.POST(req({ action: "login", phone: "+70000000000", inviteToken: "legacy" }));
  assert.equal(unsigned.status, 401);
  const params = signedInitData();
  const response = await cabinet.POST(req({ action: "login", telegramInitData: params.toString() }));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /^__Host-tiyin-courier=.+; Path=\/; .+; Secure; HttpOnly; SameSite=None; Partitioned$/);
  assert.equal(response.headers.get("cache-control"), "no-store");
  params.set("user", '{"id":999}');
  assert.equal((await cabinet.POST(req({ action: "login", telegramInitData: params.toString() }))).status, 401);
  assert.equal((await cabinet.POST(req({ action: "login", telegramInitData: signedInitData(100, 301).toString() }))).status, 401);
  rows.business_couriers[0].courier_verified_at = null;
  assert.equal((await cabinet.POST(req({ action: "login", telegramInitData: signedInitData().toString() }))).status, 401);
});

test("cabinet refuses a foreign Origin, another profile, and a revoked session", async () => {
  const login = await cabinet.POST(req({ action: "login", telegramInitData: signedInitData().toString() }));
  const cookie = login.headers.get("set-cookie").split(";")[0].split("=")[1];
  const reload = await cabinet.POST(req({ action: "login", telegramInitData: signedInitData(100, 301).toString() }, null, cookie));
  assert.equal(reload.status, 200);
  assert.equal(reload.headers.get("set-cookie"), null);
  assert.equal((await cabinet.POST(req({ action: "login", telegramInitData: signedInitData(200, 301).toString() }, null, cookie))).status, 401);
  const heartbeat = () => cabinet.POST(req({ action: "heartbeat" }, null, cookie));
  assert.equal((await heartbeat()).status, 200);
  assert.equal((await cabinet.POST(req({ action: "heartbeat" }, null, cookie, "https://other.example"))).status, 403);
  assert.equal((await cabinet.POST(req({ action: "login", profileId: businessId,
    telegramInitData: signedInitData().toString() }))).status, 401);
  rows.business_couriers[0].is_active = false;
  assert.equal((await heartbeat()).status, 401);
  rows.business_couriers[0].is_active = true;
  rows.business_couriers[0].courier_auth_version = businessId;
  assert.equal((await heartbeat()).status, 401);
  assert.equal((await cabinet.POST(req({ action: "heartbeat" }, null, cookie + "0"))).status, 401);
});

test("notification bot no longer binds a courier or advances a delivery", async () => {
  await notificationWebhook.POST(req({
    message: { from: { id: 200 }, chat: { id: 200, type: "private" }, text: "/start courier_fixture-invite" },
  }));
  await notificationWebhook.POST(req(callback("accept")));
  assert.deepEqual(writes, []);
  assert.equal(rows.deliveries[0].status, "request_sent");
  assert.equal(rows.business_couriers[0].telegram_chat_id, "100");
});


test("owner access controls scope invitations and revoke the active session version", async () => {
  const request = (body, owner = true) => ({
    headers: new Headers(owner ? { authorization: "Bearer owner-fixture" } : {}),
    json: async () => ({ courierId, ...body }),
  });
  const courier = rows.business_couriers[0];
  assert.equal((await dashboard.PATCH(request({ action: "confirm_invite", confirmationCode: "0123456789" }, false))).status, 401);
  assert.deepEqual(claims, []);
  const confirmation = await dashboard.PATCH(request({ action: "confirm_invite", confirmationCode: "0123456789" }));
  assert.equal(confirmation.status, 200);
  assert.equal(claims[0][0], "confirm_courier_invite");
  assert.equal(claims[0][1].p_business_id, businessId);

  assert.equal((await dashboard.PATCH(request({ action: "issue_invite" }))).status, 409);
  const oldVersion = courier.courier_auth_version;
  assert.equal((await dashboard.PATCH(request({ action: "reset_binding" }))).status, 200);
  assert.notEqual(courier.courier_auth_version, oldVersion);
  assert.equal(courier.courier_verified_at, null);
  assert.equal(courier.telegram_chat_id, "");
  const issued = await dashboard.PATCH(request({ action: "issue_invite" }));
  assert.equal(issued.status, 200);
  const issuedBody = await issued.json();
  assert.match(issuedBody.invitation, /start=courier_[A-Za-z0-9_-]{32}$/);
  assert.match(courier.courier_invite_hash, /^[a-f0-9]{64}$/);
  assert.ok(!issuedBody.invitation.includes(courier.courier_invite_hash));

  const currentVersion = courier.courier_auth_version;
  assert.equal((await dashboard.PATCH(request({ is_active: false, is_online: true }))).status, 200);
  assert.equal(courier.is_active, false);
  assert.equal(courier.is_online, false);
  assert.equal(courier.courier_invite_hash, null);
  assert.notEqual(courier.courier_auth_version, currentVersion);
});

test("logout removes the browser session cookie using the same scope", async () => {
  const response = await cabinet.POST(req({ action: "logout" }));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /^__Host-tiyin-courier=; Path=\/; Max-Age=0; Secure; HttpOnly; SameSite=None; Partitioned$/);
  assert.equal(adminCalls, 0);
});
