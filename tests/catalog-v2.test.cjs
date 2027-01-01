const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const ts = require("typescript");
function load(path, deps = {}) {
  const mod = { exports: {} };
  const code = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  new Function("exports", "require", "module", code)(
    mod.exports,
    (k) => deps[k] ?? require(k),
    mod,
  );
  return mod.exports;
}
const model = load("lib/catalogVariants.ts");
const { quote } = load("lib/pwaCart.ts", { "./catalogVariants": model });
const parameter = (name, labels) => ({
  id: randomUUID(),
  name,
  values: labels.map((label) => ({ id: randomUUID(), label })),
});
test("Catalog variants inherit defaults, preserve IDs and reject unavailable quantities", () => {
  const size = parameter("Размер", ["M", "L"]);
  const color = parameter("Цвет", ["Красный", "Чёрный"]);
  const base = model.rebuildVariants([size, color], model.emptyVariants);
  assert.equal(base.variants.length, 4);
  base.variants[0].price = 14900;
  base.variants[0].stock = 2;
  base.variants[1].available = false;
  assert.deepEqual(model.parseVariantConfig(base), base);
  assert.equal(
    model.rebuildVariants([color, size], base).variants[0].id,
    base.variants[0].id,
  );
  assert.notEqual(model.copyParameter(size).id, size.id);
  const product = {
    id: randomUUID(),
    name: "Худи",
    price: 12900,
    catalog_variants: base,
  };
  const simple = { id: randomUUID(), name: "Кепка", price: 3000 };
  assert.equal(
    quote([{ id: base.variants[0].id, quantity: 2 }], [product]).total,
    29800,
  );
  assert.equal(
    quote([{ id: base.variants[2].id, quantity: 1 }], [product]).total,
    12900,
  );
  for (const [id, quantity] of [
    [product.id, 1],
    [base.variants[0].id, 3],
    [base.variants[1].id, 1],
  ])
    assert.equal(
      quote([{ id, quantity }], [product]).items[0].price,
      undefined,
    );
  const item = quote(
    [
      { id: base.variants[0].id, quantity: 1 },
      { id: simple.id, quantity: 1 },
    ],
    [product, simple],
  ).items[0];
  assert.deepEqual(item.values, ["M", "Красный"]);
  assert.equal(item.productId, product.id);
  assert.equal(
    model.parseVariantConfig({ ...base, variants: base.variants.slice(1) }),
    null,
  );
  const big = [
    parameter(
      "a",
      Array.from({ length: 12 }, (_, i) => String(i)),
    ),
    parameter(
      "b",
      Array.from({ length: 12 }, (_, i) => String(i)),
    ),
  ];
  assert.equal(model.combinations(big).length, 0);
});
test("Catalog SQL protects business options and separates the legacy checkout", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const migration = readFileSync("supabase/apps/catalog_v2.sql", "utf8");
  await db.exec(`
 create role anon;create role authenticated;create role service_role bypassrls;create role tiyin_runtime;
 create schema tiyin_apps;create schema tiyin_runtime_api;
 grant usage on schema tiyin_runtime_api to tiyin_runtime;
 create table public.businesses(id uuid primary key,owner_id uuid,is_active boolean default true);
 create table public.products(id uuid primary key,business_id uuid,is_available boolean default true,name text,price integer,created_at timestamptz,cashback_percent integer,
 description text,old_price integer,badges text[],duration_label text,gallery_urls jsonb,category text,item_type text,image_url text, unique(business_id,id));
 grant usage on schema tiyin_apps to service_role;
 create table tiyin_apps.apps(id uuid,business_id uuid,name text,settings jsonb,legacy boolean default false);
 create table tiyin_apps.placements(app_id uuid,business_id uuid,product_id uuid,published boolean,position integer,unique(app_id,product_id));
 create table tiyin_apps.catalog_sections(business_id uuid,sections jsonb);
 create table tiyin_apps.designs(app_id uuid,business_id uuid,state text,revision integer,document jsonb);
 create function tiyin_apps.lock_owner(b uuid,actor uuid) returns void language plpgsql as $$begin
 if not exists(select from public.businesses where id=b and owner_id=actor and is_active) then raise insufficient_privilege;end if;end$$;
 `);
  await db.exec(migration);
  const [a, b, owner, other, app, prod, old] = Array.from(
    { length: 7 },
    randomUUID,
  );
  await db.query("insert into businesses(id,owner_id) values($1,$2),($3,$4)", [
    a,
    owner,
    b,
    other,
  ]);
  const p = parameter("Размер", ["M"]);
  const config = model.rebuildVariants([p], model.emptyVariants);
  const v = config.variants[0];
  v.stock = 2;
  await db.query(
    "insert into products(id,business_id,price) values($1,$2,3000),($3,$2,500)",
    [prod, a, old],
  );
  await db.query(
    "insert into tiyin_apps.apps(id,business_id,name,settings) values($1,$2,'TITAN','{\"shop\":true}')",
    [app, a],
  );
  await db.query(
    "insert into tiyin_apps.placements values($1,$2,$3,true,1),($1,$2,$4,true,2)",
    [app, a, prod, old],
  );
  await db.query(
    "insert into tiyin_apps.designs values($1,$2,'published',1,'{}')",
    [app, a],
  );
  const card = {
    name: "Худи",
    price: 3000,
    catalog_pwa_available: true,
    catalog_variants: config,
    expected_variants: null,
    expected_available: null,
  };
  const save = (actor, business, payload) =>
    db.query("select public.tiyin_catalog_product($1,$2,$3,$4) data", [
      actor,
      business,
      prod,
      payload,
    ]);
  await db.exec("set role service_role");
  await assert.rejects(save(other, a, card), { code: "42501" });
  await assert.rejects(save(other, b, card), { code: "P0002" });
  const result = await save(owner, a, card);
  assert.deepEqual(result.rows[0].data.catalog_variants, config);
  await assert.rejects(save(owner, a, card), { code: "P4090" });
  assert.deepEqual((await save(other, b, null)).rows[0].data, []);
  const guarded = async (ids) =>
    (
      await db.query(
        "select public.tiyin_catalog_requires_pwa($1,$2) blocked",
        [a, ids],
      )
    ).rows[0].blocked;
  assert.equal(await guarded([prod]), true);
  assert.equal(await guarded([old]), false);
  await db.exec("set role anon");
  await assert.rejects(save(owner, a, null), { code: "42501" });
  await assert.rejects(
    db.query("select variants from tiyin_apps.catalog_product_options"),
    { code: "42501" },
  );
  const templates = (actor, business, expected, parameters) =>
    db.query("select public.tiyin_parameter_templates($1,$2,$3,$4) data", [
      actor,
      business,
      expected,
      parameters === null ? null : JSON.stringify(parameters),
    ]);
  await db.exec("set role authenticated");
  await assert.rejects(templates(owner, a, 0, []), { code: "42501" });
  await db.exec("set role service_role");
  await assert.rejects(templates(other, a, 0, [p]), { code: "42501" });
  assert.deepEqual((await templates(owner, a, 0, [p])).rows[0].data, {
    revision: 1,
    parameters: [p],
  });
  assert.deepEqual((await templates(other, b, null, null)).rows[0].data, {
    revision: 0,
    parameters: [],
  });
  await assert.rejects(templates(owner, a, 0, []), { code: "P4090" });
  await db.exec("set role tiyin_runtime");
  const snapshot = async () =>
    (await db.query("select tiyin_runtime_api.snapshot($1,$2) data", [a, app]))
      .rows[0].data.products;
  const items = await snapshot();
  assert.equal(items.find((x) => x.id === old).catalog_variants, null);
  assert.equal(
    items.find((x) => x.id === prod).catalog_variants.variants[0].stock,
    2,
  );
  assert.equal(
    (
      await db.query(
        "select to_regprocedure('tiyin_runtime_api.consume_variant(uuid,uuid,uuid,uuid,integer)') id",
      )
    ).rows[0].id,
    null,
  );
});

