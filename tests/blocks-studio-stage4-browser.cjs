const assert = require("node:assert/strict");
const { readFileSync, mkdirSync } = require("node:fs");
const { chromium } = require("playwright-core");

const origin = "http://127.0.0.1:3008";
const auth = "http://127.0.0.1:3233";
const mail = "http://127.0.0.1:8025";
const source = JSON.parse(readFileSync(process.env.BLOCKS_STAGE3_FIXTURE, "utf8"));
const evidence = process.env.BLOCKS_STAGE4_EVIDENCE;
const studio = "/design-system/blocks-studio/catalog-live/data";
const business = source.businesses.find((item) => item.key === "fashion");
const cafe = source.businesses.find((item) => item.key === "cafe");
const buyURL = "/apps/" + business.app;
const legacyURL = "/apps/" + business.second;
const button = (page, name) => page.getByRole("button", { name, exact: true });
const heading = (page, name) => page.getByRole("heading", { name, exact: true });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(path, token, body, method = body ? "POST" : "GET") {
  const response = await fetch(origin + path, {
    method,
    headers: {
      ...(token && { Authorization: "Bearer " + token, "X-Tiyin-Business": business.id }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
async function login(page, email) {
  await page.goto(origin + "/business");
  await button(page, "Продолжить по электронной почте").click();
  await page.getByPlaceholder("Электронная почта").fill(email);
  await page.getByRole("checkbox").first().check();
  const latest = async () => (await (await fetch(mail + "/api/v1/messages")).json()).messages;
  const existing = new Set((await latest()).map((item) => item.ID));
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/auth/v1/otp") && r.status() === 200),
    button(page, "Получить код").click(),
  ]);
  let code;
  for (let i = 0; i < 40 && !code; i++) {
    const sent = (await latest()).find((item) =>
      !existing.has(item.ID) && item.To.some((to) => to.Address === email));
    if (sent) {
      const content = await (await fetch(mail + "/api/v1/message/" + sent.ID)).json();
      code = (content.Text + content.HTML).match(/\b\d{6}\b/)?.[0];
    } else await pause(200);
  }
  assert(code, "Local authentication email was not delivered");
  await page.getByLabel("Код из письма").fill(code);
  await button(page, "Подтвердить код").click();
  await page.waitForURL(origin + "/business");
  return page.evaluate(() => JSON.parse(localStorage.getItem("sb-127-auth-token")).access_token);
}
async function openApps(page) {
  await button(page, "Сервисы").last().click();
  await page.getByRole("button", { name: /Мои приложения/ }).click();
  await heading(page, "Мои приложения").waitFor();
}
async function enter(page, name) {
  await page.getByRole("button", { name: new RegExp(name + "(?! · филиал)"), exact: false }).filter({
    hasText: name,
  }).first().click();
}
const buyerTab = (page, name) => page.getByRole("navigation", { name: "Кабинет приложения" }).getByRole("button", { name, exact: true });

async function run() {
  if (evidence) mkdirSync(evidence, { recursive: true });
  const chromiumBrowser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] });
  const screen = { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" };
  const ownerContext = await chromiumBrowser.newContext(screen);
  const buyerContext = await chromiumBrowser.newContext(screen);
  const untrustedContext = await chromiumBrowser.newContext(screen);
  const screenshot = (page, file) => evidence && page.screenshot({ path: evidence + "/" + file + ".png" });
  try {
    for (const ctx of [ownerContext, buyerContext, untrustedContext]) {
      await ctx.route("**/*", (route) => [origin,auth].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    }
    const authPage = await ownerContext.newPage();
    const token = await login(authPage, business.email);
    const recorded = evidence && await chromiumBrowser.newContext({
      ...screen, storageState: await ownerContext.storageState(),
      recordVideo: { dir: evidence, size: { width: 393, height: 852 } },
    });
    if (recorded)
      await recorded.route("**/*", (route) => [origin,auth].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    const owner = await (recorded ?? ownerContext).newPage();
    const buyer = await buyerContext.newPage();
    const outsider = await untrustedContext.newPage();
    for (const page of [owner,buyer,outsider]) page.setDefaultTimeout(16000);

    await owner.goto(origin + "/business");
    await openApps(owner);
    await enter(owner,business.name);
    await buyerTab(owner,"Витрина").click();
    await button(owner,"Редактировать").click();
    assert.equal(await button(owner,"Опубликовать").count(),0);
    await screenshot(owner,"workspace-editor");
    await buyer.goto(origin + buyURL);
    const firstView = await request(buyURL + "/view");
    assert.equal(firstView.status,200);
    assert(firstView.body.blocksStudio);
    const old = firstView.body.blocksStudio.plan.blocks.find((b) => b.kind==="product").title;
    await heading(buyer,old).scrollIntoViewIfNeeded();
    const before = await buyer.evaluate(() => scrollY);
    const selector = owner.locator("[data-block-id]").filter({has: heading(owner,old)}).first();
    const collectionTitle = "Коллекция Studio " + Date.now().toString().slice(-5);
    await selector.getByRole("button",{name:"Редактировать блок"}).click();
    const dialog = owner.getByRole("dialog");
    await dialog.getByPlaceholder("Без заголовка").fill(collectionTitle);
    assert(await owner.evaluate(() => document.documentElement.scrollWidth<=innerWidth));
    await owner.setViewportSize({width:393,height:540});
    assert((await dialog.boundingBox()).height<=541);
    assert(await dialog.getByPlaceholder("Без заголовка").evaluate(input=>document.activeElement===input));
    await owner.setViewportSize({width:393,height:852});
    let failed = false;
    await owner.route("**/catalog-live/data?**", async (route) => {
      if (!failed && route.request().method()==="PUT") {
        failed = true;
        return route.fulfill({status:503,contentType:"application/json",body:"{}"});
      }
      return route.fallback();
    });
    await button(dialog,"Сохранить изменения").click();
    await owner.getByText(/Сохранение не удалось/).waitFor();
    await heading(owner,collectionTitle).waitFor();
    await button(owner,"Повторить сохранение").click();
    await heading(buyer,collectionTitle).waitFor({timeout:18000});
    assert(Math.abs(await buyer.evaluate(()=>scrollY)-before)<4);
    await screenshot(buyer,"buyer-pwa");
    const cartUpdate = buyer.waitForResponse((r)=>r.url().endsWith("/cart") && r.request().method()==="POST");
    await buyer.getByRole("button",{name:"В корзину: Худи",exact:true}).first().click();
    assert.equal((await cartUpdate).status(),200);
    await buyer.getByRole("navigation",{name:"Меню витрины"}).getByRole("button",{name:"Корзина",exact:true}).click();
    await buyer.getByRole("dialog",{name:"Корзина"}).getByText("Худи",{exact:true}).waitFor();
    await screenshot(buyer,"pwa-cart");
    await buyer.keyboard.press("Escape");
    console.log("PASS OTP login → AppsWorkspace → edit → retained failed save → retry on the original PWA URL without scroll jump");

    const blockIDs = await owner.locator("[data-block-id]").evaluateAll(nodes=>nodes.map(n=>n.dataset.blockId));
    const current = owner.locator("[data-block-id]").filter({has: heading(owner,collectionTitle)}).first();
    await current.scrollIntoViewIfNeeded();
    const savedTop = await owner.evaluate(() => scrollY);
    await buyerTab(owner,"Заказы").click();
    await heading(owner,"Заказы").waitFor();
    await buyerTab(owner,"Витрина").click();
    await button(owner,"Вид покупателя").waitFor();
    assert.deepEqual(await owner.locator("[data-block-id]").evaluateAll(nodes=>nodes.map(n=>n.dataset.blockId)),blockIDs);
    await owner.waitForFunction((top)=>Math.abs(scrollY-top)<4,savedTop);
    await current.getByRole("button",{name:"Редактировать блок"}).click();
    await owner.goBack();
    await owner.getByRole("dialog").waitFor({state:"hidden"});
    await owner.waitForFunction((top)=>Math.abs(scrollY-top)<4,savedTop);
    console.log("PASS workspace tab return keeps editor, blocks and scroll; browser Back dismisses the existing sheet");

    await button(owner,"Каталог 2.0").click();
    const catalog = owner.getByLabel("Каталог TIYIN");
    await catalog.getByRole("button",{name:/Слайды/}).click();
    await catalog.getByRole("button",{name:/Создать/}).first().click();
    const uploaded = owner.waitForResponse((r)=>r.url().endsWith("/api/dashboard/slide-media") && r.request().method()==="POST");
    await catalog.locator('input[type="file"]').first().setInputFiles("public/blocks-studio/doner.webp");
    assert.equal((await uploaded).status(),200);
    const bannerTitle = "Баннер Studio " + Date.now().toString().slice(-5);
    await catalog.getByLabel("Название",{exact:true}).fill(bannerTitle);
    await button(catalog,"Сохранить").click();
    await catalog.getByText(bannerTitle,{exact:true}).waitFor();
    await owner.keyboard.press("Escape");
    await owner.getByRole("dialog").waitFor({state:"hidden"});
    const banner = owner.getByLabel("Управление блоком Баннеры");
    await banner.getByRole("button",{name:"Редактировать блок"}).click();
    await owner.getByRole("dialog").getByRole("checkbox",{name:bannerTitle,exact:true}).check();
    await button(owner.getByRole("dialog"),"Сохранить изменения").click();
    await buyer.getByRole("img",{name:bannerTitle,exact:true}).waitFor({timeout:18000});
    console.log("PASS media upload via existing API, stable catalog reference, and independent buyer renders the uploaded banner");

    const selection = owner.locator("[data-block-id]").filter({has:heading(owner,collectionTitle)}).first();
    const changes = (trigger) => Promise.all([
      owner.waitForResponse((r)=>r.url().includes("/catalog-live/data") && r.request().method()==="PUT" && r.status()===200),
      trigger(),
    ]);
    await changes(()=>selection.getByRole("button",{name:"Дублировать"}).click());
    const duplicate = owner.locator("[data-block-id]").filter({has:heading(owner,collectionTitle)}).last();
    await changes(()=>duplicate.getByRole("button",{name:"Вверх",exact:true}).click());
    await changes(()=>duplicate.getByRole("button",{name:"Скрыть",exact:true}).click());
    await duplicate.getByRole("button",{name:"Удалить блок"}).click();
    await changes(()=>button(owner.getByRole("dialog"),"Удалить").click());
    assert.equal(await heading(owner,collectionTitle).count(),1);
    console.log("PASS scoped editor duplicates, moves, hides and removes a block");

    await buyerTab(owner,"Главная").click();
    for (const name of ["Витрина","Товары и услуги","Финансы","Оплата","Доставка","Клиенты"])
      await owner.getByRole("button",{name:new RegExp("^"+name)}).first().waitFor();
    await owner.locator(".ta-dock").getByText("Управление", { exact: true }).click();
    await owner.getByRole("button",{name:/^Информация о приложении/}).first().click();
    await owner.getByRole("dialog").getByLabel(/Название/).first().waitFor();
    const profile = owner.getByRole("dialog");
    await profile.getByRole("button",{name:"Логотип 1",exact:true}).click();
    await screenshot(owner,"pwa-settings");
    await Promise.all([
      owner.waitForResponse(r=>r.url().endsWith("/api/dashboard/apps") && r.request().method()==="POST" && r.ok()),
      button(profile,"Сохранить").click(),
    ]);
    await profile.waitFor({state:"hidden"});

    const manifest = await request(buyURL + "/manifest.webmanifest");
    assert.equal(manifest.body.id,buyURL);
    assert.equal(manifest.body.start_url,buyURL);
    assert((await request(buyURL + "/view")).body.profile.logo);
    assert.equal((await fetch(origin + buyURL + "/192.png")).status,200);
    assert.equal((await request(legacyURL + "/view")).body.blocksStudio,undefined);
    const legacy = await buyerContext.newPage();
    await legacy.goto(origin + legacyURL);
    await legacy.getByText("Старая витрина филиала",{exact:true}).first().waitFor();
    await button(owner,"Назад").first().click();
    await heading(owner,"Мои приложения").waitFor();
    await owner.getByRole("button",{name:/Магазин QARA · филиал/}).first().click();
    await buyerTab(owner,"Приложение").click();
    await button(owner,"Опубликовать").waitFor();
    let result = await request("/api/dashboard/apps",token,{action:"save",id:business.app,expected:1,document:firstView.body.design});
    assert.equal(result.status,409);
    result = await request(studio + "?app=" + business.second + "&surface=workspace",token);
    assert.equal(result.status,404);
    const foreignToken = await login(outsider,cafe.email);
    result = await request(studio + "?app=" + business.app + "&surface=workspace",foreignToken);
    assert.equal(result.status,404);
    result = await request(studio + "?app=" + business.app + "&surface=workspace",foreignToken,
      { revision:1, plan:firstView.body.blocksStudio.plan }, "PUT");
    assert.equal(result.status,404);
    for (const sample of source.businesses.filter((item)=>item.app!==business.app)) {
      const page=await buyerContext.newPage();
      await page.goto(origin+"/apps/"+sample.app);
      await page.locator(".tiyin-blocks .app-header").getByText(sample.name,{exact:true}).waitFor();
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await screenshot(page,sample.key+"-pwa");
      await page.close();
    }
    console.log("PASS logo and manifest, isolated second app and legacy save guard, foreign business denial and the cafe and salon PWAs");
    if (recorded) {
      const recording = owner.video();
      await recorded.close();
      await recording.saveAs(evidence + "/stage4-workspace.webm");
    }
  } finally {
    await chromiumBrowser.close();
  }
}
run().catch((error) => { console.error(error); process.exitCode=1; });
