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
const { published, checkCart } = module51.exports;
module.exports = async (env) => {
  const { a, query, api } = env,
    { inventory, routes, req } = await require("./seed.cjs")(env);
  const bindings = process.env.PWA53_BINDINGS;
  const accounts = new Map();
  if (bindings) {
    for (const key of ["coffee", "bakery", "shop", "info"]) {
      const { business, app } = routes.get(key);
      accounts.set(key, { business, app });
    }
    fs.writeFileSync(bindings, JSON.stringify(Object.fromEntries(accounts)), {
      flag: "wx",
      mode: 0o600,
    });
  }
  if (process.env.PWA10 === "1") require("../auth43/server.cjs");
  const get = (b) => published(b, query, inventory);
  const runtime =
    process.env.PWA10 === "1" &&
    require("./runtime.cjs")({
      a,
      inventory,
      routes,
      accounts,
      query,
      get,
      bundle,
      published,
      checkCart,
    });
  const editor = await editorBundle(a),
    files = bundle("tests/pwa/client.jsx", "browser");
  editor["/ui.js"] = editor["/ui.js"]
    .replaceAll("/api/dashboard/apps", "/pwa51/api/dashboard/apps")
    .replaceAll("/fixture/products", "/pwa51/fixture/products");
  const gate = require("node:crypto").randomUUID();
  const entry = "/pwa51/workspace/" + (process.env.PWA51_ENTRY || gate);
  const index = [...routes.keys()]
    .map(
      (slug, i) =>
        '<a href="/pwa51/' +
        slug +
        '">' +
        [
          "Tamyr Coffee",
          "Qala Objects",
          "Aru Studio",
          "Forma Architecture",
          "Tamyr Bakery",
        ][i] +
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
      if (runtime) {
        await runtime({ r, s, p, send, owner, deny });
        if (s.writableEnded) return;
        if (owner && p === "/pwa51/dashboard") {
          return send(
            editorHTML
              .replaceAll("/ui.", "/pwa51/full.")
              .replace(
                '<div id="root">',
                '<a href="/pwa51/editor">← Редактор</a> <a href="/pwa51/control">Управление заказами</a><div id="root">',
              ),
          );
        }
        if (owner && /^\/pwa51\/full\.(css|js)$/.test(p)) {
          const rows = await query(
            "select * from orders where business_id=$1 order by created_at desc",
            [a],
          );
          const assets = await editorBundle(a, rows);
          return send(
            assets[p.replace("/pwa51/full.", "/ui.")]
              .replaceAll("/api/dashboard/apps", "/pwa51/api/dashboard/apps")
              .replaceAll("/fixture/products", "/pwa51/fixture/products"),
            p.endsWith(".js") ? "text/javascript" : "text/css",
          );
        }
        if (owner && p === "/pwa51/control")
          return require("./control.cjs")({ a, query, send });
        if (owner && p === "/pwa51/control.js")
          return send(
            fs.readFileSync(__dirname + "/control.js"),
            "text/javascript",
          );
      }
      if (
        ["/pwa51/api/dashboard/apps", "/pwa51/fixture/products"].includes(p) &&
        owner
      ) {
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
        if (p === "/pwa51/fixture/products") {
          if (r.method !== "POST") return deny();
          const input = JSON.parse(body);
          if (
            runtime &&
            input.action === "insert" &&
            input.values?.business_id === a &&
            input.values.price >= 0 &&
            input.values.name?.trim()
          ) {
            return send(
              JSON.stringify(
                await require("../apps-product-fixture.cjs").write(
                  (sql, args) => env.insert(sql, args),
                  a,
                  input,
                ),
              ),
              "application/json",
            );
          }
          if (input.action !== "update" || input.filters?.business_id !== a)
            return deny();
          const v = input.values;
          if (
            !v ||
            !Number.isSafeInteger(v.price) ||
            v.price < 0 ||
            typeof v.is_available !== "boolean" ||
            !v.name?.trim() ||
            v.name.length > 200 ||
            !Array.isArray(v.gallery_urls) ||
            !Array.isArray(v.badges)
          )
            return deny();
          const images = inventory.filter(
            (x) => x.business === a && x.kind === "image",
          );
          if (
            [v.image_url, ...v.gallery_urls].some(
              (url) => url && !images.some((f) => f.url === url),
            )
          )
            return deny();
          const [data] = await query(
            "update public.products set name=$3,price=$4,is_available=$5,category=$6,description=$7,item_type=$8,duration_label=$9,old_price=$10,badges=$11,image_url=$12,gallery_urls=$13::jsonb where business_id=$1 and id=$2 returning id,business_id,name,price,is_available,category,description,item_type,duration_label,old_price,badges,image_url,gallery_urls",
            [
              a,
              input.filters.id,
              v.name,
              v.price,
              v.is_available,
              v.category,
              v.description,
              v.item_type,
              v.duration_label,
              v.old_price,
              v.badges,
              v.image_url,
              JSON.stringify(v.gallery_urls),
            ],
          );
          return data
            ? send(JSON.stringify({ data }), "application/json")
            : deny();
        }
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
      const cartPath = p.match(/^\/pwa51\/([a-z0-9]+)\/cart$/);
      if (
        cartPath &&
        r.method === "POST" &&
        !url.search &&
        r.headers["content-type"] === "application/json"
      ) {
        let body = "";
        for await (const chunk of r) {
          body += chunk;
          if (body.length > 12000) return deny();
        }
        const checked = await checkCart(
          routes.get(cartPath[1]),
          JSON.parse(body),
          get,
        );
        return checked
          ? send(JSON.stringify(checked), "application/json")
          : deny();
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
              (runtime
                ? '<div style="text-align:center;padding:14px"><a href="/pwa51/dashboard">Кабинет бизнеса</a> · <a href="/pwa51/control">Заказы и ссылки</a></div>'
                : "") +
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
      const m = p.match(/^\/pwa51\/([a-z0-9]+)(\/view)?$/);
      if (!m) return deny();
      const view = await get(routes.get(m[1]));
      if (!view) return deny();
      if (m[2]) {
        const account = accounts.get(m[1]);
        if (
          account &&
          account.business === view.scope.business &&
          account.app === view.scope.app
        )
          return send(
            JSON.stringify({
              ...view,
              checkout: !!runtime && view.shop,
              account: { key: m[1], google: !!process.env.GOOGLE_TEST_ID },
            }),
            "application/json",
          );
        return send(JSON.stringify(view), "application/json");
      }
      send(
        '<!doctype html><html lang="ru"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>TIYIN APPS</title>' +
          (runtime
            ? '<link rel="manifest" href="' +
              p +
              '/manifest.webmanifest"><link rel="apple-touch-icon" href="' +
              p +
              '/192.png">'
            : "") +
          '<link rel="stylesheet" href="/pwa51/client.css"><style>body{margin:auto;max-width:620px;background:#f3f4f7;font:16px system-ui}button,select{font:inherit;border:none;background:none;color:inherit;cursor:pointer}body:has(dialog[open]){overflow:hidden}@media(prefers-color-scheme:dark){body{background:#141518;color:white}}</style><div id="root"></div><script src="/pwa51/client.js"></script></html>',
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
    await require(
      process.env.CART52 === "1" ? "./cart-check.cjs" : "./check.cjs",
    )({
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
