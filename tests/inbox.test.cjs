const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const { PGlite } = require("@electric-sql/pglite");

test("Inbox uses owned order origins and real events without duplicating order creation", async () => {
  const db = new PGlite();
  const [biz, foreign, owner, other, titan, auto, foreignApp, a, b, invoice, outsider, delivery, deliveryEvent, fallback] =
    Array.from({ length: 14 }, randomUUID);
  const feed = async (business, actor, orders) =>
    (await db.query("select tiyin_inbox_feed($1,$2,$3) as feed", [business, actor, orders])).rows[0].feed;
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA tiyin_apps;
      CREATE TABLE businesses(id uuid PRIMARY KEY,owner_id uuid NOT NULL,is_active boolean NOT NULL DEFAULT true);
      CREATE TABLE orders(id uuid PRIMARY KEY,business_id uuid NOT NULL REFERENCES businesses,order_code text,
        source text,receipt_uploaded_at timestamptz,payment_status text NOT NULL DEFAULT 'unpaid',UNIQUE(business_id,id));
      CREATE TABLE business_invoices(business_id uuid,code text,paid_at timestamptz);
      CREATE TABLE deliveries(id uuid PRIMARY KEY,business_id uuid,order_id uuid,status text,delivered_at timestamptz);
      CREATE TABLE delivery_events(id uuid PRIMARY KEY,delivery_id uuid,status_from text,status_to text,created_at timestamptz);
      CREATE TABLE tiyin_apps.apps(business_id uuid,id uuid,name text);
      CREATE TABLE tiyin_apps.order_origins(business_id uuid,order_id uuid,app_id uuid);
      GRANT USAGE ON SCHEMA tiyin_apps TO service_role;
      GRANT SELECT ON ALL TABLES IN SCHEMA tiyin_apps TO service_role;
      GRANT SELECT ON ALL TABLES IN SCHEMA public TO service_role;
      GRANT SELECT ON orders TO authenticated;
      GRANT UPDATE(payment_status) ON orders TO authenticated;
    `);
    await db.exec(readFileSync("supabase/tiyin_inbox.sql", "utf8"));
    await db.query("INSERT INTO businesses VALUES($1,$2),($3,$4)", [biz,owner,foreign,other]);
    await db.query(`INSERT INTO orders(id,business_id,order_code,source,receipt_uploaded_at) VALUES
      ($1,$5,'A','web',NULL),($2,$5,'B','web',now()),($3,$5,'INV-1','invoice',NULL),($4,$6,'OUT','web',NULL)`,
      [a,b,invoice,outsider,biz,foreign]);
    await db.query("INSERT INTO business_invoices VALUES($1,'INV-1',now())", [biz]);
    await db.query(`INSERT INTO tiyin_apps.apps VALUES($1,$2,'Titan'),($1,$3,'Auto'),($4,$5,'Other')`, [biz,titan,auto,foreign,foreignApp]);
    await db.query(`INSERT INTO tiyin_apps.order_origins VALUES($1,$2,$3),($1,$4,$5),($6,$7,$8)`,
      [biz,a,titan,b,auto,foreign,outsider,foreignApp]);
    await db.query(`INSERT INTO deliveries VALUES($1,$2,$3,'delivered',now()),($4,$2,$5,'delivered',now())`,
      [delivery,biz,a,fallback,b]);
    await db.query("INSERT INTO delivery_events VALUES($1,$2,'picked_up','delivered',now())", [deliveryEvent,delivery]);

    await db.exec("SET ROLE authenticated");
    await db.query("UPDATE orders SET payment_status='paid' WHERE id=$1", [a]);
    await db.query("UPDATE orders SET payment_status='paid' WHERE id=$1", [a]);
    await assert.rejects(db.query("SELECT * FROM tiyin_inbox_payment_events"), /permission denied/);
    await db.exec("RESET ROLE; SET ROLE service_role");

    const result = await feed(biz, owner, [a,b,invoice,outsider]);
    assert.deepEqual(result.origins.sort((x,y)=>x.name.localeCompare(y.name)).map(x=>[x.id,x.app,x.name]),
      [[b,auto,"Auto"],[a,titan,"Titan"]]);
    assert.deepEqual(result.events.map(e=>e.kind).sort(),
      ["delivery_delivered","delivery_delivered","payment_paid","payment_paid","receipt"]);
    assert.equal(result.events.filter(e=>e.order_id===a && e.kind==="delivery_delivered").length,1);
    assert.equal(result.events.filter(e=>e.order_id===a && e.kind==="payment_paid").length,1);
    assert.ok(result.events.every(e=>e.order_id!==outsider));
    await assert.rejects(feed(biz,other,[a]), /42501|insufficient_privilege/);
    assert.deepEqual((await feed(foreign,other,[a,b])).events,[]);
    await db.query("INSERT INTO tiyin_inbox_marks VALUES($1,$2,$3,now(),true)", [biz,owner,"order:"+a]);
    assert.deepEqual((await feed(biz,owner,[a])).marks["order:"+a],{read:true,archived:true});
    assert.deepEqual((await feed(foreign,other,[outsider])).marks,{});
  } finally { await db.close(); }
});
