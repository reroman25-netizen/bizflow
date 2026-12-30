const assert = require("node:assert/strict");
const test = require("node:test");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const sharp = require("sharp");
const { photoVariants, storeVariants } = require("../lib/storefrontVariants.cjs");

test("Storefront photos are proportionally resized and immutable variants can be retried", async () => {
  const source = await sharp({ create: { width: 2400, height: 1800, channels: 3, background: "#3471ad" } })
    .jpeg().toBuffer();
  const variants = await photoVariants(source);
  assert.deepEqual(variants.map(({ suffix }) => suffix), ["w600-600.webp", "w1600-1600.webp"]);
  assert.deepEqual(await Promise.all(variants.map(async ({ bytes }) => {
    const { width, height, format } = await sharp(bytes).metadata();
    return [width, height, format];
  })), [[600, 450, "webp"], [1600, 1200, "webp"]]);

  const calls = [];
  const storage = { storage: { from(bucket) { return {
    async upload(path, bytes, options) {
      calls.push({ bucket, path, options });
      return calls.length === 1 ? { error: { status: 409 } } : {};
    },
  }; } } };
  assert.equal(await storeVariants(storage, "tiyin-media", "business/products/original.jpg", source), 2);
  assert.deepEqual(calls.map(({ path }) => path), [
    "business/products/original.v1.w600-600.webp", "business/products/original.v1.w1600-1600.webp",
  ]);
  assert(calls.every(({ options }) => options.cacheControl === "31536000" && !options.upsert));
});

test("Public manifest discovers only versioned variants and coalesces reads per business", async () => {
  const path = require.resolve("../lib/appMedia.server.ts");
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("exports", outputText)(exports);
  const { viewManifest, invalidateViewManifest } = exports;
  const stem = "11111111-1111-4111-8111-111111111111";
  const video = "22222222-2222-4222-8222-222222222222";
  let calls = 0;
  const admin = { storage: { from(bucket) { return {
    getPublicUrl(path) { return { data: { publicUrl: "https://media.example/" + bucket + "/" + path } }; },
    async list(path) {
      calls++;
      const files = path.endsWith("/products") ? [
        stem + ".jpg", stem + ".v1.w600-450.webp", stem + ".v1.w1600-1200.webp",
      ] : path.endsWith("/slides") && bucket === "tiyin-storefront-video" ? [
        video + ".mov", video + ".v1.video.mp4",
      ] : path.endsWith("/slides") ? [video + ".v1.poster.webp"] : [];
      return { data: files.map((name) => ({ name })) };
    },
  }; } } };
  const [first, concurrent] = await Promise.all([viewManifest(admin, "scope-a"), viewManifest(admin, "scope-a")]);
  assert.equal(first, concurrent);
  assert.equal(calls, 5);
  assert.equal(first.length, 2);
  assert.equal(first.find((asset) => asset.kind === "image").variants.small.width, 450);
  assert.match(first.find((asset) => asset.kind === "video").variants.poster, /tiyin-media\/scope-a\/slides\/.*\.webp$/);
  const second = await viewManifest(admin, "scope-b");
  assert.equal(calls, 10);
  assert(second.every((asset) => asset.url.includes("/scope-b/")));
  invalidateViewManifest("scope-a");
  await viewManifest(admin, "scope-a");
  invalidateViewManifest("scope-b");
  invalidateViewManifest("scope-a");
  assert.equal(calls, 15);
});
