const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { chromium } = require("playwright-core");
const { Client } = require("pg");
const { ownerLogin } = require("./blocks-studio-stage5-browser.cjs");

const cabinet = "http://127.0.0.1:3008";
const publicOrigin = "https://localhost:3445";
const fixture = JSON.parse(readFileSync(process.env.BLOCKS_STAGE3_FIXTURE, "utf8"));
const [fashion, cafe] = ["fashion", "cafe"].map((key) => fixture.businesses.find((row) => row.key === key));
const endpoint = cabinet + "/api/dashboard/tracking-links";
const storage = "http://127.0.0.1:3233";
const url = (app, ref) => publicOrigin + "/apps/" + app + "?ref=" + ref;
const exact = (page, name) => page.getByRole("button", { name, exact: true });

async function json(response) {
  assert(response.ok(), await response.text());
  return response.json();
}

async function run() {
  const db = new Client({ connectionString: "postgresql://postgres@127.0.0.1:55463/blocks_stage3" });
  await db.connect();
  try {
    assert((await db.query("select to_regprocedure('public.blocks_test_uid()') as fixture")).rows[0].fixture);
    await db.query("select * from public.tiyin_blocks_activate_all()");
    const { rows: [acl] } = await db.query(`select
      has_function_privilege('anon','public.tiyin_record_storefront_visit(uuid,text)','execute') as record_public,
      has_function_privilege('authenticated','public.tiyin_storefront_traffic(uuid,uuid,uuid,timestamptz)','execute') as read_public`);
    assert.deepEqual(acl, { record_public: false, read_public: false });
  } finally {
    await db.end();
  }

  const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
    await context.route("**/*", (route) => [cabinet, publicOrigin, storage].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    const owner = await context.newPage();
    owner.setDefaultTimeout(14000);
    const token = await ownerLogin(owner, fashion);
    const headers = { Authorization: "Bearer " + token, "X-Tiyin-Business": fashion.id };
    const links = async (app) => json(await context.request.get(endpoint, { headers, params: {app,period:"all"} }));
    const send = (app, data) => context.request.post(endpoint + "?app=" + app, { headers, data });
    assert.equal((await context.request.get(endpoint + "?app=" + cafe.app, {headers})).status(), 404);
    assert.equal((await send(cafe.app, {label:"Чужая витрина"})).status(), 404);
    assert.equal((await context.request.post(cabinet + "/api/track-visit", {
      data: {appId: fixture.privateApp, ref:"qr"},
    })).status(), 404);

    await exact(owner, "Сервисы").last().click();
    await owner.getByRole("button", {name: /Мои приложения/}).click();
    await exact(owner, "Открыть " + fashion.name).click();
    await owner.getByRole("navigation", {name:"Кабинет приложения"}).getByRole("button", {name:"Управление",exact:true}).click();
    await owner.getByRole("button", {name:/Информация о приложении/}).click();
    await owner.getByLabel("Название витрины").fill("QARA · Центр");
    await owner.getByRole("button", {name:"Логотип 1",exact:true}).click();
    await exact(owner, "Сохранить").click();
    await owner.getByRole("dialog").waitFor({state:"hidden"});
    await owner.getByRole("button", {name:/Информация о приложении/}).click();
    await owner.getByRole("button", {name:/Ссылки, QR и установка/}).click();
    const install = owner.getByRole("dialog").getByRole("link", {name: "Открыть для установки"});
    assert((await install.getAttribute("href")).endsWith("/apps/" + fashion.app));
    await owner.getByLabel("Название ссылки").fill("TikTok");
    await exact(owner, "Сгенерировать ссылку").click();
    await exact(owner, "Копировать TikTok").waitFor();
    const primary = (await links(fashion.app)).links[0];
    const other = (await json(await send(fashion.second, {label:"TikTok"}))).link;
    assert.notEqual(primary.code, other.code);
    assert.deepEqual((await links(fashion.second)).links.map((link) => link.id), [other.id]);

    const buyer = await context.newPage();
    const visit = async (app, ref) => {
      const [reply] = await Promise.all([
        buyer.waitForResponse((response) => response.url().endsWith("/api/track-visit")),
        buyer.goto(url(app, ref)),
      ]);
      assert(reply.ok(), await reply.text());
      await buyer.locator(".phone").waitFor();
    };
    await visit(fashion.app, primary.code);
    await visit(fashion.app, "qr");
    await visit(fashion.second, other.code);
    // Reusing the first storefront's code cannot give the second storefront its attribution.
    await visit(fashion.second, primary.code);
    await json(await context.request.post(cabinet + "/api/track-visit", {
      data: {businessId:fashion.id, ref:"qr"},
    }));

    const overview = await json(await context.request.get(endpoint + "?overview=1&period=all", {headers}));
    const report = (id) => overview.storefronts.find((row) => row.id === id);
    const counts = (id) => Object.fromEntries(report(id).sources.map((source) => [source.code, source.count]));
    assert.equal(report(fashion.app).name, "QARA · Центр");
    assert.equal(report(fashion.second).name, fashion.name + " · филиал");
    assert.deepEqual(counts(fashion.app), {[primary.code]:1, qr:1});
    assert.deepEqual(counts(fashion.second), {[other.code]:1, direct:1});
    assert.deepEqual(counts(null), {qr:1});
    assert.equal((await json(await context.request.get(endpoint + "?period=all", {headers}))).stats.totalVisits, 1);

    await owner.goto(cabinet + "/business");
    await owner.getByRole("button", {name:/Статистика витрин/}).first().click();
    await owner.getByRole("heading", {name:"QARA · Центр",exact:true}).waitFor();
    await owner.getByRole("heading", {name: fashion.name + " · филиал",exact:true}).waitFor();
    await owner.getByRole("heading", {name:"Прежняя витрина",exact:true}).waitFor();
    console.log("PASS two storefronts, independent names, campaign links, QR and direct traffic, legacy history and owner isolation");
  } finally {
    await browser.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
