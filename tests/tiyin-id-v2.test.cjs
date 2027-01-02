const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");

test("Telegram login preserves UUID, rejects collisions, and protects the last usable factor", async () => {
  const db = new PGlite();
  const ids = Array.from({ length: 7 }, (_, n) => 'aaaaaaaa-0000-4000-8000-' + String(n).padStart(12, "0"));
  const [buyer, other, legacy, business, storefront, secondBusiness, secondStorefront] = ids;
  const query = (sql, args = []) => db.query(sql, args);
  const value = async (expr, args) => (await query("select " + expr + " as value", args)).rows[0].value;
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create schema tiyin_identity;
      create schema tiyin_telegram;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,
        email_change text,is_anonymous boolean not null default false);
      create table public.profiles(id uuid primary key,email text,role text,telegram_id text unique,telegram_username text);
      create table tiyin_telegram.managed_bots(bot_id bigint,business_id uuid,app_id uuid,active boolean);
    `);
    const migration = readFileSync("supabase/tiyin_id_telegram_v2.sql", "utf8");
    await db.exec("grant update(telegram_id) on public.profiles to authenticated");
    await assert.rejects(db.exec(migration), /server-owned profile identity columns/);
    await db.exec("rollback; revoke update(telegram_id) on public.profiles from authenticated");
    await db.exec(migration);
    await query(`insert into auth.users values
      ($1,'buyer@example.org',now(),null,false),($2,'other@example.org',now(),null,false),
      ($3,'tg_202@telegram.tiyin.kz',now(),null,false)`, [buyer, other, legacy]);
    await query(`insert into profiles values
      ($1,'buyer@example.org','client','101','buyer'),($2,'other@example.org','client',null,null),
      ($3,'tg_202@telegram.tiyin.kz','client','202','legacy')`, [buyer, other, legacy]);
    assert.equal(await value("tiyin_telegram_login_actor('101',true)"), null);
    assert.equal(await value("tiyin_telegram_enroll($1,'101')", [other]), false);
    assert.equal(await value("tiyin_telegram_enroll($1,'101')", [buyer]), true);
    assert.equal(await value("tiyin_telegram_login_actor('101',false)"), buyer);
    assert.equal(await value("tiyin_telegram_login_actor('202',false)"), null);
    assert.equal(await value("tiyin_telegram_login_actor('202',true)"), legacy);
    assert.equal(await value("tiyin_telegram_unlink($1,'202')", [legacy]), false);
    await query("update auth.users set email_change='pending@example.org' where id=$1", [buyer]);
    assert.equal(await value("tiyin_telegram_unlink($1,'101')", [buyer]), false);
    await query("update auth.users set email_change=null where id=$1", [buyer]);
    assert.equal(await value("tiyin_telegram_unlink($1,'101')", [buyer]), true);
    assert.equal(await value("tiyin_telegram_login_actor('101',false)"), null);
    await query("insert into tiyin_telegram.managed_bots values(701,$1,$2,true),(702,$3,$4,true),(703,$1,$2,false)",
      [business, storefront, secondBusiness, secondStorefront]);
    assert.deepEqual(await value("tiyin_storefront_telegram_bots($1,$2)", [business, storefront]), [701]);
    assert.deepEqual(await value("tiyin_storefront_telegram_bots($1,$2)", [secondBusiness, storefront]), []);
    await db.exec("set role authenticated");
    await assert.rejects(value("tiyin_telegram_login_actor('202',true)"), /permission denied/);
    await assert.rejects(value("tiyin_storefront_telegram_bots($1,$2)", [business, storefront]), /permission denied/);
  } finally {
    await db.close();
  }
});
