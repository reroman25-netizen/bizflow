const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const fs = require("node:fs");
const https = require("node:https");
const { EventEmitter } = require("node:events");
const { Readable } = require("node:stream");
const path = require("node:path");
const Module = require("node:module");
const { test, beforeEach, after } = require("node:test");
const sharp = require("sharp");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  return resolve.call(this, request.startsWith("@/") ? path.join(root, request.slice(2)) : request, ...args);
};
require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, file);

const managerToken = "200:test-manager-token";
const childToken = "100:test-shop-token";
const key = "a1".repeat(32);
const actor = "00000000-0000-4000-8000-000000000001";
const businessId = "00000000-0000-4000-8000-000000000002";
const appId = "00000000-0000-4000-8000-000000000003";
const webhookId = "00000000-0000-4000-8000-000000000004";
const credentialRevision = "00000000-0000-4000-8000-000000000005";
const shopUrl = "https://tiyin.kz/apps/" + appId;
const shopHook = "https://tiyin.kz/api/telegram/managed/webhook/" + webhookId;
const originalFetch = global.fetch;
const originalRequest = https.request;
let calls, reads, claim, priorHook, ciphertext, errorMethod, receipt, failSession, options, titanOwner;

const filename = require.resolve("../lib/supabaseAdmin.ts");
require.cache[filename] = { id: filename, filename, loaded: true, exports: {
  getSupabaseAdmin: () => ({
    auth: { getUser: async () => ({ data: { user: failSession ? null : { id: actor } }, error: null }) },
    async rpc(name, params) {
      reads.push([name, params]);
      if (name.endsWith("_options")) return { data: options };
      if (name.endsWith("_titan_owner")) return { data: titanOwner };
      if (name.endsWith("_recover_titan")) return { data: true };
      if (name.endsWith("_record")) ciphertext = params.p_ciphertext;
      if (name.endsWith("_claim")) return { data: claim };
      if (name.endsWith("_finish")) {
        ciphertext = params.p_ciphertext || ciphertext;
        return { data: true };
      }
      if (name.endsWith("_webhook")) return { data: receipt ?? {
        botId: 100, appId, name: "Titan", username: "TitanTiyinShopBot", ciphertext, active: true,
      } };
      return { data: null };
    },
  }),
} };
const { claimManagedBot, receiveManagedBotEvent, receiveManagedShopUpdate, handleManagedBotEvent, managedBotConnection } =
  require("../lib/managedTelegram.server.ts");
const png = sharp({ create: { width: 512, height: 512, channels: 3, background: "#ffffff" } }).png().toBuffer();

beforeEach(() => {
  process.env.TELEGRAM_MANAGED_ENCRYPTION_KEY = key;
  delete process.env.TELEGRAM_MANAGED_MANAGER_TOKEN;
  process.env.TELEGRAM_NOTIFY_BOT_TOKEN = managerToken;
  process.env.TELEGRAM_MANAGED_MANAGER_WEBHOOK_SECRET = "manager-webhook";
  process.env.TELEGRAM_WEBHOOK_SECRET = "notifications-webhook";
  process.env.TIYIN_APPS_ORIGIN = "https://tiyin.kz";
  process.env.NEXT_PUBLIC_SITE_URL = "https://tiyin.kz";
  calls = [];
  reads = [];
  claim = { webhookId, username: "TitanTiyinShopBot", name: "Titan", description: "Магазин", credentialRevision };
  priorHook = "";
  ciphertext = null;
  errorMethod = null;
  receipt = null;
  failSession = false;
  options = { canRecover: true, bots: [] };
  titanOwner = actor;

  global.fetch = async (url) => {
    assert.equal(url, shopUrl + "/512.png");
    return new Response(await png, { headers: { "content-type": "image/png" } });
  };
  https.request = (options, onResponse) => {
    const request = new EventEmitter();
    request.end = async body => {
      try {
        assert.equal(options.hostname, "api.telegram.org");
        const [, token, method] = /^\/bot([^/]+)\/(.+)$/.exec(options.path);
        const type = options.headers["content-type"];
        const params = type.startsWith("multipart/")
          ? await new Response(body, { headers: { "content-type": type } }).formData() : JSON.parse(body);
        calls.push([method, token, params]);
        if (method === errorMethod) throw new Error("error potentially containing " + token);
        const result = {
          getMe: token === managerToken
            ? { id: 200, username: "tiyinapp", is_bot: true, can_manage_bots: true }
            : { id: 100, username: "TitanTiyinShopBot", is_bot: true },
          getManagedBotToken: childToken,
          getWebhookInfo: { url: priorHook },
        }[method] ?? true;
        const response = Readable.from([Buffer.from(JSON.stringify({ ok: true, result }))]);
        response.statusCode = 200;
        onResponse(response);
      } catch (error) {
        request.emit("error", error);
      }
    };
    return request;
  };
});
after(() => {
  global.fetch = originalFetch;
  https.request = originalRequest;
});

