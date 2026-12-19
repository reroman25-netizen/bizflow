const { randomUUID: uuid } = require("node:crypto");
module.exports = async ({ q, auth, sql, a, b, x, y, z }) => {
  const actors = {};
  for (const key of ["demo", "empty", "double", "guest", "other"]) {
    const email = key + "@example.org";
    await auth("otp", { email, create_user: true });
    const token = await (await fetch("http://127.0.0.1:18126/" + email)).text();
    actors[key] = (
      await auth("verify", { email, token, type: "email" })
    ).user.id;
  }
  await q(`alter table businesses add column cashback_enabled boolean default true,add column cashback_percent int default 5,add column cashback_max_redeem_percent int default 50,add column cashback_expire_days int default 90;
 alter table clients add column name text, add column phone text, add column bonus_expires_at timestamptz;
 alter table orders add column client_id uuid,add column user_id uuid,add column order_code text,add column created_at timestamptz default now(),add column status text default 'done',
 add column total_price integer,add column items jsonb,add column payment_method text default 'Kaspi Pay',add column payment_status text default 'paid',add column delivery_method text default 'Самовывоз',
 add column delivery_fee int default 0,add column bonus_earned int default 100,add column bonus_spent int default 50;
 create table deliveries(id uuid primary key default gen_random_uuid(),business_id uuid,order_id uuid,status text,created_at timestamptz default now());
 create table order_access_grants(id uuid primary key default gen_random_uuid(),business_id uuid,order_id uuid,buyer_id uuid,session_hash text,revoked_at timestamptz,actions text[] default array['history']);
 create table cashback_transactions(id uuid primary key default gen_random_uuid(),business_id uuid,client_id uuid,order_id uuid,amount int);
 insert into tiyin_apps.services(business_id,app_id,service,enabled,settings) select business_id,id,'bonuses',true,'{"bonuses":true}'::jsonb from tiyin_apps.apps;
 alter table order_access_grants enable row level security;alter table cashback_transactions enable row level security;
 revoke all on cashback_transactions,order_access_grants,deliveries from public,anon,authenticated;
 ${sql("11_buyer")}
 ${sql("12_buyer_test_only")}`);
  const clients = {};
  for (const [key, business, actor, balance] of [
    ["tamyr", a, actors.demo, 3500],
    ["forma", b, actors.demo, 8200],
    ["other", a, actors.other, 450],
    ["empty", a, actors.empty, 0],
    ["unverified", a, null, 1050],
    ["dup1", a, actors.double, 10],
    ["dup2", a, actors.double, 15],
  ]) {
    const id = (clients[key] = uuid());
    await q(
      "insert into clients(id,business_id,user_id,bonus_balance,name) values($1,$2,$3,$4,$5)",
      [id, business, actor, balance, key === "empty" ? "Дана" : "Алия"],
    );
  }
  // Same untrusted contact in account metadata and CRM must never confer ownership.
  await q(
    "update auth.users set raw_user_meta_data=jsonb_build_object('phone','TEST-CONTACT','name','Алия') where id=$1",
    [actors.guest],
  );
  await q("update clients set phone='TEST-CONTACT' where id=$1", [
    clients.unverified,
  ]);
  await q(
    "update tiyin_apps.services set enabled=false,settings='{}' where app_id=$1",
    [y],
  );
  // A trusted prior registration in coffee and studio. Bakery starts pending.
  await q(
    "insert into tiyin_apps.registrations(business_id,app_id,actor,client_id) values ($1,$2,$3,$4),($5,$6,$3,$7),($1,$2,$8,$9)",
    [
      a,
      x,
      actors.demo,
      clients.tamyr,
      b,
      z,
      clients.forma,
      actors.empty,
      clients.empty,
    ],
  );
  const orders = {};
  for (const [code, app, client, actor, item, price] of [
    ["TC-204", x, clients.tamyr, actors.demo, "Капучино", 1200],
    ["TC-205", x, clients.tamyr, actors.demo, "Флэт уайт", 1450],
    ["TB-451", y, clients.tamyr, actors.demo, "Круассан", 950],
    ["FS-820", z, clients.forma, actors.demo, "Букет пионов", 18400],
    ["OLD", null, clients.tamyr, actors.demo, "Исторический", 500],
    ["GUEST", x, clients.tamyr, null, "Гостевой", 600],
    ["OTHER", x, clients.other, actors.other, "Другой клиент", 700],
    ["NO-GRANT", x, clients.tamyr, actors.demo, "Без права", 800],
    ["REVOKED", x, clients.tamyr, actors.demo, "Отозван", 900],
  ]) {
    const id = (orders[code] = uuid()),
      business = app === z ? b : a;
    await q(
      "insert into orders(id,business_id,client_id,user_id,order_code,items,total_price) values($1,$2,$3,$4,$5,$6,$7)",
      [
        id,
        business,
        client,
        actor,
        code,
        JSON.stringify([
          { name: item, price, quantity: 1, internal: "hidden" },
        ]),
        price,
      ],
    );
    await q("insert into tiyin_apps.order_origins values($1,$2,$3,'web')", [
      id,
      business,
      app,
    ]);
    if (code !== "NO-GRANT")
      await q(
        "insert into order_access_grants(business_id,order_id,buyer_id,revoked_at,session_hash) values($1,$2,$3,$4,$5)",
        [
          business,
          id,
          actor,
          code === "REVOKED" ? new Date() : null,
          actor ? null : "guest",
        ],
      );
    await q(
      "insert into cashback_transactions(business_id,client_id,order_id,amount) values($1,$2,$3,100),($1,$2,$3,-50)",
      [business, client, id],
    );
  }
  await q(
    "insert into order_access_grants(business_id,order_id,buyer_id) values($1,$2,$3)",
    [a, orders["TC-204"], actors.demo],
  );
  await q("update orders set delivery_method='Доставка курьером' where id=$1", [
    orders["TC-205"],
  ]);
  await q(
    "insert into deliveries(business_id,order_id,status) values($1,$2,'delivered')",
    [a, orders["TC-205"]],
  );
  return { actors, clients, orders };
};
