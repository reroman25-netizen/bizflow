const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const { PGlite } = require("@electric-sql/pglite");

test("managed Telegram migration isolates bot bindings, leases and credentials", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema tiyin_apps;
      create table businesses (id uuid primary key, owner_id uuid, is_active boolean);
      create table tiyin_apps.apps (
        id uuid primary key, business_id uuid, name text, settings jsonb, legacy boolean,
        unique (business_id, id)
      );
      create table tiyin_apps.designs (business_id uuid, app_id uuid, state text);
    `);
    await db.exec(readFileSync("supabase/managed_telegram_bots.sql", "utf8"));
    await db.exec(readFileSync("supabase/managed_telegram_connection.sql", "utf8"));
    const ids = Array.from({ length: 7 }, (_, i) => `00000000-0000-4000-8000-00000000000${i + 1}`);
    const [owner, otherOwner, business, otherBusiness, , otherApp, lease] = ids;
    const app = "6b3ec153-31f0-4c67-8a5a-0cf6a2a2a937";
    await db.query("insert into businesses values ($1,$2,true),($3,$4,true)",
      [business, owner, otherBusiness, otherOwner]);
    await db.query("insert into tiyin_apps.apps values ($1,$2,'Titan','{}',false),($3,$4,'Other','{}',false)",
      [app, business, otherApp, otherBusiness]);
    await db.query("insert into tiyin_apps.designs values ($1,$2,'published'),($3,$4,'published')",
      [business, app, otherBusiness, otherApp]);
    const call = async (sql, args = []) => (await db.query(sql + " as result", args)).rows[0].result;
    await db.exec("set role service_role");
    await call("select tiyin_managed_bot_record(100,200,300,'TitanBot','enc:v1:initial')");
    await call("select tiyin_managed_bot_record(100,200,301,'OtherBot','enc:v1:other')");
    const claim = (actor, tenant, storefront, creator = 300) => call(
      "select tiyin_managed_bot_claim($1,$2,$3,100,200,$4,$5)", [actor, tenant, storefront, creator, lease]);
    assert.equal(await claim(otherOwner, business, app), null);
    assert.equal(await claim(owner, business, otherApp), null);
    assert.equal(await claim(owner, business, app, 301), null);
    const first = await claim(owner, business, app);
    assert.equal(first.username, "TitanBot");
    assert.deepEqual(await claim(owner, business, app), { busy: true });
    assert.equal(await claim(otherOwner, otherBusiness, otherApp), null);
    await call("select tiyin_managed_bot_record(100,200,300,'TitanBot','enc:v1:newer')");
    assert.equal(await call("select tiyin_managed_bot_finish(100,$1,$2,'TitanBot','enc:v1:earlier')",
      [lease, first.credentialRevision]), true);
    const hook = await call("select tiyin_managed_bot_webhook($1)", [first.webhookId]);
    assert.equal(hook.ciphertext, "enc:v1:newer");
    assert.equal(hook.active, true);
    assert.equal(hook.appId, app);
    assert.equal(await call("select tiyin_managed_bot_webhook($1)", [lease]), null);
    await assert.rejects(db.query("select * from tiyin_telegram.managed_bots"), /permission denied/);
    assert.equal(await call("select tiyin_managed_bot_titan_owner()"), owner);
    assert.equal(await call("select tiyin_managed_bot_options($1,$2,$3,200,300)", [otherOwner, business, app]), null);
    const options = await call("select tiyin_managed_bot_options($1,$2,$3,200,300)", [owner, business, app]);
    assert.equal(options.canRecover, true);
    assert.deepEqual(options.bots, [{ botId: 100, username: "TitanBot", active: true }]);
    const recover = (actor, id, creator, username) => call(
      "select tiyin_managed_bot_recover_titan($1,$2,200,$3,$4,'enc:v1:recovered')",
      [actor, id, creator, username]);
    assert.equal(await recover(otherOwner, 400, 300, "TitanTiyinShopBot"), false);
    assert.equal(await recover(owner, 400, 300, "OtherBot"), false);
    assert.equal(await recover(owner, 400, 300, "TitanTiyinShopBot"), true);
    assert.equal(await recover(owner, 400, 301, "TitanTiyinShopBot"), false);
    const otherOptions = await call("select tiyin_managed_bot_options($1,$2,$3,200,300)", [otherOwner, otherBusiness, otherApp]);
    assert.deepEqual(otherOptions, { canRecover: false, bots: [] });
    await db.exec("reset role; set role authenticated");
    await assert.rejects(call("select tiyin_managed_bot_webhook($1)", [first.webhookId]), /permission denied/);
    await assert.rejects(call("select tiyin_managed_bot_titan_owner()"), /permission denied/);
    await db.exec("reset role");
    await db.query("update businesses set is_active = false where id = $1", [business]);
    assert.equal(await call("select tiyin_managed_bot_webhook($1)", [first.webhookId]), null);
  } finally {
    await db.close();
  }
});
