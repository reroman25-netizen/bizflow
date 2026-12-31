const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { setTimeout: pause } = require("node:timers/promises");
const { chromium, webkit, devices } = require("playwright-core");
const sharp = require("sharp");

const origin = process.env.TIYIN_MEDIA_TEST_URL || "http://127.0.0.1:3013";
const app = "/apps/837d18ac-c00f-4f45-89b4-d3d30861ec5d";
const photo = (id) => ({ id, name: id, image: origin + "/qa-media/" + id + ".svg" });
const video = (id, poster = true) => ({
  id, name: id, image: "", video: origin + "/qa-media/" + id + ".mp4",
  optimized: poster ? { poster: origin + "/qa-media/" + id + "-poster.svg" } : undefined,
});
const palette = {
  "first.svg": "#d83232",
  "second.svg": "#234ed8",
  "first-poster.svg": "#d83232",
  "second-poster.svg": "#234ed8",
};
const railSelector = ".banner-rail";
const isWebKit = process.env.TIYIN_TEST_WEBKIT === "1";

async function swipe(page, cdp, xDistance, yDistance = 0, midway) {
  if (!cdp) {
    const current = Number((await page.locator(".dots .active").getAttribute("aria-label")).split(" ").at(-1));
    await page.getByRole("button", { name: "Слайд " + (3 - current) }).click();
    return;
  }
  const box = await page.locator(".banner-window").boundingBox();
  const x = box.x + box.width / 2 - xDistance / 2;
  const y = box.y + box.height / 2 - yDistance / 2;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let step = 1; step <= 8; step++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + xDistance * step / 8, y: y + yDistance * step / 8 }],
    });
    await pause(18);
    if (step === 4 && midway) await midway();
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function frameColor(page, selector) {
  const element = page.locator(selector);
  const image = await sharp(await element.screenshot()).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = image.info;
  const at = (Math.floor(height / 2) * width + Math.floor(width / 2)) * channels;
  return [...image.data.subarray(at, at + 3)];
}

