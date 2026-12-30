const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { chromium } = require("playwright-core");
const sharp = require("sharp");
const { photoVariants } = require("../lib/storefrontVariants.cjs");

const base = process.env.TIYIN_MEDIA_TEST_URL || "http://127.0.0.1:3013";
const app = "/apps/837d18ac-c00f-4f45-89b4-d3d30861ec5d";
const product = { id: "product", name: "Тестовое фото", price: 700, available: true, categoryId: "", icon: "" };
const settings = { background: "#fff", accent: "#db4545", padding: 8, gap: 12, nav: "floating", navLabels: true, header: "compact", search: true };
const group = { id: "first", kind: "product", title: "Товары", ids: [product.id], visible: true, layout: "grid", size: "M", radius: 12, ratio: "1:1", gap: 8 };

async function main() {
  const width = 2400, height = 1800;
  const pixels = Buffer.alloc(width * height * 3);
  let grainSeed = 12345;
  for (let i = 0; i < pixels.length; i += 3) {
    const x = (i / 3) % width, y = Math.floor(i / 3 / width);
    grainSeed = (Math.imul(grainSeed, 1664525) + 1013904223) >>> 0;
    const grain = grainSeed % 44;
    pixels[i] = Math.round(x / width * 170) + grain;
    pixels[i + 1] = Math.round(y / height * 135) + grain;
    pixels[i + 2] = 110 + grain;
  }
  const original = await sharp(pixels, { raw: { width, height, channels: 3 } }).jpeg({ quality: 94 }).toBuffer();
  const [small, large] = await photoVariants(original);
  const files = { "/original.jpg": original, "/600.webp": small.bytes, "/1600.webp": large.bytes };
  const media = createServer((req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    const content = files[path];
    if (!content) { res.writeHead(404).end(); return; }
    res.writeHead(200, {
      "Content-Type": path.endsWith(".jpg") ? "image/jpeg" : "image/webp",
      "Content-Length": content.length,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Timing-Allow-Origin": "*",
    });
    // Pace media explicitly so the loopback request has a reproducible bottleneck.
    const chunk = 16 * 1024;
    let offset = 0;
    const timer = setInterval(() => {
      const end = Math.min(content.length, offset + chunk);
      res.write(content.subarray(offset, end));
      offset = end;
      if (offset === content.length) {
        clearInterval(timer);
        res.end();
      }
    }, 30);
    res.on("close", () => clearInterval(timer));
  });
  await new Promise((resolve) => media.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + media.address().port;
  const browser = await chromium.launch({ executablePath: process.env.TIYIN_CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox"] });
  try {
    for (const optimized of [false, true]) {
      const page = await browser.newPage({
        viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: "block",
      });
      try {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Network.enable");
        await cdp.send("Network.emulateNetworkConditions", {
          offline: false, latency: 90, downloadThroughput: 375000, uploadThroughput: 150000,
        });
        let requestMode = optimized ? "optimized" : "legacy";
        const variants = optimized ? { [origin + "/original.jpg"]: {
          small: { url: origin + "/600.webp", width: 600 }, large: { url: origin + "/1600.webp", width: 1600 },
        } } : undefined;
        let checkedValidator = false;
        await page.route("**/*", async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          if (url.origin === origin && url.pathname === "/retry.jpg" && url.searchParams.has("retry")) {
            return route.fulfill({ body: original, contentType: "image/jpeg" });
          }
          if (url.origin === origin) return route.continue();
          if (url.origin !== base) return route.abort();
          if (url.pathname !== app + "/view") return request.method() === "GET" ? route.continue() : route.abort();
          const etag = '"' + requestMode + '"';
          if (request.headers()["if-none-match"] === etag) {
            checkedValidator = true;
            return route.fulfill({ status: 304, headers: { etag } });
          }
          const image = requestMode === "retry" ? "/retry.jpg" : "/original.jpg";
          return route.fulfill({ headers: { etag }, json: {
            name: "Тест", shop: false, design: {}, products: [], scope: { app: app.split("/").at(-1), business: "fixture" },
            blocksStudio: {
              plan: { settings, blocks: [group, ...Array.from({ length: 5 }, (_, i) => ({ ...group, id: "rail-" + i })),
                { ...group, id: "banner", title: "Видео", kind: "banner", ids: ["video"], autoplay: true }] },
              storefront: {
                company: { name: "Тест", logo: "T" }, products: [{ ...product, images: [origin + image], optimized: variants }],
                categories: [], services: [], socials: [], media: [{ id: "video", name: "Видео", image: "", video: origin + "/banner.mp4" }],
              },
            },
          } });
        });
        const started = Date.now();
        await page.goto(base + app, { waitUntil: "domcontentloaded" });
        const image = page.locator(".item-card img").first();
        await image.waitFor();
        await page.waitForFunction(() => {
          const photo = document.querySelector(".item-card img");
          return photo?.complete && photo.naturalWidth > 0;
        });
        const imageMs = Date.now() - started;
        assert.match(await image.evaluate((node) => node.currentSrc), optimized ? /600\.webp$/ : /original\.jpg$/);
        assert.equal(await image.getAttribute("loading"), "eager");
        assert.equal(await image.getAttribute("fetchpriority"), "high");
        assert.equal(await page.locator(".item-card img").nth(2).getAttribute("loading"), "lazy");
        assert.equal(await page.locator(".block[data-kind=banner] video").getAttribute("src"), null);
        const mediaMs = await image.evaluate((node) =>
          Math.round(performance.getEntriesByName(node.currentSrc).at(-1)?.duration ?? 0));
        console.log(requestMode, "bytes=" + (optimized ? small.bytes.length : original.length),
          "first_photo_ms=" + imageMs, "media_request_ms=" + mediaMs);
        if (!optimized) continue;
        await page.locator(".photo-open").first().click();
        await page.locator(".details-photo .photo-preview").waitFor();
        await page.waitForFunction(() => {
          const image = document.querySelector(".details-photo img:last-child");
          return image?.currentSrc.endsWith("1600.webp") && image.naturalWidth > 0;
        });
        await page.getByRole("dialog").getByRole("button", { name: "Закрыть" }).click();
        await Promise.all([
          page.waitForResponse((response) => response.url().endsWith("/view") && response.status() === 304),
          page.evaluate(() => window.dispatchEvent(new Event("online"))),
        ]);
        assert(checkedValidator);
        requestMode = "retry";
        await page.evaluate(() => window.dispatchEvent(new Event("online")));
        await page.getByRole("button", { name: "Повторить загрузку фото" }).first().click();
        await page.waitForFunction(() => {
          const photo = document.querySelector(".item-card img");
          return photo?.complete && photo.naturalWidth > 0;
        });
        const video = page.locator(".block[data-kind=banner] video");
        await video.scrollIntoViewIfNeeded();
        await page.waitForFunction(() => document.querySelector(".block[data-kind=banner] video")?.src.endsWith("/banner.mp4"));
        console.log("PASS upgrade, conditional refresh, replacement, retry, visible video");
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
    media.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
