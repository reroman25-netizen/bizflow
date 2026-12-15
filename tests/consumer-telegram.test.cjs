// Synthetic signatures only, no network or real keys.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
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
test("Telegram only links to current UUID, never issues a TIYIN session", async () => {
  const token = crypto.randomBytes(32).toString("hex");
  process.env.TELEGRAM_AUTH_BOT_TOKEN = token;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:3221";
  const store = compile("lib/telegramLinkStore.ts");
  const id = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  process.env.TIYIN_ID_OTP_SECRET = token;
  const seen = new Set();
  let known = false;
  const db = {
    async rpc(name, { key_id }) {
      assert.equal(name, "tiyin_identity_challenge");
      if (seen.has(key_id)) return { data: null };
      seen.add(key_id);
      return { data: "ok" };
    },
    from(table) {
      assert.equal(table, "profiles");
      return {
        select() {
          return this;
        },
        eq(key, value) {
          assert.equal(key, "id");
          assert.equal(value, id);
          return this;
        },
        update() {
          return this;
        },
        or(condition) {
          assert.equal(condition, "telegram_id.is.null,telegram_id.eq.1234");
          return this;
        },
        maybeSingle() {
          return {
            data:
              known && table === "profiles" ? { id, role: "business" } : null,
          };
        },
      };
    },
    auth: {
      getUser: async () => ({ data: { user: { id } } }),
    },
  };
  const { POST } = compile("app/api/auth/telegram/route.ts", {
    "@/lib/telegramLinkStore": store,
    "@supabase/supabase-js": { createClient: () => db },
  });
  const auth_date = Math.floor(Date.now() / 1000);
  const widgetData = { auth_date, id: 1234 };
  widgetData.hash = crypto
    .createHmac("sha256", crypto.createHash("sha256").update(token).digest())
    .update("auth_date=" + auth_date + "\nid=1234")
    .digest("hex");
  const run = (body) =>
    POST(
      new Request("https://app.tiyin.kz/api/auth/telegram", {
        method: "POST",
        headers: { authorization: "Bearer fixture" },
        body: JSON.stringify({
          mode: "widget",
          widgetData,
          allowCreate: false,
          roleMode: "client",
          ...body,
        }),
      }),
    );
  const link = { action: "link" };
  for (const body of [
    {},
    { action: "login" },
    { action: "register" },
    { allowCreate: true, consent: true },
    { action: "link_by_code" },
    { mode: "bot", action: "link" },
    { action: "link", allowCreate: true },
  ])
    assert.equal((await run(body)).status, 410);
  assert.equal(seen.size, 0);
  assert.equal(
    (
      await POST(
        new Request("https://app.tiyin.kz/api/auth/telegram", {
          method: "POST",
          body: JSON.stringify({ ...link, mode: "widget", widgetData }),
        }),
      )
    ).status,
    401,
  );
  assert.equal(
    (await run({ ...link, widgetData: { ...widgetData, hash: "invalid" } }))
      .status,
    401,
  );
  assert.equal((await run(link)).status, 409);
  known = true;
  seen.clear();
  assert.deepEqual(await (await run(link)).json(), {
    ok: true,
    telegram_id: "1234",
  });
  assert.equal((await run(link)).status, 409);
  const params = new URLSearchParams({
    auth_date,
    user: JSON.stringify({ id: 1234 }),
  });
  const key = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  params.set(
    "hash",
    crypto
      .createHmac("sha256", key)
      .update("auth_date=" + auth_date + "\nuser=" + params.get("user"))
      .digest("hex"),
  );
  const mini = { mode: "webapp", initData: params.toString() };
  assert.equal((await run(mini)).status, 410);
  assert.deepEqual(await (await run({ ...mini, ...link })).json(), {
    ok: true,
    telegram_id: "1234",
  });
  assert.equal((await run({ ...mini, ...link })).status, 409);
});
test("Stale clients and queued bot updates cannot issue codes", async () => {
  const start = compile("app/api/auth/telegram-link-code/route.ts").POST;
  for (const intent of ["login", "register", "link"]) {
    const response = await start(
      new Request("https://example.test", {
        method: "POST",
        body: JSON.stringify({ intent }),
      }),
    );
    assert.equal(response.status, 410);
    assert.equal(response.headers.has("set-cookie"), false);
  }
  process.env.TIYIN_ID_WEBHOOK_SECRET =
    "fixture_only_secret_12345678901234567890";
  process.env.TELEGRAM_AUTH_BOT_TOKEN = "fixture";
  const hook = compile("app/api/auth/telegram-bot/route.ts", {
    "@/lib/courierTelegramAuth": compile("lib/courierTelegramAuth.ts"),
  }).POST;
  const req = (headers) =>
    new Request("https://example.test", {
      method: "POST",
      headers,
      body: JSON.stringify({
        message: { text: "/start id_" + "a".repeat(48) },
      }),
    });
  assert.equal((await hook(req({}))).status, 403);
  assert.equal(
    (
      await hook(
        req({
          "x-telegram-bot-api-secret-token":
            process.env.TIYIN_ID_WEBHOOK_SECRET,
        }),
      )
    ).status,
    204,
  );
});
