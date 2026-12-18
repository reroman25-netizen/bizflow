const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID: uuid } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const { storefrontPwaPaths } = require("../lib/storefrontPwa.ts");
const read = (n) => readFileSync("supabase/apps/" + n + ".sql", "utf8");
const socket = process.env.TIYIN_APPS_DISPOSABLE_SOCKET;
test("Apps: guarded writes, checkout atomicity, empty shops and URL stability", async (t) => {
  let db, second;
  if (socket) {
    assert.match(socket, /^\/workspace\/work\/pgsocket$/);
    const { Client } = require("pg");
    const connect = async (database) => {
      const c = new Client({
        host: socket,
        port: 5432,
        user: "postgres",
        database,
        ssl: false,
      });
      await c.connect();
      t.after(() => c.end());
      return c;
    };
    const root = await connect("postgres");
    const name = "apps_test_" + uuid().replaceAll("-", "");
    await root.query("create database " + name);
    db = await connect(name);
    second = await connect(name);
  } else {
    db = new PGlite();
    t.after(() => db.close());
  }
  const exec = (q) => (socket ? db.query(q) : db.exec(q));
  const rows = async (q, p) => (await db.query(q, p)).rows;
  const [b, c, u, v, k, p, q, r, other] = Array.from({ length: 9 }, () =>
    uuid(),
  );
  const base = readFileSync("supabase/schema.sql", "utf8");
  await exec(`do $$ begin
 if not exists(select from pg_roles where rolname='service_role') then
 create role anon;create role authenticated;create role service_role bypassrls;end if; end $$;
 create schema auth;create table auth.users(id uuid primary key);
 ${base.slice(0, base.indexOf("alter table public.profiles"))}
 alter table public.orders add unique(business_id,id);
 create table public.order_guest_sessions(business_id uuid,token_hash text,primary key(business_id,token_hash));
 create function public.create_order_with_access(b uuid,s text,r uuid,f text,j jsonb,u uuid)
 returns table(id uuid,created boolean,client_id uuid) language plpgsql as $$
 begin
 if exists(select from public.orders o where o.id=r) then return query select r,false,u;return;end if;
 insert into public.orders(id,business_id,order_code,client_name,client_phone) values (r,b,j->>'source','test','1');
 return query select r,true,u;end $$;
 insert into auth.users values ('${u}'),('${v}');
 insert into businesses(id,owner_id,name,slug) values ('${b}','${u}','Shop','shop-1'),('${c}','${v}','Empty','empty');
 insert into clients(id,business_id,user_id,name,phone) values ('${k}','${b}','${u}','A','1');
 insert into products(id,business_id,name,is_available) values ('${p}','${b}','a',null),('${q}','${b}','b',true),(gen_random_uuid(),'${b}','c',false);
 insert into order_guest_sessions values ('${b}','session'),('${b}','other');`);
  const urls = async () =>
    (await rows("select id,slug from businesses order by id")).map((x) =>
      storefrontPwaPaths(x.slug, x.id),
    );
  const before = await urls();
  await exec(read("01_foundation"));
  await exec(read("02_editor"));
  await exec(read("02_guard"));
  await exec(read("02_seed"));
  const [{ id: a }] = await rows(
    "select id from tiyin_apps.apps where business_id=$1",
    [b],
  );
  assert.deepEqual(
    await rows("select to_regclass('public.apps_order_scope') as idx"),
    [{ idx: null }],
  );
  assert.deepEqual(
    await rows(
      "select published from tiyin_apps.placements order by published",
    ),
    [{ published: false }, { published: false }, { published: true }],
  );
  await exec(`update products set is_available=true where id='${p}'`);
  await exec(read("02_seed"));
  assert.equal((await rows(read("queries/check")))[0].placement_diffs, 2);
  await exec(
    `update products set is_available=null where id='${p}';delete from products where id='${q}';`,
  );
  await exec(read("02_seed"));
  assert.deepEqual(await rows(read("queries/check")), [
    { missing_apps: 0, placement_diffs: 0 },
  ]);
  assert.deepEqual(await urls(), before);
  await exec(`insert into tiyin_apps.apps(id,business_id,name) values ('${other}','${b}','second');
 set role service_role;
 insert into tiyin_apps.checkout_scopes values ('${b}','session','${a}','pwa'),('${b}','other','${other}','web')`);
  for (const table of ["registrations", "designs", "order_origins"])
    await assert.rejects(
      exec("insert into tiyin_apps." + table + " default values"),
      { code: "42501" },
    );
  await assert.rejects(
    exec(
      `insert into tiyin_apps.checkout_scopes values ('${b}','session','${other}','web')`,
    ),
    { code: "23505" },
  );
  const register = read("queries/register");
  assert.equal((await rows(register, [b, a, k, v])).length, 0);
  assert.equal((await rows(register, [b, a, k, u])).length, 1);
  assert.equal((await rows(register, [b, a, k, u])).length, 0);
  const current = read("queries/current_registration");
  await exec(
    "reset role; grant select on public.clients,public.businesses to service_role; set role service_role",
  );
  assert.deepEqual(await rows(current, [b, a, u, k]), [{ client_id: k }]);
  assert.deepEqual(await rows(current, [b, other, u, k]), []);
  await exec(
    `reset role; update clients set user_id=null where id='${k}';set role service_role`,
  );
  assert.deepEqual(await rows(current, [b, a, u, k]), []);
  const write = "select tiyin_apps.write_design($1,$2,$3,$4,$5) as rev";
  const save = (n, doc, actor = u) => rows(write, [b, a, actor, n, doc]);
  await assert.rejects(save(0, {}, v), { code: "42501" });
  await assert.rejects(save(0, null), /No current draft/);
  await save(0, { title: "first" });
  if (second) {
    await db.query("begin");
    await save(1, { title: "winner" });
    await second.query("set role service_role");
    const race = assert.rejects(second.query(write, [b, a, u, 1, null]), {
      code: "P4090",
    });
    try {
      for (let i = 0; i < 100; i++) {
        const [{ blocked }] = await rows(
          "select pg_backend_pid()=any(pg_blocking_pids($1)) blocked",
          [second.processID],
        );
        if (blocked) break;
        if (i === 99) assert.fail("second device did not wait for first");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    } finally {
      await db.query("commit");
    }
    await race;
  } else await save(1, { title: "winner" });
  await assert.rejects(save(1, null), { code: "P4090" });
  await assert.rejects(save(1, { title: "stale" }), { code: "P4090" });
  await save(2, null);
  await assert.rejects(save(3, null), /No current draft/);
  assert.deepEqual(
    await rows(
      "select document from tiyin_apps.designs where state='published'",
    ),
    [{ document: { title: "winner" } }],
  );
  const place = (session, payload = {}, id = r, resolved = a) =>
    rows("select * from tiyin_apps.place_order($1,$2,$3,$4,$5,$6,$7)", [
      b,
      session,
      id,
      "fingerprint",
      payload,
      null,
      resolved,
    ]);
  await assert.rejects(place("session", { app_id: other }), /Invalid checkout/);
  await assert.rejects(place("other"), { code: "P0002" });
  await assert.rejects(place("unknown"), { code: "P0002" });
  assert.equal((await place("session"))[0].created, true);
  assert.equal((await place("session"))[0].created, false);
  await assert.rejects(place("other", {}, r, other), /conflicting replay/);
  assert.deepEqual(
    await rows("select app_id,channel from tiyin_apps.order_origins"),
    [{ app_id: a, channel: "pwa" }],
  );
  await exec(
    "reset role; alter table tiyin_apps.order_origins add constraint simulate_failure check(false) not valid; set role service_role",
  );
  await assert.rejects(place("session", {}, uuid()), { code: "23514" });
  await exec("reset role");
  assert.equal((await rows("select * from public.orders")).length, 1);
  await exec(read("03_disable"));
  await exec("set role service_role");
  await assert.rejects(save(3, {}), { code: "42501" });
});
