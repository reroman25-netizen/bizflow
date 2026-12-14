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
test("TIYIN Telegram requires explicit identity and matching Auth subject", async () => {
  const token = crypto.randomBytes(32).toString("hex");
  process.env.TELEGRAM_AUTH_BOT_TOKEN = token;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:3221";
  const store = compile("lib/telegramLinkStore.ts");
  const id = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  process.env.TIYIN_ID_OTP_SECRET = token;
  const seen = new Set();
  let known = false,
    subject = id;
  const db = {
    async rpc(name, { key_id }) {
      assert.equal(name, "tiyin_identity_challenge");
      if (seen.has(key_id)) return { data: null };
      seen.add(key_id);
      return { data: "ok" };
    },
    from(table) {
      assert.ok(["profiles", "businesses"].includes(table));
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        update() {
          return this;
        },
        or() {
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
      admin: {
        getUserById: async () => ({
          data: { user: { id, email: "fixture@example.test" } },
        }),
        generateLink: async () => ({
          data: { user: { id: subject }, properties: { hashed_token: "test" } },
        }),
      },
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
          widgetData,
          allowCreate: false,
          roleMode: "client",
          ...body,
        }),
      }),
    );
  assert.equal(
    (await run({ widgetData: { ...widgetData, hash: "invalid" } })).status,
    401,
  );
  assert.equal((await (await run({})).json()).needs_choice, true);
  assert.equal(
    (await (await run({ allowCreate: undefined })).json()).needs_choice,
    true,
  );
  assert.equal((await run({ action: "link" })).status, 409);
  known = true;
  seen.clear();
  assert.equal((await (await run({})).json()).role, "business");
  assert.equal((await run({})).status, 409);
  seen.clear();
  subject = "other";
  assert.equal((await run({})).status, 500);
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
  assert.equal(
    (
      await run({
        ...mini,
        action: "link_by_code",
        startParam: "legacy",
      })
    ).status,
    400,
  );
  subject = id;
  assert.equal((await (await run(mini)).json()).token_hash, "test");
});
