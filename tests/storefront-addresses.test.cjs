const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const { PGlite } = require("@electric-sql/pglite");

test("Storefront short addresses are scoped and preserve historical redirects and legacy tracking", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema tiyin_apps;
      create table public.businesses (id uuid primary key, owner_id uuid not null, slug text unique not null, is_active boolean default true);
      create table tiyin_apps.apps (id uuid primary key, business_id uuid not null references public.businesses, legacy boolean default false, unique(business_id,id));
      create table tiyin_apps.designs (business_id uuid, app_id uuid, state text);
      create table public.business_tracking_links (business_id uuid, app_id uuid, code text);
      create function tiyin_apps.lock_owner(b uuid, actor uuid) returns void
      language plpgsql as $$ begin
        perform 1 from public.businesses where id=b and owner_id=actor and is_active for share;
        if not found then raise insufficient_privilege; end if;
      end $$;
    `);
    const business = randomUUID(), otherBusiness = randomUUID(), actor = randomUUID(), otherActor = randomUUID();
    const app = randomUUID(), branch = randomUUID(), otherApp = randomUUID();
    await db.query("insert into public.businesses (id,owner_id,slug) values($1,$2,'titan'),($3,$4,'cafe')",
      [business,actor,otherBusiness,otherActor]);
    await db.query("insert into tiyin_apps.apps (id,business_id) values($1,$2),($3,$2),($4,$5)",
      [app,business,branch,otherApp,otherBusiness]);
    await db.query("insert into tiyin_apps.designs values($1,$2,'published'),($3,$4,'published')",
      [business,app,otherBusiness,otherApp]);
    await db.query("insert into public.business_tracking_links values($1,null,'old-tiktok'),($1,$2,'new-tiktok')",
      [business,app]);
    await db.exec(readFileSync("supabase/apps/storefront_addresses.sql", "utf8"));
    const assign = async (owner, b, id, slug) =>
      (await db.query("select public.tiyin_storefront_address($1,$2,$3,$4) as result", [owner,b,id,slug])).rows[0].result;
    const resolve = async (slug, ref = "", newQr = false) =>
      (await db.query("select public.tiyin_resolve_storefront_address($1,$2,$3) as result", [slug,ref,newQr])).rows[0].result;

    assert.equal(await assign(otherActor,business,app,"owned"), null);
    assert.deepEqual(await assign(actor,business,app,null), {slug:null});
    await assert.rejects(assign(actor,business,app,"dashboard"), {code:"22023"});
    await assert.rejects(assign(actor,business,app,"cafe"), {code:"23505"});
    assert.deepEqual(await assign(actor,business,app,"titan"), {slug:"titan"});
    await assert.rejects(assign(actor,business,branch,"titan"), {code:"23505"});
    await assert.rejects(assign(otherActor,otherBusiness,otherApp,"titan"), {code:"23505"});
    assert.equal(await resolve("titan"), app);
    assert.equal(await resolve("titan","new-tiktok"), app);
    assert.equal(await resolve("titan","old-tiktok"), null);
    assert.equal(await resolve("titan","qr"), null);
    assert.equal(await resolve("titan","qr",true), app);
    assert.deepEqual(await assign(actor,business,branch,"titan-west"), {slug:"titan-west"});
    assert.equal(await resolve("titan-west"), null);
    await db.query("insert into tiyin_apps.designs values($1,$2,'published')", [business,branch]);
    assert.equal(await resolve("titan-west"), branch);
    assert.deepEqual(await assign(actor,business,branch,"titan-branch"), {slug:"titan-branch"});
    assert.equal(await resolve("titan-west"), branch);
    assert.equal(await resolve("titan-branch"), branch);
    await assert.rejects(db.query("update public.businesses set slug='titan-west' where id=$1",[otherBusiness]), {code:"23505"});
    const acl = await db.query(`select
      has_function_privilege('anon','public.tiyin_storefront_address(uuid,uuid,uuid,text)','execute') as write,
      has_function_privilege('authenticated','public.tiyin_resolve_storefront_address(text,text,boolean)','execute') as read`);
    assert.deepEqual(acl.rows,[{write:false,read:false}]);
  } finally {
    await db.close();
  }
});
