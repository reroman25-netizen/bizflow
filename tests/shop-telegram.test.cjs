const assert = require("node:assert/strict");
const { createCipheriv, createHmac } = require("node:crypto");
const { EventEmitter } = require("node:events");
const { readFileSync } = require("node:fs");
const https = require("node:https");
const path = require("node:path");
const Module = require("node:module");
const { Readable } = require("node:stream");
const { test, beforeEach, after } = require("node:test");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith("@/") ? path.join(root, name.slice(2)) : name, ...args);
};
require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, file);

const botId = 777;
const businessId = "10000000-0000-4000-8000-000000000001";
const appId = "10000000-0000-4000-8000-000000000002";
const botToken = "777:only-a-test";
const key = "2b".repeat(32);
const subkey = createHmac("sha256", Buffer.from(key, "hex")).update("tiyin-managed-bots/v1/token").digest();
const iv = Buffer.alloc(12, 1);
const cipher = createCipheriv("aes-256-gcm", subkey, iv);
cipher.setAAD(Buffer.from(String(botId)));
const ciphertext = Buffer.concat([cipher.update(botToken), cipher.final()]);
const binding = { botId,businessId,appId,name:"Shop",username:"ShopTestBot",
  ciphertext: "enc:v1:" + [iv,cipher.getAuthTag(),ciphertext].map(b => b.toString("base64url")).join(":") };
let allowed, failure, outbound, calls, changes, jobs;
const admin = {
  auth: { async getUser() { return { data: { user: { id: businessId } } }; } },
  async rpc(name, args) {
    calls.push([name,args]);
    if (name === "telegram_shop_binding") return {data:allowed ? binding : null};
    if (name === "telegram_shop_claim") return {data: jobs.shift() ?? null};
    if (name === "telegram_shop_dispatch") return {data:{...binding,recipient:999,
      settings:{ welcome:{text:"Welcome!"} }}};
    return {data:true};
  },
  from(table) {
    return {
      upsert(row) { changes.push([table,row]); return {error:null}; },
      update(row) { changes.push([table,row]); return this; },
      eq() { return this; },
    };
  },
};
const adminPath = path.join(root, "lib/supabaseAdmin.ts");
require.cache[adminPath] = { id: adminPath, filename: adminPath, loaded: true, exports: { getSupabaseAdmin: () => admin } };
const { ingestShopTelegram, manageShopTelegram, runShopTelegramTick } = require("../lib/shopTelegram.server.ts");
const request = https.request;

beforeEach(() => {
  process.env.TIYIN_TELEGRAM_V2 = "1";
  process.env.TELEGRAM_MANAGED_ENCRYPTION_KEY = key;
  process.env.TIYIN_APPS_ORIGIN = "https://fixture.invalid";
  failure = ""; allowed = true; outbound = []; calls = []; changes = []; jobs = [];
  https.request = (options, done) => {
    assert.equal(options.hostname, "api.telegram.org");
    const method = options.path.split("/").at(-1);
    const req = new EventEmitter();
    req.end = body => {
      outbound.push([method, JSON.parse(body)]);
      const result = method === "getChatMenuButton"
        ? { type:"web_app",web_app:{ url:"https://fixture.invalid/titan" } } : true;
      const response = Readable.from([Buffer.from(JSON.stringify(method === failure
        ? {ok:false,error_code:429,parameters:{retry_after:60},description:botToken}
        : {ok:true,result}))]);
      response.statusCode = method === failure ? 429 : 200;
      done(response);
    };
    return req;
  };
});
after(() => { https.request = request; });

function post(data) {
  return new Request("https://fixture.invalid/api/telegram/managed/settings", {
    method:"POST",headers:{authorization:"Bearer mock","content-type":"application/json"},
    body:JSON.stringify({businessId,appId,botId,...data}),
  });
}

test("profile mutations keep the configured shop URL and require Telegram acknowledgement", async () => {
  const body = {action:"profile",name:"Titan",description:"Full",shortDescription:"Short",menuLabel:"Магазин"};
  allowed = false;
  assert.equal((await manageShopTelegram(post(body))).status,404);
  assert.equal(outbound.length,0);
  allowed = true;
  failure = "setMyShortDescription";
  const rejected = await manageShopTelegram(post(body));
  assert.equal(rejected.status,503);
  assert.ok(!(await rejected.text()).includes(botToken));
  assert.equal(changes.length,0);
  failure = "";
  assert.equal((await manageShopTelegram(post(body))).status,200);
  assert.deepEqual(outbound.at(-1), ["setChatMenuButton", {menu_button:{
    type:"web_app",text:"Магазин",web_app:{url:"https://fixture.invalid/titan"},
  }}]);
});

