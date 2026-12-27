const assert = require("node:assert/strict");
const { readFileSync, writeFileSync, mkdirSync } = require("node:fs");
const { chromium } = require("playwright-core");

const origin = "http://127.0.0.1:3008";
const auth = "http://127.0.0.1:3233";
const mail = "http://127.0.0.1:8025";
const studio = "/design-system/blocks-studio/catalog-live";
const fixture = JSON.parse(readFileSync(process.env.BLOCKS_STAGE3_FIXTURE, "utf8"));
const evidence = process.env.BLOCKS_STAGE3_EVIDENCE;
const appPath = (scope, guest=false) => studio + "?app=" + scope.app + (guest ? "&buyer=1" : "");
const dataPath = app => studio + "/data?app=" + app;
const button = (page, name) => page.getByRole("button", { name, exact:true });
const tokenKey = "sb-127-auth-token";
const heading = (page, name) => page.getByRole("heading", {name, exact:true});

async function read(path, token, body, method="GET") {
  const result = await fetch(origin+path,{
    method,
    headers:{
      ...(token?{Authorization:"Bearer "+token}:{}),
      ...(body?{"Content-Type":"application/json"}:{}),
    },
    body:body?JSON.stringify(body):undefined,
  });
  return [result.status,await result.json(),result.headers];
}
async function mailFor(email, older) {
  for (let attempt=0; attempt<45; attempt++) {
    const {messages} = await (await fetch(mail+"/api/v1/messages")).json();
    const match = messages.find(message=>!older.has(message.ID) && message.To.some(to=>to.Address===email));
    if (match) {
      const message=await (await fetch(mail+"/api/v1/message/"+match.ID)).json();
      const code=message.Text?.match(/\b\d{6}\b/)?.[0] ?? message.HTML?.match(/\b\d{6}\b/)?.[0];
      assert(code, "Local OTP email has no code");
      return code;
    }
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  throw Error("Timed out waiting for test email");
}
async function login(page, email) {
  await page.goto(origin + studio);
  await page.getByRole("link",{name:"Войти",exact:true}).click();
  await button(page,"Продолжить по электронной почте").click();
  await page.getByPlaceholder("Электронная почта").fill(email);
  await page.getByRole("checkbox").first().check();
  const {messages}=await (await fetch(mail+"/api/v1/messages")).json();
  const older=new Set(messages.map(message=>message.ID));
  await button(page,"Получить код").click();
  await page.getByLabel("Код из письма").fill(await mailFor(email,older));
  await button(page,"Подтвердить код").click();
  await button(page,"Редактировать").waitFor();
  return page.evaluate(key=>JSON.parse(localStorage.getItem(key))?.access_token,tokenKey);
}

async function editTitle(page, existing, next, responseCode=200) {
  const block=page.locator("[data-block-id]").filter({has:page.getByRole("heading",{name:existing,exact:true})}).first();
  await block.getByRole("button",{name:"Редактировать блок"}).click();
  const sheet=page.getByRole("dialog");
  await sheet.getByPlaceholder("Без заголовка").fill(next);
  const sent=page.waitForResponse(response=>response.request().method()==="PUT" && response.url().includes("/catalog-live/data"));
  await button(sheet,"Сохранить изменения").click();
  assert.equal((await sent).status(),responseCode);
}
async function screenshot(page,name) {
  if(evidence) await page.screenshot({path:evidence+"/"+name+".png"});
}

async function run(browser) {
  const contexts = [];
  const errors = [];
  async function page(width=390) {
    const context=await browser.newContext({viewport:{width,height:844},isMobile:width<768,hasTouch:width<768,reducedMotion:"reduce"});
    contexts.push(context);
    await context.route("**/*",route=>{
      const target=new URL(route.request().url());
      return [origin,auth].includes(target.origin)?route.continue():route.abort();
    });
    const result=await context.newPage();
    result.setDefaultTimeout(14000);
    result.on("pageerror",error=>errors.push(error.message));
    return result;
  }
  const [cafe,fashion,beauty]=fixture.businesses;
  try {
    const owner=await page();
    const token=await login(owner,fashion.email);
    assert(token,"Existing TIYIN login did not create a session");
    await owner.goto(origin+appPath(fashion));
    await button(owner,"Редактировать").click();
    const guest=await page();
    await guest.goto(origin+appPath(fashion,true));
    const [,initial] = await read(dataPath(fashion.app), token);
    const productTitle = initial.plan.blocks.find(block=>block.kind==="product").title;
    await heading(guest,productTitle).scrollIntoViewIfNeeded();
    const viewportBefore = await guest.evaluate(()=>scrollY);
    const first="Коллекция "+Date.now().toString().slice(-6);
    await editTitle(owner,productTitle,first);
    await heading(guest,first).waitFor();
    assert(Math.abs((await guest.evaluate(()=>scrollY))-viewportBefore)<3);
    const [status, saved, headers] = await read(dataPath(fashion.app));
    assert.equal(status,200);
    assert.equal(saved.owner,undefined);
    const unchanged=await fetch(origin+dataPath(fashion.app),{headers:{"If-None-Match":headers.get("etag")}});
    assert.equal(unchanged.status,304);
    const [otherStatus,other]=await read(dataPath(fashion.second),token);
    assert.equal(otherStatus,200);
    assert.equal(other.revision,0);
    assert(!other.plan.blocks.some(block=>block.title===first));
    await owner.reload();
    await button(owner,"Редактировать").waitFor();
    await heading(owner,first).waitFor();
    console.log("PASS actual TIYIN OTP, instant public save, HTTP 304, reload and independent second storefront");

    const second=await page(1280);
    const secondToken=await login(second,fashion.email);
    assert(secondToken);
    await second.goto(origin+appPath(fashion));
    await heading(second,first).waitFor();
    await button(second,"Редактировать").click();
    await button(owner,"Редактировать").click();
    const winner=first+" A";
    const conflict=first+" B";
    await editTitle(owner,first,winner);
    await editTitle(second,first,conflict,409);
    await heading(second,conflict).waitFor();
    await second.getByRole("alert").getByText(/Другой сеанс/).waitFor();
    await heading(guest,winner).waitFor();
    await second.getByText(/Другой сеанс/).scrollIntoViewIfNeeded();
    await screenshot(second,"conflict");
    second.once("dialog",dialog=>dialog.accept());
    await button(second,"Сохранить мою версию").click();
    await heading(guest,conflict).waitFor();
    await second.getByText(/Другой сеанс/).waitFor({state:"hidden"});
    console.log("PASS independent authenticated browser, CAS conflict, retained edits and explicit retry");

    let failed=false;
    await second.route("**/catalog-live/data?app=*", async route=>{
      if(route.request().method()==="PUT" && !failed){
        failed=true;
        await route.fulfill({status:503,contentType:"application/json",body:"{}"});
      } else await route.fallback();
    });
    const retried=first+" C";
    await editTitle(second,conflict,retried,503);
    await heading(second,retried).waitFor();
    await button(second,"Повторить сохранение").click();
    await heading(guest,retried).waitFor();
    console.log("PASS transient failure preserves the local edit and retry publishes the same edit");

    const [beforeStatus,before]=await read(dataPath(fashion.app),token);
    assert.equal(beforeStatus,200);
    const previousCategory=before.owner.catalog.categories[0];
    const categoryId=previousCategory.id;
    const newCategory=previousCategory.name==="Коллекции QARA" ? "Коллекции QARA 2" : "Коллекции QARA";
    assert.match(categoryId,/^[0-9a-f-]{36}$/);
    await button(second,"Каталог 2.0").click();
    const catalog=second.getByLabel("Каталог TIYIN");
    await catalog.getByRole("button",{name:/Категории/}).click();
    await catalog.getByText(previousCategory.name,{exact:true}).click();
    await catalog.getByLabel("Название",{exact:true}).fill(newCategory);
    const rename=second.waitForResponse(r=>r.url().endsWith("/api/dashboard/apps") && r.request().method()==="POST");
    await button(catalog,"Сохранить").click();
    assert.equal((await rename).status(),200);
    await catalog.getByText(newCategory,{exact:true}).waitFor();
    await button(second,"Вернуться в Studio").click();
    await guest.getByRole("button",{name:new RegExp(newCategory)}).waitFor();
    const [,after] = await read(dataPath(fashion.app),token);
    assert.equal(after.owner.catalog.categories.find(c=>c.name===newCategory).id,categoryId);
    assert(after.owner.catalog.products.every(p=>p.categoryId===categoryId));
    assert(after.plan.blocks.some(block=>block.kind==="category" && block.ids.includes(categoryId)));
    const category=guest.getByRole("button",{name:new RegExp(newCategory)});
    await category.scrollIntoViewIfNeeded();
    const top=await guest.evaluate(()=>scrollY);
    const height=await category.evaluate(node=>node.getBoundingClientRect().height);
    await category.click();
    await heading(guest,"Каталог").waitFor();
    await guest.goBack();
    await guest.waitForFunction(previous=>Math.abs(scrollY-previous)<3,top);
    assert.equal(await category.evaluate(node=>node.getBoundingClientRect().height),height);
    await screenshot(guest,"category-rename");
    console.log("PASS CatalogV2 renames a populated category, keeps its ID, products and history scroll");

    const third=await page();
    const cafeToken=await login(third,cafe.email);
    assert.equal((await read(dataPath(fashion.app),cafeToken))[0],404);
    assert.equal((await read(dataPath(fashion.app),cafeToken,{revision:after.revision,plan:after.plan},"PUT"))[0],404);
    assert.equal((await read(dataPath(fashion.app),null,{revision:after.revision,plan:after.plan},"PUT"))[0],401);
    const forbidden=structuredClone(after.plan);
    forbidden.blocks.find(block=>block.kind==="product").ids.push(cafe.products[0]);
    assert.equal((await read(dataPath(fashion.app),token,{revision:after.revision,plan:forbidden},"PUT"))[0],422);
    const direct=await fetch(auth+"/rest/v1/rpc/tiyin_blocks_snapshot",{
      method:"POST",
      headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:JSON.stringify({p_app:fashion.app}),
    });
    assert.equal(direct.status,403);
    for(const [scope,width] of [[cafe,320],[fashion,390],[beauty,430],[beauty,1280]]) {
      const customer=await page(width);
      await customer.goto(origin+appPath(scope,true));
      await customer.getByText(scope.name,{exact:true}).first().waitFor();
      assert(await customer.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await customer.locator("main img").first().evaluate(node=>node.decode());
      await screenshot(customer,scope.key+"-"+width);
    }
    assert.deepEqual(errors,[]);
    console.log("PASS cross-business access and references blocked, SQL RPC closed to Auth users, three responsive storefronts");

    if (process.env.BLOCKS_STAGE3_RESTART) {
      writeFileSync(process.env.BLOCKS_STAGE3_RESTART, "");
      await new Promise(resolve=>setTimeout(resolve,3000));
      let restored;
      for (let attempt=0; attempt<25 && !restored; attempt++) {
        const result=await read(dataPath(fashion.app),token).catch(()=>null);
        if (result?.[0]===200) restored=result[1];
        else await new Promise(resolve=>setTimeout(resolve,400));
      }
      assert(restored,"Supabase Auth and PostgREST did not recover from the restart");
      await guest.reload();
      await heading(guest,retried).waitFor();
      assert.equal(restored.revision,after.revision);
      await guest.getByRole("button",{name:new RegExp(newCategory)}).waitFor();
      console.log("PASS persisted composition and stable category after PostgreSQL and Next.js restart");
    }
  } finally {
    await Promise.all(contexts.map(context=>context.close()));
  }
}

(async()=>{
  if(evidence) mkdirSync(evidence,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.TIYIN_CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
  try { await run(browser); } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
