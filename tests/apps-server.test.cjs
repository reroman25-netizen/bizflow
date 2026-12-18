const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID: uuid } = require("node:crypto");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const { PGlite } = require("@electric-sql/pglite");
const read = (f) => readFileSync("supabase/" + f + ".sql", "utf8");

// Optional second run on a fresh private cluster created by apps-postgres.sh.
test("Workspace API: owner boundary, migration, drafts, conflicts, publication and disable", async (t) => {
  const socket = process.env.APPS_TEST_SOCKET;
  let db;
  if (socket) {
    assert.match(socket, /^\/tmp\/apps-[a-zA-Z0-9]+$/);
    const { Client } = require("pg");
    db = new Client({
      host: socket,
      port: 5432,
      user: "postgres",
      database: "postgres",
      ssl: false,
    });
    await db.connect();
    t.after(() => db.end());
  } else {
    db = new PGlite();
    t.after(() => db.close());
  }
  const exec = (q) => (socket ? db.query(q) : db.exec(q));
  const query = async (q, params) => (await db.query(q, params)).rows;
  const [a, b, u, v] = Array.from({ length: 4 }, () => uuid());
  const base = read("schema");
  await exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth;create table auth.users(id uuid primary key);
 ${base.slice(0, base.indexOf("alter table public.profiles"))}
 alter table public.orders add constraint orders_business_order_key unique(business_id,id);
 grant select on public.businesses to service_role;
 insert into auth.users values ('${u}'),('${v}');
 insert into public.businesses(id,owner_id,name,slug) values ('${a}','${u}','Atelier','atelier'),('${b}','${v}','Other','other');
 insert into public.products(business_id,name) values ('${a}','Example');
 insert into public.clients(business_id,name,phone) values ('${a}','Example','0');
 insert into public.orders(business_id,client_name,client_phone,order_code) values ('${a}','Example','0','old');
 `);
  const snapshot = async () => {
    const all = [];
    for (const n of ["businesses", "clients", "orders", "products"])
      all.push(await query("select * from public." + n + " order by id"));
    return all;
  };
  const before = await snapshot();
  for (const file of [
    "00_preflight",
    "01_foundation",
    "02_editor",
    "02_seed",
    "02_seed",
    "02_workspace",
  ])
    await exec(read("apps/" + file));
  assert.deepEqual(await query(read("apps/queries/check")), [
    { missing_apps: 0, placement_diffs: 0 },
  ]);
  for (const role of ["anon", "authenticated"]) {
    await exec("set role " + role);
    await assert.rejects(
      query("select public.tiyin_apps_workspace($1,'list',null,'{}')", [u]),
      { code: "42501" },
    );
    await exec("reset role");
  }
  await exec("set role service_role");
  const admin = {
    auth: {
      getUser: async (token) => ({
        data: {
          user:
            token === "one" ? { id: u } : token === "two" ? { id: v } : null,
        },
      }),
    },
    rpc: async (fn, args) => {
      assert.equal(fn, "tiyin_apps_workspace");
      try {
        const [{ data }] = await query(
          "select public.tiyin_apps_workspace($1,$2,$3,$4) as data",
          [args.p_actor, args.p_action, args.p_id, args.p_args],
        );
        return { data };
      } catch (error) {
        if (!["42501", "P4090", "P0002"].includes(error.code))
          console.error(error.message);
        return { error };
      }
    },
  };
  const code = ts.transpileModule(
    readFileSync("app/api/dashboard/apps/route.ts", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const api = {};
  new Function("exports", "require", code)(api, (n) =>
    n === "@/lib/supabaseAdmin"
      ? { getSupabaseAdmin: () => admin }
      : require("../lib/appDesign.server.ts"),
  );
  async function call(
    action,
    options = {},
    token = "one",
    business = token === "two" ? b : a,
  ) {
    const read = ["list", "get", "draft", "published"].includes(action);
    const input = { action, ...options },
      method = read ? "GET" : "POST";
    const req = new Request(
      "http://localhost/api/dashboard/apps" +
        (read ? "?" + new URLSearchParams(input) : ""),
      {
        method,
        headers: {
          authorization: "Bearer " + token,
          "x-tiyin-business": business,
          "content-type": "application/json",
        },
        body: read ? undefined : JSON.stringify(input),
      },
    );
    const res = await api[method](req);
    return { status: res.status, data: await res.json() };
  }
  assert.equal((await call("list", {}, "bad")).status, 401);
  assert.equal((await call("list", {}, "two", a)).status, 403);
  const list = await call("list");
  assert.equal(list.status, 200);
  assert.equal(list.data.length, 1);
  assert.equal(list.data[0].legacy, true);
  assert.equal(
    (await call("create", { name: "X", shop: true, business_id: b })).status,
    400,
  );
  const made = await call("create", { name: "Nord", shop: true });
  assert.equal(made.status, 201);
  const { id, draft } = made.data;
  assert.equal(made.data.revision, 1);
  assert.equal((await call("list")).data.length, 2);
  assert.equal((await call("list", {}, "two")).data.length, 1);
  for (const op of [
    "get",
    "draft",
    "published",
    "settings",
    "save",
    "publish",
  ]) {
    const args =
      op === "settings"
        ? { name: "Other", shop: false }
        : op === "save"
          ? { expected: 1, document: draft }
          : op === "publish"
            ? { expected: 1 }
            : {};
    assert.equal((await call(op, { id, ...args }, "two")).status, 404, op);
  }
  assert.equal(
    (await call("settings", { id, name: "New", shop: false, legacy: true }))
      .status,
    400,
  );
  assert.equal(
    (await call("settings", { id, name: "New", shop: false })).data.shop,
    false,
  );
  assert.equal((await call("get", { id })).data.name, "New");
  const save = (document, expected = 1) =>
    call("save", { id, expected, document });
  for (const block of [
    { kind: "text", text: "<script>" },
    { kind: "cover", text: "t", media: "https://bad" },
    { kind: "product", text: "t", media: "sky" },
  ])
    assert.equal(
      (await save({ ...draft, pages: [{ title: "t", blocks: [block] }] }))
        .status,
      422,
    );
  const document = { ...draft, theme: "forest" };
  assert.equal((await save(document)).data.revision, 2);
  assert.equal((await save(draft)).status, 409);
  assert.equal((await call("publish", { id, expected: 1 })).status, 409);
  assert.equal((await call("publish", { id, expected: 2 })).data.revision, 3);
  assert.equal((await save(draft, 3)).data.revision, 4);
  assert.deepEqual((await call("draft", { id })).data.draft, draft);
  assert.deepEqual((await call("published", { id })).data.live, document);
  if (process.env.APPS_UI) await require("./apps-server-browser.cjs")(api, a);
  await exec("reset role");
  assert.deepEqual(await snapshot(), before);
  await exec(read("apps/03_disable"));
  await exec("set role service_role");
  assert.equal((await call("list")).status, 403);
});
