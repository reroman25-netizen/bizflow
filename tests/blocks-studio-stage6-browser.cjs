const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { chromium } = require("playwright-core");
const { Client } = require("pg");
const { ownerLogin } = require("./blocks-studio-stage5-browser.cjs");

const origin = "https://localhost:3445";
const cabinet = "http://127.0.0.1:3008";
const supabase = "http://127.0.0.1:3233";
const { businesses } = JSON.parse(readFileSync(process.env.BLOCKS_STAGE3_FIXTURE, "utf8"));
const [cafe, fashion, beauty] = ["cafe", "fashion", "beauty"].map((key) => businesses.find((item) => item.key === key));
const evidence = process.env.BLOCKS_STAGE6_EVIDENCE;
const db = new Client({ connectionString: "postgresql://postgres@127.0.0.1:55463/blocks_stage3" });
const appPath = (app) => "/apps/" + app;
const app = appPath(cafe.app);
const studio = (id) => "/design-system/blocks-studio/catalog-live/data?surface=workspace&app=" + id;
const named = (page, role, name) => page.getByRole(role, { name, exact: typeof name === "string" });
const button = (page, name) => named(page, "button", name);
const heading = (page, name) => named(page, "heading", name);
const q = async (sql, params) => (await db.query(sql, params)).rows;
const preflight = async (id) => (await q("select compatibility from public.tiyin_blocks_preflight($1)", [id]))[0].compatibility;
const switchRenderer = async (id, revision, enable) => (await q(
  "select public.tiyin_blocks_switch($1,$2,$3) as result", [id, revision, enable],
))[0].result;
async function json(response, code = 200) {
  assert.equal(response.status(), code, await response.text());
  return response.json();
}

