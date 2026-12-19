// Loopback, disposable test cluster only. Never mounted in Next.
const fs = require("node:fs"),
  { createServer } = require("node:http"),
  { buildSync } = require("esbuild");
const {
  html: editorHTML,
  bundle: editorBundle,
} = require("../apps-server-browser.cjs");
function bundle(entry, platform) {
  return buildSync({
    entryPoints: [entry],
    platform,
    jsx: "automatic",
    bundle: true,
    minify: true,
    write: false,
    outfile: "client.js",
  }).outputFiles;
}
const module51 = {};
new Function("module", bundle("lib/pwa.server.ts", "node")[0].text)(module51);
const { published } = module51.exports;
module.exports = async (env) => {
  const { a, query, api } = env,
    { inventory, routes, req } = await require("./seed.cjs")(env);
  const get = (b) => published(b, query, inventory);
  const editor = await editorBundle(a),
    files = bundle("tests/pwa/client.jsx", "browser");
  editor["/ui.js"] = editor["/ui.js"].replaceAll(
    "/api/dashboard/apps",
    "/pwa51/api/dashboard/apps",
  );
  const gate = require("node:crypto").randomUUID();
  const entry = "/pwa51/workspace/" + (process.env.PWA51_ENTRY || gate);
  const index = [...routes.keys()]
    .map(
      (slug, i) =>
        '<a href="/pwa51/' +
        slug +
        '">' +
        ["Tamyr Coffee", "Qala Objects", "Aru Studio", "Forma Architecture"][
          i
        ] +
        "</a>",
    )
    .join("");
  const server = createServer(async (r, s) => {
    s.setHeader("cache-control", "private, no-store");
    s.setHeader("referrer-policy", "no-referrer");
    s.setHeader("x-content-type-options", "nosniff");
    s.setHeader(
      "content-security-policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'",
    );
    const send = (body, type = "text/html; charset=utf-8", status = 200) => {
      s.writeHead(status, { "content-type": type });
      s.end(body);
    };
    const deny = () => send("Недоступно", "text/plain;charset=utf-8", 404);
    try {
      const url = new URL(r.url, "http://localhost"),
        p = url.pathname;
      const owner = (r.headers.cookie || "")
        .split("; ")
        .includes("pwa51=" + gate);
      if (p === "/pwa51/api/dashboard/apps" && owner) {
        if (
          r.headers.authorization !== "Bearer one" ||
          !["GET", "POST"].includes(r.method)
        )
          return deny();
        r.setEncoding("utf8");
        let body = "";
        for await (const chunk of r) {
          body += chunk;
          if (body.length > 80000) return deny();
        }
        if (r.headers["sec-fetch-site"] === "cross-site") return deny();
        const response = await api[r.method](
          new Request("http://localhost/api/dashboard/apps" + url.search, {
            method: r.method,
            headers: r.headers,
            body: body || undefined,
          }),
        );
        if (url.searchParams.get("action") === "list" && response.ok) {
          const list = await response.json();
          return send(
            JSON.stringify(list.filter((row) => !row.legacy)),
            "application/json",
          );
        }
        return send(await response.text(), "application/json", response.status);
      }
      if (r.method !== "GET" || url.search) return deny();
      if (p === entry) {
        s.setHeader(
          "Set-Cookie",
          "pwa51=" +
            gate +
            "; Path=/pwa51/; HttpOnly; SameSite=Lax" +
            (process.env.PWA51_ENTRY ? "; Secure" : ""),
        );
        s.writeHead(303, { location: "/pwa51/editor" });
        return s.end();
      }
      if (owner && p === "/pwa51/editor")
        return send(
          editorHTML
            .replaceAll("/ui.", "/pwa51/ui.")
            .replace(
              '<div id="root">',
              '<a style="display:block;text-align:center;padding:10px;color:#1570db" href="/pwa51/" target="_blank" rel="noopener">Открыть витрины ↗</a><div id="root">',
            ),
        );
      if (owner && ["/pwa51/ui.css", "/pwa51/ui.js"].includes(p))
        return send(
          editor[p.slice(6)],
          p.endsWith("js") ? "application/javascript" : "text/css",
        );
      if (p === "/pwa51/")
        return send(
          '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>TIYIN APPS</title><style>body{font:16px system-ui;background:#f3f4f8;max-width:470px;padding:36px 16px;margin:auto;color:#191b22}a{display:block;background:white;margin:10px 0;border-radius:22px;text-decoration:none;color:inherit;padding:22px;font-weight:650}a:after{content:"↗";float:right;color:#147ade}b{color:#147ade}</style><b>TIYIN APPS</b><h1>Витрины</h1><p>Тестовый стенд · Синтетические данные</p>' +
            index +
            (owner ? '<a href="/pwa51/editor">Редактор</a>' : ""),
        );
      const file = files.find(
        (f) => p === "/pwa51/" + require("path").basename(f.path),
      );
      if (file)
        return send(
          file.contents,
          p.endsWith("js") ? "application/javascript" : "text/css",
        );
      const asset = inventory.find((f) => f.url === p);
      if (asset) {
        let allowed = owner;
        if (!allowed)
          for (const b of routes.values())
            if ((await get(b))?.assets.some((x) => x.url === p)) {
              allowed = true;
              break;
            }
        if (!allowed) return deny();
        return send(
          fs.readFileSync(__dirname + "/assets/" + asset.file),
          asset.kind === "image" ? "image/webp" : "video/mp4",
        );
      }
      const m = p.match(/^\/pwa51\/([a-z]+)(\/view)?$/);
      if (!m) return deny();
      const view = await get(routes.get(m[1]));
      if (!view) return deny();
      if (m[2]) return send(JSON.stringify(view), "application/json");
      send(
        '<!doctype html><html lang="ru"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>TIYIN APPS</title><link rel="stylesheet" href="/pwa51/client.css"><style>body{margin:auto;max-width:620px;background:#f3f4f7;font:16px system-ui}button,select{font:inherit;border:none;background:none;color:inherit;cursor:pointer}body:has(dialog[open]){overflow:hidden}@media(prefers-color-scheme:dark){body{background:#141518;color:white}}</style><div id="root"></div><script src="/pwa51/client.js"></script></html>',
      );
    } catch (e) {
      console.error(e.message);
      deny();
    }
  });
  const port = process.env.PWA51_ENTRY ? 3451 : 0;
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
  console.log("PWA51 ready");
  if (port) return new Promise((resolve) => server.once("close", resolve));
  try {
    await require("./check.cjs")({
      ...env,
      entry,
      inventory,
      routes,
      req,
      get,
      base: "http://127.0.0.1:" + server.address().port,
    });
  } finally {
    server.close();
  }
};
