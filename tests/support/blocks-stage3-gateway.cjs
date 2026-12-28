const { createServer, request } = require("node:http");
const { createReadStream, readFileSync, statSync } = require("node:fs");
const { resolve } = require("node:path");

const uploads = new Map();
const realStorage = process.env.TIYIN_BLOCKS_STUDIO_STAGE_6 === "1";
const fixture = process.env.BLOCKS_STAGE3_FIXTURE;
if (!fixture) throw Error("Missing isolated fixture manifest");

function json(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(value));
}

function proxy(req, res, path, port) {
  const upstream = request({
    host: "127.0.0.1", port, path,
    method: req.method,
    headers: { ...req.headers, host: "127.0.0.1:3233" },
  }, incoming => {
    const headers = { ...incoming.headers };
    delete headers["access-control-allow-origin"];
    res.writeHead(incoming.statusCode, headers);
    incoming.pipe(res);
  });
  upstream.on("error", () => {
    if (!res.headersSent) json(res, 502, { message: "Isolated service unavailable" });
    else res.end();
  });
  req.pipe(upstream);
}

createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:3233");
  const path = url.pathname;
  const trustedOrigin = req.headers.origin;
  if (/^http:\/\/(127\.0\.0\.1|localhost):3008$/.test(trustedOrigin ?? "") ||
      (realStorage && trustedOrigin === "https://localhost:3445")) {
    res.setHeader("Access-Control-Allow-Origin", trustedOrigin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
  }
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  if (path.startsWith("/auth/v1/")) return proxy(req, res, req.url.slice(8), 59993);
  if (path.startsWith("/rest/v1/")) return proxy(req, res, req.url.slice(8), 59994);
  if (realStorage && path.startsWith("/storage/v1/"))
    return proxy(req, res, req.url.slice("/storage/v1".length), 59995);
  try {
    const data = JSON.parse(readFileSync(fixture, "utf8"));
    const assets = [...data.assets, ...uploads.values()];
    const upload = /^\/storage\/v1\/object\/(tiyin-media|tiyin-storefront-video)\/([a-f0-9-]{36})\/slides\/([a-f0-9-]{36}\.(?:webp|png|jpg|jpeg|mp4|webm))$/.exec(path);
    if (upload && req.method === "POST") {
      if (req.headers.apikey !== process.env.SUPABASE_SERVICE_ROLE_KEY) return json(res,403,{});
      const [,bucket,business,key] = upload;
      if (!data.businesses.some((item) => item.id === business)) return json(res,404,{});
      const parts = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > 50 * 1024 * 1024) return json(res,413,{});
        parts.push(part);
      }
      const url = [bucket,business,"slides",key].join("/");
      if (uploads.has(url)) return json(res,409,{});
      uploads.set(url,{bucket,business,folder:"slides",key,bytes:Buffer.concat(parts),
        contentType:req.headers["content-type"]});
      return json(res,200,{ Key:url });
    }
    if (path.startsWith("/storage/v1/object/list/") && req.method === "POST") {
      if (req.headers.apikey !== process.env.SUPABASE_SERVICE_ROLE_KEY) return json(res,403,{});
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length)>4000) return json(res,413,{});
        chunks.push(chunk);
      }
      const { prefix, offset=0, limit=100 } = JSON.parse(Buffer.concat(chunks).toString());
      const bucket = path.split("/").at(-1);
      return json(res,200,assets.filter(item =>
        item.bucket===bucket && item.business+"/"+item.folder===prefix
      ).slice(offset,offset+limit).map(item=>({name:item.key})));
    }
    if (path.startsWith("/storage/v1/object/public/") && req.method === "GET") {
      const asset = assets.find(item =>
        path === "/storage/v1/object/public/"+[item.bucket,item.business,item.folder,item.key].join("/"));
      if (!asset) return json(res,404,{});
      const src = asset.file && resolve("public/blocks-studio",asset.file);
      res.writeHead(200, {
        "Content-Type": asset.contentType || (asset.key.endsWith(".mp4") ? "video/mp4" : "image/webp"),
        "Content-Length": asset.bytes?.length ?? statSync(src).size,
      });
      if (asset.bytes) return res.end(asset.bytes);
      return createReadStream(src).pipe(res);
    }
    return json(res,404,{});
  } catch {
    return json(res,503,{message:"Fixture media unavailable"});
  }
}).listen(3233,"127.0.0.1");
