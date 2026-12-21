const { chromium } = require("playwright-core"),
  http = require("node:http"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const origin = process.env.TIYIN_APPS_ORIGIN,
  d = process.env.TIYIN_APPS_LOCAL_SOCKET;
assert.match(d, /^\/tmp\/a42-\w+$/);
assert.ok(process.env.TIYIN_TEST_OWNER_PASSWORD);
const title = "Alma " + crypto.randomUUID().slice(0, 6);
const gateway = require("node:https")
  .createServer(
    { key: fs.readFileSync(d + "/key"), cert: fs.readFileSync(d + "/cert") },
    (req, res) => {
      const request = http.request(
        {
          host: "127.0.0.1",
          port: 3000,
          path: req.url,
          headers: req.headers,
          method: req.method,
        },
        (r) => {
          res.writeHead(r.statusCode, r.headers);
          r.pipe(res);
        },
      );
      request.on("error", () => res.end());
      req.pipe(request);
    },
  )
  .listen(3445, "127.0.0.1");
(async () => {
  const b = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: [
      "--no-sandbox",
      "--ignore-certificate-errors",
      "--no-proxy-server",
      "--host-resolver-rules=MAP " +
        new URL(origin).hostname +
        " 127.0.0.1:3445, MAP * ~NOTFOUND",
    ],
  });
  const c = await b.newContext({
      viewport: { width: 390, height: 852 },
      ignoreHTTPSErrors: true,
    }),
    p = await c.newPage();
  p.setDefaultTimeout(4800);
  p.on("pageerror", (e) => console.log("ERR", e.message.slice(0, 135)));
  p.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname);
  });
  const click = (t) => p.getByText(t, { exact: true }).first().click(),
    see = (t) => p.getByText(t, { exact: true }).first().waitFor(),
    shot = (n) => p.screenshot({ path: d + "/" + n + ".png" });
  try {
    await p.goto(
      origin +
        "/apps/" +
        JSON.parse(fs.readFileSync(d + "/bindings")).coffee.app,
    );
    await see("Флэт уайт");
    await shot("nextcoffee");
    console.log(
      "PWA",
      await p.evaluate(async () => !!(await navigator.serviceWorker.ready)),
    );
    await p.goto(origin + "/dashboard");
    await p.waitForTimeout(900);

    await click("Продолжить по электронной почте");
    if (await p.getByText("Войти по паролю", { exact: true }).count())
      await click("Войти по паролю");
    await p.locator("[name=email]").fill("ownerapps@example.org");
    await p
      .locator("[name=password]")
      .fill(process.env.TIYIN_TEST_OWNER_PASSWORD);
    await click("Войти");
    await see("Сервисы");
    await shot("nextowner");
    await p.getByText("Сервисы", { exact: true }).last().click();
    await p.waitForTimeout(600);
    await click("Мои приложения");
    await see("Tamyr Coffee");
    await shot("nextapps");
    console.log("PASS owner");
    const base = origin + "/apps/",
      ctx = c,
      tap = (t) => p.getByText(t, { exact: true }).last().click(),
      sheet = p.locator("dialog");
    await tap("Создать приложение");
    await sheet.locator("input").fill(title);
    await tap("Создать черновик");
    await p.locator(".ta-name").waitFor();
    await p.locator(".tb-nav").getByText("Приложение", { exact: true }).click();
    await p.locator(".ta-studio-bar").getByText("Каталог").click();
    await p.getByText("Показ товаров в приложении").click();
    await sheet.getByRole("searchbox").fill("Капучино");
    await sheet.getByText("Показать", { exact: true }).first().click();
    await sheet.getByText("Скрыть", { exact: true }).first().waitFor();
    await p.getByLabel("Закрыть").click();
    await sheet.waitFor({ state: "detached" });
    await p.locator(".pw-edbar").last().getByText("Товар",{exact:true}).click();
    await p.locator("dialog").getByText("Взять из каталога").click();
    await sheet.getByText(/Капучино/).first().click();
    await sheet.getByText(/Добавить на витрину · 1/).click();
    await tap("Сохранить черновик");
    await p.getByText("Сохранено · версия 2").waitFor();
    await tap("Опубликовать");
    await tap("Опубликовать версию");
    await sheet.waitFor({ state: "detached" });
    await p.locator(".tb-nav").getByText("Управление").click();
    await tap("Ссылки и QR");
    const link = await sheet.locator("a").getAttribute("href");
    assert.ok(link.startsWith(base));
    await shot("qr");
    await p.goto(link);
    await p
      .locator(".pw-cell")
      .getByRole("button", { name: "Капучино", exact: true })
      .first()
      .click();
    await p.locator(".pc-panel .pc-main").click();
    await tap("Оформить заказ");
    await p.getByLabel("Имя", { exact: true }).fill("Гость");
    await p.getByLabel("Телефон", { exact: true }).fill("+77000000000");
    let lost = false;
    await p.route("**/checkout", async (route) => {
      if (!lost && route.request().postDataJSON().action === "confirm") {
        lost = true;
        assert.equal(new URL(route.request().url()).origin, origin);
        await route.fetch({
          url:
            "http://127.0.0.1:3000" + new URL(route.request().url()).pathname,
        });
        return route.abort();
      }
      return route.continue();
    });
    await tap("Подтвердить заказ");
    await p.getByText("Заказ принят").waitFor();
    const code = await p.locator(".pc-check strong").innerText();
    assert.ok(lost);
    console.log(
      "PASS UI create, catalog, publish, QR, guest lost response",
      code,
    );
    const manifest = await (
      await ctx.request.get(
        "http://127.0.0.1:3000" +
          new URL(link).pathname +
          "/manifest.webmanifest",
      )
    ).json();
    assert.equal(manifest.name, title);
    assert.equal(manifest.start_url, new URL(link).pathname);
    for (const icon of manifest.icons)
      assert.ok(
        (await ctx.request.get("http://127.0.0.1:3000" + icon.src)).ok(),
      );
    await p.goto(origin + "/dashboard");
    await p.locator(".tb-nav").getByText("Сервисы").click();
    await p.locator(".service-tile").getByText("Мои приложения").click();
    await p
      .getByLabel("Открыть " + title)
      .last()
      .click();
    await p.locator(".tb-nav").getByText("Заказы").click();
    const card = p.locator(".ui-order").filter({ hasText: code });
    await card.waitFor();
    await shot("app-orders");
    console.log("PASS owner orders");
    p.on("dialog", (d) => d.accept());
    const patch = () =>
      p.waitForResponse(
        (r) =>
          r.url().includes("/rest/v1/orders") &&
          r.request().method() === "PATCH",
      );
    let result = patch();
    await card.locator("select").last().selectOption("in_progress");
    assert.ok((await result).ok());
    result = patch();
    const award = p.waitForResponse(
      (r) => r.url().endsWith("/cashback") && r.request().method() === "POST",
    );
    await card.getByText("Подтвердить наличные").click();
    assert.ok((await result).ok());
    assert.ok((await award).ok());
    await p.waitForTimeout(650);
    result = patch();
    await card.locator("select").last().selectOption("done");
    assert.ok((await result).ok());
    await p.waitForTimeout(400);
    await shot("nextcomplete");
    await p.goto(link);
    await p.locator(".pc-cart").click();
    await tap("Последний заказ");
    await p.getByText(/Выполнен · Оплачен/).waitFor();
    console.log("PASS completed cash order");
  } catch (e) {
    console.error(e.name);
    process.exitCode = 1;
  } finally {
    await b.close();
    gateway.close();
  }
})();
