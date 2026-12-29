const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { chromium } = require("playwright-core");
const { Client } = require("pg");
const { ownerLogin } = require("./blocks-studio-stage5-browser.cjs");
const origin = "https://localhost:3445";
const fixture = JSON.parse(readFileSync(process.env.BLOCKS_STAGE3_FIXTURE, "utf8"));
const cafe = fixture.businesses.find((row) => row.key === "cafe");
const fashion = fixture.businesses.find((row) => row.key === "fashion");
const path = (id) => "/apps/" + id;
const db = new Client({ connectionString: "postgresql://postgres@127.0.0.1:55463/blocks_stage3" });
const q = async (sql, args) => (await db.query(sql, args)).rows;
const json = async (r, code = 200) => {
  assert.equal(r.status(),code,await r.text());
  return r.json();
};

async function run() {
  await db.connect();
  assert(fixture.privateApp && fixture.legacyShadow);
  assert((await q("select to_regprocedure('public.blocks_test_uid()') as fixture"))[0].fixture);
  const appIds = [cafe.app, fashion.second, fixture.privateApp];
  const historical = () => q("select * from tiyin_apps.designs where app_id=any($1) and revision=1 order by app_id", [appIds]);
  const baseline = await historical();
  const first = await q("select * from public.tiyin_blocks_activate_all()");
  assert(first.some((r) => r.state === "legacy_revision_retained" && +r.apps > 0));
  assert(first.some((r) => r.state === "private_starter" && +r.apps > 0));
  const again = await q("select * from public.tiyin_blocks_activate_all()");
  assert.deepEqual(again.map((r) => r.state), ["already_active"]);
  assert.deepEqual(await historical(), baseline);
  assert.deepEqual(await q(`select
    has_function_privilege('anon','public.tiyin_blocks_activate_all()','execute') as public_activate,
    has_function_privilege('service_role','public.tiyin_blocks_rollback_all()','execute') as service_rollback`),
  [{ public_activate: false, service_rollback: false }]);

  const b = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    const c = await b.newContext({ignoreHTTPSErrors: true, viewport: {width: 390, height: 844}});
    await c.route("**/*", (r) => [origin,"http://127.0.0.1:3008","http://127.0.0.1:3233"].includes(new URL(r.request().url()).origin) ? r.continue() : r.abort());
    const page = await c.newPage();
    const view = (id) => c.request.get(origin + path(id) + "/view");
    assert((await json(await view(cafe.app))).blocksStudio);
    assert((await json(await view(fashion.second))).blocksStudio);
    assert.equal((await view(fixture.privateApp)).status(), 404);
    assert.equal((await c.request.get(origin + "/api/pwa/manifest/cafe")).status(), 200);
    const manifest = await json(await c.request.get(origin + path(cafe.app) + "/manifest.webmanifest"));
    assert.equal(manifest.scope,path(cafe.app));
    await page.goto(origin + "/company/cafe");
    await page.locator(".phone").waitFor();

    const token = await ownerLogin(page,cafe);
    const headers={Authorization:"Bearer "+token,"X-Tiyin-Business":cafe.id};
    const dash="http://127.0.0.1:3008/api/dashboard/apps";
    const list=await json(await c.request.get(dash,{headers,params:{action:"list"}}));
    assert(list.length && list.every((row) => row.blocksWorkspace && !row.legacy));
    assert(list.some((row) => row.id === fixture.privateApp));
    const created=await json(await c.request.post(dash,{headers,data:{action:"create",name:"Тест финального выпуска",shop:true,starter:"store"}}),201);
    assert(created.blocksWorkspace);
    assert((await json(await view(created.id))).blocksStudio);
    assert.equal((await c.request.get(dash,{headers,params:{action:"get",id:fixture.legacyShadow}})).status(),404);
    assert.equal((await c.request.get(dash,{headers,params:{action:"draft",id:cafe.app}})).status(),409);
    assert.equal((await c.request.post(dash,{headers,data:{action:"publish",id:cafe.app,expected:1}})).status(),409);

    const studio="http://127.0.0.1:3008/design-system/blocks-studio/catalog-live/data?surface=workspace&app="+fixture.privateApp;
    const draft=await json(await c.request.get(studio,{headers}));
    assert.equal(draft.storefront.products.length,0);
    assert(!JSON.stringify(draft).includes("Личный черновик"));
    const invalid=await c.request.put(studio,{headers,data:{revision:draft.revision,plan:{...draft.plan,blocks:[
      {...draft.plan.blocks[0],kind:"product",ids:[fashion.products[0]]},
    ]}}});
    assert.equal(invalid.status(),422);
    assert.equal((await view(fixture.privateApp)).status(),404);
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("Сервисы").last().click();
    await page.getByRole("button", { name: /Мои приложения/ }).click();
    await button("Открыть Тест финального выпуска").click();
    await page.getByRole("navigation", { name: "Кабинет приложения" })
      .getByRole("button", { name: "Витрина", exact: true }).click();
    await button("Редактировать").click();
    await button("Добавить блок").first().click();
    await button("Добавить Лента товаров").click();
    await page.getByPlaceholder("Без заголовка").fill("Проверка нового блока");
    await page.getByRole("checkbox", { name: "Донер", exact: true }).check();
    const save = async () => {
      const [response] = await Promise.all([
        page.waitForResponse((r) => r.url().includes("/catalog-live/data") && r.request().method() === "PUT"),
        button("Сохранить изменения").click(),
      ]);
      assert(response.ok(), await response.text());
    };
    await save();
    await page.locator("[data-block-id]").filter({ hasText: "Проверка нового блока" })
      .getByRole("button", { name: "Редактировать", exact: true }).click();
    await page.getByPlaceholder("Без заголовка").fill("Каталог кафе");
    await save();
    await page.reload();
    const saved = await json(await c.request.get(
      studio.replace(fixture.privateApp, created.id), { headers },
    ));
    assert(saved.plan.blocks.some((block) => block.kind === "product" && block.title === "Каталог кафе"));
    assert.equal(await page.getByText("TIYIN Blocks Studio 1.0", { exact: true }).count(), 0);
    const activated=await json(await c.request.put(studio,{headers,data:{revision:draft.revision,plan:{...draft.plan,blocks:[
      {...draft.plan.blocks[0],kind:"product",title:"Каталог кафе",ids:[cafe.products[0]]},
    ]}}}));
    assert.equal(activated.revision,draft.revision+1);
    const publicPage = await c.newPage();
    await publicPage.goto(origin + path(created.id));
    await publicPage.getByRole("heading", { name: "Каталог кафе", exact: true }).waitFor();
    await publicPage.close();
    console.log("PASS editor adds, changes and saves the block; the separate public page renders it");
    const live=await json(await view(fixture.privateApp));
    assert.deepEqual(live.products.map((p)=>p.id),[cafe.products[0]]);
    assert.equal(live.blocksStudio.plan.blocks[0].title,"Каталог кафе");
    assert(!JSON.stringify(live).includes("Личный черновик"));
    assert.deepEqual(await historical(), baseline);
    console.log("PASS all actual apps use Blocks, preserved incompatible revision, private draft, scoped first save, new app, existing links");

    await page.goto(origin+path(cafe.app));
    await page.getByRole("button",{name:"В корзину: Донер",exact:true}).first().click();
    await page.locator(".cart-bar").click();
    await page.getByRole("button",{name:/^Оформить ·/}).click();
    await page.locator('[name="name"]').fill("Тест финального выпуска");
    await page.locator('[name="phone"]').fill("+77005551070");
    await page.getByLabel("Получение").selectOption("pickup");
    await page.getByRole("button",{name:"Подтвердить заказ",exact:true}).click();
    await page.getByRole("heading",{name:"Заказ принят",exact:true}).waitFor();
    const orderCode=await page.locator(".pc-check strong").first().innerText();
    const order=()=>q("select id,order_code,total_price,status from public.orders where order_code=$1 and business_id=$2",[orderCode,cafe.id]);
    const placed=await order();
    assert.equal(placed.length,1);
    assert(+((await q("select public.tiyin_blocks_rollback_all() as count"))[0].count)>0);
    assert.deepEqual(await historical(),baseline);
    assert.deepEqual(await order(),placed);
    assert.equal((await view(fixture.privateApp)).status(),404);
    assert.deepEqual(await q("select public.tiyin_blocks_rollback_all() as count"),[{count:"0"}]);
    await q("select * from public.tiyin_blocks_activate_all()");
    assert((await json(await view(cafe.app))).blocksStudio);
    assert((await json(await view(fashion.second))).blocksStudio);
    assert.deepEqual(await order(),placed);
    assert.equal((await json(await c.request.get(studio,{headers}))).plan.blocks[0].title,"Каталог кафе");
    console.log("PASS order, repeatable rollback and reactivation; original and Blocks documents and order preserved");
  } finally { await b.close(); }
}
run().catch((error)=>{console.error(error);process.exitCode=1}).finally(()=>db.end());
