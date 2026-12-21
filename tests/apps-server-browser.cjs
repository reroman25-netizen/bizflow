// Run the editor alone and the full Dashboard with synthetic orders.
// Session and product transport are fixtures, app requests use the route and isolated database.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
async function bundle(business, orders) {
  const result = await require("esbuild").build({
    stdin: {
      contents: orders
        ? `
 import React from 'react'
 import {createRoot} from 'react-dom/client'
 import './components/ui/system.css'
 import Dashboard from './app/dashboard/Dashboard'
 const preview={${process.env.PWA10 === "1" ? `isolatedOrder:async(id,action)=>fetch("/pwa51/manage",{method:"POST",headers:{"content-type":"application/json","x-tiyin-csrf":"1"},body:JSON.stringify({id,action})}).then(r=>r.ok,()=>false),` : ""}business:{id:"${business}",owner_id:"demo",name:"Atelier",slug:"atelier",city:"Алматы",is_active:true,plan_tier:"pro",paid_until:"2099-01-01",category:"Керамика"},traffic:{links:[],totalVisits:0,directCount:0,qrCount:0,customCounts:{}},orders:${JSON.stringify(orders)},products:[],clients:[]}
 createRoot(document.getElementById('root')).render(<Dashboard preview={preview}/>)
 `
        : `
 import React from 'react'
 import {createRoot} from 'react-dom/client'
 import './components/ui/system.css'
 import './components/business-ui/design-tokens.css'
 import './components/business-ui/services.css'
 import {AppsWorkspace,useAppsWorkspace} from './app/dashboard/AppsWorkspace'
 function Harness(){
 const [products,updateProducts]=React.useState([])
 const m=useAppsWorkspace("${business}")
 React.useEffect(()=>{m.openList()},[])
 return <div className="tiyin-business business-workspace"><main className="tb-content">
 <p className="tb-muted">Тестовая база · изолированная сессия</p>
 {m.route==='os'?<button onClick={m.openList}>Мои приложения</button>:<AppsWorkspace library={{business:{id:"${business}",name:"Atelier"},products,onProductsChange:updateProducts}} key={m.scope.app_id} model={m} back={()=>m.route==='list'?m.go('os'):m.back()}/>}

 </main></div>
 }
 createRoot(document.getElementById('root')).render(<Harness/>)
 `,
      resolveDir: process.cwd(),
      loader: "jsx",
    },
    define: { "process.env": "{}", "process.env.NODE_ENV": '"production"' },
    outfile: "ui.js",
    external: ["/apps-demo/*", "/media/*"],
    bundle: true,
    write: false,
    minify: true,
    jsx: "automatic",
    plugins: [
      {
        name: "fixture",
        setup(build) {
          build.onResolve({ filter: /^next\/navigation$/ }, () => ({
            path: "navigation",
            namespace: "nav",
          }));
          build.onLoad({ filter: /.*/, namespace: "nav" }, () => ({
            contents:
              "export const useRouter=()=>({});export const usePathname=()=>'/dashboard';export const useSearchParams=()=>new URLSearchParams()",
          }));
          build.onResolve({ filter: /^next\/link$/ }, () => ({
            path: "link",
            namespace: "stub",
          }));
          build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
            contents: 'export default "a"',
          }));
          build.onResolve({ filter: /^\.\/finance$/ }, () => ({
            path: require.resolve("../app/dashboard/finance.ts"),
          }));
          build.onResolve({ filter: /^@\/lib\/supabaseClient$/ }, () => ({
            path: "session",
            namespace: "fixture",
          }));
          build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
            contents: require("./apps-product-fixture.cjs").client,
          }));
        },
      },
    ],
  });
  return Object.fromEntries(
    result.outputFiles.map((f) => [
      f.path.endsWith("css") ? "/ui.css" : "/ui.js",
      f.text,
    ]),
  );
}
const html =
  '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ui.css"><style>body{font:14px system-ui;margin:0;background:var(--tiyin-bg)}button,input,select,textarea{font:inherit;color:inherit;border:none;background:none;cursor:pointer}*{box-sizing:border-box}.block{display:block}.tiyin-business{--ui-font:system-ui;font-family:system-ui}.tb-link{text-align:left}h1,h2,p{margin:0}.tb-content{padding:16px;max-width:710px;margin:auto}main>p{margin-bottom:14px;text-align:center;font-size:12px}.tiyin-business{min-height:100vh}.ta-sheet{font:15px system-ui}</style><div id="root"></div><script src="/ui.js"></script></html>';
