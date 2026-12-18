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