test("PWA checkout preserves the selected variant and requotes changed delivery terms", async () => {
  const checkout = require("../lib/pwaCheckout.server.cjs");
  const { Readable } = require("node:stream");
  const [business, app, productId, variantId, id] = Array.from(
    { length: 5 },
    randomUUID,
  );
  const origin = "https://checkout.example.test";
  const records = new Map();
  let pickup = { id: randomUUID(), address: "Первая точка" };
  let pointReads = 0;
  let yandexOnly = false;
  let separateRates = false;
  let pending,
    writes = 0;
  const scopedCart = {
    items: [
      {
        id: variantId,
        productId,
        variantId,
        quantity: 1,
        name: "Худи · Чёрный",
        price: 13900,
        stock: 1,
        values: ["Чёрный"],
      },
    ],
    total: 13900,
    count: 1,
  };
  const pool = {
    async connect() {
      return {
        release() {},
        async query(sql, args) {
          let rows = [];
          if (sql === "begin") {
            pending = null;
          } else if (sql === "commit") {
            if (pending) records.set(pending.id, pending);
          } else if (sql === "rollback") {
            pending = null;
          } else if (sql.includes("runtime_api.shop"))
            rows = [{ owner_id: "owner" }];
          else if (sql.includes("runtime_api.delivery_checkout_config")) {
            assert.deepEqual(args, [business, app]);
            pointReads++;
            rows = [{ cfg: { pointId: pickup.id, customerPickup: pickup.address,
              conditions: { mode: "fixed", price: 999, minimum: 2000, free: 20000 } } }];
          } else if (sql.includes("runtime_api.management"))
            rows = [
              {
                m: {
                  payments: { cash: true },
                  delivery: separateRates ? { courier: true, yandex: true, price: 900, courierPrice: 0 } :
                    yandexOnly ? { yandex: true } : { pickup: true },
                  bonuses: {},
                  caps: { pickup: "ready", cash: "ready", courier: "ready", yandex: "ready" },
                  defaults: { price: 800 },
                  revision: 1,
                },
              },
            ];
          else if (sql.includes("runtime_api.channels")) rows = [{ cfg: {} }];
          else if (sql.includes("runtime_api.receipt")) {
            const read =
              pending?.id === args[2] ? pending : records.get(args[2]);
            rows = [{ item: read ? { ...read } : null }];
          } else if (sql.includes("runtime_api.place_order")) {
            pending = {
              id: args[2],
              fingerprint: args[3],
              items: args[4].items,
              total_price: args[4].total_price,
            };
            writes++;
            rows = [{ id: "order", created: true }];
          }
          assert(
            !sql.includes("consume_variant") &&
              !sql.includes("update public.products"),
          );
          return { rows };
        },
      };
    },
  };
  const lines = [{ id: variantId, quantity: 1 }];
  async function call(body, deliveryPoints = false) {
    const req = Object.assign(Readable.from([JSON.stringify(body)]), {
      method: "POST",
      headers: {
        origin,
        "x-tiyin-csrf": "1",
        "content-type": "application/json",
        cookie: "__Host-basket-" + app + "=" + "a".repeat(64),
      },
    });
    return checkout({
      pool,
      live: true,
      deliveryPoints,
      recipients: () => [],
      origin,
      req,
      res: {},
      binding: { business, app, enabled: true },
      load: () => null,
      checkCart: async (_, given) => {
        assert.deepEqual(given, lines);
        return scopedCart;
      },
      delivery: (cfg) => ({ fee: cfg.delivery_fixed_price || 0 }),
      normalize: (s) => s,
    });
  }
  const quote = await call({ id, action: "quote", lines });
  assert.equal(quote.total, 13900);
  const body = {
    id,
    action: "confirm",
    lines,
    stamp: quote.stamp,
    name: "Покупатель",
    phone: "+77001234567",
    comment: "",
    pay: "cash",
    receive: "pickup",
    use: false,
  };
  const { receipt } = await call(body);
  assert.equal(receipt.items[0].id, productId);
  assert.equal(receipt.items[0].variantId, variantId);
  assert.equal(receipt.items[0].price, 13900);
  assert.deepEqual(receipt.items[0].values, ["Чёрный"]);
  const retry = await call(body);
  assert.equal(retry.receipt.total_price, 13900);
  assert.equal(writes, 1);

  const nextId = randomUUID();
  const pickupQuote = await call({ id: nextId, action: "quote", lines }, true);
  assert.equal(pickupQuote.pickup, "Первая точка");
  assert.equal(pickupQuote.fee, 800);
  pickup = { id: pickup.id, address: "Новый адрес той же точки" };
  const refreshed = await call({ ...body, id: nextId, stamp: pickupQuote.stamp }, true);
  assert.equal(refreshed.pickup, pickup.address);
  assert.equal(refreshed.changed, true);
  assert.equal(writes, 1);
  const final = await call({ ...body, id: nextId, stamp: refreshed.stamp }, true);
  assert.equal(final.receipt.total_price, 13900);
  assert.equal(writes, 2);

  const savedFlag = process.env.TIYIN_APPS_YANDEX;
  try {
    process.env.TIYIN_APPS_YANDEX = "1";
    yandexOnly = true;
    const beforeReads = pointReads;
    const yandexQuote = { id: randomUUID(), action: "quote", lines };
    const before = await call(yandexQuote);
    const withPoints = await call(yandexQuote, true);
    assert.deepEqual(withPoints, before);
    assert.deepEqual(withPoints.methods, ["yandex"]);
    assert.equal(pointReads, beforeReads);
    separateRates = true;
    const ownId = randomUUID();
    const mixed = await call({ id: ownId, action: "quote", lines }, true);
    assert.deepEqual(mixed.methods, ["courier", "yandex"]);
    assert.equal(mixed.fee, 900);
    assert.equal(mixed.courier.fee, 0);
    const ownOrder = await call({ ...body, id: ownId, receive: "courier", address: "Абая, 1", stamp: mixed.stamp }, true);
    assert.equal(ownOrder.receipt.total_price, 13900);
    const yandexId = randomUUID();
    const otherQuote = await call({ id: yandexId, action: "quote", lines }, true);
    const yandexOrder = await call({ ...body, id: yandexId, receive: "yandex", address: "Абая, 1", stamp: otherQuote.stamp }, true);
    assert.equal(yandexOrder.receipt.total_price, 14800);

  } finally {
    if (savedFlag === undefined) delete process.env.TIYIN_APPS_YANDEX;
    else process.env.TIYIN_APPS_YANDEX = savedFlag;
  }
});