module.exports = async function (api, business, writeProduct, orders) {
  const assets = await bundle(business);
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const errors = [];
    async function open(width, assetsToServe = assets) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(4500);
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", async (route) => {
        const r = route.request(),
          url = new URL(r.url());
        if (
          url.hostname === "fixture.invalid" &&
          url.pathname.endsWith(".webp")
        )
          return route.fulfill({
            path: require.resolve("./pwa/assets/vase.webp"),
            contentType: "image/webp",
          });
        if (url.pathname === "/fixture/products")
          return route.fulfill({ json: await writeProduct(r.postDataJSON()) });
        if (url.pathname === "/api/dashboard/apps") {
          const response = await api[r.method()](
            new Request(r.url(), {
              method: r.method(),
              headers: r.headers(),
              body: r.postData() ?? undefined,
            }),
          );
          return route.fulfill({
            status: response.status,
            contentType: "application/json",
            body: await response.text(),
          });
        }
        if (url.pathname === "/")
          return route.fulfill({ body: html, contentType: "text/html" });
        if (assetsToServe[url.pathname])
          return route.fulfill({
            body: assetsToServe[url.pathname],
            contentType: url.pathname.endsWith("css")
              ? "text/css"
              : "application/javascript",
          });
        return route.abort();
      });
      await page.goto("http://localhost/");
      return page;
    }
    const tap = (p, s) => p.getByText(s, { exact: true }).last().click();
    async function edit(p, title) {
      await p.locator(".pw-title").last().click();
      await p.locator("dialog input:not([type=checkbox])").fill(title);
      await tap(p, "Сохранить");
    }
    const one = await open(390);
    await one.getByText("Atelier", { exact: true }).waitFor();
    assert.equal(await one.getByText(/Tamyr|Forma Studio/).count(), 0);
    await tap(one, "Создать приложение");
    await one.locator("dialog input").fill("Alma");
    await tap(one, "Создать черновик");
    await one.locator(".ta-name").waitFor();
    const two = await open(320);
    await tap(two, "Alma");
    for (const p of [one, two]) {
      await p.locator("nav").getByText("Приложение", { exact: true }).click();
      await p.getByText("Сохранено · версия 1").waitFor();
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    for(const p of [one,two]){
      assert.equal(await p.locator(".pw-unit").first().locator(".pw-empty").count(),4)
      for(const title of ["Главная","Каталог","Корзина","Профиль"])await p.locator(".pw-nav").getByText(title,{exact:true}).waitFor()
    }
    if(process.env.CAP3){
      await one.setViewportSize({width:390,height:1080});await one.screenshot({path:process.env.CAP3+"editor.png"});await one.setViewportSize({width:390,height:844})
      await one.evaluate(()=>window.scrollTo(0,document.body.scrollHeight))
      await one.screenshot({path:process.env.CAP3+"menu.png"})
      await one.evaluate(()=>window.scrollTo(0,0))
    }
    for(const p of [one,two]){
      await p.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await p.waitForTimeout(350)
      assert(await p.locator(".pw-menuedit").evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector(".ta-dock").getBoundingClientRect().top))
    }
    await one.locator(".pw-menuedit").click()
    await one.locator("dialog").getByText("Корзина",{exact:true}).first().click()
    await one.locator("dialog").getByText("В нижнем меню").waitFor()
    await one.locator("dialog").getByRole("button",{name:"Закрыть"}).click()
    await edit(one, "Новый текст");
    await edit(two, "Локальная версия");
    await tap(one, "Сохранить черновик");
    await one.getByText("Сохранено · версия 2").waitFor();
    await tap(two, "Сохранить черновик");
    await two
      .getByText("На другом устройстве сохранена новая версия")
      .waitFor();
    assert.match(
      await two.locator("textarea").inputValue(),
      /Локальная версия/,
    );
    await tap(one, "Опубликовать");
    await tap(one, "Опубликовать версию");
    await one.getByText("Сохранено · версия 3").waitFor();
    await one.locator(".ta-name").click();
    await tap(one, "Atelier");
    await one.locator(".ta-name").filter({ hasText: "Atelier" }).waitFor();
    await one.reload();
    await tap(one, "Alma");
    await one.locator("nav").getByText("Приложение", { exact: true }).click();
    await one.getByText("Новый текст", { exact: true }).waitFor();
    await one.locator(".ta-studio-bar").getByText("Каталог").click();
    await one.getByText("Автозапчасти",{exact:false}).first().waitFor();
    if(process.env.CAP3)await one.screenshot({path:process.env.CAP3+"catalog.png"})
    await one.locator("dialog").getByText("Добавить раздел").click()
    await one.getByPlaceholder("Название",{exact:true}).fill("Запчасти")
    await one.locator("dialog").getByText("Добавить",{exact:true}).last().click()
    await one.locator(".sc-rail").first().getByText(/Слайд 4/).waitFor()
    if(process.env.CAP3)await one.screenshot({path:process.env.CAP3+"section.png"})
    await one.locator(".sc-small .sc-slot").first().click();
    await one.getByPlaceholder("Название",{exact:true}).fill("Фильтры");
    await one.locator("dialog").getByText("Добавить",{exact:true}).last().click();
    await one.locator(".sc-small").getByText("Фильтры").waitFor();
    await one.locator(".sc-grid").getByText("Добавить товар").first().click();
    await one.getByPlaceholder(/Масло/).fill("Фильтр T308");
    await one.getByPlaceholder("15000").fill("4000");
    await one.getByRole("button",{name:"Добавить",exact:true}).last().click();
    await one.locator(".sc-grid").getByText(/Фильтр T308/).waitFor();
    if(process.env.CAP3)await one.screenshot({path:process.env.CAP3+"product.png"})
    await one.getByText("Показ товаров в приложении").click();
    const sheet = one.locator("dialog");
    await sheet.getByRole("searchbox").fill("нет такой позиции");
    await sheet.getByText(/Ничего не найдено/).waitFor();
    await sheet.getByRole("searchbox").clear();
    await sheet.getByText("Добавить позицию").click();
    await sheet.getByPlaceholder(/Масло/).fill("Новая работа");
    await sheet.getByPlaceholder("15000").fill("5000");
    await sheet.getByText(/Скрыто \(клиенты/).click();
    await sheet.getByRole("button", { name: "Добавить", exact: true }).click();
    await sheet.getByText("Новая работа").waitFor();
    assert.equal(await sheet.getByText("Скрыть", { exact: true }).count(), 0);
    await sheet.getByText("Новая работа").click();
    await sheet.getByPlaceholder(/Масло/).fill("Ваза ручной работы");
    await sheet.getByRole("button", { name: "Сохранить", exact: true }).click();
    await sheet.getByText("Ваза ручной работы").waitFor();
    await sheet.getByText("Показать", { exact: true }).first().click();
    await sheet.getByText("Скрыть", { exact: true }).first().waitFor();
    await sheet.getByText("Показать", { exact: true }).first().click();
    await sheet.getByText("Скрыть", { exact: true }).nth(1).waitFor();
    await sheet
      .getByRole("button", { name: "Ниже · Ваза ручной работы" })
      .click();
    await sheet
      .getByRole("button", { name: "Выше · Ваза ручной работы" })
      .click();
    await sheet.getByRole("button", { name: "Закрыть" }).click();
    await sheet.waitFor({ state: "detached" });
    await one
      .locator(".pw-edbar")
      .last()
      .getByText("Товар", { exact: true })
      .click();
    await sheet.getByText("Взять из каталога").click();
    await sheet.getByText("Запчасти",{exact:true}).click();
    await sheet.getByText(/Фильтр T308/).waitFor();
    assert.equal(await sheet.getByText(/Ваза ручной работы/).count(),0)
    await sheet.getByText("Все",{exact:true}).click();
    await sheet
      .getByText(/Ваза ручной работы/)
      .first()
      .click();
    await sheet.getByText(/Добавить на витрину · 1/).click();
    await one.locator(".pw-cell").getByText("Ваза ручной работы").waitFor();
    await one
      .locator(".pw-edbar")
      .first()
      .getByText("Слайд", { exact: true })
      .click();
    await sheet.getByText("Взять из каталога").click();
    await sheet.getByText("В архив", { exact: true }).click();
    await tap(one, "Вернуть");
    await sheet.getByText("Слайд", { exact: true }).click();
    await sheet.locator(".ta-gallery img").first().click();
    await one.waitForFunction(() => {
      const slide = document.querySelector(".pw-unit .pw-shot img");
      return slide?.complete && slide.naturalWidth > 0;
    });
    if (process.env.TIYIN_EDITOR_CAPTURE)
      await one.screenshot({
        path: process.env.TIYIN_EDITOR_CAPTURE,
        fullPage: true,
      });
    const grips = one.locator(".pw-edbar .pw-grip");
    await grips.first().dragTo(grips.nth(1));
    await one.locator(".pw-unit").nth(1).locator("img").waitFor();
    await tap(one, "Сохранить черновик");
    await one.getByText("Сохранено · версия 4").waitFor();
    await tap(one, "Опубликовать");
    await tap(one, "История версий");
    await tap(one, "Восстановить в черновик");
    await one.getByText("Сохранено · версия 5").waitFor();
    assert.equal(await one.locator(".pw-unit .pw-shot img").count(), 0);
    const sharedAssets = await bundle(business, orders);
    const dashboard = await open(390, sharedAssets);
    await require("./apps-orders-browser.cjs")(dashboard, "New");
    await require("./apps-management-browser.cjs")(dashboard, "New");
    await require("./apps-management-browser.cjs").concurrent(
      await open(390, sharedAssets),
      await open(320, sharedAssets),
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
};
module.exports.bundle = bundle;
module.exports.html = html;
