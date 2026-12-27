const assert = require("node:assert/strict");
const { mkdirSync } = require("node:fs");
const { chromium } = require("playwright-core");
const origin = process.env.TIYIN_BLOCKS_ORIGIN || "http://127.0.0.1:3007";
const fixture = "http://127.0.0.1:3227";
const path = "/design-system/blocks-studio/catalog-live";
const endpoint = origin + path + "/data";
const output = process.env.TIYIN_BLOCKS_OUTPUT;
const name = "Худи Studio " + Date.now().toString().slice(-5);
const edit = page => page.getByRole("button", { name: "Редактировать", exact: true }).click();
const catalog = page => page.getByRole("button", { name: "Каталог 2.0", exact: true }).click();
const backToStudio = page => page.getByRole("button", { name: "Вернуться в Studio" }).click();
const product = (page, title = name) => page.locator('main [data-kind="product"]').locator(".item-title").filter({ hasText: title });
const byButton = (page, name) => page.getByRole("button", { name, exact: true });
const nextResponse = (page, path, method) => page.waitForResponse(r => r.url().includes(path) && r.request().method() === method);
const layout = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

async function read(url, access, body, method) {
  const result = await fetch(url, {
    method: method ?? (body ? "POST" : "GET"),
    headers: {
      ...(access ? { Authorization: "Bearer " + access } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return [result.status, await result.json()];
}
async function account(kind) {
  const [status, session] = await read(fixture + "/auth/v1/token", null, {
    email: kind + "@blocks.test", password: "blocks-fixture-password",
  });
  assert.equal(status, 200);
  return session.access_token;
}
async function screenshot(page, file) {
  if (output) await page.screenshot({ path: output + "/" + file + ".png" });
}

async function run(browser) {
  const [, scopes] = await read(endpoint + "?scopes");
  const [food, fashion, beauty] = scopes;
  const contexts = [];
  const errors = [];
  async function pageFor(scope, width, owner = false, video = false) {
    const context = await browser.newContext({
      viewport: { width, height: 852 },
      isMobile: width < 768,
      hasTouch: width < 768,
      reducedMotion: "reduce",
      ...(output && video ? {recordVideo:{dir: output, size:{width,height:852}}} : {}),
    });
    contexts.push(context);
    await context.route("**/*", route => {
      const target = new URL(route.request().url());
      return [origin, fixture].includes(target.origin) ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(12000);
    await page.goto(origin + path + "?app=" + scope.app + (owner ? "" : "&buyer=1"));
    await page.getByText(scope.name, { exact: true }).last().waitFor();
    return page;
  }
  const readApp = (scope, token, body, method) => read(endpoint + "?app=" + scope.app, token, body, method);
  try {
    const manager = await pageFor(fashion, 393, true, true);
    const placement = nextResponse(manager, "/apps?action=catalog", "GET");
    await catalog(manager);
    const cv = manager.getByLabel("Каталог TIYIN");
    await cv.getByText("Худи", { exact: true }).waitFor();
    assert.equal((await placement).status(), 200);
    await cv.getByText("На витринах · 1").first().waitFor();
    await cv.getByRole("button", { name: /Создать/ }).click();
    await cv.getByLabel("Название", { exact: true }).fill(name);
    await cv.getByLabel("Цена, ₸", { exact: true }).fill("7500");
    await cv.getByLabel("Описание").fill("Первая версия карточки");
    await cv.getByRole("button", {name:/Добавить параметр/}).click();
    await cv.getByLabel("Название параметра").fill("Размер");
    await cv.getByLabel("Значения через запятую").fill("M, L");
    await byButton(cv, "Сохранить параметр").click();
    await byButton(cv, "Настроить варианты").click();
    await cv.getByLabel("Цена, ₸", { exact: true }).first().fill("8500");
    await byButton(cv, "Готово").click();
    await cv.getByLabel(fashion.name).check();
    const created = nextResponse(manager, "/api/dashboard/catalog", "POST");
    await byButton(cv, "Сохранить").click();
    const creation = await created;
    const card = await creation.json();
    assert.equal(creation.status(), 200, JSON.stringify(card));
    await cv.getByText("Карточка сохранена в каталоге", { exact: false }).waitFor();
    await backToStudio(manager);

    await edit(manager);
    const root = manager.locator('[data-block-id="00000000-0000-4000-8000-000000000003"]');
    async function reference(block) {
      await block.getByRole("button", { name: "Редактировать блок" }).click();
      const editor = manager.getByRole("dialog");
      await editor.getByRole("checkbox", { name, exact: true }).check();
      const saved = nextResponse(manager, "/catalog-live/data", "PUT");
      await byButton(editor, "Сохранить изменения").click();
      assert.equal((await saved).status(), 200);
    }
    await reference(root);
    const duplicated = nextResponse(manager, "/catalog-live/data", "PUT");
    await root.getByRole("button", { name: "Дублировать" }).click();
    assert.equal((await duplicated).status(), 200);
    assert.equal(await product(manager).count(), 2);
    await screenshot(manager, "editor");

    const buyer = await pageFor(fashion, 393, false, true);
    await product(buyer).first().click();
    const detail = buyer.getByRole("dialog", { name });
    await byButton(detail, "M").click();
    assert.match(await detail.locator(".detail-price").innerText(), /8\s*500/);
    await screenshot(buyer, "variant");
    await detail.getByRole("button", { name: /В корзину/ }).click();
    await buyer.getByRole("navigation", { name: "Меню витрины" }).getByRole("button", { name: "Корзина" }).click();
    await buyer.getByRole("button", {name:/Проверить корзину/}).click();
    await buyer.getByRole("status").getByText(/Проверенная сумма/).waitFor();

    await catalog(manager);
    await cv.getByText("На витринах · 1").first().waitFor();
    await cv.getByText(name, { exact: true }).click();
    await cv.getByLabel("Цена, ₸", { exact: true }).fill("9600");
    await cv.getByLabel("Описание").fill("Описание обновлено");
    const uploaded = nextResponse(manager, "/api/dashboard/slide-media", "POST");
    await cv.locator('input[type="file"]').first().setInputFiles("public/blocks-studio/hoodie-detail.webp");
    const upload = await uploaded;
    assert.equal(upload.status(), 200);
    const galleryPhoto = cv.getByRole("img", {name:"Фото 1",exact:true});
    await galleryPhoto.waitFor();
    const photo = await galleryPhoto.getAttribute("src");
    const changed = nextResponse(manager, "/api/dashboard/catalog", "POST");
    await byButton(cv, "Сохранить").click();
    assert.equal((await changed).status(), 200);
    await cv.getByText("Карточка сохранена в каталоге", { exact: false }).waitFor();
    await backToStudio(manager);
    await buyer.getByRole("navigation", { name: "Меню витрины" }).getByRole("button", { name: "Главная" }).click();
    await buyer.waitForFunction(({photo, name}) => {
      const cards = Array.from(document.querySelectorAll(".item-card")).filter(e => e.textContent.includes(name));
      return cards.length === 2 && cards.every(e => /8\s*500/.test(e.textContent) && e.textContent.includes("Описание обновлено") && e.querySelector("img")?.src === photo);
    }, {photo,name});
    if (output) {
      for (const [index, item] of (await product(buyer).all()).entries()) {
        const card = item.locator("xpath=ancestor::article");
        await card.scrollIntoViewIfNeeded();
        await card.screenshot({path: output + "/updated-block-" + (index + 1) + ".png"});
      }
    }
    await product(buyer).first().click();
    await byButton(detail, "L").click();
    assert.match(await detail.locator(".detail-price").innerText(), /9\s*600/);
    await screenshot(buyer, "variant-updated");
    await buyer.keyboard.press("Escape");
    await detail.waitFor({state:"hidden"});
    console.log("PASS Catalog UI creates product, variants & templates, publishes, uploads photo and updates both references");

    const access = await account("fashion");
    const foreign = await account("food");
    const [authStatus, owner] = await readApp(fashion, access);
    assert.equal(authStatus, 200);
    assert.equal((await readApp(fashion, foreign))[0], 403);
    const [, foodOwner] = await readApp(food, foreign);
    const foreignProduct = foodOwner.owner.products[0].id;
    const bad = structuredClone(owner.plan);
    bad.blocks.find(block=>block.kind==="product").ids.push(foreignProduct);
    assert.equal((await readApp(fashion, access, {revision:owner.revision,plan:bad}, "PUT"))[0], 422);
    assert.equal((await readApp(fashion, foreign, {revision:owner.revision,plan:owner.plan}, "PUT"))[0], 403);
    assert.equal((await readApp(fashion, null, {revision:owner.revision,plan:owner.plan}, "PUT"))[0], 401);
    assert.equal((await readApp(fashion, null, [{id:foreignProduct,quantity:1}]))[0], 409);
    const foreignChange = await fetch(origin+"/api/dashboard/catalog", {
      method:"POST",
      headers:{Authorization:"Bearer "+foreign, "X-Tiyin-Business":fashion.business, "Content-Type":"application/json"},
      body:JSON.stringify({action:"product",id:card.id,card:{}}),
    });
    assert.equal(foreignChange.status,403);
    const [, publicData] = await readApp(fashion);
    assert.equal(publicData.owner, undefined);
    assert(!JSON.stringify(publicData).includes(foreignProduct));
    assert(!JSON.stringify(publicData).includes('"stock"'));
    console.log("PASS cross-business reads, writes, references, quote and public projection");

    const last = manager.locator("[data-block-id]").last();
    const hidden = nextResponse(manager, "/catalog-live/data", "PUT");
    await last.getByRole("button", {name:"Скрыть",exact:true}).click();
    assert.equal((await hidden).status(),200);
    assert.equal((await readApp(fashion, null, [{id:card.catalog_variants.variants[0].id,quantity:1}]))[0],200);
    await last.getByRole("button", {name:"Удалить блок"}).click();
    const removed = nextResponse(manager, "/catalog-live/data", "PUT");
    await byButton(manager.getByRole("dialog"), "Удалить").click();
    assert.equal((await removed).status(), 200);
    assert((await readApp(fashion, access))[1].owner.products.some(x => x.id===card.id));
    await byButton(manager, "Добавить блок").click();
    const library = manager.getByRole("dialog", {name:"Добавить блок",exact:true});
    await library.getByRole("textbox", {name:"Найти блок"}).fill("Сетка");
    await byButton(library, "Добавить Сетка товаров").click();
    const addEditor = manager.getByRole("dialog");
    const choice = addEditor.getByRole("checkbox", {name,exact:true});
    assert.equal(await choice.isChecked(), false);
    await choice.check();
    const added = nextResponse(manager, "/catalog-live/data", "PUT");
    await byButton(addEditor, "Сохранить изменения").click();
    assert.equal((await added).status(),200);
    await manager.reload();
    await product(manager).first().waitFor();
    assert.equal(await product(manager).count(),2);
    const category = buyer.locator('[data-kind="category"] button').first();
    await category.scrollIntoViewIfNeeded();
    const top = await buyer.evaluate(() => scrollY);
    await category.click();
    await buyer.getByRole("heading",{name:"Каталог",exact:true}).waitFor();
    await buyer.goBack();
    await category.waitFor();
    await buyer.waitForFunction(previous => Math.abs(scrollY-previous)<3,top);
    console.log("PASS hide block, delete block, reuse, reload, browser history and scroll restoration");

    await catalog(manager);
    await cv.getByText("На витринах · 1").first().waitFor();
    await cv.getByText(name,{exact:true}).click();
    await cv.getByText("Скидка, кешбэк и наличие",{exact:true}).click();
    await cv.getByLabel("Позиция доступна").uncheck();
    const unpublished = nextResponse(manager,"/api/dashboard/catalog","POST");
    await byButton(cv,"Сохранить").click();
    assert.equal((await unpublished).status(),200);
    await product(buyer).first().waitFor({state:"hidden"});
    assert.equal((await readApp(fashion, null, [{id:card.catalog_variants.variants[0].id,quantity:1}]))[0],409);
    assert((await readApp(fashion, access))[1].owner.products.some(x=>x.id===card.id));
    await cv.getByText(name,{exact:true}).click();
    manager.once("dialog", dialog => dialog.accept());
    const deletion = nextResponse(manager, "/rest/v1/products", "DELETE");
    await byButton(cv,"Удалить карточку").click();
    assert.equal((await deletion).status(),200);
    await cv.getByText("Карточка удалена",{exact:true}).waitFor();
    assert(!(await readApp(fashion, access))[1].owner.products.some(x=>x.id===card.id));
    assert.equal((await readApp(fashion, null, [{id:card.catalog_variants.variants[0].id,quantity:1}]))[0],409);
    console.log("PASS hidden and deleted products disappear from public blocks and cannot be quoted");

    for (const width of [320, 390, 430, 1280]) {
      for (const scope of [food,fashion,beauty]) {
        const page = await pageFor(scope,width);
        assert(await layout(page), scope.kind+" "+width);
        await page.locator("main img").first().evaluate(img=>img.decode());
        if(width===390 || width===1280) await screenshot(page,scope.kind+"-"+width);
        if(scope===food && width===390) {
          const video = page.locator('main [data-kind="media"] .media-tile').first();
          await video.click();
          await page.locator("dialog video").evaluate(el=>el.play());
          await page.waitForFunction(()=>document.querySelector("dialog video")?.currentTime > .1);
        }
        await page.context().close();
      }
    }
    assert.deepEqual(errors,[]);
    console.log("PASS three storefronts at 320, 390, 430 and 1280px, including video playback");
    for (const [page, file] of [[manager, "editor-flow"], [buyer, "buyer-flow"]]) {
      const recording = page.video();
      await page.context().close();
      if (recording && output) await recording.saveAs(output+"/"+file+".webm");
    }
  } finally {
    await Promise.all(contexts.map(context=>context.close()));
  }
}

(async () => {
  if(output) mkdirSync(output,{recursive:true});
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args:["--no-sandbox"],
  });
  try { await run(browser); } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
