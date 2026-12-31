const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { validateDesign } = require("../lib/appDesign.server.ts");
test("App design accepts only typed blocks and authorized media IDs", () => {
  const block = { kind: "cover", text: "Весна", media: "asset" };
  const page = { title: "Главная", blocks: [block] };
  const doc = { version: 1, theme: "clay", menu: true, pages: [page] };
  const parse = (d) => validateDesign(JSON.stringify(d), new Set(["asset"]));
  assert.deepEqual(parse(doc), doc);
  for (const patch of [
    { html: "<script>" },
    { menu: "true" },
    { theme: "url(x)" },
    { accent: "url(https://evil)" },
    { catalog: 1 },
    { pages: [{ ...page, label: "<b>" }] },
    { pages: [{ ...page, hidden: "false" }] },
    { pages: Array(13).fill(page) },
    { pages: [] },
    { pages: [{ ...page, blocks: Array(33).fill(block) }] },
  ])
    assert.throws(() => parse({ ...doc, ...patch }));
  for (const patch of [
    { media: "foreign" },
    { media: "//evil" },
    { media: "https://bad" },
    { kind: "script" },
    { kind: "slide", media: "https://bad" },
    { kind: "image", media: "data:evil" },
    { kind: "product", product: "other" },
    { kind: "section", text: "<iframe>" },
    { kind: "image", onload: "evil" },
    { text: "<img src=x>" },
    { text: "javascript:alert(1)" },
    { onClick: "eval" },
    { kind: "text" },
    { text: "a".repeat(161) },
  ])
    assert.throws(() =>
      parse({ ...doc, pages: [{ ...page, blocks: [{ ...block, ...patch }] }] }),
    );
});

test("Storefront collections accept scoped items and reject invalid layouts and nested references", () => {
  const group = {
    type: "products",
    items: [{ id: "tea" }],
    hideTitle: true,
    layout: "rail",
    size: 0,
  };
  const parse = (patch = {}, kind = "section") =>
    validateDesign(
      JSON.stringify({
        version: 1,
        theme: "ocean",
        menu: true,
        pages: [
          {
            title: "Обзор",
            blocks: [{ kind, text: "Акции", group: { ...group, ...patch } }],
          },
        ],
      }),
      new Set(["asset"]),
      new Set(["tea"]),
    );
  parse();
  parse({ type: "services", layout: "grid", size: 2 });
  parse({
    type: "slides",
    items: [{ id: "asset", caption: "Лето" }],
    ratio: 3,
  });
  for (const patch of [
    { layout: "flex" },
    { size: 3 },
    { ratio: -1 },
    { type: "unknown" },
    { items: [{ id: "foreign" }] },
    { items: [{ id: "tea", html: "custom" }] },
    { items: [{ id: "tea" }, { id: "tea" }] },
    { type: "slides", items: [{ id: "foreign" }] },
    { type: "categories", items: [{ id: "javascript:bad" }] },
    { type: "gallery", items: [{ id: "asset", caption: "<script>" }] },
  ])
    assert.throws(() => parse(patch));
  assert.throws(() => parse({}, "text"));
});

test("Published collections keep only placed products of the right type and owned media", async () => {
  const ts = require("typescript"),
    fs = require("node:fs");
  const mod = { exports: {} };
  const code = ts.transpileModule(
    fs.readFileSync("lib/pwa.server.ts", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  new Function("exports", "require", code)(mod.exports, (key) =>
    require("../lib/" + key.slice(2) + ".ts"),
  );
  const group = (type, ...ids) => ({
    kind: "section",
    text: "Обзор",
    group: {
      type,
      layout: "rail",
      hideTitle: false,
      size: 1,
      items: ids.map((id) => ({ id })),
    },
  });
  const file = "s_11111111-1111-4111-8111-111111111111_webp";
  const blocks = [
    group("products", "sold", "ok", "service"),
    group("services", "service", "ok"),
    group("slides", file),
    group("gallery", "unknown"),
    group("products", "ok"),
  ];
  const snapshot = {
    name: "Test",
    shop: true,
    document: {
      version: 1,
      theme: "ocean",
      catalog: false,
      menu: true,
      pages: [{ title: "Обзор", blocks }],
    },
    products: [
      { id: "ok", name: "A", price: 200 },
      { id: "service", item_type: "service", name: "B", price: 300 },
      { id: "other", name: "C", price: 500 },
    ],
  };
  const view = await mod.exports.published(
    { enabled: true, business: "biz", app: "app" },
    async () => [snapshot],
    [
      {
        id: file,
        url: "/pwa51/files/biz/" + file,
        business: "biz",
        kind: "image",
      },
    ],
  );
  assert.deepEqual(
    view.products.map((x) => x.id),
    ["ok", "service"],
  );
  assert.deepEqual(
    view.design.pages[0].blocks.map((x) => x.group.items.map((it) => it.id)),
    [["ok"], ["service"], [file], ["ok"]],
  );
  assert.deepEqual(
    view.assets.map((a) => a.id),
    [file],
  );

  const icon = "s_22222222-2222-4222-8222-222222222222_webp";
  const otherIcon = "s_33333333-3333-4333-8333-333333333333_webp";
  const asset = (id, business) => ({ id, business, url: "/pwa51/files/" + business + "/" + id, kind: "image" });
  const binding = { enabled: true, business: "biz", app: "app" };
  const profile = { logo: file, pwaIcon: icon, pwaShortName: "Приложение", brandColor: "#125F83" };
  const customized = await mod.exports.published(binding, async () => [{ ...snapshot, profile }],
    [asset(file, "biz"), asset(icon, "biz"), asset(otherIcon, "other")]);
  assert.equal(mod.exports.appIcon(customized).id, icon);
  const base = "/apps/app";
  const oldManifest = mod.exports.appManifest(base, view);
  const next = mod.exports.appManifest(base, customized);
  for (const key of ["id", "scope", "start_url"]) assert.equal(next[key], oldManifest[key]);
  assert.deepEqual(next.icons, oldManifest.icons);
  assert.equal(next.short_name, "Приложение");
  assert.equal(next.theme_color, "#125F83");
  assert.equal(oldManifest.short_name, "Test");

  const scoped = await mod.exports.published(binding,
    async () => [{ ...snapshot, profile: { ...profile, pwaIcon: otherIcon } }],
    [asset(file, "biz"), asset(otherIcon, "other")]);
  assert.equal(mod.exports.appIcon(scoped).id, file);
});
test('Menu labels, category icon ownership and slide ratios',()=>{
 const group={type:'categories',layout:'rail',size:1,hideTitle:false,items:[{id:'Шины',icon:'s_safe'}]}
 const shortcuts={cart:true,catalog:false,labels:['Каталог','Корзина','Профиль']}
 const parse=()=>validateDesign(JSON.stringify({version:1,theme:'ocean',menu:true,shortcuts,pages:[{title:'Главная',blocks:[{kind:'section',text:'Категории',group}]}]}),new Set(['s_safe']))
 assert.deepEqual(parse().shortcuts,shortcuts)
 group.items[0].icon='s_foreign';assert.throws(parse)
 group.type='slides';group.items=[{id:'s_safe',ratio:2}];parse()
 group.items[0].ratio=8;assert.throws(parse)
 group.items[0].ratio=1;shortcuts.labels[0]='<img>';assert.throws(parse)
})
