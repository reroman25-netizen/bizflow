const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const url =
  process.env.TIYIN_BLOCKS_URL ||
  "http://127.0.0.1:3005/design-system/blocks-studio";
const mediaOutput = process.env.TIYIN_BLOCKS_OUTPUT;
const origin = new URL(url).origin;

async function create(browser, width, options = {}) {
  const context = await browser.newContext({
    viewport: { width, height: 852 },
    isMobile: width < 768,
    hasTouch: width < 768,
    reducedMotion: "reduce",
    ...options,
  });
  await context.route("**/*", (route) => {
    const target = new URL(route.request().url());
    assert.ok(!target.hostname.includes("supabase"), target.hostname);
    return target.origin === origin ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await page
    .getByRole("button", { name: "Редактировать", exact: true })
    .waitFor();
  return { page, context, errors };
}

const firstBlock = (page, kind) =>
  page.locator(`main [data-kind="${kind}"]`).first();
const edit = (page) =>
  page.getByRole("button", { name: "Редактировать", exact: true }).click();
const demo = (page, name) =>
  page
    .getByRole("combobox", { name: "Демонстрационная витрина" })
    .selectOption(name);
const show = (page, name) => page.getByRole("dialog", { name, exact: true });
async function layout(page) {
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const box = await page
    .getByRole("navigation", { name: "Меню витрины" })
    .boundingBox();
  assert(
    box &&
      box.x >= 0 &&
      box.width <= page.viewportSize().width &&
      box.y + box.height <= 852.5,
  );
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    for (const width of [320, 393, 430, 768]) {
      const { page, context, errors } = await create(browser, width);
      for (const name of ["food", "fashion", "beauty"]) {
        await demo(page, name);
        await firstBlock(
          page,
          name === "beauty" ? "service" : "product",
        ).waitFor();
        await layout(page);
        await page
          .locator("main img")
          .first()
          .evaluate((img) => img.decode());
        if (mediaOutput && width === 393) {
          await page.screenshot({
            path: mediaOutput + "/" + name + ".png",
            fullPage: true,
          });
        }
      }
      assert.deepEqual(errors, []);
      await context.close();
      console.log("PASS responsive", width);
    }

    const { page, context, errors } = await create(
      browser,
      393,
      mediaOutput && process.env.TIYIN_RECORD_VIDEO === "1"
        ? {
            recordVideo: {
              dir: mediaOutput,
              size: { width: 393, height: 852 },
            },
          }
        : {},
    );
    await demo(page, "fashion");
    await firstBlock(page, "product")
      .getByRole("button", { name: "Худи Oversize", exact: true })
      .first()
      .click();
    const details = show(page, "Худи Oversize");
    await details.waitFor();
    const add = details.getByRole("button", { name: /В корзину/ });
    assert(await add.isDisabled());
    assert(
      await details
        .getByRole("button", { name: "XL", exact: true })
        .isDisabled(),
    );
    for (const variant of ["M", "L"]) {
      if (variant === "L") {
        await firstBlock(page, "product")
          .getByRole("button", { name: "Худи Oversize", exact: true })
          .first()
          .click();
        await details.waitFor();
      }
      await details.getByRole("button", { name: variant, exact: true }).click();
      await add.click();
      await details.waitFor({ state: "hidden" });
    }
    await page
      .getByRole("navigation", { name: "Меню витрины" })
      .getByRole("button", { name: "Корзина" })
      .click();
    assert.equal(await page.locator(".cart-line").count(), 2);
    assert.deepEqual(await page.locator(".cart-line small").allTextContents(), [
      "M",
      "L",
    ]);
    await page.getByRole("button", { name: /Оформить/ }).click();
    await page
      .getByRole("status")
      .getByText(/оплата недоступны/)
      .waitFor();
    await page
      .getByRole("navigation", { name: "Меню витрины" })
      .getByRole("button", { name: "Главная" })
      .click();
    const category = firstBlock(page, "category").getByRole("button", {
      name: /Обувь/,
    });
    await category.scrollIntoViewIfNeeded();
    const previousTop = await page.evaluate(() => scrollY);
    await category.click();
    await page.getByRole("heading", { name: "Каталог" }).waitFor();
    assert.equal(await page.locator("main .item-card").count(), 1);
    await page
      .getByRole("textbox", { name: "Поиск по каталогу" })
      .fill("никогда");
    await page.getByText("Ничего не найдено").waitFor();
    await page.goBack();
    await firstBlock(page, "category").waitFor();
    await page.waitForFunction(
      (top) => Math.abs(scrollY - top) < 3,
      previousTop,
    );
    await firstBlock(page, "media").locator(".media-tile").first().click();
    const video = page.getByRole("dialog").locator("video");
    await video.evaluate((el) => el.play());
    await page.waitForFunction(
      () => document.querySelector("dialog video")?.currentTime > 0.2,
    );
    await video.evaluate((el) => el.pause());
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });

    await edit(page);
    const original = await page.locator("main [data-block-id]").count();
    await page
      .getByRole("button", { name: "Добавить блок", exact: true })
      .click();
    const library = show(page, "Добавить блок");
    await library.getByRole("textbox", { name: "Найти блок" }).fill("Сетка");
    await library.locator(".preview [data-kind=product]").waitFor();
    await library
      .getByRole("button", { name: "Добавить Сетка товаров" })
      .click();
    const editor = show(page, "Товары");
    await editor
      .getByRole("textbox", { name: "Название" })
      .fill("Сетка проверки");
    await editor
      .getByRole("combobox", { name: "Размер", exact: true })
      .selectOption("S");
    await editor
      .getByRole("checkbox", { name: "Скидка", exact: true })
      .uncheck();
    await editor.getByRole("button", { name: "Сохранить изменения" }).click();
    await editor.waitFor({ state: "hidden" });
    const all = page.locator("main [data-block-id]");
    assert.equal(await all.count(), original + 1);
    const id = await all.last().getAttribute("data-block-id");
    assert(id);
    const added = page.locator(`[data-block-id="${id}"]`);
    await added.locator(".size-S").waitFor();
    assert.equal(await added.locator(".discount").count(), 0);
    await added.getByRole("button", { name: "Вверх", exact: true }).click();
    assert.equal(await all.nth(original - 1).getAttribute("data-block-id"), id);
    await added.getByRole("button", { name: "Дублировать" }).click();
    assert.equal(await all.count(), original + 2);
    assert.notEqual(await all.last().getAttribute("data-block-id"), id);
    await all.last().getByRole("button", { name: "Удалить блок" }).click();
    await show(page, "Удалить блок?")
      .getByRole("button", { name: "Отмена" })
      .click();
    assert.equal(await all.count(), original + 2);
    await all.last().getByRole("button", { name: "Удалить блок" }).click();
    await show(page, "Удалить блок?")
      .getByRole("button", { name: "Удалить", exact: true })
      .click();
    assert.equal(await all.count(), original + 1);
    await added.getByRole("button", { name: "Скрыть" }).click();
    await page.getByRole("button", { name: "Вид покупателя" }).click();
    assert.equal(await added.count(), 0);
    await page.reload();
    await demo(page, "fashion");
    await edit(page);
    await added.getByRole("button", { name: "Показать" }).waitFor();
    await added.locator(".size-S").waitFor();

    await page.getByRole("button", { name: "Настройки витрины" }).click();
    const settings = show(page, "Настройки витрины");
    await settings
      .getByRole("combobox", { name: "Нижнее меню" })
      .selectOption("none");
    await settings
      .getByRole("combobox", { name: "Шапка" })
      .selectOption("center");
    await settings.getByRole("button", { name: "Сохранить настройки" }).click();
    await page.getByRole("button", { name: "Вид покупателя" }).click();
    assert.equal(
      await page.getByRole("navigation", { name: "Меню витрины" }).count(),
      0,
    );
    assert.equal(
      await page.locator("main header.app-header").getAttribute("data-header"),
      "center",
    );
    await demo(page, "food");
    assert.equal(
      await page.getByRole("navigation", { name: "Меню витрины" }).count(),
      1,
    );
    assert.deepEqual(errors, []);
    const videoFile = page.video();
    await context.close();
    if (videoFile) await videoFile.saveAs(mediaOutput + "/editing.webm");
    console.log(
      "PASS variant cart, video, filters, editor, persistence, independent storefronts",
    );

    const reduced = await create(browser, 393);
    const reducedBanner = firstBlock(reduced.page, "banner");
    const reducedCheck = (async () => {
      await reduced.page.waitForTimeout(5200);
      assert.equal(
        await reducedBanner
          .getByRole("button", { name: "Слайд 1", exact: true })
          .getAttribute("aria-pressed"),
        "true",
      );
      await reduced.context.close();
    })();

    const motion = await create(browser, 393, {
      reducedMotion: "no-preference",
    });
    const banner = firstBlock(motion.page, "banner");
    const second = banner.getByRole("button", { name: "Слайд 2", exact: true });
    await motion.page.waitForTimeout(3800);
    assert.equal(await second.getAttribute("aria-pressed"), "false");
    await motion.page.waitForFunction(
      () =>
        document
          .querySelector('[aria-label="Слайд 2"]')
          ?.getAttribute("aria-pressed") === "true",
    );
    const strip = banner.locator(".banner-strip");
    await motion.page.waitForFunction(() => {
      const element = document.querySelector(".banner-strip");
      return Math.abs(element.scrollLeft - element.children[1].offsetLeft) < 3;
    });
    await strip.scrollIntoViewIfNeeded();
    const box = await strip.boundingBox();
    const cdp = await motion.context.newCDPSession(motion.page);
    const y = box.y + box.height / 2;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width - 16, y }],
    });
    for (const distance of [60, 130, 200, 290]) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: box.x + box.width - distance, y }],
      });
      await motion.page.waitForTimeout(55);
    }
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await motion.page.waitForFunction(
      () =>
        document
          .querySelector('[aria-label="Слайд 3"]')
          ?.getAttribute("aria-pressed") === "true",
    );
    await motion.page.waitForTimeout(5200);
    assert.equal(
      await banner
        .getByRole("button", { name: "Слайд 3", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await motion.context.close();
    await reducedCheck;
    console.log(
      "PASS autoplay 5s, horizontal touch swipe and pause on interaction",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
