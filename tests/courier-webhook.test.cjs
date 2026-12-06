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
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(result.outputText, filename);
};

let rows, writes, adminCalls, outbound, beforeDeliveryUpdate;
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
    is(key, value) { filters.push(row => row[key] === value); return this; },
    order() { return this; },
    limit(value) { limit = value; return this; },
    update(value) { patch = value; return this; },
    async insert(value) { writes.push([table, value]); return { error: null }; },
    async maybeSingle() { const result = execute(); return { ...result, data: result.data[0] || null }; },
    then(resolve, reject) { return Promise.resolve().then(execute).then(resolve, reject); },
  };
}
mock("lib/supabaseAdmin.ts", { getSupabaseAdmin() { adminCalls++; return { from: query }; } });
mock("lib/telegramNotify.ts", { resolveOrderRecipientChatIds: () => [], notifyDeliveryStatusUpdate: async () => {} });

const webhook = require("../app/api/telegram/webhook/courier-webhook/route.ts");
const notificationWebhook = require("../app/api/telegram/webhook/route.ts");
const cabinet = require("../app/api/courier/route.ts");
const { advanceOwnCourierDeliveryStatus } = require("../lib/courierDispatch.ts");
const savedEnv = Object.fromEntries(["TELEGRAM_COURIER_BOT_TOKEN", "TELEGRAM_NOTIFY_BOT_TOKEN",
  "TELEGRAM_BOT_TOKEN", "TELEGRAM_COURIER_WEBHOOK_SECRET"].map(key => [key, process.env[key]]));
const realFetch = global.fetch;
beforeEach(() => {
  rows = {
    business_couriers: [{ id: "courier-a", business_id: "business-a", is_active: true,
      telegram_chat_id: "100", invite_token: "fixture-invite", completed_count: 0, total_earned: 0 }],
    deliveries: [{ id: "delivery-a", business_id: "business-a", provider: "own_courier",
      courier_id: "courier-a", order_id: "order-a", status: "request_sent", courier_payout: 100 }],
    orders: [{ id: "order-a", business_id: "business-a", status: "new", order_code: "test-order" }],
  };
  writes = []; adminCalls = 0; outbound = []; beforeDeliveryUpdate = null;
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

function req(body, header = "synthetic-webhook-secret") {
  return {
    headers: new Headers(header === null ? {} : { "x-telegram-bot-api-secret-token": header }),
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
    deliveryId: delivery.id, actor: { courierId: courier.id, businessId: "business-a" }, action: "accept",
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

test("invitation binds an unlinked courier but cannot overwrite another Telegram identity", async () => {
  const update = actor => ({ message: { from: { id: actor }, chat: { id: actor, type: "private" },
    text: "/start courier_fixture-invite" } });
  rows.business_couriers[0].telegram_chat_id = "";
  await webhook.POST(req(update(200)));
  assert.equal(rows.business_couriers[0].telegram_chat_id, "200");
  await webhook.POST(req(update(300)));
  assert.equal(rows.business_couriers[0].telegram_chat_id, "200");
});

test("cabinet requires an invitation or fresh signed Mini App data and cannot rebind Telegram", async () => {
  const unsigned = await cabinet.POST(req({ action: "login", phone: "+70000000000", telegramChatId: "100" }));
  assert.equal(unsigned.status, 401);
  assert.deepEqual(writes, []);
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: '{"id":100}' });
  const check = Array.from(params).map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("synthetic-courier-bot").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  // The account is identified before application data is fetched.
  const response = await cabinet.POST(req({ action: "login", telegramInitData: params.toString(), telegramChatId: "999" }));
  assert.equal(response.status, 200);
  params.set("user", '{"id":999}');
  assert.equal((await cabinet.POST(req({ action: "login", telegramInitData: params.toString() }))).status, 401);
  assert.equal(rows.business_couriers[0].telegram_chat_id, "100");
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
