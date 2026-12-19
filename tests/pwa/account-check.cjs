const assert = require("node:assert/strict");
module.exports = async ({ q, origin, x }) => {
  const browser = await require("playwright-core").chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 850 },
    hasTouch: true,
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(7000);
  const visit = async (key) => {
    await p.goto(origin + "/pwa51/" + key);
    await p.locator(".pw header").waitFor();
  };
  const click = async (name) =>
    p.getByRole("button", { name, exact: true }).click();
  const see = async (text) => p.getByText(text).first().waitFor();
  const shot = async (key) => {
    await p.waitForTimeout(450);
    await p.screenshot({ path: "docs/pwa53/" + key + ".png" });
  };
  const start = async (email = "demo@example.org") => {
    await p.getByLabel("Электронная почта").fill(email);
    await click("Получить код");
    await see("Тестовая почта");
  };
  const finish = async () => {
    await p.getByText("Тестовая почта").click();
    await click("Подтвердить");
  };
  const snapshot = async () =>
    Promise.all(
      ["clients", "orders", "cashback_transactions"].map((t) =>
        q("select * from " + t + " order by 1"),
      ),
    );
  const before = await snapshot();
  try {
    await visit("coffee");
    await p
      .locator(".pw-list")
      .getByRole("button", { name: "Флэт уайт", exact: true })
      .click();
    await p.locator(".pc-panel .pc-main").click();
    await click("Вернуться в каталог");
    await click("Профиль");
    await see("Получить код");
    await shot("guest");
    assert.ok(await p.getByText(/Войти через Google/).isDisabled());
    await start();
    const wrong = (await p.getByText("Тестовая почта").innerText()).includes(
      "111111",
    )
      ? "222222"
      : "111111";
    await p.getByLabel("Код из письма").fill(wrong);
    await click("Подтвердить");
    await see("Неверный");
    await p.waitForTimeout(1800);
    const sent = p.waitForResponse((r) => r.url().endsWith("/start"));
    await click("Отправить код повторно");
    assert.equal((await sent).status(), 200);
    await finish();
    await see("TC-204");
    await see("TC-205");
    await shot("coffee");
    assert.match(await p.locator(".buyer-balance").innerText(), /3\s?500/);
    assert.doesNotMatch(
      await p.locator(".buyer").innerText(),
      /TB-|FS-|Telegram|TIYIN ID/,
    );
    const forbidden = await ctx.request.post(
      origin + "/auth43/pwa-coffee/buyer",
      {
        headers: { origin, "x-pwa-app": "wrong", "x-tiyin-csrf": "1" },
        data: { operation: "overview" },
      },
    );
    assert.equal(forbidden.status(), 403);
    await visit("bakery");
    await click("Профиль");
    await start();
    await finish();
    await see("Подключить профиль");
    await click("Подключить профиль");
    await see("Войдите повторно");
    await p.waitForTimeout(1700);
    await start();
    await finish();
    await see("TB-451");
    await see("Бонусная программа отключена");
    assert.doesNotMatch(await p.locator(".buyer").innerText(), /TC-|FS-/);
    await click("Выйти");
    await see("Вы вышли");
    await visit("coffee");
    await click("Корзина · 1");
    await click("Вернуться в каталог");
    await click("Профиль");
    await see("TC-204");
    await q(
      "update tiyin_auth.sessions set issued_at=now()-interval '1 hour',expires_at=now()-interval '1 minute' where app_id=$1",
      [x],
    );
    await p.evaluate(() => window.dispatchEvent(new Event("focus")));
    await see("Сессия истекла");
    await visit("info");
    assert.equal(await p.locator("nav").count(), 0);
    await click("Профиль");
    await start("newbuyer@example.org");
    await finish();
    await see("Подтверждённой связи");
    await shot("pending");
    await p.setViewportSize({ width: 320, height: 700 });
    await p.emulateMedia({ colorScheme: "dark" });
    await visit("coffee");
    await click("Профиль");
    await start("empty@example.org");
    await finish();
    await see("Заказов пока нет");
    assert.match(await p.locator(".buyer-balance strong").innerText(), /^0/);
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth <= 320),
      true,
    );
    await shot("empty");
    await click("Выйти");
    await see("Вы вышли");
    await p.clock.install();
    const challenge = p.waitForResponse((r) => r.url().endsWith("/start"));
    await start("expire@example.org");
    const testCode = (await p.getByText("Тестовая почта").innerText()).match(
      /\d{6}/,
    )[0];
    await q(
      "update tiyin_auth.attempts set created_at=now()-interval '4 minutes' where email='expire@example.org'",
    );
    const { state } = await (await challenge).json();
    const late = await ctx.request.post(origin + "/auth43/pwa-coffee/finish", {
      headers: { origin, "x-pwa-app": x, "x-tiyin-csrf": "1" },
      data: { state, code: testCode },
    });
    assert.equal(late.status(), 403);
    await p.clock.fastForward(181000);
    await see("Срок действия кода истёк");
    assert.equal(await p.getByText("Подтвердить", { exact: true }).count(), 0);
    assert.equal(await p.getByText(testCode, { exact: false }).count(), 0);
    await visit("salon");
    assert.equal(await p.getByLabel("Профиль").count(), 0);
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(errors, []);
    console.log(
      "PASS PWA53 guest cart, OTP, resend, two scopes, link, logout, expiry, pending, read-only",
    );
  } catch (e) {
    console.error(
      errors,
      (await p.locator("body").innerText())
        .slice(-490)
        .replace(/\d{6}/g, "***"),
    );
    throw e;
  } finally {
    await browser.close();
  }
};
