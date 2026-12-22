// Isolated QA server only. Mounted behind the existing Cloud test gateway.
const { createServer } = require("node:http");
const { Readable } = require("node:stream");
const checkout = require("../lib/pwaCheckout.server.cjs");
const { randomUUID } = require("node:crypto");
const { build, buildSync } = require("esbuild");
const { readFileSync } = require("node:fs");
const mediaModule = {};
new Function(
  "module",
  "require",
  buildSync({
    entryPoints: ["lib/slideMediaFormat.ts"],
    platform: "node",
    bundle: true,
    write: false,
    format: "cjs",
    external: ["sharp"],
  }).outputFiles[0].text,
)(mediaModule, require);
const { validateSlideMedia } = mediaModule.exports;
const products = require("./apps-product-fixture.cjs");
const root = "/pwa51/catalog-v2";
const page = (title, name, extra = "") =>
  '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
  title +
  '</title><link rel="stylesheet" href="' +
  root +
  "/" +
  name +
  '.css"><style>body{margin:0;padding:16px;background:#f0f2f7;color:#151820;font:14px system-ui}main{max-width:480px;margin:auto;padding-bottom:80px}.test-header{display:flex;justify-content:space-between;padding:14px;background:#fff;border-radius:14px;margin-bottom:12px}.test-footer{position:sticky;bottom:0;background:white;padding:14px;display:flex;justify-content:space-around}.test-footer a{color:#0876ef}</style><main>' +
  extra +
  '<div id="root"></div></main><script src="' +
  root +
  "/" +
  name +
  '.js"></script></html>';