test("only private Telegram messages enter customer ingress and commands stay out of dialogs", async () => {
  const message = { from:{id:999,first_name:"Buyer"},chat:{type:"private",id:999} };
  await ingestShopTelegram("fixture", {update_id:1,message:{...message,chat:{id:-1,type:"group"},text:"hi"}});
  await ingestShopTelegram("fixture", {update_id:2,message:{...message,text:"/unknown"}});
  assert.equal(calls.length,0);
  await ingestShopTelegram("fixture", {update_id:3,message:{...message,text:"/unsubscribe"}});
  assert.equal(calls[0][1].p_kind,"consent");
  assert.equal(calls[0][1].p_payload.choice,"unsubscribe");
  await ingestShopTelegram("fixture", {update_id:4,message:{...message,caption:"recording",voice:{file_id:"fixture-voice"}}});
  assert.equal(calls[1][1].p_kind,"incoming");
  assert.equal(calls[1][1].p_payload.contentType,"audio/ogg");
});

test("queue obeys Retry After and never logs or returns the bot token", async () => {
  jobs.push({id:"fixture",bot_id:botId,recipient:999,claim_token:"lease",attempts:1,kind:"start",payload:{}});
  failure = "sendMessage";
  await runShopTelegramTick();
  const shot = changes.find(([table]) => table === "telegram_shop_jobs")[1];
  assert.equal(shot.state,"queued");
  assert.ok(Date.parse(shot.due_at) >= Date.now()+55_000);
  assert.ok(changes.some(([table]) => table === "telegram_shop_settings"));
  assert.ok(!JSON.stringify(changes).includes(botToken));
});

test("The OS publication summary reads channels and settings only for the requested owned business", async () => {
  const originalRpc = admin.rpc;
  const originalFrom = admin.from;
  const anotherBusiness = "10000000-0000-4000-8000-000000000003";
  const anotherApp = "10000000-0000-4000-8000-000000000004";
  process.env.TIYIN_TELEGRAM_V3 = "1";
  try {
    admin.rpc = async (name, args) => {
      assert.equal(name, "telegram_shop_workspace");
      assert.deepEqual(args, { p_owner: businessId });
      return { data: [
        { id: appId, businessId, botId, name: "Titan", username: "TestBot" },
        { id: anotherApp, businessId: anotherBusiness, botId: 123, name: "Other", username: "OtherBot" },
      ] };
    };
    admin.from = table => {
      const filters = {};
      return {
        select() { return this; },
        eq(key, value) { filters[key] = value; return this; },
        in(key, values) { filters[key] = values; return this; },
        then(resolve) {
          assert.equal(filters.business_id, businessId);
          if (table === "telegram_shop_settings") {
            assert.deepEqual(filters.bot_id, [botId]);
            return resolve({ data: [{ app_id: appId, bot_id: botId, enabled: false }] });
          }
          assert.equal(table, "telegram_shop_destinations");
          assert.deepEqual(filters.app_id, [appId]);
          assert.equal(filters.kind, "channel");
          return resolve({ data: [{ app_id: appId, bot_id: botId, title: "Новости" }] });
        },
      };
    };
    const response = await manageShopTelegram(new Request(
      "https://fixture.invalid/api/telegram/managed/settings?action=workspace&businessId=" + businessId,
      { headers: { authorization: "Bearer mock" } },
    ));
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).shops, [
      { id: appId, businessId, botId, name: "Titan", username: "TestBot", channel: "Новости", enabled: false },
    ]);
  } finally {
    delete process.env.TIYIN_TELEGRAM_V3;
    admin.rpc = originalRpc;
    admin.from = originalFrom;
  }
});

test("The Telegram workspace checks the owning session, application and legacy bot together", async () => {
  const originalRpc = admin.rpc;
  const originalFrom = admin.from;
  const foreignApp = "10000000-0000-4000-8000-000000000003";
  const anotherBot = 321;
  const owned = { id: appId, businessId, botId, name: "Titan", username: "TestBot" };
  process.env.TIYIN_TELEGRAM_V3 = "1";
  try {
    admin.rpc = async (name, args) => {
      if (name === "telegram_shop_workspace") {
        assert.deepEqual(args, { p_owner: businessId });
        return { data: [owned] };
      }
      assert.equal(name, "telegram_shop_binding");
      assert.equal(args.p_actor, businessId);
      assert.equal(args.p_business, businessId);
      assert.equal(args.p_app, appId);
      return { data: args.p_bot === botId ? { ...owned, appId } : null };
    };
    admin.from = () => ({
      select() { return this; },
      eq(key, value) {
        assert.deepEqual([key, value], key === "owner_id" ? ["owner_id", businessId] : ["is_active", true]);
        return this;
      },
      maybeSingle: async () => ({ data: null }),
    });
    async function workspace(app, bot) {
      const query = new URLSearchParams({ action: "workspace", appId: app, ...(bot ? { bot } : {}) });
      const response = await manageShopTelegram(new Request("https://fixture.invalid/api/telegram/managed/settings?" + query,
        { headers: { authorization: "Bearer mock" } }));
      assert.equal(response.status, 200);
      return (await response.json()).shops;
    }
    assert.deepEqual(await workspace(appId), [owned]);
    assert.deepEqual(await workspace(appId, botId), [owned]);
    assert.deepEqual(await workspace(appId, anotherBot), []);
    assert.deepEqual(await workspace(foreignApp), []);
    assert.deepEqual(await workspace(foreignApp, botId), []);
  } finally {
    delete process.env.TIYIN_TELEGRAM_V3;
    admin.rpc = originalRpc;
    admin.from = originalFrom;
  }
});
