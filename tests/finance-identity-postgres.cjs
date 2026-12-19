// Standalone integration test. Only a disposable 15.8 cluster on a private local Unix socket.
// Optional TIYIN_TEST_EDITOR=1 requires disposable logins supabase_admin and test_editor
// inheriting postgres, plus test_parent granted to anon. Never provision these on a shared cluster.
// Requires pg (test tooling only), anon/authenticated and service_role BYPASSRLS.
const { Client } = require("pg");
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const read = (path) => require("node:fs").readFileSync(path, "utf8");
const host = process.env.TIYIN_TEST_SOCKET;
assert.match(host || "", /^\/tmp\/[a-zA-Z0-9_-]+$/);
const name = "tiyin_test_" + randomUUID().replaceAll("-", "");
const connections = [];
async function connect(database = name, user = "postgres") {
  const c = new Client({
    host,
    port: 5432,
    user,
    database,
    ssl: false,
  });
  await c.connect();
  connections.push(c);
  return c;
}
(async () => {
  const root = await connect("postgres");
  assert.equal(
    (await root.query("show server_version_num")).rows[0].server_version_num,
    "150008",
  );
  await root.query("create database " + name);
  let db = await connect();
  const original = db;
  const q = async (sql, args) => (await db.query(sql, args)).rows;
  const first = async (sql, args) => (await q(sql, args))[0];
  const ddl = read("tests/secure-order-access-postgres.sh")
    .split("sql <<'SQL'\n")[1]
    .split("\nSQL\n")[0];
  await q(ddl.slice(ddl.indexOf("CREATE SCHEMA auth;")));
  await q(`alter table clients add user_id uuid;
 alter table businesses add is_active boolean default true;
 alter table auth.users add email text, add email_confirmed_at timestamptz, add phone_confirmed_at timestamptz;
 create table profiles(id uuid primary key,telegram_id text,role text,telegram_username text,created_at timestamptz,email text,full_name text);
 alter table profiles enable row level security;
 grant select,insert,update on profiles to service_role,anon,authenticated;`);
  for (const file of [
    "secure_order_access",
    "secure_order_outbox",
    "secure_bonus_ledger",
  ])
    await q(read("supabase/" + file + ".sql"));
  const acl = read("supabase/destructive_acl.sql");
  const inspect = async () =>
    (await db.query(read("supabase/destructive_acl_check.sql")))[1].rows;
  const targets =
    "businesses,clients,business_invoices,cashback_transactions,profiles";
  for (const table of targets.split(","))
    await q("alter table " + table + " enable row level security");
  await q(
    "grant delete,truncate on " +
      targets +
      " to anon,authenticated,service_role; grant truncate on profiles to public",
  );
  const aclBefore = await inspect();
  assert.equal(aclBefore.length, 14);
  assert.ok(aclBefore.some((r) => r.via_public));
  if (process.env.TIYIN_TEST_EDITOR) {
    await q("grant delete on profiles to test_parent");
    await assert.rejects(q(acl), /Residual destructive privilege/);
    await q("rollback");
    assert.ok(
      (await inspect()).some(
        (r) => r.relname === "businesses" && r.anon_effective,
      ),
    );
    await q("revoke delete on profiles from test_parent");
    db = await connect(name, "supabase_admin");
  }
  const editor = db;
  await q("revoke truncate on profiles from service_role");
  await assert.rejects(q(acl), /Server privilege change/);
  await q("rollback");
  await q("grant truncate on profiles to service_role");
  await q(acl);
  const after = await inspect();
  assert.equal(after.length, 14);
  after.forEach((r, i) => {
    assert.equal(r.service_effective, aclBefore[i].service_effective);
    assert.ok(
      !r.anon_effective &&
        !r.authenticated_effective &&
        !r.via_public &&
        !r.reachable.length,
    );
  });
  db = original;
  await q(
    "begin; insert into businesses(id) values ('00000000-0000-0000-0000-000000000999'); set local role service_role",
  );
  assert.equal(
    (
      await db.query(
        "delete from businesses where id='00000000-0000-0000-0000-000000000999'",
      )
    ).rowCount,
    1,
  );
  await q("rollback");
  db = editor;
  await q(read("supabase/profile_security.sql"));
  if (process.env.TIYIN_TEST_EDITOR) {
    db = await connect(name, "test_editor");
    await assert.rejects(
      q(read("supabase/finance_identity.sql")),
      /Finance release gate failed/,
    );
    await q("rollback");
    db = editor;
  }
  async function check(stage) {
    const res = await db.query(read("supabase/finance_identity_check.sql"));
    assert.equal(res[1].rows.length, 5);
    for (const row of res[1].rows)
      assert.ok(
        row[stage] &&
          row.owner_ok &&
          row.function_owner === "postgres" &&
          row.session_role ===
            (process.env.TIYIN_TEST_EDITOR ? "supabase_admin" : "postgres") &&
          row.definer &&
          row.path_ok &&
          row.acl_ok &&
          row.service_exec &&
          !row.user_exec &&
          !row.guest_exec,
        JSON.stringify(row),
      );
  }
  await check("matches_before");
  const migration = read("supabase/finance_identity.sql").replaceAll(
    "\r\n",
    "\n",
  );
  const snapshot = () =>
    q(`select oid,proname,proowner,proacl::text,prosecdef,proconfig
    from pg_proc where pronamespace='public'::regnamespace and proname in
    ('adjust_client_bonus','create_order_with_access','merge_bonus_clients',
    'prepare_invoice_bonus_order','settle_order_bonus') order by oid`);
  const initial = await snapshot();
  assert.equal(initial.length, 5);
  for (const row of initial)
    assert.equal(row.proacl, "{postgres=X/postgres,service_role=X/postgres}");
  // A single extra space in a stored body must still fail. Also simulate DDL
  // changing permissions and function settings before the verification pass.
  const altered = migration
    .replace(
      "DECLARE candidate public.clients",
      "DECLARE  candidate public.clients",
    )
    .replace(
      "  END IF;\n END LOOP;\nEND $finance$",
      `   GRANT EXECUTE ON FUNCTION public.merge_bonus_clients(uuid,text) TO anon;
   ALTER FUNCTION public.merge_bonus_clients(uuid,text) SECURITY INVOKER;
   ALTER FUNCTION public.merge_bonus_clients(uuid,text) SET search_path=public;
  END IF;
 END LOOP;
END $finance$`,
    );
  assert.notEqual(altered, migration);
  await assert.rejects(
    q(altered),
    /after.*merge_bonus_clients.*SECURITY DEFINER.*search_path.*anon has EXECUTE.*ACL expected=.*prosrc SHA256 expected=/,
  );
  await q("rollback");
  assert.deepEqual(await snapshot(), initial);
  await check("matches_before");
  // Exercise the exact same postconditions with either editor line ending.
  await q(migration.replace(/COMMIT;\s*$/, "ROLLBACK;"));
  await check("matches_before");
  await q(migration.replaceAll("\n", "\r\n"));
  assert.deepEqual(await snapshot(), initial);
  console.log(
    "PASS LF, CRLF, OID/ACL/owner/config preservation and rollback on drift",
  );
  await check("matches_after");
  await assert.rejects(
    q(read("supabase/finance_identity.sql")),
    /Finance release gate failed/,
  );
  await q("rollback");
  await check("matches_after");
  await q(read("supabase/profile_security_check.sql"));
  await q(read("supabase/consumer_v1.sql"));
  await q(read("supabase/storefront_wallet.sql"));
  await q("create table business_channels(business_id uuid primary key,owner_telegram_chat_id text)");
  await q(read("supabase/storefront_wallet_check.sql"));
  await q(read("supabase/telegram_identity_check.sql"));
  db = original;
  console.log("PASS PostgreSQL 15.8, ordered migrations and function hashes");
  const [a] = (await q("select id from businesses order by id")).map(
    (r) => r.id,
  );
  const [u, v, card, other, invoice, session] = Array.from({ length: 6 }, () =>
    randomUUID(),
  );
  const token = session.replaceAll("-", "").repeat(2);
  await q("insert into auth.users(id) values($1),($2)", [u, v]);
  // Model the production ownership policies on the isolated fixture.
  const b = randomUUID();
  await q("insert into profiles(id,role) values ($1,'client')", [u]);
  await q(`grant insert, update on businesses to authenticated;
    create policy add_own on businesses for insert with check (auth.uid() = owner_id);
    create policy view_shop on businesses for select using (is_active or auth.uid() = owner_id);
    create policy edit_own on businesses for update using (auth.uid() = owner_id)
      with check (auth.uid() = owner_id)`);
  await q("begin; set local role authenticated");
  await q("select set_config('request.jwt.claim.sub',$1,true)", [u]);
  await q("insert into businesses(id,owner_id) values($1,$2)", [b, u]);
  assert.equal(
    (
      await q(
        "update businesses set is_active=false where id=$1 returning id",
        [a],
      )
    ).length,
    0,
  );
  await q("commit");
  assert.equal(
    (await first("select role from profiles where id=$1", [u])).role,
    "client",
  );
  console.log("PASS client creates B with existing UUID, cannot edit A");
  await q(
    "update businesses set cashback_enabled=true,cashback_expire_days=10 where id=$1",
    [a],
  );
  await q(
    "insert into order_guest_sessions values($1,$2,now()+interval '1 day')",
    [a, token],
  );
  await q(
    "insert into clients(id,business_id,user_id,phone,bonus_balance) values($1,$2,$3,'+77000000000',100),($4,$2,$5,'+77000000001',50)",
    [card, a, u, other, v],
  );
  await q(
    "insert into business_invoices(id,business_id,client_id,code,title,amount,payment_status) values($1,$2,$3,'INV-1','Test',100,'unpaid')",
    [invoice, a, card],
  );
  const x = await connect(),
    y = await connect();
  for (const c of [x, y])
    await c.query("set role service_role;set statement_timeout='5s'");
  const rpc = async (c, sql, args) =>
    (await c.query("select * from public." + sql, args)).rows[0];
  const deny = (promise) => assert.rejects(promise, { code: "42501" });
  function checkout(c, buyer, target = card, key = randomUUID(), want = true, phone = null) {
    return rpc(c, "create_order_with_access($1,$2,$3,$4,$5,$6)", [
      a,
      token,
      key,
      "hash",
      {
        order_code: key.slice(0, 8),
        client_name: "Test",
        client_phone: phone || "+77000000000",
        wallet_scope:phone?"buyer-v1":undefined,
        client_id: target,
        items: [],
        total_price: 100,
        checkout_use_bonus: want,
      },
      buyer,
    ]);
  }
  function prepare(c, buyer, target = card) {
    return rpc(c, "prepare_invoice_bonus_order($1,$2,$3,true,$4)", [
      a,
      invoice,
      target,
      {
        verified_buyer: buyer,
        client_name: "Test",
        client_phone: "+77000000000",
        delivery_fee: 0,
      },
    ]).then((r) => r.prepare_invoice_bonus_order);
  }
  const balance = async () =>
    (await first("select bonus_balance from clients where id=$1", [card]))
      .bonus_balance;
  const customer=randomUUID();
  await q("insert into auth.users(id) values ($1)",[customer]);
  const buy=(c,who,phone)=>checkout(c,who,null,randomUUID(),false,phone);
  if (process.env.PWA54_DIAGNOSTIC === "1") {
    return require("./pwa/checkout-diagnostic.cjs")({ a, u, card, customer, first, q, x, buy });
  }
  assert.equal((await buy(x,u,"+77000000001")).client_id,card);
  assert.equal((await buy(x,null,"+77000000000")).client_id,null);
  assert.equal((await buy(x,customer,"+77000000000")).client_id,null);
  const firstPurchases=await Promise.all([buy(x,customer,"+77000000002"),buy(y,customer,"+77000000003")]);
  assert.ok(firstPurchases[0].client_id);
  assert.equal(firstPurchases[0].client_id,firstPurchases[1].client_id);
  await deny(checkout(x,v,card,randomUUID(),false,"+77000000000"));
  console.log("PASS storefront UUID wallet, guest collision, first checkout race, wrong owner");
  await deny(checkout(x, v));
  await deny(checkout(x, null));
  await deny(checkout(x, v, null));
  await deny(prepare(x, v));
  await deny(prepare(x, null));
  await deny(prepare(x, v, other));
  assert.equal(await balance(), 100);
  console.log(
    "PASS identity guards including phone conflict and invoice mismatch",
  );
  const guestKey = randomUUID();
  const guests = await Promise.all([
    checkout(x, null, card, guestKey, false),
    checkout(y, null, card, guestKey, false),
  ]);
  assert.equal(guests[0].id, guests[1].id);
  assert.equal(guests.filter((r) => r.created).length, 1);
  // Force the card owner to change while checkout is waiting for the client row.
  await db.query("begin");
  await q("update clients set user_id=$2 where id=$1", [card, v]);
  const pending = deny(checkout(x, u));
  try {
    let locked = false;
    for (let i = 0; i < 50; i++) {
      const state = await first(
        "select cardinality(pg_blocking_pids($1))>0 as waiting",
        [x.processID],
      );
      if (state.waiting) {
        locked = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.ok(locked);
  } finally {
    await db.query("commit");
  }
  await pending;
  assert.equal(await balance(), 100);
  await q("update clients set user_id=$2 where id=$1", [card, u]);
  console.log(
    "PASS migration drift guard, parallel guest replay and owner change under lock",
  );
  const key = randomUUID();
  const [order, inv] = await Promise.all([
    checkout(x, u, card, key),
    prepare(y, u),
  ]);
  const spend = async () =>
    Number(
      (
        await first(
          "select -sum(amount) n from cashback_transactions where type='spend'",
        )
      ).n,
    );
  assert.equal(await spend(), 100);
  assert.equal(await balance(), 0);
  assert.equal((await checkout(x, u, card, key)).created, false);
  assert.deepEqual(await prepare(y, u), inv);
  const manual = randomUUID();
  const adjust = (c, id = card, amount = 25) =>
    rpc(c, "adjust_client_bonus($1,$2,$3,'add',$4,'Test')", [
      a,
      id,
      manual,
      amount,
    ]);
  await Promise.all([adjust(x), adjust(y)]);
  assert.equal(await balance(), 25);
  await assert.rejects(adjust(x, card, 26));
  await assert.rejects(
    rpc(y, "adjust_client_bonus($1,$2,$3,'add',1,'Test')", [
      b,
      card,
      randomUUID(),
    ]),
  );
  console.log(
    "PASS concurrent cart/invoice spend, replay and concurrent manual adjustment",
  );
  const settle = (c, id, action, target) =>
    rpc(c, "settle_order_bonus($1,$2,$3,$4)", [a, id, action, target]);
  const spentOrder = await first(
    "select order_id from cashback_transactions where type='spend'",
  );
  if (inv.bonusSpent > 0) assert.deepEqual(await prepare(y, null, null), inv);
  else {
    const second = await prepare(y, u);
    assert.equal(second.bonusSpent, 25);
    assert.deepEqual(await prepare(y, null, null), second);
  }
  const prior = await balance();
  await q("update orders set status='cancelled' where id=$1", [
    spentOrder.order_id,
  ]);
  await q("update orders set client_id=$2 where id=$1", [
    spentOrder.order_id,
    other,
  ]);
  await deny(settle(y, spentOrder.order_id, "refund", null));
  await q("update orders set client_id=$2 where id=$1", [
    spentOrder.order_id,
    card,
  ]);
  await Promise.all([
    settle(x, spentOrder.order_id, "refund", null),
    settle(y, spentOrder.order_id, "refund", null),
  ]);
  assert.equal(await balance(), prior + 100);
  const paid = await checkout(x, u, card, randomUUID(), false);
  await q("update orders set payment_status='paid' where id=$1", [paid.id]);
  await deny(settle(x, paid.id, "award", other));
  const before = await balance();
  await Promise.all([
    settle(x, paid.id, "award", card),
    settle(y, paid.id, "award", card),
  ]);
  assert.equal(await balance(), before + 5);
  assert.equal(
    (await first("select owner_id from businesses where id=$1", [b])).owner_id,
    u,
  );
  console.log("PASS owner of B buys and earns cashback at A");
  const old = randomUUID();
  await q(
    "insert into orders(id,business_id,payment_status,total_price,order_code) values($1,$2,'paid',100,'OLD')",
    [old, a],
  );
  await settle(x, old, "award", card);
  assert.deepEqual(
    await first(
      "select client_id,cashback_awarded_at from orders where id=$1",
      [old],
    ),
    { client_id: null, cashback_awarded_at: null },
  );
  await q(
    "update clients set bonus_expires_at=now()-interval '1 day' where id=$1",
    [card],
  );
  const expired = await checkout(x, u, null);
  assert.equal(
    (await first("select bonus_spent from orders where id=$1", [expired.id]))
      .bonus_spent,
    0,
  );
  console.log(
    "PASS previous invoice debit, single refund/award, expiry and pending legacy order",
  );
  await q(
    "insert into clients(business_id,user_id,phone) values($1,$2,'87000000000')",
    [a, v],
  );
  const linked = randomUUID();
  await q(
    "insert into clients(id,business_id,phone) values($1,$2,'+7 700 000 00 00')",
    [linked, a],
  );
  await q(
    "insert into tiyin_app.links(client,shop,actor,proprietor) select $1,$2,$3,owner_id from businesses where id=$2",
    [linked, a, u],
  );
  const linkedOnly=randomUUID();
  await q("insert into auth.users(id) values($1)",[linkedOnly]);
  await q("update tiyin_app.links set actor=$1 where client=$2",[linkedOnly,linked]);
  assert.equal((await buy(x,linkedOnly,"+77000000009")).client_id,null);
  assert.equal((await buy(x,null,"+7 700 000 00 00")).client_id,null);
  await q("update tiyin_app.links set actor=$1 where client=$2",[u,linked]);
  await deny(checkout(x, u, linked));
  await deny(rpc(x, "merge_bonus_clients($1,'+77000000000')", [a]));
  assert.equal(
    (
      await first("select count(*) n from tiyin_app.links where client=$1", [
        linked,
      ])
    ).n,
    "1",
  );
  assert.equal(
    (await first("select count(*) n from clients where business_id=$1 and id<>$2", [a,firstPurchases[0].client_id])).n,
    "4",
  );
  assert.equal(
    (
      await first(
        "select buyer_id from order_access_grants where order_id=$1",
        [order.id],
      )
    ).buyer_id,
    u,
  );
  console.log("PASS duplicate identities retained, link and history intact");
})()
  .catch((e) => {
    console.error(e.message, e.where);
    process.exitCode = 1;
  })
  .finally(() => Promise.all(connections.map((c) => c.end())));