module.exports = async function ({ api, catalogApi, admin, a, u, query, t }) {
  t.setTimeout?.(0);
  const [{ data: app }] = await query(
    "select public.tiyin_apps_workspace($1,'create',null,$2) data",
    [
      u,
      {
        business: a,
        name: "TITAN · Тест",
        shop: true,
        document: {
          version: 1,
          theme: "ocean",
          menu: true,
          catalog: true,
          pages: [{ title: "Главная", blocks: [] }],
        },
      },
    ],
  );
  await query("select public.tiyin_apps_workspace($1,'publish',$2,$3)", [
    u,
    app.id,
    { business: a, expected: app.revision },
  ]);
  async function list() {
    return query(
      "select * from public.products where business_id=$1 order by created_at desc",
      [a],
    );
  }
  const prefix = root + "/asset/";
  const fixturePhotos = [];
  const assets = new Map();
  for (const [i, p] of (await list()).entries()) {
    const path = a + "/slides/" + randomUUID() + ".webp";
    const bytes = readFileSync(
      __dirname +
        "/pwa/assets/" +
        (p.item_type === "service" ? "spa" : i % 2 ? "vase" : "coffee") +
        ".webp",
    );
    assets.set(path, { bytes, kind: "image", contentType: "image/webp" });
    fixturePhotos.push({ id: p.id, url: prefix + path });
  }
  admin.storage.from = (bucket) => ({
    list: async (dir, { offset, limit }) => ({
      data: [...assets]
        .filter(
          ([path, f]) =>
            path.startsWith(dir + "/") &&
            (f.kind === "video") === (bucket === "tiyin-storefront-video"),
        )
        .slice(offset, offset + limit)
        .map(([path]) => ({ name: path.split("/").pop() })),
    }),
    getPublicUrl: (path) => ({ data: { publicUrl: prefix + path } }),
  });
  // Compile the components with fixture-only auth and transport.
  const workspace = (
    await build({
      stdin: {
        resolveDir: process.cwd(),
        loader: "jsx",
        contents: `
      import {createRoot} from 'react-dom/client'
      import {useState,useEffect} from 'react'
      import './components/ui/system.css'
      import './components/business-ui/design-tokens.css'
      import {CatalogV2} from './app/dashboard/CatalogV2'
      import {AppsWorkspace,useAppsWorkspace} from './app/dashboard/AppsWorkspace'
      const business={id:${JSON.stringify(a)},name:"TITAN",city:"Алматы"}
      function Test(){
        const [products,setProducts]=useState([])
        const m=useAppsWorkspace(business.id)
        const [apps,open]=useState(false)
        useEffect(()=>{fetch("${root}/products").then(r=>r.json()).then(setProducts)},[])
        const library={business,products,onProductsChange:setProducts}
        return <div className="tiyin-business business-workspace">{apps
          ?<AppsWorkspace library={library} model={m} back={()=>{if(m.route==="list"){open(false);m.go("os")}else m.back()}}/>
          :<CatalogV2 library={library} preview={false} apps={()=>{open(true);m.openList()}}/>}</div>
      }
      createRoot(document.getElementById('root')).render(<Test/>)
    `,
      },
      jsx: "automatic",
      bundle: true,
      write: false,
      outfile: "owner.js",
      external: ["/apps-demo/*"],
      define: {
        "process.env": "{}",
        "process.env.NODE_ENV": '"production"',
        "process.env.NEXT_PUBLIC_TIYIN_APPS": '"0"',
        "process.env.NEXT_PUBLIC_SUPABASE_URL": '"http://fixture.invalid"',
      },
      plugins: [
        {
          name: "catalog fixture",
          setup(build) {
            build.onResolve({ filter: /^@\/lib\/supabaseClient$/ }, () => ({
              path: "transport",
              namespace: "fixture",
            }));
            build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
              contents: products.client.replace(
                "/fixture/products",
                root + "/products",
              ),
            }));
            build.onResolve({ filter: /^\.\/finance$/ }, () => ({
              path: require.resolve("../app/dashboard/finance.ts"),
            }));
            build.onResolve({ filter: /^next\/navigation$/ }, () => ({
              path: "nav",
              namespace: "navigation",
            }));
            build.onLoad({ filter: /.*/, namespace: "navigation" }, () => ({
              contents:
                "export const useRouter=()=>({});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams()",
            }));
          },
        },
      ],
    })
  ).outputFiles;
  const pwa = buildSync({
    entryPoints: ["tests/pwa/client.jsx"],
    jsx: "automatic",
    bundle: true,
    write: false,
    outfile: "buyer.js",
    define: { "process.env": "{}", "process.env.NODE_ENV": '"production"' },
  }).outputFiles;
  const serverCode = buildSync({
    entryPoints: ["lib/pwa.server.ts"],
    platform: "node",
    bundle: true,
    write: false,
    format: "cjs",
  }).outputFiles[0].text;
  const pwaServer = {};
  new Function("module", serverCode)(pwaServer);
  const { published, checkCart, buyerProducts } = pwaServer.exports;
  const files = new Map(
    [...workspace, ...pwa].map((f) => [
      f.path.split("/").pop(),
      f.text
        .replaceAll('"/api/dashboard/"', JSON.stringify(root + "/"))
        .replaceAll("/api/dashboard/apps", root + "/apps")
        .replaceAll("/api/dashboard/catalog", root + "/templates")
        .replaceAll("/api/dashboard/slide-media", root + "/upload"),
    ]),
  );
  const inventory = () =>
    [...assets].map(([path, f]) => ({
      business: a,
      kind: f.kind,
      id:
        (f.kind === "video" ? "v_" : "s_") +
        path.split("/").pop().replace(".", "_"),
      url: prefix + path,
    }));
  async function load(binding) {
    const original = inventory();
    const forward = new Map(
      original.map((f) => [f.url, "/pwa51/files/" + a + "/" + f.id]),
    );
    const reverse = new Map([...forward].map(([a, b]) => [b, a]));
    const view = await published(
      binding,
      async (sql, args) => {
        const rows = (
          await query("select tiyin_runtime_api.snapshot($1,$2) data", args)
        )
          .map((r) => r.data)
          .filter(Boolean);
        for (const row of rows)
          for (const p of row.products) {
            p.image_url = forward.get(p.image_url) ?? p.image_url;
            p.gallery_urls = p.gallery_urls?.map(
              (url) => forward.get(url) ?? url,
            );
            for (const v of p.catalog_variants?.variants ?? [])
              if (v.photo) v.photo = forward.get(v.photo) ?? v.photo;
          }
        return rows;
      },
      original.map((f) => ({ ...f, url: forward.get(f.url) })),
    );
    if (view)
      for (const p of view.products) {
        p.image_url = reverse.get(p.image_url) ?? p.image_url;
        p.gallery_urls = p.gallery_urls?.map((url) => reverse.get(url) ?? url);
        for (const v of p.catalog_variants?.variants ?? [])
          if (v.photo) v.photo = reverse.get(v.photo) ?? v.photo;
      }
    if (view) for (const f of view.assets) f.url = reverse.get(f.url) ?? f.url;
    return view;
  }
  // Use the real checkout handler. The unrelated
  // identity/delivery/payment adapters and receipt persistence are isolated fixtures.
  let checkoutQueue = Promise.resolve();
  const pool = {
    connect: async () => ({
      release() {},
      async query(sql, args = []) {
        if (/^(begin|commit|rollback|set local statement_timeout)/.test(sql))
          return { rows: await query(sql, args) };
        if (sql.includes("runtime_api.shop"))
          return { rows: [{ owner_id: u }] };
        if (sql.includes("runtime_api.management"))
          return {
            rows: [
              {
                m: {
                  payments: { cash: true },
                  delivery: { pickup: true },
                  bonuses: {},
                  caps: { cash: "ready", pickup: "ready" },
                  defaults: {},
                  revision: 1,
                },
              },
            ],
          };
        if (sql.includes("runtime_api.channels"))
          return { rows: [{ cfg: {} }] };
        if (sql.includes("runtime_api.receipt")) {
          const [r] = await query(
            "select receipt||jsonb_build_object('fingerprint',fingerprint) item from catalog_v2_test_orders where business=$1 and session=$2 and request=$3 and app=$4",
            args.slice(0, 4),
          );
          return { rows: [r ?? { item: null }] };
        }
        if (sql.includes("runtime_api.place_order")) {
          const [biz, session, id, fingerprint, order, , app] = args;
          const receipt = {
            order_code: order.order_code,
            total_price: order.total_price,
            payment_status: "unpaid",
            status: "new",
            items: order.items,
            delivery_method: order.delivery_method,
            payment_method: order.payment_method,
          };
          await query(
            "insert into catalog_v2_test_orders values($1,$2,$3,$4,$5,$6)",
            [biz, app, session, id, fingerprint, receipt],
          );
          return { rows: [{ id, created: true }] };
        }
        if (
          /runtime_api\.(business_lock|products_lock|reserve_guest|reserve_scope)\(/.test(
            sql,
          )
        )
          return { rows: [] };
        throw Error("Not implemented in isolated checkout");
      },
    }),
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1:3451");
    const path = url.pathname.slice(root.length);
    const send = (content, type = "application/json", status = 200) => {
      res.writeHead(status, {
        "Content-Type": type,
        "Cache-Control": "no-store",
      });
      res.end(content);
    };
    const json = (value) => send(JSON.stringify(value));
    try {
      if (!url.pathname.startsWith(root))
        return send("Недоступно", "text/plain", 404);
      if (path === "" || path === "/")
        return send(
          page(
            "TIYIN CATALOG 2.0",
            "owner",
            '<header class="test-header"><strong>TITAN</strong><a href="' +
              root +
              "/store/" +
              app.id +
              '" target="_blank" rel="noopener">Тестовая витрина ↗</a></header><p>Изолированная база · тестовые данные</p>',
          ),
          "text/html",
        );
      if (path === "/products" && req.method === "GET") {
        const rows = await list();
        return json(
          rows.map((p) => ({
            ...p,
            image_url:
              p.image_url || fixturePhotos.find((f) => f.id === p.id)?.url,
          })),
        );
      }
      if (path.startsWith("/asset/") && assets.has(path.slice(7))) {
        const f = assets.get(path.slice(7));
        return send(f.bytes, f.contentType);
      }
      if (files.has(path.slice(1)))
        return send(
          files.get(path.slice(1)),
          path.endsWith(".css") ? "text/css" : "application/javascript",
        );
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 52e6) return send("Лимит", "text/plain", 413);
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      if (
        ["/apps", "/catalog", "/templates", "/products", "/upload"].includes(
          path,
        )
      ) {
        if (
          req.headers.authorization !== "Bearer one" ||
          req.headers["sec-fetch-site"] === "cross-site"
        )
          return send("Нет доступа", "text/plain", 403);
        if (path === "/products")
          return json(await products.write(query, a, JSON.parse(body)));
        if (path === "/upload") {
          if (req.headers["x-business-id"] !== a)
            return send("Нет доступа", "text/plain", 403);
          const f = await validateSlideMedia(body);
          if (f.error)
            return send(JSON.stringify(f), "application/json", f.status);
          const assetPath = a + "/slides/" + randomUUID() + "." + f.extension;
          assets.set(assetPath, {
            bytes: f.bytes ?? body,
            contentType: f.contentType,
            kind: f.mediaType,
          });
          return json({ url: prefix + assetPath, mediaType: f.mediaType });
        }
        const target = path === "/apps" ? api : catalogApi;
        const response = await target[req.method](
          new Request(url, {
            method: req.method,
            headers: req.headers,
            body: body.length ? body : undefined,
          }),
        );
        return send(await response.text(), "application/json", response.status);
      }
      const store =
        /^\/store\/([a-f0-9-]{36})(?:\/(view|cart|checkout))?$/.exec(path);
      if (store) {
        const binding = { business: a, app: store[1], enabled: true };
        if (store[2] === "view") {
          const view = await load(binding);
          return view
            ? json({
                ...view,
                products: buyerProducts(view.products),
                checkout: view.shop,
              })
            : send("{}", "application/json", 404);
        }
        if (store[2] === "cart") {
          const cart = await checkCart(binding, JSON.parse(body), load);
          return cart
            ? json({
                ...cart,
                items: cart.items.map(({ stock, ...line }) => line),
              })
            : send("{}", "application/json", 400);
        }
        if (store[2] === "checkout") {
          if (
            req.headers["sec-fetch-site"] !== "same-origin" ||
            !req.headers.origin
          )
            return send("{}", "application/json", 403);
          const task = checkoutQueue.then(() =>
            checkout({
              live: true,
              pool,
              recipients: () => [],
              origin: req.headers.origin,
              binding,
              load,
              checkCart,
              req: Object.assign(Readable.from([body]), {
                method: req.method,
                headers: req.headers,
              }),
              res,
              delivery: () => ({ fee: 0 }),
              normalize: (v) => v.replace(/[\s()-]/g, ""),
            }),
          );
          checkoutQueue = task.then(
            () => {},
            () => {},
          );
          try {
            return json(await task);
          } catch (e) {
            return send(
              JSON.stringify({
                error: e.safe
                  ? e.message
                  : "Не удалось оформить тестовый заказ",
              }),
              "application/json",
              409,
            );
          }
        }
        return send(page("Тестовая витрина", "buyer"), "text/html");
      }
      return send("Недоступно", "text/plain", 404);
    } catch (e) {
      console.error(e.message);
      return send(
        JSON.stringify({ error: "Ошибка тестового окружения" }),
        "application/json",
        500,
      );
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(
      Number(process.env.TIYIN_CATALOG_PREVIEW_PORT || 3451),
      "127.0.0.1",
      resolve,
    );
  });
  console.log("CATALOG PREVIEW READY " + root + "/");
  await new Promise((resolve) => server.once("close", resolve));
};
