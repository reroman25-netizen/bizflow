const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");

test("Telegram v2 isolates bots, deduplicates updates, respects consent and prioritizes transactional mail", async () => {
  const db = new PGlite();
  const ids = Array.from({length: 10}, (_, i) => "aaaaaaaa-0000-4000-8000-" + String(i).padStart(12, "0"));
  const [owner, otherOwner, business, otherBusiness, app, otherApp, order, otherOrder, campaign] = ids;
  const execute = (sql, args = []) => db.query(sql, args);
  const read = async (sql, args) => (await execute(sql + " as value", args)).rows[0].value;
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema tiyin_apps;
      create schema auth;
      create schema realtime;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function realtime.send(jsonb,text,text,boolean) returns void language sql as $$select null::void$$;
      create table public.businesses(id uuid primary key,owner_id uuid,is_active boolean);
      create table public.profiles(id uuid primary key,telegram_id bigint);
      create table public.orders(id uuid,business_id uuid,status text,payment_status text,bonus_earned int,created_at timestamptz default now(),primary key(business_id,id));
      create table public.deliveries(id uuid,business_id uuid,order_id uuid,status text);
      create table public.order_access_grants(business_id uuid,order_id uuid,buyer_id uuid,revoked_at timestamptz,actions text[]);
      create table tiyin_apps.apps(id uuid primary key,business_id uuid,name text,settings jsonb,legacy boolean,unique(business_id,id));
      create table tiyin_apps.designs(business_id uuid,app_id uuid,state text);
      create table tiyin_apps.order_origins(business_id uuid,order_id uuid,app_id uuid);
      create table public.connect_threads(id uuid default gen_random_uuid(),business_id uuid,scope text,subject text,
        customer_name text,primary key(business_id,id),unique(business_id,scope,subject));
      create table public.connect_messages(id bigint generated always as identity,business_id uuid,thread_id uuid,sender text);
    `);
    await db.exec(readFileSync("supabase/managed_telegram_bots.sql", "utf8"));
    await db.exec(readFileSync("supabase/managed_telegram_v2.sql", "utf8"));
    await db.exec(readFileSync("supabase/telegram_priority_outbox.sql", "utf8"));
    await execute("insert into businesses values($1,$2,true),($3,$4,true)", [business,owner,otherBusiness,otherOwner]);
    await execute("insert into tiyin_apps.apps values($1,$2,'Shop','{}',false),($3,$4,'Other','{}',false)",
      [app,business,otherApp,otherBusiness]);
    await execute("insert into tiyin_apps.designs values($1,$2,'published'),($3,$4,'published')", [business,app,otherBusiness,otherApp]);
    const bots = await execute(`insert into tiyin_telegram.managed_bots(bot_id,manager_id,creator_id,username,
      business_id,app_id,token_ciphertext,active) values (101,501,500,'ShopBot',$1,$2,'enc:v1:one',true),
      (102,501,600,'OtherBot',$3,$4,'enc:v1:two',true) returning webhook_id`, [business,app,otherBusiness,otherApp]);
    const [hookA,hookB] = bots.rows.map(row => row.webhook_id);
    await db.exec("set role service_role");
    assert.equal(await read("select telegram_shop_binding($1,$2,$3,101)",[otherOwner,business,app]),null);
    assert.equal((await read("select telegram_shop_binding($1,$2,$3,101)",[owner,business,app])).botId,101);
    const ingest = (hook, update, kind, choice = null) => read(
      "select telegram_shop_ingest($1,$2,700,'Buyer',null,$3,$4)", [hook,update,kind,{choice,text:"hello"}]);
    assert.equal(await ingest(hookA,1,"start"),true);
    assert.equal(await ingest(hookA,1,"start"),true);
    await ingest(hookA,2,"consent","subscribe");
    await ingest(hookB,1,"start");
    let audience = (await execute("select bot_id,marketing_at from telegram_shop_audience order by bot_id")).rows;
    assert.equal(audience.length,2);
    assert.ok(audience[0].marketing_at);
    assert.equal(audience[1].marketing_at,null);
    assert.equal(Number((await execute("select count(*) n from telegram_shop_jobs where kind='start'")).rows[0].n),2);
    const thread = await read("select telegram_shop_thread(101,700)");
    assert.equal(await read("select telegram_shop_thread(101,700)"),thread);
    assert.notEqual(await read("select telegram_shop_thread(102,700)"),thread);
    await db.exec("reset role");
    await execute("insert into profiles values($1,700)",[owner]);
    await execute("insert into telegram_shop_settings(bot_id,business_id,app_id,notifications) values(101,$1,$2,$3)",
      [business,app,{ placed:{enabled:true}, accepted:{enabled:true}, ready:{enabled:true}, paid:{enabled:true} }]);
    await execute("insert into orders values($1,$2,'new','unpaid',0),($3,$4,'new','unpaid',0)",
      [order,business,otherOrder,otherBusiness]);
    await execute("insert into tiyin_apps.order_origins values($1,$2,$3),($4,$5,$6)",
      [business,order,app,otherBusiness,otherOrder,otherApp]);
    await execute("insert into order_access_grants values($1,$2,$3,null,array['history']),($4,$5,$3,null,array['history'])",
      [business,order,owner,otherBusiness,otherOrder]);
    await execute("update orders set status='in_progress',payment_status='paid' where id=$1",[order]);
    assert.equal(await read("select telegram_shop_order_milestone($1,$2,$3,'ready')",[otherOwner,business,order]),false);
    assert.equal(await read("select telegram_shop_order_milestone($1,$2,$3,'ready')",[owner,business,order]),true);
    assert.equal(await read("select telegram_shop_order_milestone($1,$2,$3,'ready')",[owner,business,order]),true);
    assert.equal(Number((await execute("select count(*) n from telegram_shop_jobs where kind='notification'")).rows[0].n),4);
    const [job, competing] = await Promise.all([
      read("select telegram_shop_claim_priority()"),
      read("select telegram_shop_claim()"),
    ]);
    assert.equal(competing,null);
    assert.equal(job.kind,"notification");
    assert.equal(job.bot_id,101);
    assert.equal(await read("select telegram_shop_claim()"),null);
    assert.equal((await read("select telegram_shop_dispatch($1,$2)",[job.id,job.claim_token])).recipient,700);
    await execute("update order_access_grants set revoked_at=now() where order_id=$1",[order]);
    assert.equal(await read("select telegram_shop_dispatch($1,$2)",[job.id,job.claim_token]),null);
    await execute("update telegram_shop_jobs set state='skipped', started_at=now() where started_at is not null");
    await execute("update telegram_shop_jobs set state='skipped'");
    await execute("insert into telegram_shop_campaigns(id,bot_id,business_id,app_id,kind,payload,scheduled_at) values($1,101,$2,$3,'publication','{}',now())", [campaign,business,app]);
    assert.equal(await read("select telegram_shop_claim()"),null);
    const marketing = (await execute("select * from telegram_shop_jobs where campaign_id=$1",[campaign])).rows[0];
    assert.ok(marketing);
    assert.equal(await read("select telegram_shop_claim_priority()"),null);
    await ingest(hookA,3,"consent","unsubscribe");
    await execute("update telegram_shop_jobs set state='skipped' where kind='consent'");
    await execute("update telegram_shop_jobs set started_at=now()-interval '2 seconds'");
    const marketingClaim = await read("select telegram_shop_claim()");
    assert.equal(marketingClaim.id,marketing.id);
    assert.equal(await read("select telegram_shop_dispatch($1,$2)",[marketingClaim.id,marketingClaim.claim_token]),null);
    await execute("update telegram_shop_jobs set state='skipped'");
    await execute("insert into connect_messages(business_id,thread_id,sender) values($1,$2,'business')",[business,thread]);
    const reply = (await execute("select * from telegram_shop_jobs where kind='reply'")).rows[0];
    assert.equal(reply.bot_id,101);
    assert.equal(Number(reply.payload.messageId),1);
    assert.deepEqual(await read("select telegram_shop_reply_status($1,$2,array[1]::bigint[])",[otherBusiness,thread]),{});
    await execute("update telegram_shop_jobs set state='failed' where id=$1",[reply.id]);
    assert.equal(await read("select telegram_shop_retry_reply($1,$2,1)",[business,thread]),true);
    await read("select telegram_shop_disable(101)");
    assert.equal((await execute("select state from telegram_shop_jobs where id=$1",[reply.id])).rows[0].state,"skipped");
    assert.equal(await ingest(hookA,4,"start"),false);
    await execute("update tiyin_telegram.managed_bots set active=false where bot_id=102");
    await assert.rejects(ingest(hookB,4,"start"),/Telegram bot provisioning/);
    await db.exec(readFileSync("supabase/managed_telegram_v3.sql", "utf8"));
    assert.deepEqual((await read("select telegram_shop_workspace($1)",[owner])).map(shop => shop.id),[app]);
    assert.deepEqual((await read("select telegram_shop_workspace($1)",[otherOwner])).map(shop => shop.id),[otherApp]);
    await execute("update telegram_shop_settings set enabled=true where bot_id=101");
    const dest = (await execute(`insert into telegram_shop_destinations(business_id,app_id,bot_id,kind,chat_id,title)
      values($1,$2,101,'channel',-1005678901,'News'),($3,$4,102,'group',-1005678902,'Other') returning id`,
      [business,app,otherBusiness,otherApp])).rows.map(row => row.id);
    const publication = ids[9];
    const publish = (actor, targets, audience = false) => read(
      "select telegram_shop_publish($1,$2,$3,101,$4,'publication',$5,$6,$7)",
      [actor,business,app,publication,{version:3,actor:owner, post:{text:"New products"}},audience,targets]);
    assert.equal(await publish(otherOwner,[dest[0]]),false);
    assert.equal(await publish(owner,[dest[1]]),false);
    assert.equal(await publish(owner,[dest[0]],true),false); // unsubscribe above
    assert.equal(await publish(owner,[dest[0]]),true);
    assert.equal(await publish(owner,[dest[0]]),true);
    const directJobs = (await execute("select id from telegram_shop_jobs where campaign_id=$1",[publication])).rows;
    assert.equal(directJobs.length,1);
    await execute("update telegram_shop_jobs set started_at=now()-interval '2 seconds'");
    const channelJob = await read("select telegram_shop_claim()");
    assert.equal(channelJob.id,directJobs[0].id);
    const delivery = await read("select telegram_shop_dispatch($1,$2)",[channelJob.id,channelJob.claim_token]);
    assert.equal(delivery.recipient,-1005678901);
    assert.equal(delivery.destinationKind,"channel");
    await execute("delete from telegram_shop_destinations where id=$1",[dest[0]]);
    assert.equal(await read("select telegram_shop_dispatch($1,$2)",[channelJob.id,channelJob.claim_token]),null);
    await db.exec("set role authenticated");
    await assert.rejects(execute("select * from telegram_shop_destinations"),/permission denied/);
    await assert.rejects(read("select telegram_shop_workspace($1)",[owner]),/permission denied/);
    await assert.rejects(execute("select * from telegram_shop_audience"),/permission denied/);
    await assert.rejects(read("select telegram_shop_claim()"),/permission denied/);
    await assert.rejects(read("select telegram_shop_claim_priority()"),/permission denied/);
    await read("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
    assert.equal(await read("select connect_topic_member($1)",["connect:"+business+":feed"]),true);
    assert.equal(await read("select connect_topic_member($1)",["connect:"+otherBusiness+":feed"]),false);
  } finally { await db.close(); }
});
