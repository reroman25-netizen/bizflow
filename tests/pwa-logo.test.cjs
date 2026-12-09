const assert = require("node:assert/strict");
const { File } = require("node:buffer");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const { createClient } = require("@supabase/supabase-js");
const sharp = require("sharp");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  return resolve.call(this, request.startsWith("@/") ? path.join(root, request.slice(2)) : request, ...args);
};
require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
};

const businessId = "11111111-1111-4111-8111-111111111111";
const objectPath = `/storage/v1/object/public/tiyin-media/${businessId}/logos/`;
const currentOrigin = "https://storage.example";
const requests = [];
let storageStatus = 200;

const supabase = createClient(currentOrigin, "synthetic-key", {
  auth: { persistSession: false },
  global: { fetch: async (url, init) => {
    requests.push({ url: new URL(url), ...init });
    return Response.json(storageStatus === 200 ? { Key: "synthetic" } : { message: "unsupported MIME type" },
      { status: storageStatus });
  } },
});
const clientPath = path.join(root, "lib/supabaseClient.ts");
require.cache[clientPath] = { id: clientPath, filename: clientPath, loaded: true, exports: {
  getSupabaseClient: () => supabase,
} };
const { uploadBusinessMedia } = require("../lib/uploadMedia.ts");
const { maxPwaLogoBytes, publicPwaLogoObjectPath } = require("../lib/pwaLogo.ts");

test("legacy logo URLs only resolve public objects belonging to their business", () => {
  assert.equal(publicPwaLogoObjectPath("https://old.example" + objectPath + "old.webp?download=1", businessId),
    objectPath + "old.webp");
  for (const url of [
    "https://old.example" + objectPath + "other%2Flogo.webp",
    "https://old.example" + objectPath.replace(businessId, "other-shop") + "logo.webp",
    "https://old.example" + objectPath.replace("/public/", "/sign/") + "logo.webp",
    "https://user:password@old.example" + objectPath + "logo.webp",
    "https://old.example" + objectPath + "%2e%2e/logo.webp",
  ]) assert.equal(publicPwaLogoObjectPath(url, businessId), null);
});

test("logo upload sends original bytes with canonical MIME and filename, regardless of WebView metadata", async () => {
  for (const [format, mime, extension, reportedType] of [
    ["png", "image/png", "png", ""],
    ["jpeg", "image/jpeg", "jpg", "image/jpg"],
    ["webp", "image/webp", "webp", "application/octet-stream"],
  ]) {
    const bytes = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#ff00ff" } })
      .toFormat(format).toBuffer();
    const file = new File([bytes], "attachment.bin", { type: reportedType });
    const result = await uploadBusinessMedia({ businessId, folder: "logos", file });
    const request = requests.at(-1);
    const filename = new URL(result.url).pathname.slice(objectPath.length);
    assert.ok(result.url.startsWith(currentOrigin + objectPath));
    assert.ok(filename.endsWith("." + extension));
    assert.equal(request.method, "POST");
    assert.equal(request.url.pathname, `/storage/v1/object/tiyin-media/${businessId}/logos/${filename}`);
    const headers = new Headers(request.headers);
    assert.equal(headers.get("content-type"), mime);
    assert.equal(headers.get("x-upsert"), "false");
    assert.deepEqual(Buffer.from(request.body), bytes);
  }

  const count = requests.length;
  for (const file of [
    new File(["<svg/>"], "logo.png", { type: "image/png" }),
    new File([new Uint8Array(maxPwaLogoBytes + 1)], "oversized.png", { type: "image/png" }),
  ]) assert.ok((await uploadBusinessMedia({ businessId, folder: "logos", file })).error);
  assert.equal(requests.length, count);

  storageStatus = 400;
  const bytes = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#ff00ff" } })
    .png().toBuffer();
  const result = await uploadBusinessMedia({ businessId, folder: "logos", file: new File([bytes], "logo.png") });
  assert.match(result.error, /в хранилище/);
  assert.equal(result.url, undefined);
});