const event = { managed_bot: { user: { id: 300, is_bot: false }, bot: {
  id: 100, username: "TitanTiyinShopBot", is_bot: true,
} } };
const start = { message: { text: "/start", from: { id: 400, is_bot: false }, chat: { id: 400, type: "private" } } };
function initData(token = managerToken, age = 0) {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000) - age), user: JSON.stringify({ id: 300, is_bot: false }),
  });
  const signed = Array.from(params.entries()).map(([k, v]) => k + "=" + v).sort().join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  params.set("hash", createHmac("sha256", secret).update(signed).digest("hex"));
  return params.toString();
}
function post(body, headers = {}) {
  return new Request("https://tiyin.kz", { method: "POST", body: JSON.stringify(body), headers });
}
function bind(signed = initData()) {
  return claimManagedBot(post({ botId: 100, businessId, appId, initData: signed }, { authorization: "Bearer mock" }));
}

test("manager accepts only verified updates and stores ciphertext automatically", async () => {
  assert.equal(await handleManagedBotEvent({ callback_query: { id: "unchanged" } }, managerToken), null);
  assert.equal((await receiveManagedBotEvent(post(event))).status, 403);
  assert.equal((await handleManagedBotEvent(event, "201:other-token")).status, 403);
  assert.equal(calls.length, 0);
  assert.equal((await receiveManagedBotEvent(post(event, { "x-telegram-bot-api-secret-token": "manager-webhook" }))).status, 200);
  assert.deepEqual(calls.map(([method]) => method), ["getMe", "getManagedBotToken", "getMe"]);
  assert.equal(reads[0][1].p_creator, 300);
  assert.match(ciphertext, /^enc:v1:/);
  assert.ok(!ciphertext.includes(childToken));
  await handleManagedBotEvent(event, managerToken);
  assert.notEqual(reads[0][1].p_ciphertext, reads[1][1].p_ciphertext);
});

test("setup verifies both identities and programs only the approved child", async () => {
  failSession = true;
  assert.equal((await bind()).status, 401);
  failSession = false;
  assert.equal((await bind(initData(childToken))).status, 403);
  assert.equal(reads.length, 0);
  const response = await bind();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).storefrontUrl, shopUrl);
  assert.equal(reads[0][1].p_actor, actor);
  assert.equal(reads[0][1].p_creator, 300);
  assert.equal(reads[0][1].p_business, businessId);
  const changes = calls.filter(([method]) => method.startsWith("set"));
  assert.deepEqual(changes.map(([method]) => method), [
    "setMyName", "setMyDescription", "setMyShortDescription", "setMyProfilePhoto", "setChatMenuButton", "setWebhook",
  ]);
  assert.ok(changes.every(([, token]) => token === childToken));
  assert.equal(changes[3][2].get("icon").type, "image/jpeg");
  assert.equal(changes[4][2].menu_button.web_app.url, shopUrl);
  assert.equal(changes[5][2].url, shopHook);
  assert.deepEqual(changes[5][2].allowed_updates, ["message"]);
  assert.equal(changes[5][2].drop_pending_updates, false);
  assert.match(ciphertext, /^enc:v1:/);

  const secret = changes[5][2].secret_token;
  const deliver = (update, hook = webhookId) =>
    receiveManagedShopUpdate(post(update, { "x-telegram-bot-api-secret-token": secret }), hook);
  assert.equal((await deliver(start, appId)).status, 403);
  assert.equal((await deliver({ message: { ...start.message, chat: { id: -1, type: "group" } } })).status, 200);
  assert.equal((await deliver({ message: { ...start.message, text: "/start@OtherBot" } })).status, 200);
  assert.ok(!calls.some(([method]) => method === "sendMessage"));
  assert.equal((await deliver(start)).status, 200);
  const [method, token, body] = calls.at(-1);
  assert.equal(method, "sendMessage");
  assert.equal(token, childToken);
  assert.equal(body.chat_id, 400);
  assert.equal(body.reply_markup.inline_keyboard[0][0].web_app.url, shopUrl);
  receipt = { botId: 101, appId, name: "Other", username: "OtherBot", ciphertext, active: true };
  assert.equal((await deliver(start)).status, 503);
});

