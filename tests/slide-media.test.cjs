const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const { createClient } = require("@supabase/supabase-js");
const { NextRequest } = require("next/server");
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
const appId = "22222222-2222-4222-8222-222222222222";
const storageOrigin = "https://storage.example";
const requests = [];
let rejectVideo = false;
const admin = createClient(storageOrigin, "synthetic-key", {
  auth: { persistSession: false },
  global: { fetch: async (url, init) => {
    const parsed = new URL(url);
    requests.push({ url: parsed, ...init });
    return rejectVideo && parsed.pathname.includes("/tiyin-storefront-video/")
      ? Response.json({ statusCode: "404", error: "Bucket not found", message: "Bucket not found" }, { status: 400 })
      : Response.json({ Key: "synthetic" });
  } },
});
admin.rpc = async (name, args) => {
  assert.equal(name, "tiyin_apps_management");
  assert.equal(args.p_args.business, businessId);
  assert.equal(args.p_action, "management");
  return args.p_id === appId
    ? { data: { id: appId, business: businessId } }
    : { error: { code: "42501" } };
};
const adminModule = path.join(root, "lib/supabaseAdmin.ts");
require.cache[adminModule] = {
  id: adminModule, filename: adminModule, loaded: true,
  exports: {
    verifyBusinessOwnerRequest: async (header) => header === "Bearer demo-owner"
      ? { ok: true, business: { id: businessId }, user: { id: "owner" }, admin }
      : { ok: false, error: "Недействительная сессия" },
  },
};
const { POST } = require("../app/api/dashboard/slide-media/route.ts");
const { slideMediaLimits } = require("../lib/businessMediaLimits.ts");

function request(body, headers = {}) {
  return new NextRequest("https://app.example/api/dashboard/slide-media", {
    method: "POST", body, duplex: "half",
    headers: { authorization: "Bearer demo-owner", "x-business-id": businessId, "content-type": "application/octet-stream", ...headers },
  });
}

function atom(type, payload) {
  const bytes = Buffer.alloc(8 + payload.length);
  bytes.writeUInt32BE(bytes.length, 0);
  bytes.write(type, 4);
  payload.copy(bytes, 8);
  return bytes;
}

test("the slide route checks session, business scope, size and format before accessing Storage", async () => {
  const before = requests.length;
  assert.equal((await POST(request("ignored", { authorization: "Bearer invalid" }))).status, 401);
  assert.equal((await POST(request("ignored", { "x-business-id": "other-business" }))).status, 403);
  assert.equal((await POST(request("", { "content-length": String(slideMediaLimits.video + 1) }))).status, 413);
  assert.equal((await POST(request(""))).status, 400);
  assert.equal((await POST(request("<svg/>"))).status, 415);
  assert.equal((await POST(request(atom("ftyp", Buffer.from("isom0000"))))).status, 415);
  const stream = new ReadableStream({ start(controller) {
    const chunk = new Uint8Array(1024 * 1024);
    for (let count = 0; count < 51; count++) controller.enqueue(chunk);
    controller.close();
  } });
  assert.equal((await POST(request(stream))).status, 413);
  assert.equal(requests.length, before);
});

test("photo and iPhone MOV uploads select their actual format, tenant path and storefront bucket", async () => {
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).jpeg().toBuffer();
  const video = Buffer.concat([
    atom("ftyp", Buffer.from("qt  0000")), atom("moov", Buffer.from([1])), atom("mdat", Buffer.from([2])),
  ]);
  for (const [body, type, mime, bucket, extension] of [
    [image, "image", "image/jpeg", "tiyin-media", "jpg"],
    [video, "video", "video/quicktime", "tiyin-storefront-video", "mov"],
  ]) {
    const response = await POST(request(body));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.mediaType, type);
    const object = new URL(result.url);
    const upload = requests.at(-1);
    assert.equal(object.origin, storageOrigin);
    assert.ok(object.pathname.startsWith(`/storage/v1/object/public/${bucket}/${businessId}/slides/`));
    assert.ok(object.pathname.endsWith("." + extension));
    assert.equal(upload.url.pathname, object.pathname.replace("/object/public/", "/object/"));
    const headers = new Headers(upload.headers);
    assert.equal(headers.get("content-type"), mime);
    assert.equal(headers.get("x-upsert"), "false");
    assert.deepEqual(Buffer.from(upload.body), body);
  }
});

test("app identity uploads require ownership of the selected app and return an image asset", async () => {
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).jpeg().toBuffer();
  const before = requests.length;
  assert.equal((await POST(request(image, { "x-tiyin-app": businessId }))).status, 403);
  assert.equal((await POST(request(image, {
    "x-tiyin-app": appId, "content-length": String(slideMediaLimits.image + 1),
  }))).status, 413);
  const video = Buffer.concat([
    atom("ftyp", Buffer.from("qt  0000")), atom("moov", Buffer.from([1])), atom("mdat", Buffer.from([2])),
  ]);
  assert.equal((await POST(request(video, { "x-tiyin-app": appId }))).status, 415);
  assert.equal(requests.length, before);
  const response = await POST(request(image, { "x-tiyin-app": appId }));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.match(result.assetId, /^s_[a-f0-9-]{36}_jpg$/);
  assert.equal(result.mediaType, "image");
  assert(result.url.includes("/tiyin-media/" + businessId + "/slides/"));
});

test("replacement uploads allocate a fresh object instead of overwriting the current slide", async () => {
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: "blue" } }).png().toBuffer();
  const first = await (await POST(request(image))).json();
  const second = await (await POST(request(image))).json();
  assert.notEqual(first.url, second.url);
  assert.equal(requests.at(-2).method, "POST");
  assert.equal(requests.at(-1).method, "POST");
});

test("a Storage 400 is reported as an upstream failure and never falls back to legacy media", async () => {
  const video = Buffer.concat([
    atom("ftyp", Buffer.from("isom0000")), atom("moov", Buffer.from([1])), atom("mdat", Buffer.from([2])),
  ]);
  const before = requests.length;
  rejectVideo = true;
  try {
    const response = await POST(request(video));
    assert.equal(response.status, 502);
    assert.match((await response.json()).error, /хранилища видео/);
    assert.equal(requests.length, before + 1);
    assert.ok(requests.at(-1).url.pathname.includes("/tiyin-storefront-video/"));
  } finally {
    rejectVideo = false;
  }
});
