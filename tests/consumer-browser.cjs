const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const base = "http://127.0.0.1:3004";
async function api(token) {
  const r = await fetch(
    base + "/api/consumer?user_id=20000000-0000-4000-8000-000000000001",
    { headers: token ? { Authorization: "Bearer " + token } : {} },
  );
  assert.match(r.headers.get("cache-control"), /no-store/);
  if (token === "invalid") return assert.equal(r.status, 401);
  assert.equal(r.status, 200);
  return r.json();
}
(async () => {
  const me = await api("fixture-buyer"),
    guest = await api(),
    other = await api("fixture-owner-b");
  await api("invalid");
  assert.deepEqual(me.balances.map((x) => x.amount).sort(), [300, 750]);
  assert.equal(me.orders.length, 3);
  assert.equal(me.chats.length, 2);
  assert(
    !/PRIVATE|REVOKED|Скрытый товар|Unlisted|98765/.test(JSON.stringify(me)),
  );
  assert.equal(other.orders.length, 1);
  assert.equal(other.orders[0].order_code, "PRIVATE");
  assert(!/TM-204|BK-114|Алия|Ваша чашка/.test(JSON.stringify(other)));
  for (const data of [guest, await api("fixture-new")])
    for (const k of ["orders", "chats", "balances"])
      assert.deepEqual(data[k], []);
  console.log(
    "PASS guest, buyer, new, other, revoked, invalid, catalog consent",
  );
  const manifest = await (
    await fetch(base + "/consumer/manifest.webmanifest")
  ).json();
  assert.equal(manifest.scope, "/consumer/");
  assert.equal(manifest.start_url, "/consumer/home");
  for (const icon of manifest.icons) {
    const image = await require("sharp")(
      Buffer.from(await (await fetch(base + icon.src)).arrayBuffer()),
    ).metadata();
    assert.equal(image.width + "x" + image.height, icon.sizes);
  }
  console.log("PASS manifest and icons");
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    for (const width of [390, 320, 768]) {
      const page = await browser.newPage({
        viewport: { width, height: width === 320 ? 600 : 844 },
        isMobile: true,
        hasTouch: true,
        reducedMotion: width === 320 ? "reduce" : "no-preference",
      });
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", (r) =>
        new URL(r.request().url()).hostname === "127.0.0.1"
          ? r.continue()
          : r.abort(),
      );
      const text = (name) => page.getByText(name, { exact: true }).first();
      const btn = (name) =>
        page.getByRole("button", { name, exact: true }).first();
      const tab = async (label) =>
        page.locator(".ui-dock").getByText(label, { exact: true }).click();
      async function shot(name) {
        await page.waitForTimeout(400);
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          name,
        );
        if (width === 390 && process.env.STORE_SHOTS)
          await page.screenshot({
            path: process.env.STORE_SHOTS + "/" + name + ".png",
          });
      }
      const close = async () => {
        await page.keyboard.press("Escape");
        await page.locator("dialog").waitFor({ state: "detached" });
      };
      await page.goto(base + "/consumer/home");
      await text("Добро пожаловать").waitFor();
      const manifest = await page
        .locator('link[rel="manifest"]')
        .getAttribute("href");
      assert.equal(manifest, "/consumer/manifest.webmanifest");
      const sw = await page.evaluate(
        async () => (await navigator.serviceWorker.ready).scope,
      );
      assert.equal(sw, base + "/consumer/");
      await tab("Профиль");
      if (width === 320) {
        await text("Создать аккаунт").click();
        await page.locator("form input").first().fill("Новый");
        await page.locator('form input[type="checkbox"]').first().check();
      } else await text("Войти").click();
      await page.locator('form input[type="email"]').fill("buyer@example.test");
      await page.locator('form input[type="password"]').fill("Test-only-12345");
      await page.locator("form button[type=submit]").click();
      await page.waitForURL("**/consumer/home");
      if (width === 320) {
        await text("Здравствуйте, Новый").waitFor();
        await tab("Чат");
        await text("Откройте компанию, чтобы начать диалог.").waitFor();
        console.log("PASS new registration 320");
        await page.close();
        continue;
      }
      await text("Здравствуйте, Алия").waitFor();
      await shot("home");

      await text("Мои бонусы").click();
      await text("300 Б").waitFor();
      await text("750 Б").waitFor();
      await close();
      await tab("Компании");
      await shot("companies");
      const star = btn("Избранное · Tamyr Studio");
      if (width === 768)
        assert.equal(await star.getAttribute("aria-pressed"), "true");
      else await star.click();
      await btn("Избранное").click();
      assert.equal(await text("Книжная полка").count(), 0);
      await btn("Все").click();
      await page.getByRole("searchbox").fill("стриж");
      await text("Стрижка").waitFor();
      await page.getByRole("searchbox").fill("");
      await btn("Все города").click();
      await page.locator("dialog").getByText("Астана").click();
      await page.locator("dialog").waitFor({ state: "detached" });
      assert.equal(await text("Tamyr Studio").count(), 0);
      await btn("Астана").click();
      await page.locator("dialog").getByText("Все города").click();
      await page.locator("dialog").waitFor({ state: "detached" });
      await tab("Чат");
      await shot("chat");
      await text("Tamyr Studio").click();
      const input = page.getByRole("textbox", { name: "Сообщение" });
      const msg = "Тест " + Date.now();
      await input.fill(msg);
      await btn("Отправить сообщение").click();
      await page
        .locator('[aria-label="Переписка"]')
        .getByText(msg, { exact: false })
        .waitFor();
      await close();
      await tab("Сервисы");
      assert.doesNotMatch(
        await page.locator("main").innerText(),
        /EARN|REWARD|разработке|задания/,
      );
      await shot("services");
      await tab("Профиль");
      await shot("profile");
      await text("История покупок").click();
      await page
        .locator("dialog")
        .getByText(/BK-114/)
        .waitFor();
      await close();
      await text("Записи").click();
      await page
        .locator("dialog")
        .getByText(/SL-021/)
        .waitFor();
      await close();
      await text("Главный экран").click();
      await btn("Бонусы ниже").click();
      await close();
      await page.reload();
      await text("Личные настройки").waitFor();
      await tab("Главная");
      await text("Здравствуйте, Алия").waitFor();
      await text("Tamyr Studio").first().waitFor();
      await tab("Компании");
      await btn("Избранное").click();
      await text("Tamyr Studio").click();
      await text("Открыть витрину").click();
      await page.waitForURL("**/fixture-tamyr");
      await text("Чашка «Туман»").waitFor();
      await page.goto(base + "/consumer/home");
      await tab("Компании");
      await btn("Недавние").click();
      await text("Tamyr Studio").waitFor();
      await tab("Профиль");
      await text("Алия").click();
      await text("Выйти на этом устройстве").click();
      await text("Создать аккаунт").waitFor();
      assert.equal(await text("Алия").count(), 0);
      assert.deepEqual(errors, []);
      console.log("PASS", width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
