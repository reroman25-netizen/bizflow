const test = require("node:test");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { appOrders, appCatalog, latestDesign } = require("../lib/tiyinApps.ts");
const read = (name) => readFileSync("supabase/" + name + ".sql", "utf8");
test("Apps: only attributed orders, available placements and live versions", () => {
  const s = { business_id: "b", app_id: "a" },
    other = { ...s, app_id: "x" };
  const rows = ["1", "2", "3", "4"].map((id) => ({
    business_id: "b",
    id,
    is_available: id !== "3",
  }));
  const result = appOrders(s, rows, [
    { ...s, order_id: "1" },
    { ...other, order_id: "2" },
    { ...s, order_id: "3", app_id: null },
  ]);
  assert.deepEqual(result, [rows[0]]);
  assert.equal(result[0], rows[0]);
  assert.deepEqual(
    appCatalog(
      s,
      rows,
      rows.map((r, i) => ({
        ...s,
        product_id: r.id,
        position: 5 - i,
        published: i !== 3,
      })),
    ),
    [rows[1], rows[0]],
  );
  const designs = [
    { ...s, revision: 1, state: "published" },
    { ...s, revision: 2, state: "draft" },
    { ...other, revision: 3, state: "published" },
  ];
  assert.equal(latestDesign(s, designs), designs[0]);
  assert.equal(latestDesign(s, designs, true), designs[1]);
});
test("Apps: isolated PostgreSQL migration, tenancy, permissions, replay and disable", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const sql = (q) => db.exec(q);
  const rows = async (q, args) => (await db.query(q, args)).rows;
  const [u, v, b, c, p, q, o, r, k, l, x] = Array.from({ length: 11 }, () =>
    randomUUID(),
  );
  const base = read("schema");
  await sql(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth; create table auth.users(id uuid primary key);
 ${base.slice(0, base.indexOf("alter table public.profiles"))}
 alter table public.orders add column source text default 'web';
 create table public.order_guest_sessions(business_id uuid,token_hash text,primary key(business_id,token_hash));
 create function public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid)
 returns table(id uuid,created boolean,client_id uuid) language sql as $$select null::uuid,false,null::uuid$$;
 grant select on public.clients,public.orders to service_role;
 insert into auth.users values ('${u}'),('${v}');
 insert into businesses(id,owner_id,slug,name) values ('${b}','${u}','shop','Shop'),('${c}','${v}','studio','Studio');
 insert into products(id,business_id,name,is_available) values ('${p}','${b}','cup',true),('${q}','${c}','chair',false);
 insert into clients(id,business_id,user_id,name,phone) values ('${k}','${b}','${u}','A','1'),('${l}','${c}','${v}','B','2');
 insert into orders(id,business_id,order_code,client_name,client_phone) values ('${o}','${b}','1','A','1'),('${r}','${c}','2','B','2');`);
  const snapshot = () =>
    Promise.all(
      ["businesses", "products", "clients", "orders"].map((table) =>
        rows("select * from " + table + " order by id"),
      ),
    );
  const before = await snapshot();
  await sql(read("apps/01_foundation"));
  await sql(read("apps/02_editor"));
  await sql(read("apps/02_guard"));
  const seed = read("apps/02_seed");
  await sql(seed);
  const check = read("apps/queries/check");
  assert.deepEqual(await rows(check), [
    { missing_apps: 0, placement_diffs: 0 },
  ]);

  const [{ id: a }] = await rows(
    "select id from tiyin_apps.apps where business_id=$1",
    [b],
  );
  assert.deepEqual(
    await rows(
      "select published from tiyin_apps.placements order by published",
    ),
    [{ published: false }, { published: true }],
  );
  assert.deepEqual(await rows("select * from tiyin_apps.order_origins"), []);
  assert.deepEqual(await rows("select * from tiyin_apps.registrations"), []);
  for (const role of ["anon", "authenticated"]) {
    await sql("set role " + role);
    await assert.rejects(sql("select * from tiyin_apps.apps"), {
      code: "42501",
    });
    await sql("reset role");
  }
  await sql(
    "begin; grant usage on schema tiyin_apps to authenticated; grant select on all tables in schema tiyin_apps to authenticated; set local role authenticated",
  );
  for (const table of [
    "apps",
    "placements",
    "registrations",
    "services",
    "designs",
    "order_origins",
  ])
    assert.deepEqual(await rows("select * from tiyin_apps." + table), []);
  await sql("rollback; set role service_role");
  await sql(`insert into tiyin_apps.apps(id,business_id,name) values ('${x}','${b}','Two');
 update tiyin_apps.placements set published=false where app_id='${a}';
 insert into tiyin_apps.placements values ('${b}','${x}','${p}',true,0);
 reset role; insert into tiyin_apps.order_origins values ('${o}','${b}','${a}','pwa');
 insert into tiyin_apps.designs values ('${b}','${a}',1,'draft','{}');
 set role service_role; insert into tiyin_apps.services values ('${b}','${a}','delivery',true,'{}')`);
  const orders = read("apps/queries/orders");
  assert.deepEqual(await rows(orders, [b, a, 10, 0]), [{ id: o }]);
  for (const params of [
    [b, x, 10, 0],
    [c, a, 10, 0],
    [b, a, 1, 1],
  ])
    assert.deepEqual(await rows(orders, params), []);
  const register = read("apps/queries/register");
  assert.equal((await rows(register, [b, a, k, v])).length, 0);
  for (const id of [a, x])
    assert.equal((await rows(register, [b, id, k, u])).length, 1);
  await sql("reset role");
  for (const query of [
    `insert into tiyin_apps.placements values ('${b}','${a}','${q}',true,1)`,
    `insert into tiyin_apps.order_origins values ('${r}','${b}','${a}','web')`,
    `insert into tiyin_apps.registrations values ('${b}','${a}','${l}','${v}')`,
    `insert into tiyin_apps.services values ('${c}','${a}','clients',true,'{}')`,
  ])
    await assert.rejects(sql(query), { code: "23503" });
  await sql("set role service_role");
  await assert.rejects(sql("update tiyin_apps.designs set state='published'"), {
    code: "42501",
  });
  await sql("reset role");
  await assert.rejects(
    sql(
      `insert into tiyin_apps.order_origins values ('${o}','${b}','${x}','web')`,
    ),
    { code: "23505" },
  );
  await sql("reset role");
  await sql(seed);
  assert.equal((await rows(check))[0].placement_diffs, 2);

  assert.equal((await rows("select * from tiyin_apps.apps")).length, 3);
  assert.equal(
    (
      await rows(
        "select published from tiyin_apps.placements where app_id=$1",
        [a],
      )
    )[0].published,
    false,
  );
  await sql(read("apps/03_disable"));
  await sql("set role service_role");
  await assert.rejects(sql("select * from tiyin_apps.apps"), { code: "42501" });
  await sql("reset role");
  assert.deepEqual(await snapshot(), before);
  assert.equal(
    (await rows("select * from tiyin_apps.registrations")).length,
    2,
  );
});
