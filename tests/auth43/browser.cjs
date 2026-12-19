const assert = require("node:assert/strict");
const sleep = (n) => new Promise((r) => setTimeout(r, n));
module.exports = async (q, origin) => {
  const b = await require("playwright-core").chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: [
      "--no-sandbox",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
    ],
  });
  try {
    const device = () =>
      b.newContext({
        ignoreHTTPSErrors: true,
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        reducedMotion: "reduce",
      });
    const d = await device(),
      other = await device();
    const page = async (ctx = d) => {
      const p = await ctx.newPage();
      p.setDefaultTimeout(20000);
      p.on("pageerror", (e) => console.error(e.message.slice(0, 140)));
      return p;
    };
    const p = await page(),
      tab = await page(),
      mobile = await page(other);
    const visit = async (p, k) => {
      await p.bringToFront();
      await p.goto(origin + "/auth43/" + k);
      await p.getByText("Проверяем вход…").waitFor({ state: "hidden" });
    };
    const shot = async (name) => {
      await p.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect.getTiming().iterations === 1)
            .map((a) => a.finish()),
        ),
      );
      await sleep(320);
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.AUTH43_SHOTS === "1")
        await p.screenshot({
          animations: "disabled",
          path: "docs/auth43/" + name + ".png",
        });
    };
    const btn = (p, t) => p.getByRole("button", { name: t, exact: true });
    const open = async (p, k) => {
      await visit(p, k);
      if (!["os", "app"].includes(k))
        await p.getByRole("button", { name: /Войти в / }).click();
      await btn(p, "Получить код").waitFor();
    };
    const login = async (p, k, email, save = false) => {
      await open(p, k);
      if (save) await shot(k);
      await p.getByLabel("Электронная почта").fill(email + "@example.org");
      await btn(p, "Получить код").click();
      await p.locator(".hint").click();
      await btn(p, "Подтвердить").click();
      await btn(p, "Выйти").waitFor();
    };
    const post = (p, k, action, args = {}, headers = {}) =>
      p.evaluate(
        async ({ k, action, args, headers }) => {
          const r = await fetch("/auth43/" + k + "/" + action, {
            method: "POST",
            headers: { "x-tiyin-csrf": "1", ...headers },
            body: JSON.stringify(args),
          });
          return { status: r.status, ...(await r.json()) };
        },
        { k, action, args, headers },
      );
    const baseline = () =>
      q(
        "select (select jsonb_agg(c) from clients c) clients,(select jsonb_agg(o) from orders o) orders,(select jsonb_agg(b order by id) from businesses b where name is null) owners",
      );
    const snap = await baseline();
    await visit(p, "");
    await shot("index");
    await login(p, "os", "newfounder", true);
    assert.equal((await post(p, "os", "check")).status, "onboarding");
    await btn(p, "Регистрация бизнеса").click();
    await shot("business");
    await p.getByPlaceholder("Название компании").fill("Пример");
    await btn(p, "Создать тестовый бизнес").click();
    await btn(p, "Получить код").waitFor();
    await sleep(1700);
    await login(p, "os", "newfounder");
    assert.equal((await post(p, "os", "check")).status, "owner");
    await btn(p, "Выйти").click();
    await btn(p, "Получить код").waitFor();
    await login(p, "os", "owner");
    assert.equal((await post(p, "os", "check")).status, "owner");
    console.log("PASS new entrepreneur, fresh owner proof, existing owner");
    const keys = ["os", "app", "coffee", "bakery", "studio"];
    const all = async () =>
      Promise.all(keys.map(async (k) => (await post(p, k, "check")).status));
    assert.deepEqual(await all(), ["owner", 403, 403, 403, 403]);
    for (const k of keys.slice(1)) {
      await sleep(1650);
      await login(p, k, "buyer", true);
    }
    const expected = ["owner", "customer", "pending", "pending", "pending"];
    assert.deepEqual(await all(), expected);
    await visit(p, "");
    await p.locator(".row>svg.lucide-check").nth(4).waitFor();
    await shot("sessions");
    assert.equal((await post(p, "coffee", "business")).status, 403);
    assert.equal(
      (await post(p, "app", "check", {}, { authorization: "Bearer rejected" }))
        .status,
      403,
    );
    const id = await q("select id from tiyin_auth.customers");
    assert.equal(id.length, 1);
    await visit(p, "coffee");
    await p.reload();
    await btn(p, "Выйти").waitFor();
    await visit(tab, "coffee");
    await Promise.all([p, tab].map((t) => btn(t, "Обновить сессию").click()));
    await sleep(400);
    for (const t of [p, tab]) {
      await btn(t, "Выйти").waitFor();
      assert.equal((await post(t, "coffee", "check")).status, "pending");
    }
    await sleep(1600);
    await login(mobile, "coffee", "buyer");
    await btn(p, "Выйти").click();
    await p.getByRole("button", { name: /Войти в / }).waitFor();
    expected[2] = 403;
    assert.deepEqual(await all(), expected);
    assert.equal((await post(mobile, "coffee", "check")).status, "pending");
    console.log("PASS 5 spaces, reload, tabs and second device", expected);
    for (const i of [0, 1, 3, 4]) {
      await visit(p, keys[i]);
      await btn(p, "Выйти").click();
      await btn(p, "Выйти").waitFor({ state: "hidden" });
      expected[i] = 403;
      assert.deepEqual(await all(), expected);
    }
    await sleep(1650);
    await login(p, "app", "buyer");
    assert.deepEqual(await q("select id from tiyin_auth.customers"), id);
    await q(
      "update tiyin_auth.sessions set issued_at=now()-interval '1 hour',expires_at=now()-interval '1 second' where scope='consumer'",
    );
    await p.reload();
    await btn(p, "Получить код").waitFor();
    assert.equal((await post(p, "app", "rotate")).status, 403);
    const start = async (email) =>
      post(p, "studio", "start", { email: email + "@example.org" });
    const a = await start("fresh");
    assert.ok(a.testCode);
    const proof = { state: a.state, code: a.testCode };
    for (const [t, k] of [
      [tab, "coffee"],
      [mobile, "studio"],
    ])
      assert.equal((await post(t, k, "finish", proof)).status, 403);
    const race = await Promise.all(
      [p, tab].map((t) => post(t, "studio", "finish", proof)),
    );
    assert.equal(race.filter((r) => r.ok).length, 1);
    assert.equal((await post(p, "studio", "finish", proof)).status, 403);
    const attempts = await Promise.all([start("rate"), start("rate")]);
    assert.equal(attempts.filter((r) => r.testCode).length, 1);
    const one = attempts.find((r) => r.testCode);
    for (let i = 0; i < 5; i++)
      assert.equal(
        (await post(p, "studio", "finish", { state: one.state, code: "bad" }))
          .status,
        403,
      );
    assert.equal(
      (
        await post(p, "studio", "finish", {
          state: one.state,
          code: one.testCode,
        })
      ).status,
      403,
    );
    assert.deepEqual(await baseline(), snap);
    assert.equal(
      (
        await q(
          "select * from tiyin_apps.registrations where client_id is null",
        )
      ).length,
      4,
    );
    await p.setViewportSize({ width: 320, height: 700 });
    await open(p, "coffee");
    await shot("mobile");
    await p.setViewportSize({ width: 1280, height: 850 });
    await visit(p, "");
    await shot("wide");
    console.log(
      "PASS independent logout, stable customer ID, expiry, replay, substitution, parallel OTP, lockout, data preservation",
    );
  } finally {
    await b.close();
  }
};