test("Apple and manifest PNGs render a historical WebP and an uploaded logo without authorization", async () => {
  const original = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#ff00ff" } })
    .webp({ lossless: true }).toBuffer();
  const upload = await sharp({ create: { width: 20, height: 10, channels: 3, background: "#0000ff" } })
    .png().toBuffer();
  const store = { id: businessId, shortName: "MAKS", themeColor: "#111827",
    logoUrl: "https://old.example" + objectPath + "old.webp" };
  const storeModule = path.join(root, "lib/storefrontPwaServer.ts");
  require.cache[storeModule] = { id: storeModule, filename: storeModule, loaded: true, exports: {
    getStorefrontPwa: async () => store,
  } };
  const { GET } = require("../app/api/pwa/icon/[slug]/route.ts");
  const fetchBefore = global.fetch;
  const storageBefore = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const reads = [];
  storageStatus = 200;
  process.env.NEXT_PUBLIC_SUPABASE_URL = currentOrigin;
  let savedBody = original;
  let savedType = "application/octet-stream";
  global.fetch = async (url, options) => {
    reads.push(String(url));
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.equal(options.headers, undefined);
    return new Response(savedBody, { headers: { "Content-Type": savedType } });
  };
  const readIcon = (size) => GET({ nextUrl: new URL("https://store.example/api/pwa/icon/ma?size=" + size) },
    { params: { slug: "ma" } });
  async function checkIcon(size, expectedColor) {
    const response = await readIcon(size);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.match(response.headers.get("cache-control"), /no-store/);
    const icon = sharp(Buffer.from(await response.arrayBuffer()));
    const { width, height } = await icon.metadata();
    assert.deepEqual([width, height], [size, size]);
    const center = await icon.extract({ left: size / 2, top: size / 2, width: 1, height: 1 })
      .removeAlpha().raw().toBuffer();
    assert.deepEqual([...center], expectedColor);
  }
  try {
    await checkIcon(180, [255, 0, 255]);
    assert.deepEqual(reads, [currentOrigin + objectPath + "old.webp"]);

    const result = await uploadBusinessMedia({ businessId, folder: "logos",
      file: new File([upload], "photo", { type: "application/octet-stream" }) });
    const post = requests.at(-1);
    savedBody = post.body;
    savedType = new Headers(post.headers).get("content-type");
    store.logoUrl = result.url;
    for (const size of [180, 192, 512]) {
      await checkIcon(size, [0, 0, 255]);
      assert.equal(reads.at(-1), result.url);
    }

    store.logoUrl = result.url.replace(businessId, "another-business");
    const before = reads.length;
    assert.equal((await readIcon(180)).headers.get("content-type"), "image/png");
    assert.equal(reads.length, before);
  } finally {
    global.fetch = fetchBefore;
    if (storageBefore === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = storageBefore;
  }
});

test("logo and product uploads accept 20 MiB; covers accept 30 MiB", async () => {
  const { businessMediaLimits } = require("../lib/businessMediaLimits.ts");
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  storageStatus = 200;
  for (const [folder, mib] of [["logos", 20], ["products", 20], ["covers", 30]]) {
    const limit = mib * 1024 * 1024;
    assert.equal(businessMediaLimits[folder], limit);
    const bytes = Buffer.alloc(limit);
    signature.copy(bytes);
    let count = requests.length;
    const file = new File([bytes], "photo.png", { type: "image/png" });
    assert.ok((await uploadBusinessMedia({ businessId, folder, file })).url);
    assert.equal(requests.length, ++count);
    const large = new File([file, "x"], "large.png", { type: "image/png" });
    assert.match((await uploadBusinessMedia({ businessId, folder, file: large })).error,
      new RegExp(mib + " МиБ"));
    assert.equal(requests.length, count);
    requests.pop();
  }
});