async function main() {
  const clip = execFileSync("ffmpeg", [
    "-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=c=0x20b550:s=320x144:r=15",
    "-t", "1", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p",
    "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1",
  ]);
  const browser = isWebKit ? await webkit.launch() : await chromium.launch({
    executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext({ ...devices["iPhone 13"], serviceWorkers: "block" });
  try {
    const page = await context.newPage();
    const cdp = isWebKit ? null : await context.newCDPSession(page);
    const requested = new Set();
    let fixture = {};
    let videoGate;
    let releaseVideo;
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || request.method() !== "GET") return route.abort();
      if (url.pathname.startsWith("/qa-media/")) {
        const path = url.pathname.split("/").at(-1);
        requested.add(path);
        if (palette[path]) return route.fulfill({
          contentType: "image/svg+xml",
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="180"><path fill="${palette[path]}" d="M0 0H420V180H0Z"/></svg>`,
        });
        if (path === "second.mp4") await videoGate;
        const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers().range || "");
        if (!range) return route.fulfill({ contentType: "video/mp4", body: clip });
        const start = Number(range[1]);
        if (start >= clip.length) return route.fulfill({ status: 416, headers: { "Content-Range": `bytes */${clip.length}` } });
        const end = Math.min(range[2] ? Number(range[2]) : clip.length - 1, clip.length - 1);
        return route.fulfill({
          status: 206,
          headers: { "Content-Range": `bytes ${start}-${end}/${clip.length}`, "Accept-Ranges": "bytes" },
          contentType: "video/mp4",
          body: clip.subarray(start, end + 1),
        });
      }

      if (url.pathname !== app + "/view") return route.continue();
      return route.fulfill({ json: {
        name: "Тест баннера", shop: false, design: {}, products: [],
        scope: { app: app.split("/").at(-1), business: "fixture" },
        blocksStudio: {
          plan: { settings: {}, blocks: [{
            id: "banner", kind: "banner", visible: true, ids: fixture.media.map((m) => m.id), ratio: "21:9",
            indicator: true, bannerMode: "full", autoplay: fixture.autoplay ?? false, interval: fixture.interval ?? 7,
          }] },
          storefront: {
            company: { name: "Тест баннера", logo: "Т" },
            products: [], services: [], categories: [], socials: [], media: fixture.media,
          },
        },
      } });
    });

    const open = async (options) => {
      fixture = options;
      releaseVideo?.();
      releaseVideo = undefined;
      videoGate = options.slow ? new Promise((resolve) => { releaseVideo = resolve; }) : undefined;
      requested.clear();
      await page.goto(origin + app);
      await page.locator(railSelector).waitFor();
    };
    const visible = page.locator(".banner-slide:not([aria-hidden])");
    const waitForSlide = (index) => page.waitForFunction(
      (i) => document.querySelector(".dots button.active")?.getAttribute("aria-label") === "Слайд " + i,
      index,
    );
    const decoded = () => visible.locator(".banner-video[data-ready] video").waitFor();
    const artwork = () => visible.locator(".banner-artwork[data-ready]").waitFor();
    const waitForPlayback = () => page.waitForFunction(() => {
      const video = document.querySelector(".banner-slide:not([aria-hidden]) video");
      return video && video.currentTime > 0 && !video.paused;
    });

    await open({ media: [video("first")], autoplay: true });
    await waitForPlayback();
    assert.equal(await page.locator(".dots").count(), 0);
    await page.evaluate(() => {
      const spacer = document.createElement("div");
      spacer.style.height = "1600px";
      document.body.append(spacer);
      window.scrollTo(0, 900);
    });
    await page.waitForFunction(() => document.querySelector(".banner-slide video").paused);
    console.log("PASS single video plays only while visible");

    await open({ media: [photo("first"), photo("second")] });
    await artwork();
    if (cdp) {
      const start = await page.locator(railSelector).evaluate((elm) => new DOMMatrixReadOnly(getComputedStyle(elm).transform).m41);
      await swipe(page, cdp, -280, 0, async () => {
        await page.waitForFunction((left) => {
          const track = document.querySelector(".banner-rail");
          return new DOMMatrixReadOnly(getComputedStyle(track).transform).m41 < left - 20;
        }, start);
        assert.equal(await page.locator(".dots .active").getAttribute("aria-label"), "Слайд 1");
      });
    } else await swipe(page, cdp, -390);
    await waitForSlide(2);
    await swipe(page, cdp, 390 * (cdp ? 0.72 : 1));
    await waitForSlide(1);
    assert.equal(await page.getByRole("dialog").count(), 0);
    if (cdp) {
      await swipe(page, cdp, -280);
      await swipe(page, cdp, 280);
      await page.waitForFunction(() => {
        const track = document.querySelector(".banner-rail");
        return Math.abs(new DOMMatrixReadOnly(getComputedStyle(track).transform).m41 + track.clientWidth) < 2;
      });
      await waitForSlide(1);
      await page.evaluate(() => {
        const spacer = document.createElement("div");
        spacer.style.height = "1600px";
        document.body.append(spacer);
      });
      await swipe(page, cdp, 0, -240);
      await page.waitForFunction(() => window.scrollY > 30);
      await waitForSlide(1);
    }
    console.log("PASS two photos, indicator follows the snap, and mobile vertical scroll stays independent");

    await open({ media: [photo("first"), video("second")], slow: true, autoplay: true, interval: 30 });
    await artwork();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.banner-artwork[data-ready]')].some((image) => image.src.includes("second-poster.svg")));
    assert.equal(requested.has("second.mp4"), false);
    await swipe(page, cdp, cdp ? -280 : -390);
    await waitForSlide(2);
    await artwork();
    assert.equal(await visible.locator(".banner-video[data-ready]").count(), 0);
    assert.deepEqual(await frameColor(page, ".banner-window"), [35, 78, 216]);
    releaseVideo();
    await waitForPlayback();
    await page.getByRole("button", { name: "Воспроизвести: second" }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForFunction(() => document.querySelector(".banner-window video").paused);
    console.log("PASS mixed slides, prepared poster with slow video, and playback dialog");

    await open({ media: [video("first", false), video("second", false)], autoplay: true, slow: true });
    await waitForPlayback();
    await page.waitForFunction(() => document.querySelector(".banner-window video").currentTime > 0);
    await swipe(page, cdp, cdp ? -280 : -390);
    await waitForSlide(2);
    assert.equal(await page.locator(".banner-window video").count(), 1);
    assert.equal(await visible.locator(".banner-video[data-ready]").count(), 0);
    const retained = await frameColor(page, ".banner-window");
    assert(retained[1] > retained[0] * 2 && retained[1] > retained[2] * 2, retained.join(", "));
    releaseVideo();
    await waitForPlayback();
    await swipe(page, cdp, cdp ? 280 : 390);
    await waitForSlide(1);
    assert.equal(await page.locator(".banner-window video").count(), 1);
    console.log("PASS two legacy videos with no posters, last frame retained until decode, one active stream");

    await open({ media: [video("first", false), video("second", false), video("third", false)], interval: 30, autoplay: true });
    await waitForPlayback();
    await page.locator('.banner-frame[data-frame="1"][data-ready]').first().waitFor({ state: "attached" });
    assert.equal(requested.has("second.mp4"), true);
    assert.equal(requested.has("third.mp4"), false);
    assert.equal(await page.locator(".banner-window video").count(), 1);
    console.log("PASS only the next legacy video is prepared; its frame belongs to that slide");

    await open({ media: [video("first"), photo("second")], autoplay: true, interval: 1 });
    await waitForPlayback();
    await pause(1600);
    assert.equal(await page.locator(".dots .active").getAttribute("aria-label"), "Слайд 1");
    assert.equal(await visible.locator("video").evaluate((element) => element.paused), false);

    await swipe(page, cdp, cdp ? -280 : -390);
    await waitForSlide(2);
    await pause(1600);
    assert.equal(await page.locator(".dots .active").getAttribute("aria-label"), "Слайд 2");
    await swipe(page, cdp, cdp ? -280 : -390, 0, async () => {
      await page.waitForFunction(() => {
        const track = document.querySelector(".banner-rail");
        const distance = -new DOMMatrixReadOnly(getComputedStyle(track).transform).m41 / track.clientWidth;
        return distance > 2.05 && distance < 2.95 &&
          document.querySelector(".dots .active").getAttribute("aria-label") === "Слайд 2";
      });
    });
    await waitForSlide(1);
    await waitForPlayback();
    console.log("PASS playback and saved interval do not advance the carousel; swipe still loops");

    await page.setViewportSize({ width: 1366, height: 900 });
    await open({ media: [photo("first"), video("second")] });
    await page.getByRole("button", { name: "Слайд 2" }).click();
    await waitForSlide(2);
    await decoded();
    assert.equal(await visible.locator("video").count(), 1);
    await page.getByRole("button", { name: "Слайд 1" }).click();
    await waitForSlide(1);
    assert.equal(await page.locator(".banner-window video").count(), 0);
    console.log("PASS slide buttons and switching between photo and video at desktop width");
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
