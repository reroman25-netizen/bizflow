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
const orderId = "44444444-4444-4444-8444-444444444444";
const deliveryId = "55555555-5555-4555-8555-555555555555";
const replacementId = "66666666-6666-4666-8666-666666666666";
let rows, writes, adminCalls, outbound, beforeDeliveryUpdate, claims, notificationActions;
function mock(relativePath, exports) {
  const filename = require.resolve(path.join(root, relativePath));
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
function query(table) {
  const filters = [];
  let patch, deleting = false, limit = Infinity;
  const execute = () => {
    if (patch && table === "deliveries" && beforeDeliveryUpdate) beforeDeliveryUpdate();
    const matches = (rows[table] || []).filter(row => filters.every(filter => filter(row))).slice(0, limit);
    if (patch) for (const row of matches) {
      Object.assign(row, patch);
      writes.push([table, { ...patch }]);
    }
    if (deleting) {
      rows[table] = rows[table].filter(row => !matches.includes(row));
      if (table === "business_couriers") {
        for (const delivery of rows.deliveries) {
          if (matches.some(courier => delivery.courier_id === courier.id)) delivery.courier_id = null;
        }
      }
    }
    return { data: matches.map(row => ({ ...row })), error: null };
  };
  return {
    select() { return this; },
    eq(key, value) { filters.push(row => row[key] === value); return this; },
    in(key, values) { filters.push(row => values.includes(row[key])); return this; },
    not(key, operator, value) {
      filters.push(operator === "in"
        ? row => !value.slice(1, -1).split(",").includes(row[key])
        : row => row[key] !== value);
      return this;
    },
    filter(key, operator, value) { return operator === "is" ? this.is(key, value) : this.eq(key, value); },
    delete() { deleting = true; return this; },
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
mock("lib/telegramNotify.ts", {
  resolveOrderRecipientChatIds: (owner, recipients) => recipients?.length
    ? recipients.map(recipient => String(recipient.chat_id)) : owner ? [String(owner)] : [],
  notifyDeliveryStatusUpdate: async () => {},
  sendTelegramMessage: async () => true,
  handleTelegramConfirmPaymentCallback: async params => notificationActions.push(["payment", params.businessId]),
});
mock("lib/deliveryEngine.ts", {
  quoteDeliveryForOrder: async (order, business) => {
    notificationActions.push(["quote", business]);
    return { providerPrice: 1000, dropoffAddress: "synthetic" };
  },
  dispatchCourierForOrder: async params => {
    notificationActions.push(["dispatch", params.businessId]);
    return { delivery: { provider_price: 1000 }, alreadyExisted: false };
  },
});
const realGeo = require("../lib/kzGeo.ts");
mock("lib/kzGeo.ts", { ...realGeo, geocodeAddressInCity: async () => null });

const webhook = require("../app/api/telegram/webhook/courier-webhook/route.ts");
const notificationWebhook = require("../app/api/telegram/webhook/route.ts");
const dashboard = require("../app/api/dashboard/couriers/route.ts");
const cabinet = require("../app/api/courier/route.ts");
const { advanceOwnCourierDeliveryStatus } = require("../lib/courierDispatch.ts");
const savedEnv = Object.fromEntries(["TELEGRAM_COURIER_BOT_TOKEN", "TELEGRAM_NOTIFY_BOT_TOKEN",
  "TELEGRAM_BOT_TOKEN", "TELEGRAM_COURIER_WEBHOOK_SECRET", "TELEGRAM_WEBHOOK_SECRET", "NEXT_PUBLIC_SITE_URL", "COURIER_SESSION_SECRET"].map(key => [key, process.env[key]]));
const realFetch = global.fetch;
beforeEach(() => {
  rows = {
    businesses: [{ id: businessId, owner_id: "owner" }],
    business_couriers: [{ id: courierId, business_id: businessId, is_active: true, archived_at: null,
      telegram_chat_id: "100", courier_verified_at: "2026-12-01", courier_auth_version: authVersion, completed_count: 0, total_earned: 0 }],
    deliveries: [{ id: "delivery-a", business_id: businessId, provider: "own_courier",
      courier_id: courierId, order_id: "order-a", status: "request_sent", courier_payout: 100 }],
    orders: [{ id: "order-a", business_id: businessId, status: "new", order_code: "test-order" }],
  };
  notificationActions = []; claims = []; writes = []; adminCalls = 0; outbound = []; beforeDeliveryUpdate = null;
  process.env.NEXT_PUBLIC_SITE_URL = "https://courier.example";
  process.env.COURIER_SESSION_SECRET = "ab".repeat(32);
  process.env.TELEGRAM_COURIER_BOT_TOKEN = "synthetic-courier-bot";
  process.env.TELEGRAM_NOTIFY_BOT_TOKEN = "synthetic-notify-bot";
  delete process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_COURIER_WEBHOOK_SECRET = "synthetic-webhook-secret";
  process.env.TELEGRAM_WEBHOOK_SECRET = "synthetic-notification-secret";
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
  }, "synthetic-notification-secret"));
  await notificationWebhook.POST(req(callback("accept"), "synthetic-notification-secret"));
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


function notifyEvent(action, actor = 100, chat = actor) {
  return { callback_query: { id: "fixture", from: { id: actor },
    data: `${action}:${orderId}${action === "deliv_confirm" ? ":1000" : ""}`,
    message: { chat: { id: chat, type: chat < 0 ? "supergroup" : "private" }, message_id: 123 },
  } };
}

test("notification webhook fails closed before parsing without the configured matching secret", async () => {
  const reject = async header => {
    const request = req(notifyEvent("confirm_pay"), header);
    request.json = () => assert.fail("parsed an unauthorized body");
    assert.equal((await notificationWebhook.POST(request)).status, 403);
  };
  await reject(null);
  await reject("wrong-secret");
  await reject("synthetic-webhook-secret");
  delete process.env.TELEGRAM_WEBHOOK_SECRET;
  await reject("synthetic-notification-secret");
  process.env.TELEGRAM_WEBHOOK_SECRET = "invalid secret";
  await reject("synthetic-notification-secret");
  assert.equal(adminCalls, 0);
  assert.deepEqual(outbound, []);
  assert.deepEqual(notificationActions, []);
  assert.equal(notificationWebhook.GET, undefined);
  process.env.TELEGRAM_WEBHOOK_SECRET = "synthetic-notification-secret";
  delete process.env.TELEGRAM_NOTIFY_BOT_TOKEN;
  assert.equal((await notificationWebhook.POST(req(notifyEvent("confirm_pay"), "synthetic-notification-secret"))).status, 503);
  assert.equal(adminCalls, 0);
});

test("correct notification secret preserves payment, quote and dispatch for the business recipient", async () => {
  rows.orders[0].id = orderId;
  rows.business_channels = [{ business_id: businessId, owner_telegram_chat_id: "100",
    telegram_order_recipients: [{ chat_id: -123 }, { chat_id: 100 }] }];
  for (const action of ["confirm_pay", "deliv_quote", "deliv_confirm"]) {
    assert.equal((await notificationWebhook.POST(req(notifyEvent(action, 100, -123), "synthetic-notification-secret"))).status, 200);
  }
  assert.deepEqual(notificationActions, [["payment", businessId], ["quote", businessId], ["dispatch", businessId]]);
  for (const action of ["confirm_pay", "deliv_quote", "deliv_confirm"]) {
    await notificationWebhook.POST(req(notifyEvent(action, 200, -123), "synthetic-notification-secret"));
    await notificationWebhook.POST(req(notifyEvent(action, 100, -999), "synthetic-notification-secret"));
  }
  assert.equal(notificationActions.length, 3);
  await notificationWebhook.POST(req(notifyEvent("confirm_pay"), "synthetic-notification-secret"));
  assert.deepEqual(notificationActions.at(-1), ["payment", businessId]);
  assert.equal(notificationActions.length, 4);
  assert.ok(!outbound.includes("setWebhook"));
});

test("sending notification text and checkout media cannot register a webhook", async () => {
  const filename = require.resolve("../lib/telegramNotify.ts");
  const mocked = require.cache[filename];
  delete require.cache[filename];
  try {
    const notify = require(filename);
    await notify.sendTelegramMessage("100", "synthetic");
    await notify.sendTelegramMedia({ chatId: "100", fileUrl: "https://example.invalid/receipt",
      isPdf: true, captionHtml: "synthetic" });
    assert.ok(outbound.includes("sendMessage"));
    assert.ok(outbound.includes("sendDocument"));
    assert.ok(!outbound.includes("setWebhook"));
  } finally {
    require.cache[filename] = mocked;
  }
});

function ownerRequest(body, url = "https://courier.example/api/dashboard/couriers") {
  return {
    headers: new Headers({ authorization: "Bearer owner-fixture" }),
    nextUrl: new URL(url),
    json: async () => body,
  };
}

for (const mode of ["deactivate", "delete"]) {
  test(`${mode} blocks courier requests and leaves the delivery available for reassignment`, async () => {
    Object.assign(rows.businesses[0], { city: "Алматы", delivery_pickup_lat: 43.25, delivery_pickup_lng: 76.95 });
    Object.assign(rows.orders[0], { id: orderId, delivery_method: "Доставка курьером", delivery_address: "synthetic" });
    Object.assign(rows.deliveries[0], { id: deliveryId, order_id: orderId, status: "picked_up", picked_up_at: "existing" });
    rows.business_couriers.push({
      ...rows.business_couriers[0], id: replacementId, telegram_chat_id: "200", name: "Replacement",
    });
    const assignment = { action: "assign_order", orderId, courierId: replacementId, reassignDeliveryId: deliveryId };
    assert.equal((await dashboard.POST(ownerRequest({ ...assignment, confirmHandoff: true }))).status, 409);
    assert.equal(rows.deliveries[0].courier_id, courierId);
    const login = await cabinet.POST(req({ action: "login", telegramInitData: signedInitData().toString() }));
    const cookie = login.headers.get("set-cookie").split(";")[0].split("=")[1];
    const result = mode === "deactivate"
      ? await dashboard.PATCH(ownerRequest({ courierId, is_active: false }))
      : await dashboard.DELETE(ownerRequest(null, `https://courier.example/api/dashboard/couriers?courierId=${courierId}`));
    assert.equal(result.status, 200);
    assert.equal(rows.deliveries[0].courier_id, courierId);
    if (mode === "delete") assert.ok(rows.business_couriers[0].archived_at);
    for (const action of ["session", "heartbeat", "toggle_shift", "order_action"]) {
      assert.equal((await cabinet.POST(req({ action, deliveryId, orderAction: "deliver" }, null, cookie))).status, 401);
    }
    assert.equal((await cabinet.POST(req({ action: "login", telegramInitData: signedInitData().toString() }))).status, 401);
    const oldButton = callback("deliver");
    oldButton.callback_query.data = `courier_act:deliver:${deliveryId}`;
    await webhook.POST(req(oldButton));
    assert.equal(rows.deliveries[0].status, "picked_up");

    const visible = await dashboard.GET(ownerRequest(null));
    assert.equal(visible.status, 200);
    const pending = (await visible.json()).pendingOrders;
    assert.equal(pending[0].reassignDeliveryId, deliveryId);
    assert.equal(pending[0].handoffRequired, true);
    assert.equal((await dashboard.POST(ownerRequest(assignment))).status, 409);
    const assigned = await dashboard.POST(ownerRequest({ ...assignment, confirmHandoff: true }));
    assert.equal(assigned.status, 200);
    assert.equal(rows.deliveries.length, 1);
    assert.equal(rows.deliveries[0].courier_id, replacementId);
    assert.equal(rows.deliveries[0].status, "picked_up");
    assert.equal(rows.deliveries[0].picked_up_at, "existing");
    assert.ok(writes.some(([table, patch]) => table === "delivery_events" && patch.event_type === "own_courier_reassigned"));
  });
}