async function run() {
  await db.connect();
  assert((await q("select to_regprocedure('public.blocks_test_uid()') as fixture"))[0].fixture);
  assert((await q("select to_regclass('storage.objects') as storage"))[0].storage);
  const catalogKey = cafe.products[0];
  const value = randomUUID();
  const variant = randomUUID();
  await q(`insert into tiyin_apps.catalog_product_options(business_id,product_id,available,variants)
    values($1,$2,true,$3) on conflict(business_id,product_id) do update set variants=excluded.variants`, [
    cafe.id, catalogKey, { parameters: [{ id: randomUUID(), name: "Размер", values: [{ id: value, label: "Большой" }] }],
      variants: [{ id: variant, values: [value], price: 3400, available: true }] },
  ]);
  const selectImmutable = () => q(`select a.id,a.business_id,a.settings-'blocksRenderer'-'blocksStudio'-'blocksOriginRevision' as settings,
    (select jsonb_agg(d order by d.revision) from tiyin_apps.designs d where d.app_id=a.id) as designs,
    (select jsonb_agg(s order by s.service) from tiyin_apps.services s where s.app_id=a.id) as services,
    (select jsonb_agg(p order by p.position) from tiyin_apps.placements p where p.app_id=a.id) as placements,
    (select jsonb_agg(o order by o.product_id) from tiyin_apps.catalog_product_options o where o.business_id=a.business_id) as variants
    from tiyin_apps.apps a where a.id=$1`, [cafe.app]);
  const immutable = await selectImmutable();
  const previous = await preflight(cafe.app);
  if (previous.state === "active") await switchRenderer(cafe.app, previous.revision, false);
  const before = await preflight(cafe.app);
  const blocked = await preflight(fashion.second);
  assert.equal(before.state, "ready", JSON.stringify(before));
  assert.equal(blocked.state, "blocked");
  assert(blocked.issues.some((issue) => issue.reason === "unsupported_block"));
  assert.equal((await switchRenderer(fashion.second, blocked.revision, true)).state, "blocked");
  assert.equal((await switchRenderer(cafe.app, before.revision + 1, true)).state, "stale");
  const joins = await q(`select
    not has_function_privilege('authenticated','public.tiyin_blocks_switch(uuid,integer,boolean)','execute') as protected,
    not has_function_privilege('anon','public.tiyin_blocks_snapshot(uuid,uuid)','execute') as snapshot_private
  `);
  assert.deepEqual(joins, [{ protected: true, snapshot_private: true }]);
  if (evidence) writeFileSync(evidence + "/compatibility.json", JSON.stringify({ compatible: before, incompatible: blocked }, null, 2));

  const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] });
  const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true };
  const owner = await browser.newContext(mobile);
  const buyer = await browser.newContext(mobile);
  const allowed = [origin, cabinet, supabase];
  const shot = (page, name) => evidence && page.screenshot({ path: evidence + "/" + name + ".jpg", type: "jpeg", quality: 82 });
  try {
    for (const ctx of [owner, buyer]) await ctx.route("**/*", (route) =>
      allowed.includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    const p = await buyer.newPage();
    const m = await owner.newPage();
    for (const page of [p, m]) page.setDefaultTimeout(15000);
    const get = (suffix) => buyer.request.get(origin + suffix);
    const beforeView = await json(await get(app + "/view"));
    assert.equal(beforeView.blocksStudio, undefined);
    const manifest = await json(await get(app + "/manifest.webmanifest"));
    const legacyManifest = await json(await get("/api/pwa/manifest/cafe"));
    const worker = await (await get(app + "/sw.js")).text();
    assert.equal((await get("/cafe/pwa")).status(), 200);
    assert.equal((await switchRenderer(cafe.app, before.revision, true)).state, "active");
    assert.equal((await switchRenderer(cafe.app, before.revision, true)).state, "active");
    assert.deepEqual(await selectImmutable(), immutable);

    const view = await json(await get(app + "/view"));
    const identities = (v) => v.products.map(({ id, price, catalog_variants, category, item_type }) =>
      ({ id, price, catalog_variants, category, item_type }));
    assert.deepEqual(identities(view), identities(beforeView));
    assert(view.products.every((product) => product.image_url));
    assert(view.blocksStudio.plan.blocks.some((block) => block.kind === "category"));
    assert.equal(view.blocksStudio.storefront.media.length, 2);
    for (const media of view.blocksStudio.storefront.media) {
      const url = media.video || media.image;
      const response = await buyer.request.get(url, media.video ? { headers: { Range: "bytes=0-1023" } } : {});
      assert.equal(response.status(), media.video ? 206 : 200, url + " " + response.status());
      assert.match(response.headers()["content-type"], media.video ? /^video\/mp4/ : /^image\/webp/);
      assert((await response.body()).length > 0);
    }
    assert.deepEqual(await json(await get(app + "/manifest.webmanifest")), manifest);
    assert.deepEqual(await json(await get("/api/pwa/manifest/cafe")), legacyManifest);
    assert.equal(await (await get(app + "/sw.js")).text(), worker);
    assert.equal((await get(app + "/192.png")).status(), 200);
    assert.equal((await get(app + "/512.png")).status(), 200);
    await p.goto(origin + "/company/cafe?product=" + catalogKey);
    await heading(p, "Выберите вариант").waitFor();
    assert.equal(new URL(p.url()).pathname, "/company/cafe");
    await p.goto(origin + app + "?product=" + catalogKey);
    await heading(p, "Выберите вариант").waitFor();
    await p.goto(origin + manifest.start_url);
    await heading(p, view.blocksStudio.plan.blocks[0].title).waitFor();
    await shot(p, "01-migrated");
    console.log("PASS preflight, blocked publication retained, repeat, catalog, real Storage photo/video, company route and PWA identity");

    const token = await ownerLogin(m, cafe);
    const headers = { Authorization: "Bearer " + token, "X-Tiyin-Business": cafe.id };
    for (const [kind, file] of [["image", "doner.webp"], ["video", "doner.mp4"]]) {
      const upload = (business) => owner.request.post(cabinet + "/api/dashboard/slide-media", {
        headers: { Authorization: headers.Authorization, "X-Business-Id": business, "Content-Type": "application/octet-stream" },
        data: readFileSync("public/blocks-studio/" + file),
      });
      assert.equal((await upload(beauty.id)).status(), 403);
      const uploaded = await json(await upload(cafe.id));
      assert.equal(uploaded.mediaType, kind);
      assert(uploaded.url.includes(cafe.id + "/slides/"));
      const object = await buyer.request.get(uploaded.url);
      assert.equal(object.status(), 200);
      assert(object.headers()["content-type"].startsWith(kind + "/"));
    }
    console.log("PASS owner uploads image/video through the existing endpoint; another business is denied");
    const rpc = async (data, status = 200) => json(await owner.request.post(cabinet + "/api/dashboard/apps", { headers, data }), status);
    const readStudio = (id) => owner.request.get(cabinet + studio(id), { headers }).then((r) => json(r));
    const first = await readStudio(cafe.app);
    assert.equal((await owner.request.get(cabinet + studio(beauty.app), { headers })).status(), 404);
    await rpc({ action: "publish", id: cafe.app, expected: before.revision }, 409);
    await rpc({ action: "save", id: cafe.app, expected: before.revision, document: immutable[0].designs.at(-1).document }, 409);
    await m.goto(cabinet + "/business");
    await button(m, "Сервисы").last().click();
    await button(m, /Мои приложения/).click();
    await heading(m, "Мои приложения").waitFor();
    await button(m, "Открыть " + cafe.name).click();
    await m.getByRole("navigation", { name: "Кабинет приложения" }).getByRole("button", { name: "Витрина", exact: true }).click();
    await button(m, "Редактировать").click();
    assert.equal(await button(m, "Опубликовать").count(), 0);
    const banner = m.locator("[data-block-id]").filter({ has: heading(m, first.plan.blocks[0].title) }).first();
    await button(banner, "Редактировать блок").click();
    const title = "Кафе после переноса " + Date.now().toString().slice(-5);
    await m.getByRole("dialog").getByPlaceholder("Без заголовка").fill(title);
    await button(m, "Сохранить изменения").click();
    await heading(p, title).waitFor({ timeout: 20000 });
    await shot(m, "02-editor");

    const newStore = await rpc({ action: "create", name: "Тестовый магазин " + title.slice(-5), shop: true, starter: "store" }, 201);
    assert(newStore.blocksWorkspace);
    const newView = await json(await get(appPath(newStore.id) + "/view"));
    assert.deepEqual(newView.blocksStudio.plan.blocks.map((block) => block.kind), ["banner", "category", "product"]);
    assert.equal((await readStudio(newStore.id)).revision, 1);
    console.log("PASS normal cabinet editor saves live; new application has Blocks Studio from creation");

    await button(p, "В корзину: Донер").first().click();
    await button(p, "Большой").click();
    await button(p, /В корзину$/).click();
    await p.locator(".cart-bar").click();
    await button(p, "Оформить заказ").click();
    await p.locator('[name="name"]').fill("Тест переноса");
    await p.locator('[name="phone"]').fill("+77005551060");
    await p.getByLabel("Получение").selectOption("pickup");
    await button(p, "Подтвердить заказ").click();
    await heading(p, "Заказ принят").waitFor();
    const orderCode = await p.locator(".pc-check strong").first().innerText();
    const order = async () => (await q(`select o.*,r.app_id from public.orders o join tiyin_apps.order_origins r
      on r.order_id=o.id and r.business_id=o.business_id where o.business_id=$1 and o.order_code=$2`,
    [cafe.id, orderCode]))[0];
    const placed = await order();
    assert.equal(placed.total_price, 3400);
    assert.equal(placed.items[0].variantId, variant);
    assert.equal(placed.app_id, cafe.app);
    await shot(p, "03-order");

    const saved = await readStudio(cafe.app);
    assert.equal(saved.plan.blocks[0].title, title);
    assert.equal((await switchRenderer(cafe.app, before.revision, false)).state, "rolled_back");
    assert.equal((await switchRenderer(cafe.app, before.revision, false)).state, "rolled_back");
    assert.equal((await json(await get(app + "/view"))).blocksStudio, undefined);
    assert.equal((await owner.request.get(cabinet + studio(cafe.app), { headers })).status(), 404);
    assert.deepEqual(await order(), placed);
    assert.deepEqual(await selectImmutable(), immutable);
    assert.deepEqual(await json(await get(app + "/manifest.webmanifest")), manifest);
    assert.equal((await switchRenderer(cafe.app, before.revision, true)).state, "active");
    assert.deepEqual(await readStudio(cafe.app), saved);
    console.log("PASS variant checkout, rollback preserves order, catalog, settings, publication, PWA and saved Blocks edits");
  } finally {
    await browser.close();
  }
}
if (evidence) mkdirSync(evidence, { recursive: true });
run().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => db.end());