test("refuses to overwrite an existing foreign webhook and permits a safe retry", async () => {
  priorHook = "https://other.example/hook";
  assert.equal((await bind()).status, 409);
  assert.ok(!calls.some(([method]) => method.startsWith("set")));
  assert.equal(reads.at(-1)[1].p_ciphertext, null);
  priorHook = shopHook;
  errorMethod = "setMyName";
  const response = await bind();
  assert.equal(response.status, 503);
  assert.ok(!(await response.text()).includes(childToken));
  assert.equal(reads.at(-1)[1].p_ciphertext, null);
  errorMethod = null;
  assert.equal((await bind()).status, 200);
});

function connection(action, signed = initData()) {
  return managedBotConnection(post({ action, businessId, appId, initData: signed }, { authorization: "Bearer mock" }));
}

test("connection screen does not disclose pending bots without signed Telegram identity", async () => {
  options = { canRecover: true, bots: [{ botId: 100, username: "TitanTiyinShopBot", active: false }] };
  const publicStatus = await (await connection("status", "")).json();
  assert.deepEqual(publicStatus, { bots: [], canRecover: false, telegramVerified: false, launchState: "missing" });
  const verified = await (await connection("status")).json();
  assert.equal(verified.bots[0].username, "TitanTiyinShopBot");
  assert.equal(verified.telegramVerified, true);
  assert.equal(reads.at(-1)[1].p_creator, 300);
  const expired = await (await connection("status", initData(managerToken, 3601))).json();
  assert.equal(expired.launchState, "expired");
  assert.deepEqual(expired.bots, []);
  const denied = await (await connection("status", initData("999:untrusted-test-bot"))).json();
  assert.equal(denied.launchState, "invalid");
  assert.deepEqual(denied.bots, []);
  assert.equal(reads.at(-1)[1].p_creator, null);
  options = null;
  assert.equal((await connection("recover")).status, 404);
});

test("Titan recovery verifies owner, ticket, private chat, Telegram selection and the exact bot", async () => {
  const response = await connection("recover");
  assert.equal(response.status, 200);
  const { recoveryUrl } = await response.json();
  const ticket = new URL(recoveryUrl).searchParams.get("start");
  assert.ok(ticket.length <= 64);
  const startRecovery = id => ({ message: { text: "/start " + ticket, from: { id, is_bot: false },
    chat: { id, type: "private" } } });
  await handleManagedBotEvent(startRecovery(301), managerToken);
  assert.equal(calls.filter(([method]) => method === "sendMessage").length, 0);
  await handleManagedBotEvent(startRecovery(300), managerToken);
  const id = calls.at(-1)[2].reply_markup.keyboard[0][0].request_users.request_id;
  const share = (requestId, username = "TitanTiyinShopBot") => ({ message: {
    from: { id: 300, is_bot: false }, chat: { id: 300, type: "private" },
    users_shared: { request_id: requestId, users: [{ user_id: 100, username }] },
  } });
  assert.equal(await handleManagedBotEvent(share(id ^ 1), managerToken), null);
  titanOwner = "00000000-0000-4000-8000-000000000099";
  assert.equal(await handleManagedBotEvent(share(id), managerToken), null);
  titanOwner = actor;
  await handleManagedBotEvent(share(id, "OtherBot"), managerToken);
  assert.ok(!reads.some(([method]) => method.endsWith("_recover_titan")));
  assert.equal((await handleManagedBotEvent(share(id), managerToken)).status, 200);
  const recovery = reads.find(([method]) => method.endsWith("_recover_titan"))[1];
  assert.equal(recovery.p_actor, actor);
  assert.equal(recovery.p_creator, 300);
  assert.equal(recovery.p_bot, 100);
  assert.match(recovery.p_ciphertext, /^enc:v1:/);
  assert.ok(!recovery.p_ciphertext.includes(childToken));
  assert.match(calls.at(-1)[2].text, /Бот найден/);
  assert.equal(await handleManagedBotEvent({
    message: { ...startRecovery(300).message, text: "/start id_" + "a".repeat(48) },
  }, managerToken), null);
});

test("a launch signed by the configured business bot uses the separate manager for provisioning", async () => {
  const businessToken = "205:test-business-bot-token";
  process.env.TELEGRAM_NOTIFY_BOT_TOKEN = businessToken;
  process.env.TELEGRAM_MANAGED_MANAGER_TOKEN = managerToken;
  const status = await connection("status", initData(businessToken, 20 * 60));
  assert.equal((await status.json()).telegramVerified, true);
  const response = await bind(initData(businessToken, 20 * 60));
  assert.equal(response.status, 200);
  const tokenCall = calls.find(([method]) => method === "getManagedBotToken");
  assert.equal(tokenCall[1], managerToken);
  assert.equal((await bind(initData(businessToken, 3601))).status, 403);
  assert.equal((await bind(initData("209:test-unconfigured-bot-token"))).status, 403);
  assert.equal((await bind(initData(businessToken, -60))).status, 403);
});
