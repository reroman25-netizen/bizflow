// Mount the production component without preview props. Replace only session
// transport. The Request goes through the actual route and the test database.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
async function bundle(business) {
  const result = await require("esbuild").build({
    stdin: {
      contents: `
 import React from 'react'
 import {createRoot} from 'react-dom/client'
 import './components/ui/system.css'
 import './components/business-ui/design-tokens.css'
 import './components/business-ui/services.css'
 import {AppsWorkspace,useAppsWorkspace} from './app/dashboard/AppsWorkspace'
 function Harness(){
 const m=useAppsWorkspace("${business}")
 React.useEffect(()=>{m.openList()},[])
 return <div className="tiyin-business business-workspace"><main className="tb-content">
 <p className="tb-muted">Тестовая база · изолированная сессия</p>
 {m.route==='os'?<button onClick={m.openList}>Мои приложения</button>:<AppsWorkspace key={m.scope.app_id} model={m} back={()=>m.route==='list'?m.go('os'):m.back()}/>}
 {m.route==="orders"&&<p>Заказы пока не подключены.</p>}
 </main></div>
 }
 createRoot(document.getElementById('root')).render(<Harness/>)
 `,
      resolveDir: process.cwd(),
      loader: "jsx",
    },
    define: { "process.env.NODE_ENV": '"production"' },
    outfile: "ui.js",
    external: ["/apps-demo/*"],
    bundle: true,
    write: false,
    minify: true,
    jsx: "automatic",
    plugins: [
      {
        name: "fixture",
        setup(build) {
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
            contents:
              'export const getSupabaseClient=()=>({auth:{getSession:async()=>({data:{session:{access_token:"one"}}})}})',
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
module.exports = async function (api, business) {
  const assets = await bundle(business);
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const errors = [];
    async function open(width) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(4500);
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", async (route) => {
        const r = route.request(),
          url = new URL(r.url());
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
        if (assets[url.pathname])
          return route.fulfill({
            body: assets[url.pathname],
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
      await tap(p, "Редактировать");
      await tap(p, "Добавить текст");
      await p.locator("dialog input").fill(title);
      await tap(p, "Готово");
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
    await tap(one, "Публикация");
    await tap(one, "Опубликовать версию");
    await one.getByText("Сохранено · версия 3").waitFor();
    await one.locator(".ta-name").click();
    await tap(one, "Atelier");
    await one.locator(".ta-name").filter({ hasText: "Atelier" }).waitFor();
    await one.reload();
    await tap(one, "Alma");
    await one.locator("nav").getByText("Приложение", { exact: true }).click();
    await one.getByText("Новый текст", { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
};
module.exports.bundle = bundle;
module.exports.html = html;
