const assert = require("node:assert/strict");
const { setTimeout: pause } = require("node:timers/promises");
const { chromium } = require("playwright-core");

const origin = process.env.TIYIN_MEDIA_TEST_URL || "http://127.0.0.1:3013";
const app = "/apps/837d18ac-c00f-4f45-89b4-d3d30861ec5d";

async function swipe(page, cdp, from, to) {
  const banner = await page.locator(".banner-swipe").boundingBox();
  const x = banner.x + banner.width / 2;
  const y = banner.y + banner.height / 2;
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: x + from, y }],
  });
  for (let step = 1; step <= 8; step++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + from + (to - from) * step / 8, y }],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function tap(locator, cdp) {
  const box = await locator.boundingBox();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  });
  await pause(80);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block",
    });
    let autoplay = false;
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || route.request().method() !== "GET") return route.abort();
      if (url.pathname !== app + "/view") return route.continue();
      return route.fulfill({ json: {
        name: "Тест баннера", shop: false, design: {}, products: [],
        scope: { app: app.split("/").at(-1), business: "fixture" },
        blocksStudio: {
          plan: { settings: {}, blocks: [{
            id: "banner", kind: "banner", visible: true, ids: ["photo", "video"], ratio: "21:9",
            indicator: true, bannerMode: "full", autoplay, interval: 3,
          }] },
          storefront: {
            company: { name: "Тест баннера", logo: "Т" },
            products: [], services: [], categories: [], socials: [],
            media: [
              { id: "photo", name: "Фото", image: origin + "/blocks-studio/doner.webp" },
              { id: "video", name: "Видео", image: "", video: origin + "/blocks-studio/doner.mp4" },
            ],
          },
        },
      } });
    });

    const cdp = await page.context().newCDPSession(page);
    const waitForSlide = (index, timeout = 3000) => page.waitForFunction(
      (i) => document.querySelector(".dots button.active")?.getAttribute("aria-label") === "Слайд " + i,
      index, { timeout },
    );
    await page.goto(origin + app);
    await waitForSlide(1);
    await swipe(page, cdp, 100, -100);
    await waitForSlide(2);
    assert.equal(await page.getByRole("dialog").count(), 0);
    await swipe(page, cdp, -100, 100);
    await waitForSlide(1);
    await page.reload();
    await waitForSlide(1);
    await tap(page.getByRole("button", { name: "Слайд 2" }), cdp);
    await waitForSlide(2);
    await tap(page.getByRole("button", { name: "Воспроизвести: Видео" }), cdp);
    await page.getByRole("dialog").waitFor();

    autoplay = true;
    await page.reload();
    await waitForSlide(1);
    await swipe(page, cdp, 100, -100);
    await waitForSlide(2);
    await waitForSlide(1, 4500);
    console.log("PASS mobile swipe both ways, slide buttons, video tap and autoplay after touch");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
