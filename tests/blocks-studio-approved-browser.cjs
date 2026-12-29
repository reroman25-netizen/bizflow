// Compare the actual ZIP preview against the Next.js Studio. Use the same
// Chromium installation and Onest font file for both servers.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { mkdirSync } = require("node:fs");

const reference = process.env.BLOCKS_APPROVED_REFERENCE;
const application = process.env.BLOCKS_APPROVED_ACTUAL;
const evidence = process.env.BLOCKS_APPROVED_EVIDENCE;
assert(reference && application);

const controls = (page, name) => page.getByRole("button", { name, exact: true });
const first = (page, selector) => page.locator(selector).first();
const visual = async (node, keys) => {
  await node.waitFor();
  return node.evaluate((el, properties) => {
    const style = getComputedStyle(el);
    return Object.fromEntries(properties.map((key) => [key, style.getPropertyValue(key)]));
  }, keys);
};

async function run() {
  if (evidence) mkdirSync(evidence, { recursive: true });
  const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] });
  const differences = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    const original = await context.newPage();
    const actual = await context.newPage();
    for (const [page, url] of [[original, reference], [actual, application]]) {
      page.setDefaultTimeout(7000);
      await page.goto(url);
      await page.evaluate(() => document.fonts.ready);
    }
    const check = async (name, selector, keys) => {
      try {
        const [expected, got] = await Promise.all([visual(first(original, selector), keys), visual(first(actual, selector), keys)]);
        assert.deepEqual(got,expected);
        console.log("PASS " + name);
      } catch (error) {
        differences.push(name);
        console.error("FAIL " + name, error.message);
      }
    };
    await check("Product Card", ".item-card", ["display", "border-radius", "background-color", "flex-direction"]);
    await check("Banner Block", ".screen .block:first-child .photo", ["aspect-ratio", "border-radius"]);
    await check("Product Block", ".collection.rail.size-M", ["display", "column-gap"]);
    await check("Category Block", ".categories button", ["background-color", "border-radius", "width"]);
    await check("Media Block", ".media-tile .photo", ["aspect-ratio", "border-radius"]);
    await check("Social Block", ".social-icon", ["width", "height", "background-color", "border-radius"]);
    await check("Info Block", ".info", ["background-color", "border-radius", "padding"]);
    await check("PWA Store", ".phone nav.floating", ["position", "border-radius", "margin-left", "padding-top"]);
    for (const page of [original, actual]) await first(page,".item-card .image-button").click();
    await check("Product Details", ".sheet.full", ["border-radius", "display", "background-color"]);
    await check("Product Details typography", ".detail-content h2", ["font-size", "font-weight", "line-height", "height"]);
    if (evidence) for (const [page,name] of [[original,"original"],[actual,"actual"]])
      await page.screenshot({ path: evidence + "/" + name + "-details.png" });
    for (const page of [original, actual]) {
      await controls(page, "Закрыть").click();
      await controls(page, "Редактировать").click();
      await controls(page, "Добавить блок").first().click();
    }
    await check("Block Library", ".library-card", ["padding", "border-radius", "background-color"]);
    if (evidence) for (const [page,name] of [[original,"original"],[actual,"actual"]])
      await page.screenshot({ path: evidence + "/" + name + "-library.png" });
    for (const page of [original, actual]) await controls(page, "Добавить Лента товаров").click();
    await check("Block Editor", ".sheet .panel", ["padding", "display", "gap"]);
    for (const page of [original, actual]) {
      await controls(page, "Закрыть").click();
      await controls(page, "Вид покупателя").click();
      await page.locator(".studio select").first().selectOption("beauty");
    }
    await check("Service Card", ".services .item-card .photo", ["aspect-ratio", "border-radius"]);
    assert.equal((await actual.locator(".studio").innerText()).includes("TIYIN Blocks Studio"), false);
    assert.deepEqual(differences, []);
  } finally {
    await browser.close();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
