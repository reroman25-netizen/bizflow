// Only private local 15.8 fixture. No production connection parameters.
const { Client } = require("pg"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  crypto = require("crypto");
const socket = process.env.TIYIN_TEST_SOCKET;
assert.match(socket || "", /^\/tmp\/[\w-]+$/);
const connections = [];
const name = "identity_" + crypto.randomBytes(8).toString("hex");
async function connect(database, user = "postgres") {
  const db = new Client({
    host: socket,
    user,
    database,
    port: 5432,
    ssl: false,
  });
  await db.connect();
  connections.push(db);
  return db;
}
const hex = () => crypto.randomBytes(32).toString("hex");
(async () => {
  const root = await connect("postgres");
  assert.equal(
    (await root.query("show server_version_num")).rows[0].server_version_num,
    "150008",
  );
  await root.query("create database " + name);
  const db = await connect(name);
  await db.query("create table profiles(telegram_id text unique)");
  for (const file of ["before", "challenges", "after"]) {
    const res = await db.query(
      fs.readFileSync("supabase/identity_" + file + ".sql", "utf8"),
    );
    if (file !== "challenges") {
      const rows = res[1].rows;
      assert.equal(rows.length, file === "after" ? 3 : 1);
      for (const row of rows)
        for (const [k, v] of Object.entries(row))
          if (k !== "r") assert.equal(v, true, k);
    }
  }
  const sql =
    "select public.tiyin_identity_challenge($1,$2,$3,$4,$5,$6,$7) result";
  const actor = crypto.randomUUID(),
    browser = hex(),
    proof = hex();
  const data = (op, id, sub = actor, bind = browser, d = proof) => [
    op,
    id,
    "link",
    sub,
    bind,
    "123",
    d,
  ];
  for (const role of ["anon", "authenticated"]) {
    await db.query("set role " + role);
    await assert.rejects(
      db.query(sql, data("start", hex())),
      /permission denied/,
    );
    await db.query("reset role");
  }
  async function instance() {
    const c = await connect(name);
    await c.query("set role service_role");
    return async (...args) =>
      (await c.query(sql, data(...args))).rows[0].result;
  }
  const a = await instance(),
    b = await instance(),
    id = hex();
  assert.equal(await a("start", id), "ok");
  assert.equal(await b("issue", id), "link");
  assert.equal(await a("issue", id), null);
  assert.equal(await a("consume", id, crypto.randomUUID()), null);
  assert.equal(await b("consume", id, actor, hex()), null);
  assert.deepEqual(
    (await Promise.all([a("consume", id), b("consume", id)])).sort(),
    ["123", null],
  );
  const key = hex();
  assert.equal(await a("replay", key), "ok");
  assert.equal(await b("replay", key), null);
  const next = hex();
  await a("start", next);
  await b("issue", next);
  for (let i = 0; i < 5; i++)
    assert.equal(await a("consume", next, actor, browser, hex()), null);
  assert.equal(await b("consume", next), null);
  const stale = hex();
  await a("start", stale);
  await b("issue", stale);
  await db.query(
    "update tiyin_identity.challenge set expires=now()-interval '1 second'",
  );
  assert.equal(await b("consume", stale), null);
  console.log(
    "PASS PostgreSQL 15.8: ACL, two sessions, single use, subject, binding, replay, attempts, expiry",
  );
  const ts = require("typescript");
  function compile(file, imports = {}) {
    const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText;
    const out = {};
    new Function("exports", "require", js)(
      out,
      (k) => imports[k] || require(k),
    );
    return out;
  }
  Object.assign(process.env, {
    TIYIN_ID_OTP_SECRET: hex(),
    TIYIN_ID_WEBHOOK_SECRET: hex(),
    TELEGRAM_AUTH_BOT_TOKEN: "fixture",
    NEXT_PUBLIC_TELEGRAM_BOT_USERNAME: "testbot",
    NEXT_PUBLIC_SUPABASE_URL: "https://identity.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
  });
  const svr = await connect(name);
  await svr.query("set role service_role");
  let attached = false;
  const admin = {
    async rpc(proc, args) {
      assert.equal(proc, "tiyin_identity_challenge");
      return {
        data: (
          await svr.query(
            sql,
            [
              "op",
              "key_id",
              "intent",
              "subject",
              "binding",
              "tg",
              "digest",
            ].map((k) => args[k]),
          )
        ).rows[0].result,
      };
    },
    auth: {
      getUser: async () => ({ data: { user: { id: actor } } }),
    },
    from(table) {
      assert.equal(table, "profiles");
      return {
        update(row) {
          this.edit = row;
          return this;
        },
        eq(k, v) {
          this.key = k;
          this.value = v;
          return this;
        },
        or() {
          return this;
        },
        select() {
          return this;
        },
        maybeSingle() {
          if (this.edit) {
            assert.equal(this.value, actor);
            assert.equal(this.edit.telegram_id, "456");
            attached = true;
          }
          return { data: attached ? { id: actor, role: "business" } : null };
        },
      };
    },
  };
  function route(part) {
    return compile("app/api/auth/" + part + "/route.ts", {
      "@/lib/supabaseAdmin": { getSupabaseAdmin: () => admin },
      "@/lib/telegramLinkStore": compile("lib/telegramLinkStore.ts"),
      "@/lib/courierTelegramAuth": compile("lib/courierTelegramAuth.ts"),
      "@supabase/supabase-js": { createClient: () => admin },
    }).POST;
  }
  const { NextRequest } = require("next/server");
  const request = (body, headers = {}) =>
    new NextRequest("https://app.tiyin.kz/api/auth/telegram", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  const hook = route("telegram-bot"),
    start = route("telegram-link-code"),
    finish = route("telegram");
  assert.equal((await hook(request({}))).status, 403);
  for (const intent of ["login", "register"]) {
    assert.equal((await start(request({ intent }))).status, 410);
    assert.equal(
      (await finish(request({ mode: "bot", action: intent }))).status,
      410,
    );
  }
  assert.equal((await start(request({intent:"link"}))).status,401);
  assert.equal((await finish(request({mode:"bot",action:"link"}))).status,401);
  let code,
    deliveries = 0;
  const orig = global.fetch;
  try {
    global.fetch = async (_, options) => {
      deliveries++;
      code = JSON.parse(options.body).text.match(/[0-9]{6}/)[0];
      return Response.json({ ok: true });
    };
    for (const intent of ["link"]) {
      const authorization = "Bearer test";
      const result = await start(request({ intent }, { authorization }));
      assert.equal(result.status, 200);
      const { id } = await result.json();
      const cookie = result.headers.get("set-cookie").split(";")[0];
      const message = {
        from: { id: 456 },
        chat: { id: 456, type: "private" },
        date: Math.floor(Date.now() / 1000),
        text: "/start id_" + id,
      };
      const headers = {
        "x-telegram-bot-api-secret-token": process.env.TIYIN_ID_WEBHOOK_SECRET,
      };
      for (let i = 0; i < 2; i++)
        assert.equal((await hook(request({ message }, headers))).status, 200);
      const body = { mode: "bot", action: intent, id, code };
      assert.equal(
        (await finish(request(body, { authorization }))).status,
        401,
      );
      const response = await finish(request(body, { cookie, authorization }));
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {ok:true, telegram_id:"456"});
      assert.ok(attached);
      attached=false;
      assert.equal(
        (await finish(request(body, { cookie, authorization }))).status,
        401,
      );
    }
    assert.equal(deliveries, 1);
    console.log(
      "PASS private bot webhook, same UUID link only, browser binding, duplicate delivery and replay",
    );
  } finally {
    global.fetch = orig;
  }
  const auth_date = Math.floor(Date.now() / 1000);
  const cryptoTG = require("node:crypto");
  const widgetData = {
    id: 456,
    auth_date,
    hash: cryptoTG
      .createHmac(
        "sha256",
        cryptoTG.createHash("sha256").update("fixture").digest(),
      )
      .update("auth_date=" + auth_date + "\nid=456")
      .digest("hex"),
  };
  const connectTelegram = () =>
    finish(
      request(
        { mode: "widget", action: "link", widgetData },
        { authorization: "Bearer test" },
      ),
    );
  assert.equal((await connectTelegram()).status, 200);
  assert.ok(attached);
  assert.equal((await connectTelegram()).status, 409);
  console.log(
    "PASS authenticated link, replay protection and disabled login and registration",
  );
  await db.query(
    fs.readFileSync("supabase/identity_auth_capabilities.sql", "utf8"),
  );
  await db.query(fs.readFileSync("supabase/identity_disable.sql", "utf8"));
  await assert.rejects(a("replay", hex()), /permission denied/);
  console.log("PASS metadata check and disable without deletion");
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => Promise.all(connections.map((c) => c.end())));
