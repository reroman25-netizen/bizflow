const assert = require("node:assert/strict");
module.exports = async ({
  routes,
  inventory,
  get,
  query,
  call,
  req,
  a,
  b,
  entry,
  base,
}) => {
  const url = (k) => base + "/pwa51/" + k;
  const live = async (k) => {
    const response = await fetch(url(k + "/view"));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const v = await response.json();
    assert.doesNotMatch(
      JSON.stringify(v),
      /draft|owner_id|client_id|order_code|secret|token|settings|payment|business_id|revision|private/i,
    );
    return v;
  };
  const snapshot = async () => {
    const rows = [];
    await query("reset role");
    try {
      for (const t of ["orders", "clients", "products", "businesses"])
        rows.push(await query("select * from public." + t + " order by id"));
      return rows;
    } finally {
      await query("set role service_role");
    }
  };
  const before = await snapshot();
  const coffee = routes.get("coffee"),
    id = coffee.app;
  assert.equal(await get({ ...coffee, business: b }), null);
  const notFound = async (path) =>
    assert.equal((await fetch(url(path))).status, 404, path);
  for (const path of [
    "coffee/view?draft=true",
    "coffee/draft",
    "coffee/view?business=" + b,
    "editor",
    "ui.js",
    id + "/view",
    "shop/view?app=" + id,
  ])
    await notFound(path);
  assert.equal(
    (
      await fetch(base + "/pwa51/api/dashboard/apps?action=draft&id=" + id, {
        headers: { authorization: "Bearer one" },
      })
    ).status,
    404,
  );
  coffee.enabled = false;
  await notFound("coffee/view");
  coffee.enabled = true;
  const draft = await req("create", { name: "Ш".repeat(40), shop: false });
  routes.set("draft", { ...coffee, app: draft.id });
  await notFound("draft/view");
  await req("publish", { id: draft.id, expected: 1 });
  assert.equal((await live("draft")).design.pages[0].blocks.length, 0);
  const original = await live("coffee");
  const alien = inventory.find((f) => f.id === original.profile.logo);
  alien.business = b;
  assert.ok(!(await live("coffee")).profile.logo);
  alien.business = a;
  const bad = structuredClone(original.design);
  for (const value of [
    "<img onerror=x>",
    "javascript:alert(1)",
    "https://external.invalid",
  ]) {
    bad.pages[0].blocks[0].text = value;
    assert.equal(
      (await call("save", { id, expected: 3, document: bad })).status,
      422,
    );
  }
  console.log(
    "PASS scope, unlisted, inactive, draft, media, unsafe text and private data",
  );
  const browser = await require("playwright-core").chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const errors = [];
    const make = async () => {
      const page = await browser.newPage({
        viewport: { width: 390, height: 880 },
      });
      page.setDefaultTimeout(6000);
      page.on("pageerror", (e) => {
        console.log(e.message);
        errors.push(e.message);
      });
      return page;
    };
    const p = await make(),
      e = await make();
    const shot = async (page, name) => {
      if (process.env.PWA51_SHOTS)
        await page.screenshot({
          path: "docs/pwa51/" + name + ".png",
          animations: "disabled",
        });
    };
    const tap = (page, s) => page.getByText(s, { exact: true }).last().click();
    const fit = async (page) =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        page.url(),
      );
    const visit = async (k) => {
      await p.goto(url(k));
      await p.locator(".pw").waitFor();
    };
    await visit("draft");
    await fit(p);
    await p.getByText("На странице пока нет материалов").waitFor();
    routes.delete("draft");
    for (const [slug] of routes) {
      const view = await live(slug);
      for (const width of [320, 390, 768, 1280]) {
        await p.setViewportSize({ width, height: 880 });
        await p.emulateMedia({ colorScheme: width === 768 ? "dark" : "light" });
        await visit(slug);
        await p.locator("header").getByText(view.name).waitFor();
        assert.equal(
          await p.locator(".pw-nav").count(),
          Number(view.design.menu),
        );
        assert.equal(
          await p
            .locator("button")
            .filter({ hasText: /Опубликовать|Редактировать/ })
            .count(),
          0,
        );
        await fit(p);
        await p.waitForFunction(() =>
          [...document.images].every((i) => i.complete && i.naturalWidth),
        );
        if (slug === "info")
          await p.waitForFunction(
            () => document.querySelector("video")?.readyState >= 1,
          );
        if (width === 390 || width === 768) await shot(p, slug + "-" + width);
      }
      await p.reload();
      await p.locator(".pw").waitFor();
      await e.goto(base + entry);
      await tap(e, view.name);
      await e.locator("nav").getByText("Приложение", { exact: true }).click();
      await e.locator(".pw header img").waitFor();
      if (view.shop) await e.locator(".pw-list strong").first().waitFor();
      await e
        .locator(".ta-studio-bar")
        .evaluate((el) => el.scrollIntoView({ block: "start" }));
      await e.waitForTimeout(350);
      await fit(e);
      await shot(e, slug + "-editor");
      await e.getByLabel("Клиентский предпросмотр").click();
      const preview = e.locator("dialog .pw");
      await preview.waitFor();
      const content = (loc) => loc.evaluate((n) => n.textContent.replace(/Профиль/g,""));
      assert.equal(
        await content(preview),
        await content(p.locator(".pw")),
        slug,
      );
      if (view.shop) {
        await p.locator(".pw-nav button").nth(1).click();
        await p.getByText(view.profile.address).waitFor();
        await p.locator(".pw-nav button").first().click();
        await p.locator(".pw-tabs button").last().click();
        assert.equal(await p.locator(".pw-list .pw-row").count(), 1);
      }
      await p.locator(".pw-about").click();
      await p.locator("dialog").getByText(view.profile.hours).waitFor();
      console.log("PASS", slug, "preview and public, 320 390 768 1280");
    }
    await p.route("**/files/**", (r) => r.abort());
    await visit("info");
    await p.waitForFunction(
      () => document.querySelectorAll(".pw-missing").length >= 2,
    );
    await p.unroute("**/files/**");
    await e.goto(base + entry);
    await tap(e, original.name);
    await e.locator("nav").getByText("Приложение", { exact: true }).click();
    await e.locator(".pw-title").first().click();
    await e.locator("dialog input").fill("Черновая строка");
    await tap(e, "Готово");
    await tap(e, "Сохранить черновик");
    await e.getByText("Сохранено · версия 4").waitFor();
    assert.deepEqual(await live("coffee"), original);
    await tap(e, "Опубликовать");
    await tap(e, "Опубликовать версию");
    await e.getByText("Сохранено · версия 5").waitFor();
    await visit("coffee");
    await p.getByText("Черновая строка").waitFor();
    const next = structuredClone(original.design);
    next.menu = false;
    next.theme = "ocean";
    next.accent = "#234567";
    next.pages[0].blocks.reverse();
    next.pages.push({
      title: "Новая страница",
      blocks: [{ kind: "text", text: "Ж".repeat(160) }],
    });
    assert.deepEqual(
      (
        await Promise.all(
          [1, 2].map(() => call("save", { id, expected: 5, document: next })),
        )
      )
        .map((x) => x.status)
        .sort(),
      [200, 409],
    );
    await req("publish", { id, expected: 6 });
    assert.deepEqual((await live("coffee")).design, next);
    await p.reload();
    await p.locator(".pw select").selectOption("2");
    await fit(p);
    assert.equal(await p.locator("nav").count(), 0);
    const history = await req("history", { id, revision: 3 });
    await req("save", { id, expected: 7, document: history.document });
    assert.deepEqual((await live("coffee")).design, next);
    await req("publish", { id, expected: 8 });
    assert.deepEqual(await live("coffee"), original);
    assert.deepEqual(await snapshot(), before);
    const ids = original.products.map((p) => p.id);
    await req("arrange", {
      id,
      expected: ids,
      selected: ids.slice(1).reverse(),
    });
    assert.deepEqual(
      (await live("coffee")).products.map((p) => p.id),
      ids.slice(1).reverse(),
    );
    await req("arrange", {
      id,
      expected: ids.slice(1).reverse(),
      selected: ids,
    });
    assert.deepEqual(await live("coffee"), original);
    const first = original.products[0].id;
    await query("reset role");
    await query("update public.products set is_available=false where id=$1", [
      first,
    ]);
    await query("set role service_role");
    assert.ok(!JSON.stringify(await live("coffee")).includes(first));
    assert.equal((await live("shop")).products.length, 3);
    assert.deepEqual(errors, []);
    console.log(
      "PASS reload, broken media, real editor, save, publish, conflict, pages, order, theme, restore, unchanged records, unavailable product",
    );
  } finally {
    await browser.close();
  }
};
