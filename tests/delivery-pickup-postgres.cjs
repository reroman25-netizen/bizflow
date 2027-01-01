const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { Client } = require("pg");
const { test } = require("node:test");

test("PostgreSQL: pickup migration, app and tenant isolation, immutable order terms and PAY without APPS", async () => {
  const host = process.env.DELIVERY_TEST_SOCKET;
  assert.match(host || "", /^\/tmp\/tiyin-delivery-test\.[A-Za-z0-9]+$/);
  const db = new Client({ host, port: 5432, user: "postgres", database: "postgres" });
  const parallel = new Client({ host, port: 5432, user: "postgres", database: "postgres" });
  await Promise.all([db.connect(), parallel.connect()]);
  const query = async (sql, args, client = db) => (await client.query(sql, args)).rows;
  try {
    await query(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role BYPASSRLS;
      CREATE ROLE tiyin_runtime;
      CREATE SCHEMA tiyin_apps;
      CREATE SCHEMA tiyin_runtime_api;
      CREATE TABLE public.businesses (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL, is_active boolean DEFAULT true,
        name text DEFAULT 'Synthetic', city text DEFAULT 'Алматы', address text, phone text, delivery_enabled boolean DEFAULT true,
        delivery_pricing_mode text DEFAULT 'fixed', delivery_fixed_price int DEFAULT 700, delivery_free_from int DEFAULT 5000, delivery_min_order int DEFAULT 1200,
        delivery_pickup_address text, delivery_pickup_phone text, delivery_pickup_lat float8, delivery_pickup_lng float8,
        delivery_pickup_entrance text, delivery_pickup_comment text, plan_tier text DEFAULT 'pro',
        paid_until timestamptz, pro_trial_ends_at timestamptz, trial_ends_at timestamptz, kaspi_pay_link text,
        halyk_enabled boolean DEFAULT false, halyk_api_enabled boolean DEFAULT false, freedom_api_enabled boolean DEFAULT false,
        delivery_api_enabled boolean DEFAULT true, cashback_enabled boolean DEFAULT false, logo_url text, services_description text, tagline text,
        working_hours text, telegram text, instagram text, whatsapp text, cashback_percent int, cashback_max_redeem_percent int
      );
      CREATE TABLE public.business_delivery_secrets (business_id uuid,yandex_api_token text,yandex_test_mode boolean);
      CREATE TABLE public.business_payment_secrets (business_id uuid,halyk_client_secret text,halyk_terminal_id text,
        halyk_client_id text,halyk_test_mode boolean,freedom_secret_key text,freedom_merchant_id text,freedom_test_mode boolean);
      CREATE TABLE public.orders (id uuid PRIMARY KEY, business_id uuid REFERENCES public.businesses,
        source text, delivery_method text, delivery_address text, delivery_fee int, payment_status text DEFAULT 'unpaid',
        UNIQUE(business_id,id));
      CREATE TABLE public.deliveries (business_id uuid,order_id uuid,provider text,status text);
      CREATE TABLE public.delivery_jobs (delivery_id uuid, job_type text, status text);
      CREATE TABLE tiyin_apps.apps (id uuid PRIMARY KEY,business_id uuid REFERENCES public.businesses,
        name text DEFAULT 'Test app', settings jsonb DEFAULT '{}',legacy boolean DEFAULT false, UNIQUE(business_id,id));
      CREATE TABLE tiyin_apps.services (business_id uuid,app_id uuid, service text,enabled boolean,settings jsonb,
        PRIMARY KEY(app_id,service),FOREIGN KEY (business_id,app_id) REFERENCES tiyin_apps.apps(business_id,id));
      CREATE TABLE tiyin_apps.order_origins (business_id uuid,order_id uuid PRIMARY KEY,app_id uuid,channel text,
        FOREIGN KEY (business_id,order_id) REFERENCES public.orders(business_id,id),
        FOREIGN KEY (business_id,app_id) REFERENCES tiyin_apps.apps(business_id,id));
      CREATE FUNCTION tiyin_apps.lock_owner(b uuid,a uuid) RETURNS void LANGUAGE plpgsql AS $fn$
      BEGIN
        PERFORM FROM public.businesses WHERE id=b AND owner_id=a AND is_active FOR SHARE;
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
      END $fn$;
      GRANT USAGE ON SCHEMA tiyin_apps TO service_role;
      GRANT USAGE ON SCHEMA tiyin_runtime_api TO tiyin_runtime;
      GRANT SELECT, UPDATE ON public.businesses TO service_role;
      GRANT SELECT ON public.business_payment_secrets, public.business_delivery_secrets TO service_role;
      GRANT SELECT,INSERT,UPDATE ON tiyin_apps.apps,tiyin_apps.services TO service_role;
    `);
    await query(readFileSync("supabase/apps/02_management.sql","utf8"));
    const a=randomUUID(), b=randomUUID(), ownerA=randomUUID(), ownerB=randomUUID();
    const appA=randomUUID(), appA2=randomUUID(), appB=randomUUID();
    await query(`INSERT INTO businesses(id,owner_id,delivery_pickup_address,delivery_pickup_lat,delivery_pickup_lng,
      delivery_pickup_phone,delivery_pickup_entrance,delivery_pickup_comment)
      VALUES($1,$2,'Старая точка',43.2,76.9,'+77010000001','2','legacy access note'),
      ($3,$4,'Точка другого бизнеса',42,75,'+77010000002','','')`,[a,ownerA,b,ownerB]);
    await query("INSERT INTO tiyin_apps.apps(id,business_id) VALUES ($1,$2),($3,$2),($4,$5)",[appA,a,appA2,appB,b]);
    await query("INSERT INTO business_delivery_secrets VALUES($1,'synthetic',false)",[a]);
    await query("INSERT INTO tiyin_apps.services VALUES($1,$2,'delivery',true,$3)",[a,appA2,{pickup:true,address:"Старый самовывоз",price:500}]);
    const yandexOrder = randomUUID();
    await query("INSERT INTO orders(id,business_id,source,delivery_method,delivery_fee) VALUES($1,$2,'web','Яндекс Доставка',990)", [yandexOrder,a]);
    await query("INSERT INTO deliveries VALUES ($1,$2,'yandex','queued')",[a,yandexOrder]);
    await query("INSERT INTO delivery_jobs VALUES ($1,'create_claim','pending')", [yandexOrder]);
    await query(readFileSync("supabase/delivery_own_courier_pickup.sql","utf8"));
    assert.equal((await query("SELECT status FROM delivery_jobs WHERE delivery_id=$1",[yandexOrder]))[0].status,"pending");
    assert.equal((await query("SELECT to_regclass('public.delivery_yandex_state') id"))[0].id,null);
    assert.equal((await query("SELECT status FROM deliveries WHERE order_id=$1",[yandexOrder]))[0].status,"queued");
    assert.equal((await query("SELECT yandex_api_token FROM business_delivery_secrets WHERE business_id=$1",[a]))[0].yandex_api_token,"synthetic");
    const [initial] = await query("SELECT * FROM delivery_pickup_points WHERE business_id=$1 AND is_default",[a]);
    assert.equal(initial.address,"Старая точка");
    assert.equal(initial.lat,43.2);
    assert.equal(initial.lng,76.9);
    assert.equal(initial.phone,"+77010000001");
    assert.equal(initial.entrance,"2");
    assert.equal(initial.comment,"legacy access note");

    const savePoint = async (actor, business, id, revision, address, client = db) => (
      await query("SELECT * FROM delivery_save_pickup_point($1,$2,$3,$4,$5,43.3,77.1,'+77019999999')",
        [actor,business,id,revision,address],client)
    )[0];
    const site = await savePoint(ownerA,a,null,null,"Отдельный склад");
    const second = await savePoint(ownerB,b,null,null,"Чужой склад");
    await assert.rejects(savePoint(ownerA,b,second.id,0,"Forbidden"),{code:"42501"});
    await assert.rejects(savePoint(ownerA,a,second.id,0,"Forbidden"),{code:"P0002"});

    await query("SET ROLE service_role");
    const management = async (actor, action, app, args) => (await query(
      "SELECT tiyin_apps_management($1,$2,$3,$4) value",[actor,action,app,args]))[0].value;
    const config = (actor,business,id,fields) => management(actor,"configure",id,{business,section:"delivery",expected:0,value:fields});
    await assert.rejects(config(ownerA,a,appA,{pickup:true,pickupPoint:second.id}),{code:"P4220"});
    await assert.rejects(config(ownerA,a,appB,{pickup:true,pickupPoint:site.id}),{code:"P0002"});
    const saved = await config(ownerA,a,appA,{
      pickup:true,courier:true,yandex:true,pickupPoint:site.id,mode:"fixed",price:900,minimum:2000,free:8000,
    });
    assert.equal(saved.delivery.pickupPoint,site.id);
    assert.equal(saved.delivery.yandex,true);
    assert.equal((await management(ownerA,"management",appA2,{business:a})).delivery.price,500);
    assert.deepEqual((await management(ownerB,"management",appB,{business:b})).delivery,{});
    await query("RESET ROLE");

    const cfg = async (business,id) => (await query("SELECT tiyin_runtime_api.delivery_checkout_config($1,$2) config",[business,id]))[0].config;
    await query("SET ROLE tiyin_runtime");
    const before = await cfg(a,appA);
    assert.equal(before.customerPickup,"Отдельный склад");
    assert.equal(before.pointId,site.id);
    assert.deepEqual(Object.keys(before).sort(),["customerPickup","pointId","pointRevision"]);
    assert.equal((await cfg(a,appA2)).customerPickup,"Старый самовывоз");
    await assert.rejects(cfg(a,appB),{code:"42501"});
    await assert.rejects(query("SELECT * FROM delivery_pickup_points"),{code:"42501"});
    await query("RESET ROLE");

    const insert = async (business, source, method, fee) => {
      const id=randomUUID();
      await query("INSERT INTO orders(id,business_id,source,delivery_method,delivery_fee) VALUES($1,$2,$3,$4,$5)",[id,business,source,method,fee]);
      return id;
    };
    const snapshot = async (biz,id) => (await query("SELECT * FROM order_delivery_terms WHERE business_id=$1 AND order_id=$2",[biz,id]))[0];
    await query("BEGIN");
    try {
      await cfg(a,appA);
      await query("SET lock_timeout='100ms'",undefined,parallel);
      await assert.rejects(savePoint(ownerA,a,site.id,site.revision,"Изменение во время покупки",parallel),{code:"55P03"});
      const id=await insert(a,"web","Доставка курьером",900);
      await query("INSERT INTO tiyin_apps.order_origins VALUES($1,$2,$3,'pwa')",[a,id,appA]);
      await query("COMMIT");
      await savePoint(ownerA,a,site.id,site.revision,"Склад переехал");
      await assert.rejects(savePoint(ownerA,a,site.id,site.revision,"Устаревшая форма"),{code:"P4090"});
      const terms=await snapshot(a,id);
      assert.equal(terms.point_id,site.id);
      assert.equal(terms.app_id,appA);
      assert.equal(terms.source,"pwa");
      assert.equal(terms.pickup.address,"Отдельный склад");
      assert.equal(terms.pickup.phone,"+77019999999");
      assert.equal(terms.conditions.minimum,2000);
      assert.equal(terms.fee,900);
      assert.equal((await cfg(a,appA)).customerPickup,"Склад переехал");
      assert.equal(await snapshot(b,id),undefined);
    } catch (error) {
      await query("ROLLBACK");
      throw error;
    }

    await savePoint(ownerA,a,initial.id,initial.revision,"Обновлённая точка");
    const [legacy] = await query("SELECT delivery_pickup_address,delivery_pickup_lat,delivery_pickup_phone FROM businesses WHERE id=$1",[a]);
    assert.deepEqual(legacy,{ delivery_pickup_address:"Старая точка",delivery_pickup_lat:43.2,delivery_pickup_phone:"+77010000001" });
    await query("UPDATE businesses SET delivery_pickup_address='Изменение в старой настройке' WHERE id=$1",[a]);
    const [updatedDefault] = await query("SELECT id,address FROM delivery_pickup_points WHERE business_id=$1 AND is_default",[a]);
    assert.deepEqual(updatedDefault,{id:initial.id,address:"Обновлённая точка"});
    const pay=await insert(a,"invoice","Уточняется в счёте",0);
    assert.equal(await snapshot(a,pay),undefined);
    await query("UPDATE orders SET delivery_method='Доставка курьером',delivery_fee=700 WHERE id=$1",[pay]);
    const payTerms=await snapshot(a,pay);
    assert.equal(payTerms.source,"tiyin_pay");
    assert.equal(payTerms.app_id,null);
    assert.equal(payTerms.point_id,initial.id);
    assert.equal(payTerms.pickup.address,"Обновлённая точка");
    assert.equal(payTerms.conditions.free,5000);
    await query("UPDATE businesses SET delivery_pickup_address='Новый адрес' WHERE id=$1",[a]);
    await query("UPDATE orders SET delivery_method='Доставка курьером',delivery_fee=700 WHERE id=$1",[pay]);
    assert.equal((await snapshot(a,pay)).pickup.address,"Обновлённая точка");
    await query("INSERT INTO deliveries VALUES ($1,$2,'own_courier','request_sent')",[a,pay]);
    await query("UPDATE orders SET delivery_fee=900 WHERE id=$1",[pay]);
    assert.equal((await snapshot(a,pay)).fee,700);
    const nextYandex = await insert(a,"web","Яндекс Доставка",990);
    await query("INSERT INTO tiyin_apps.order_origins VALUES($1,$2,$3,'pwa')",[a,nextYandex,appA]);
    assert.equal(await snapshot(a,nextYandex),undefined);
    const payOnly = randomUUID();
    await query("INSERT INTO businesses(id,owner_id,address) VALUES($1,$2,'Склад бизнеса без витрин')",[payOnly,randomUUID()]);
    const standalone = await insert(payOnly,"invoice","Самовывоз",0);
    const standaloneTerms = await snapshot(payOnly,standalone);
    assert.equal(standaloneTerms.source,"tiyin_pay");
    assert.equal(standaloneTerms.app_id,null);
    assert.equal(standaloneTerms.pickup.address,"Склад бизнеса без витрин");
    await query("SET ROLE anon");
    await assert.rejects(query("SELECT * FROM order_delivery_terms"),{code:"42501"});
    await query("RESET ROLE");
  } finally {
    await Promise.all([db.end(),parallel.end()]);
  }
});
