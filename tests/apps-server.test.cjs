const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID: uuid } = require("node:crypto");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const { PGlite } = require("@electric-sql/pglite");
const read = (f) => readFileSync("supabase/" + f + ".sql", "utf8");

// Optional second run on a fresh private cluster created by apps-postgres.sh.
test("Workspace API: owner boundary, migration, drafts, conflicts, publication and disable", async (t) => {
  const socket = process.env.APPS_TEST_SOCKET;
  const united=process.env.PWA10==='1' && socket && socket===process.env.A42_SOCKET;
  let db;
  if (socket) {
    assert.match(socket, united ? /^\/tmp\/a42-\w+$/ : /^\/tmp\/apps-[a-zA-Z0-9]+$/);
    const { Client } = require("pg");
    db = new Client({
      host: socket,
      port: 5432,
      user: "postgres",
      database: "postgres",
      ssl: false,
    });
    await db.connect();
    t.after(() => db.end());
  } else {
    db = new PGlite();
    t.after(() => db.close());
  }
  const exec = (q) => (socket ? db.query(q) : db.exec(q));
  const query = async (q, params) => (await db.query(q, params)).rows;
  const [a, b, u, v] = Array.from({ length: 4 }, () => uuid());
  const base = read("schema");
  await exec(`${united?"":`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth;create table auth.users(id uuid primary key);`}
 ${base.slice(0, base.indexOf("alter table public.profiles"))}
 ${require("./apps-orders-fixture.cjs").schema}
 ${require("./apps-management-fixture.cjs").schema}
 alter table public.orders add constraint orders_business_order_key unique(business_id,id);
 alter table public.products add column image_url text,add column item_type text default 'product',add column gallery_urls jsonb,add column badges text[],add column duration_label text,add column old_price integer,add column cashback_percent integer;
 grant select on public.businesses,public.products to service_role;
 insert into auth.users(id) values ('${u}'),('${v}');
 insert into public.businesses(id,owner_id,name,slug) values ('${a}','${u}','Atelier','atelier'),('${b}','${v}','Other','other');
 ${require("./apps-management-fixture.cjs").seed(a)}
 insert into public.products(business_id,name,price,category,item_type) values
 ('${a}','Чашка «Лён»',7400,'Керамика','product'),('${a}','Ваза «Берег»',12800,'Керамика','product'),
 ('${a}','Мастер-класс',16000,'Студия','service'),('${b}','Other product',50,'Private','product');
 insert into public.clients(business_id,name,phone) values ('${a}','Example','0');
 insert into public.orders(business_id,client_name,client_phone,order_code) values ('${a}','Example','0','old');
 `);
  const snapshot = async () => {
    const all = [];
    for (const n of ["businesses", "clients", "orders", "products"])
      all.push(await query("select * from public." + n + " order by id"));
    return all;
  };
  const before = await snapshot();
  for (const file of [
    "00_preflight",
    "01_foundation",
    "02_editor",
    "02_seed",
    "02_seed",
    "02_workspace",
    "02_catalog",
    "02_history",
    "02_orders",
    "02_management",
    "catalog_sections",
  ])
    await exec(read("apps/" + file));
  const migration = read("apps/app_identity");
  const getManagement = async () => (await query(
    "select pg_get_functiondef('public.tiyin_apps_management(uuid,text,uuid,jsonb)'::regprocedure) as source",
  ))[0].source;
  const management = await getManagement();
  await exec(migration);
  assert.match(await getManagement(), /when v \? 'brandColor'/);

  // Installed Supabase routines may split the original profile SQL across lines.
  const multiline = management
    .replace("v-array['name','shop','description','phone','address','hours','telegram','instagram','whatsapp','logo']",
      "v - array[\n  'name', 'shop', 'description', 'phone',\n  'address', 'hours', 'telegram', 'instagram',\n  'whatsapp','logo'\n ]")
    .replace("f.key in ('description','address','phone','hours','telegram','instagram','whatsapp','logo')",
      "f.key in (\n  'description','address','phone','hours',\n  'telegram','instagram','whatsapp','logo'\n )")
    .replace("app.settings:=app.settings||jsonb_build_object('shop',v->'shop','profile',v-'name'-'shop');",
      "app.settings:=app.settings || jsonb_build_object(\n  'shop',v->'shop',\n  'profile',v-'name'-'shop'\n );")
    .replace("or jsonb_typeof(v->'shop') is distinct from 'boolean'",
      "or\n jsonb_typeof(v -> 'shop') is distinct from 'boolean'");
  assert.notEqual(multiline, management);
  await exec(multiline);
  await exec(migration);
  const installed = await getManagement();
  await exec(migration);
  assert.equal(await getManagement(), installed);

  assert.deepEqual(await query(read("apps/queries/check")), [
    { missing_apps: 0, placement_diffs: 0 },
  ]);
  for (const role of ["anon", "authenticated"]) {
    await exec("set role " + role);
    await assert.rejects(
      query("select public.tiyin_apps_management($1,'management',null,'{}')", [
        u,
      ]),
      { code: "42501" },
    );
    await assert.rejects(
      query("select public.tiyin_apps_orders($1,'orders',null,'{}')", [u]),
      { code: "42501" },
    );
    await assert.rejects(
      query("select public.tiyin_apps_workspace($1,'list',null,'{}')", [u]),
      { code: "42501" },
    );
    await assert.rejects(
      query("select public.tiyin_apps_catalog($1,'catalog',null,'{}')", [u]),
      { code: "42501" },
    );
    await exec("reset role");
  }
  await exec("set role service_role");
  const photo = uuid(),
    otherPhoto = uuid();
  let inTransaction = false;
  const admin = {
    storage: {
      from: () => ({
        list: async (path) => ({
          data: path.endsWith("/products")
            ? [
                {
                  name:
                    (path.startsWith(a + "/") ? photo : otherPhoto) + ".webp",
                },
                { name: "../bad.svg" },
              ]
            : [],
        }),
        getPublicUrl: (path) => ({
          data: { publicUrl: "https://fixture.invalid/" + path },
        }),
      }),
    },
    auth: {
      getUser: async (token) => ({
        data: {
          user:
            token === "one" ? { id: u } : token === "two" ? { id: v } : null,
        },
      }),
    },
    rpc: async (fn, args) => {
      assert.ok(
        [
          "tiyin_catalog_sections",
          "tiyin_parameter_templates",
          "tiyin_catalog_product",
          "tiyin_apps_workspace",
          "tiyin_apps_catalog",
          "tiyin_apps_history",
          "tiyin_apps_library",
          "tiyin_apps_orders",
          "tiyin_apps_management",
        ].includes(fn),
      );
      if (inTransaction) await exec("savepoint request");
      try {
        const [{ data }] = await query(
          "select public." + fn + "($1,$2,$3,$4) as data",
          fn==="tiyin_catalog_product"?[args.p_actor,args.p_business,args.p_product,args.p_card]:fn==="tiyin_parameter_templates"?[args.p_actor,args.p_business,args.p_expected,args.p_parameters?JSON.stringify(args.p_parameters):null]:fn==="tiyin_catalog_sections"?[args.p_actor,args.p_business,args.p_expected,args.p_sections?JSON.stringify(args.p_sections):null]:[args.p_actor, args.p_action, args.p_id, args.p_args],
        );
        if (inTransaction) await exec("release savepoint request");
        return { data };
      } catch (error) {
        if (inTransaction)
          await exec("rollback to savepoint request;release savepoint request");
        if (!["42501", "P4090", "P0002", "P4220"].includes(error.code))
          console.error(error.message);
        return { error };
      }
    },
  };
  const code = ts.transpileModule(
    readFileSync("app/api/dashboard/apps/route.ts", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const api = {};
  new Function("exports", "require", code)(api, (n) =>
    n === "@/lib/blocksStudioStage" ? { blocksFinalReleaseEnabled: () => false, blocksReleaseEnabled: () => false, blocksStudioStage: () => false, usesBlocksWorkspace: () => false } :
    n === "@/app/design-system/blocks-studio/model" ? require("../app/design-system/blocks-studio/model.ts") :
    n==="@/lib/catalogSections"?require("../lib/catalogSections.ts"):n === "@/lib/appMedia.server" ? require("../lib/appMedia.server.ts") : n === "@/lib/supabaseAdmin"
      ? { getSupabaseAdmin: () => admin }
      : require("../lib/appDesign.server.ts"),
  );
  if (process.env.TIYIN_CATALOG_PREVIEW === "1") {
    await exec("reset role; create role tiyin_runtime; create schema tiyin_runtime_api; grant usage on schema tiyin_runtime_api to tiyin_runtime");
    await exec(read("apps/catalog_v2"));
    await exec("create table public.catalog_v2_test_orders (business uuid, app uuid, session text, request uuid, fingerprint text, receipt jsonb,primary key(business,app,session,request));grant select,insert on public.catalog_v2_test_orders to service_role");
    await exec("grant insert,update,delete on public.products to service_role;grant usage on schema tiyin_runtime_api to service_role;grant execute on function tiyin_runtime_api.snapshot(uuid,uuid) to service_role; set role service_role");
    const access=async header=>header==="Bearer one" ? {
      ok:true,user:{id:u},business:{id:a,is_active:true},admin,
    }:{ok:false,error:"Недействительная сессия"};
    const catalogApi={};
    new Function("exports","require",ts.transpileModule(readFileSync("app/api/dashboard/catalog/route.ts","utf8"),{
      compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
    }).outputText)(catalogApi,n=>n==="@/lib/supabaseAdmin"?{verifyBusinessOwnerRequest:access}:n==="@/lib/appMedia.server"?require("../lib/appMedia.server.ts"):require("../lib/catalogVariants.ts"));
    return require("./catalog-v2-preview.cjs")({api,catalogApi,admin,a,u,query,t});
  }
  async function call(
    action,
    options = {},
    token = "one",
    business = token === "two" ? b : a,
  ) {
    const read = (action==="sections"&&!options.sections)||[
      "management",
      "orders",
      "history",
      "media",
      "catalog",
      "list",
      "get",
      "draft",
      "published",
    ].includes(action);
    const input = { action, ...options },
      method = read ? "GET" : "POST";
    const req = new Request(
      "http://localhost/api/dashboard/apps" +
        (read ? "?" + new URLSearchParams(input) : ""),
      {
        method,
        headers: {
          authorization: "Bearer " + token,
          "x-tiyin-business": business,
          "content-type": "application/json",
        },
        body: read ? undefined : JSON.stringify(input),
      },
    );
    const res = await api[method](req);
    return { status: res.status, data: await res.json() };
  }
  if (socket && process.env.PWA51 === "1") {
    // Disposable owner adapter for the existing product edit form only.
    await exec("reset role; grant update(name,price,category,description,item_type,is_available,duration_label,old_price,badges,gallery_urls,image_url) on public.products to service_role; set role service_role");
    if(united)await exec("reset role; grant insert on products to service_role;set role service_role");
    return require("./pwa/server.cjs")({a,b,query,admin,api,call,insert:query});
  }
  assert.equal((await call("list", {}, "bad")).status, 401);
  assert.equal((await call("list", {}, "two", a)).status, 403);
  const sheet={name:"Автозапчасти",categories:["Фильтры"],products:[],slides:[]}
  const write={expected:0,sections:[sheet]}
  assert.equal((await call("sections",write,"two",a)).status,403)
  assert.equal((await call("sections",write)).status,200)
  assert.equal((await call("sections",write)).status,409)
  assert.deepEqual((await call("sections")).data.sections,[sheet])
  assert.deepEqual((await call("sections",{},"two")).data.sections,[])
  assert.equal((await call("sections",{expected:1,sections:[{...sheet,products:[uuid()]}]})).status,403)
  assert.equal((await call("sections",{expected:1,sections:[{...sheet,slides:[{id:"foreign",title:"",price:"",ratio:1}]}]})).status,400)
  const list = await call("list");
  assert.equal(list.status, 200);
  assert.equal(list.data.length, 1);
  assert.equal(list.data[0].legacy, true);
  assert.equal(
    (await call("create", { name: "X", shop: true, business_id: b })).status,
    400,
  );
  const made = await call("create", { name: "Nord", shop: true });
  assert.equal(made.status, 201);
  const { id, draft } = made.data;
  assert.equal(made.data.revision, 1);
  assert.equal((await call("list")).data.length, 2);
  assert.equal((await call("list", {}, "two")).data.length, 1);
  for (const op of [
    "get",
    "draft",
    "published",
    "settings",
    "save",
    "publish",
  ]) {
    const args =
      op === "settings"
        ? { name: "Other", shop: false, expected: 0 }
        : op === "save"
          ? { expected: 1, document: draft }
          : op === "publish"
            ? { expected: 1 }
            : {};
    assert.equal((await call(op, { id, ...args }, "two")).status, 404, op);
  }
  assert.equal(
    (
      await call("settings", {
        id,
        name: "New",
        shop: false,
        expected: 0,
        legacy: true,
      })
    ).status,
    400,
  );
  assert.equal(
    (await call("settings", { id, name: "New", shop: false, expected: 0 })).data
      .shop,
    false,
  );
  assert.equal((await call("get", { id })).data.name, "New");
  const save = (document, expected = 1) =>
    call("save", { id, expected, document });
  for (const block of [
    { kind: "text", text: "<script>" },
    { kind: "cover", text: "t", media: "https://bad" },
    { kind: "product", text: "t", media: "sky" },
  ])
    assert.equal(
      (await save({ ...draft, pages: [{ title: "t", blocks: [block] }] }))
        .status,
      422,
    );
  const document = { ...draft, theme: "forest" };
  assert.equal((await save(document)).data.revision, 2);
  assert.equal((await save(draft)).status, 409);
  assert.equal((await call("publish", { id, expected: 1 })).status, 409);
  assert.equal((await call("publish", { id, expected: 2 })).data.revision, 3);
  assert.equal((await save(draft, 3)).data.revision, 4);
  assert.deepEqual((await call("draft", { id })).data.draft, draft);
  assert.deepEqual((await call("published", { id })).data.live, document);
  const original = list.data[0].id;
  const catalog = async (app) => (await call("catalog", { id: app })).data;
  const arrange = (expected, selected) =>
    call("arrange", { id, expected, selected });
  const shared = await catalog(original);
  assert.equal(shared.products.length, 3);
  const [first, second] = shared.selected;
  const foreign = (
    await call(
      "catalog",
      { id: (await call("list", {}, "two")).data[0].id },
      "two",
    )
  ).data.products[0].id;
  assert.equal((await call("catalog", { id }, "two")).status, 404);
  assert.equal(
    (await call("arrange", { id, expected: [], selected: [foreign] }, "two"))
      .status,
    404,
  );
  assert.equal((await arrange([], [foreign])).status, 404);
  assert.equal((await arrange([], [first, first])).status, 400);
  assert.deepEqual((await catalog(id)).selected, []);
  assert.deepEqual((await arrange([], [first, second])).data.selected, [
    first,
    second,
  ]);
  assert.equal((await arrange([], [second])).status, 409);
  assert.deepEqual(
    (await arrange([first, second], [second, first])).data.selected,
    [second, first],
  );
  assert.deepEqual((await arrange([second, first], [first])).data.selected, [
    first,
  ]);
  assert.deepEqual((await catalog(original)).selected, shared.selected);
  await exec("reset role");
  assert.deepEqual(await snapshot(), before);
  await exec(`update public.products set name='Кружка' where id='${first}';
  insert into public.products(business_id,name) values ('${a}','Новинка');
  set role service_role`);
  for (const app of [id, original]) {
    const after = await catalog(app);
    assert.equal(after.products.find((p) => p.id === first).name, "Кружка");
    assert(
      !after.selected.includes(
        after.products.find((p) => p.name === "Новинка").id,
      ),
    );
  }
  const assets = await call("media", { id });
  assert.deepEqual(
    assets.data.assets.map((x) => x.id),
    ["p_" + photo + "_webp"],
  );
  assert.equal((await call("media", { id }, "two")).status, 403);
  const archive = (asset, archived) => call("archive", { id, asset, archived });
  assert.equal((await archive("p_" + otherPhoto + "_webp", true)).status, 404);
  const key = assets.data.assets[0].id;
  assert.equal((await archive(key, true)).data.assets[0].archived, true);
  assert.equal(
    (await call("media", { id: original })).data.assets[0].archived,
    true,
  );
  assert.equal((await archive(key, false)).data.assets[0].archived, false);
  const revision = (n, token) => call("history", { id, revision: n }, token);
  assert.equal((await revision(3, "two")).status, 404);
  assert.equal((await revision(0)).status, 400);
  const layout = {
    ...draft,
    accent: "#214622",
    catalog: false,
    pages: [
      {
        title: "Меню",
        label: "Домой",
        blocks: [
          { kind: "image", text: "Фото", media: "p_" + photo + "_webp" },
          { kind: "section", text: "Подборка" },
          { kind: "slide", text: "Весна", media: "p_" + photo + "_webp" },
          { kind: "product", text: "Выбор", product: first },
        ],
      },
    ],
  };
  for (const block of [
    {kind:"section",text:"Товары",group:{type:"products",layout:"rail",size:0,hideTitle:true,items:[{id:foreign}]}},
    {kind:"section",text:"Фото",group:{type:"gallery",layout:"grid",size:1,hideTitle:false,items:[{id:"p_"+otherPhoto+"_webp"}]}},
    { kind: "product", text: "x", product: foreign },
    { kind: "cover", text: "x", media: "p_" + otherPhoto + "_webp" },
  ]) {
    assert.equal(
      (await save({ ...layout, pages: [{ title: "x", blocks: [block] }] }, 4))
        .status,
      422,
    );
  }
  assert.equal((await save(layout, 4)).data.revision, 5);
  assert.deepEqual((await call("published", { id })).data.live, document);
  assert.equal((await call("publish", { id, expected: 5 })).data.revision, 6);
  const old = (await revision(3)).data;
  assert.deepEqual(old.document, document);
  assert.equal((await save(old.document, 6)).data.revision, 7);
  assert.deepEqual((await call("published", { id })).data.live, layout);
  assert.equal((await save(old.document, 6)).status, 409);
  const orders = (app, token, tenant) =>
    call("orders", { id: app }, token, tenant);
  const other = (await call("list", {}, "two")).data[0].id;
  assert.deepEqual((await orders(id)).data.orders, []);
  await exec("reset role");
  const allOrders = await require("./apps-orders-fixture.cjs").seed(
    query,
    a,
    original,
    id,
    b,
    other,
  );
  await exec("set role service_role");
  assert.equal((await orders(other)).status, 404);
  assert.equal((await orders(original, "one", b)).status, 404);
  await exec("reset role");
  const duplicate = allOrders.find((o) => o.order_code === "A-1047");
  const legacy = allOrders.find((o) => o.order_code === "LEGACY-1");
  const link = (orderId, app) =>
    query(
      "insert into tiyin_apps.order_origins(order_id,business_id,app_id,channel) values($1,$2,$3,'web')",
      [orderId, a, app],
    );
  await assert.rejects(link(duplicate.id, id), { code: "23505" });
  await assert.rejects(link(legacy.id, other), { code: "23503" });
  await exec(
    `update public.businesses set is_active=false where id='${a}'; set role service_role`,
  );
  assert.equal((await orders(original)).status, 404);
  await exec(
    `reset role; update public.businesses set is_active=true where id='${a}'; set role service_role`,
  );
  const beforeRead = await query(
    "select * from public.orders where business_id=$1 order by id",
    [a],
  );

  assert.equal((await orders(original, "two")).status, 404);
  assert.equal((await orders(original, "two", a)).status, 404);
  assert.equal((await orders(original, "bad")).status, 401);
  assert.equal(
    (await call("orders", { id: original, business_id: b })).status,
    400,
  );
  assert.equal((await orders("bad")).status, 400);
  const home = (await orders(original)).data.orders,
    secondApp = (await orders(id)).data.orders;
  assert.deepEqual(
    home.map((o) => o.order_code),
    Array.from({ length: 8 }, (_, i) => "A-" + (1048 - i)),
  );
  assert.deepEqual(
    secondApp.map((o) => o.order_code),
    ["S-2030", "S-2029"],
  );
  assert.deepEqual(
    (await orders(other, "two")).data.orders.map((o) => o.order_code),
    ["B-9000"],
  );
  assert.equal(home[0].payment_external_id, undefined);
  assert.equal(new Set([...home, ...secondApp].map((o) => o.id)).size, 10);
  const { confirmed, summarize } = require("../app/dashboard/finance.ts");
  const total = (rows) => summarize(confirmed(rows, a), 7, Date.now());
  const report = total(home);
  assert.equal(report.total, 77000);
  assert.equal(report.total / report.rows.length, 15400);
  assert.equal(report.previous, 40000);
  assert.equal(
    report.bins.reduce((n, x) => n + x.amount, 0),
    77000,
  );
  assert.equal(total(secondApp).total, 85000);
  assert.equal(total(allOrders).total, 191000);
  assert.equal(total([...allOrders, ...home, ...secondApp]).total, 191000);
  assert.deepEqual((await orders(original)).data.orders, home);
  assert.deepEqual(
    await query(
      "select * from public.orders where business_id=$1 order by id",
      [a],
    ),
    beforeRead,
  );
  await exec("reset role");
  const baseline = await snapshot();
  await exec("set role service_role");
  inTransaction = true;
  await require("./apps-management-api.cjs")({
    call,
    query,
    exec,
    a,
    b,
    original,
    id,
    other,
    photo,
    otherPhoto,
  });
  inTransaction = false;
  await exec("reset role");
  assert.deepEqual(await snapshot(), baseline);
  await exec("set role service_role");
  if (process.env.APPS_UI) {
    await exec("reset role; create role tiyin_runtime; create schema tiyin_runtime_api; grant usage on schema tiyin_runtime_api to tiyin_runtime");
    await exec(read("apps/catalog_v2"));
    await exec(
      "reset role; grant insert,update,delete on public.products to service_role;set role service_role",
    );
    await require("./apps-server-browser.cjs")(
      api,
      a,
      (body) => require("./apps-product-fixture.cjs").write(query, a, body),
      allOrders,
    );
  }
  await exec("reset role");
  await exec(read("apps/03_disable"));
  await exec("set role service_role");
  assert.equal((await call("list")).status, 403);
  assert.equal((await orders(original)).status, 403);
  assert.equal((await call("management", { id: original })).status, 403);
});
