const fs = require("node:fs"),
  sharp = require("sharp");
const { Pool } = require("pg");
const checkout = require("../../lib/pwaCheckout.server.cjs");
const assert = require("node:assert/strict");
module.exports = ({
  a,
  inventory,
  routes,
  accounts,
  query,
  published,
  checkCart,
  get,
  bundle,
}) => {
  assert.match(process.env.A42_SOCKET, /^\/tmp\/a42-\w+$/);
  const pool = new Pool({
    host: process.env.A42_SOCKET,
    user: "postgres",
    database: "postgres",
    port: 5432,
    ssl: false,
  });
  const origin = process.env.AUTH43_ORIGIN || "https://localhost:3433";
  const mod = {};
  new Function("module", bundle("lib/deliveryPricing.ts", "node")[0].text)(mod);
  const normalize =
    require("../../lib/phoneCheckout.ts").normalizeKzPhoneForCashback;
  const resolve = async (key) => {
    if (!routes.has(key) && /^a[a-f0-9]{32}$/.test(key)) {
      const [row] = await query(
        "select business_id business,id app from tiyin_apps.apps where business_id=$1 and id=$2 and not legacy",
        [a, key.slice(1)],
      );
      if (row) {
        routes.set(key, { ...row, enabled: true });
        accounts.set(key, row);
      }
    }
    return routes.get(key);
  };
  return async ({ r, s, p, send, owner, deny }) => {
    const [, , key, file] = p.split("/");
    const binding = await resolve(key);
    if (file === "checkout" || p === "/pwa51/manage") {
      if (p === "/pwa51/manage" && !owner) return deny();
      try {
        const result = await checkout({
          pool,
          providers: require("./providers.cjs"),
          origin,
          req: r,
          res: s,
          binding,
          owner: p === "/pwa51/manage",
          business: a,
          load: (b, q) => published(b, q, inventory),
          checkCart,
          delivery: mod.exports.evaluateClientDelivery,
          normalize,
        });
        return send(JSON.stringify(result), "application/json");
      } catch (e) {
        if (!e.safe) console.error("Checkout refused", e.code || e.name);
        return send(
          JSON.stringify({
            error: e.safe
              ? e.message
              : "Заказ не подтверждён. Проверьте состояние.",
          }),
          "application/json",
          409,
        );
      }
    }
    if (
      !binding ||
      !file ||
      !["manifest.webmanifest", "sw.js", "192.png", "512.png"].includes(file)
    )
      return false;
    const v = await get(binding);
    if (!v) return deny();
    const base = "/pwa51/" + key;
    if (file === "manifest.webmanifest")
      return send(
        JSON.stringify({
          id: base,
          start_url: base,
          scope: base,
          name: v.name,
          short_name: v.name.slice(0, 24),
          display: "standalone",
          background_color: "#ffffff",
          theme_color: v.design.accent,
          icons: [192, 512].map((n) => ({
            src: base + "/" + n + ".png",
            type: "image/png",
            sizes: n + "x" + n,
          })),
        }),
        "application/manifest+json",
      );
    if (file === "sw.js") {
      s.setHeader("Service-Worker-Allowed", base);
      return send(
        `self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));self.addEventListener("fetch",e=>{if(e.request.mode==="navigate"&&new URL(e.request.url).pathname===${JSON.stringify(base)})e.respondWith(fetch(e.request).catch(()=>new Response("Нет соединения. Проверьте сеть и обновите страницу.",{headers:{"Content-Type":"text/plain;charset=utf-8","Cache-Control":"no-store"}})))})`,
        "text/javascript",
      );
    }
    const n = parseInt(file),
      asset = inventory.find(
        (x) =>
          x.business === a && x.id === v.profile.logo && x.kind === "image",
      );
    const color = /^#[a-f0-9]{6}$/i.test(v.design.accent)
      ? v.design.accent
      : "#0875eb";
    const initial = v.name.replace(/[^\p{L}\d]/gu, "").slice(0, 1) || "T";
    const icon = asset
      ? fs.readFileSync(__dirname + "/assets/" + asset.file)
      : Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="${color}"/><text x="256" y="356" text-anchor="middle" font-family="sans-serif" font-weight="bold" font-size="290" fill="white">${initial}</text></svg>`,
        );
    return send(await sharp(icon).resize(n, n).png().toBuffer(), "image/png");
  };
};
