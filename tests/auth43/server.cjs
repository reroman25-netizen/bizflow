const fs = require("node:fs"),
  http = require("node:http"),
  assert = require("node:assert/strict"),
  { randomUUID: uuid } = require("node:crypto"),
  es = require("esbuild");
const read = (p) => fs.readFileSync(p, "utf8");
assert.match(process.env.A42_SOCKET, /^\/tmp\/a42-\w+$/);
process.env.NODE_ENV = "test";
process.env.TIYIN_AUTH42 = "isolated";
const origin = process.env.AUTH43_ORIGIN || "https://localhost:3433";
const pool = new (require("pg").Pool)({
  host: process.env.A42_SOCKET,
  user: "postgres",
  database: "postgres",
  port: 5432,
  ssl: false,
});
const q = async (s, args) => (await pool.query(s, args)).rows;
const sql = (n) => read("supabase/auth42/" + n + ".sql");
const bindings = process.env.PWA53_BINDINGS
  ? JSON.parse(read(process.env.PWA53_BINDINGS))
  : null;
const a = bindings?.coffee.business ?? uuid(),
  b = uuid(),
  x = bindings?.coffee.app ?? uuid(),
  y = bindings?.bakery.app ?? uuid(),
  z = uuid();
const store = (businessId, appId) => ({
  scope: "storefront",
  businessId,
  appId,
});
const routes = new Map([
  ["os", { scope: "os", businessId: null }],
  ["app", { scope: "consumer" }],
  ["coffee", store(a, x)],
  ["bakery", store(a, y)],
  ["studio", store(b, z)],
]);
async function main() {
  const email = "owner@example.org";
  const auth = async (path, data) => {
    const r = await fetch("http://127.0.0.1:18995/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    assert.ok(r.ok);
    return r.json();
  };
  await auth("otp", { email, create_user: true });
  const token = await (await fetch("http://127.0.0.1:18126/" + email)).text();
  const first = await auth("verify", { email, token, type: "email" });
  const u = first.user.id,
    v = uuid();
  const unified = process.env.PWA10 === "1";
  if (unified) await require("../pwa/unified.cjs")({ q, auth, a, x });
  else
    await q(`create table businesses(id uuid primary key,owner_id uuid unique,name text,category text,city text,is_active boolean default true);
 create table products(id uuid primary key,business_id uuid);
 create table orders(id uuid primary key,business_id uuid);
 create table clients(id uuid primary key,business_id uuid,user_id uuid,bonus_balance int default 300);
 insert into businesses(id,owner_id) values('${a}','${u}'),('${b}','${v}');
 insert into clients(id,business_id,user_id) values(gen_random_uuid(),'${a}','${u}');
 insert into orders values(gen_random_uuid(),'${a}');
 ${read("supabase/apps/01_foundation.sql")}
 insert into tiyin_apps.apps(id,business_id,name) values('${x}','${a}','A1'),('${y}','${a}','A2'),('${z}','${b}','B1');
 insert into tiyin_apps.registrations(business_id,app_id,actor,client_id) select business_id,'${x}',user_id,id from clients;
 ${sql("01_sessions")}
 ${sql("04_registration")}
 ${sql("07_boundary")}
 ${sql("05_preview_only")}
 ${sql("08_boundary_test_only")}`);
  if (bindings) {
    assert.equal(process.env.AUTH44, "1");
    for (const [key, { business, app }] of Object.entries(bindings)) {
      assert.equal(business, a);
      assert.match(key, /^(coffee|bakery|shop|info)$/);
      if (!unified && !routes.has(key))
        await q(
          "insert into tiyin_apps.apps(id,business_id,name) values($1,$2,$3)",
          [app, business, key],
        );
      routes.set("pwa-" + key, store(business, app));
    }
  }
  const fixture =
    !unified && process.env.AUTH44 === "1"
      ? await require("../auth44/fixture.cjs")({ q, auth, sql, a, b, x, y, z })
      : null;
  const rpc = process.env.PGRST_BIN
    ? await require("../auth43b/rest.cjs").start(q, first.access_token)
    : async (name, args, role = "service_role") => {
        if (
          ![
            "tiyin_buyer44",
            "tiyin_access",
            "tiyin_auth43",
            "tiyin_attempt",
          ].includes(name)
        )
          throw Error();
        const conn = await pool.connect();
        try {
          await conn.query("begin");
          await conn.query("set local role " + role);
          const r = await conn.query(
            "select public." +
              name +
              "(" +
              Object.keys(args)
                .map((_, i) => "$" + (i + 1))
                .join(",") +
              ") as data",
            Object.values(args),
          );
          await conn.query("commit");
          return r.rows[0];
        } finally {
          await conn.query("rollback");
          conn.release();
        }
      };
  const clean = () =>
    rpc("tiyin_attempt", {
      cmd: "clean",
      ticket: null,
      browser_key: null,
      destination: null,
      address: null,
      verifier_in: null,
      pin: null,
    });
  setInterval(
    () => clean().catch(() => console.error("Attempt cleanup failed")),
    60000,
  ).unref();
  const bundle = (entry, platform) =>
    es.buildSync({
      entryPoints: [entry],
      write: false,
      bundle: true,
      platform,
      jsx: "automatic",
      define: {
        "process.env.NODE_ENV":
          platform === "browser" ? '"production"' : "process.env.NODE_ENV",
      },
    }).outputFiles[0].text;
  const mod = { exports: {} };
  new Function("module", "require", bundle("lib/auth/entry.server.ts", "node"))(
    mod,
    require,
  );
  const google = process.env.GOTRUE_EXTERNAL_GOOGLE_ENABLED === "true";
  const run = mod.exports.entries(
    origin,
    { rpc },
    routes,
    google,
    async (actor, fields) => {
      const values = ["name", "category", "city"].map((k) => fields[k]?.trim());
      assert.ok(values.every((v) => v && v.length <= 80));
      const result = await q(
        "insert into businesses(id,owner_id,name,category,city) values(gen_random_uuid(),$1,$2,$3,$4) on conflict(owner_id) do nothing returning id",
        [actor, ...values],
      );
      assert.equal(result.length, 1);
    },
  );
  const files = () => ({
    "/auth43/screen.js": [
      "text/javascript",
      bundle("tests/auth43/screen.jsx", "browser"),
    ],
    "/auth43/style.css": [
      "text/css",
      [
        "components/ui/system.css",
        "app/auth/identity.css",
        "tests/auth43/style.css",
        ...(fixture
          ? [
              "components/storefront/buyer.css",
              "components/pwa/account-history.css",
            ]
          : []),
      ]
        .map(read)
        .join("\n"),
    ],
  });
  const assets = files();
  const html =
    '<!doctype html><html lang="ru"><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>TIYIN · Вход</title><link rel=stylesheet href="/auth43/style.css"><body data-buyer="' +
    (fixture ? "yes" : "no") +
    '" data-google="' +
    google +
    '"><div id="root"></div><script src="/auth43/screen.js"></script></body></html>';
  const handler = async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    );
    try {
      const url = new URL(req.url, origin),
        [, prefix, key, action] = url.pathname.split("/");
      if (
        bindings &&
        origin === "https://localhost:3433" &&
        prefix === "pwa51"
      ) {
        const proxy = http.request(
          {
            host: "127.0.0.1",
            port: 3451,
            path: req.url,
            headers: req.headers,
            method: req.method,
          },
          (r) => {
            res.writeHead(r.statusCode, r.headers);
            r.pipe(res);
          },
        );
        proxy.on("error", () => {
          res.writeHead(503);
          res.end();
        });
        return req.pipe(proxy);
      }
      if (bindings && prefix === "auth43" && key?.startsWith("pwa-")) {
        const slug = key.slice(4);
        if (
          unified &&
          /^a[0-9a-f]{32}$/.test(slug) &&
          !Object.hasOwn(bindings, slug)
        ) {
          const [row] = await q(
            "select business_id business,id app from tiyin_apps.apps where business_id=$1 and id=$2 and auth_enabled and not legacy",
            [a, slug.slice(1)],
          );
          if (row) {
            bindings[slug] = row;
            routes.set(key, store(row.business, row.app));
          }
        }
        if (!Object.hasOwn(bindings, slug)) throw Error();
        if (req.method === "GET" && !action) {
          res.writeHead(303, { Location: "/pwa51/" + slug + url.search });
          return res.end();
        }
        if (
          req.headers["x-pwa-app"] !== bindings[slug].app ||
          ![
            "start",
            "finish",
            "google",
            "buyer",
            "check",
            "rotate",
            "logout",
          ].includes(action)
        )
          throw Error();
      }
      if (req.method === "GET" || req.method === "HEAD") {
        const [type, data] = Object.hasOwn(assets, url.pathname)
          ? assets[url.pathname]
          : ["text/html", html];
        res.setHeader("Content-Type", type + ";charset=utf-8");
        return res.end(data);
      }
      if (prefix !== "auth43" || !routes.has(key) || req.method !== "POST")
        throw Error();
      let raw = "";
      for await (const part of req) {
        raw += part;
        if (raw.length > 2048) throw Error();
      }
      const response = await run(
        new Request(url, { method: "POST", headers: req.headers }),
        key,
        action,
        JSON.parse(raw),
      );
      const out = Object.fromEntries(response.headers);
      delete out["set-cookie"];
      if (response.headers.has("set-cookie"))
        res.setHeader("Set-Cookie", response.headers.getSetCookie());
      res.writeHead(response.status, out);
      res.end(await response.text());
    } catch {
      res.writeHead(403);
      res.end("{}");
    }
  };
  const local = origin === "https://localhost:3433";
  const server = local
    ? require("node:https").createServer(
        {
          key: read(process.env.A42_SOCKET + "/key"),
          cert: read(process.env.A42_SOCKET + "/cert"),
        },
        handler,
      )
    : http.createServer(handler);
  server.listen(local ? 3433 : 3434, "127.0.0.1", () =>
    console.log("AUTH43 ready"),
  );
  if (process.env.BROWSER43 === "1") {
    try {
      if (bindings)
        return await require("../pwa/account-check.cjs")({ q, origin, x });
      if (fixture) {
        await require("../auth44/test.cjs")({
          q,
          origin,
          legacy: first.access_token,
          fixture,
          a,
          b,
          x,
          y,
          z,
        });
        await q(sql("13_buyer_stop"));
        await q(sql("13_buyer_stop"));
        assert.equal(
          (
            await q(
              "select has_function_privilege('service_role','public.tiyin_buyer44(text,uuid,uuid,text,text,uuid)','execute') allowed",
            )
          )[0].allowed,
          false,
        );
        return;
      }
      if (process.env.BOUNDARY_ONLY !== "1")
        await require("./browser.cjs")(q, origin);
      if (process.env.PGRST_BIN) await require("../auth43b/race.cjs")();
      if (process.env.PGRST_BIN)
        await require("../auth43b/boundary.cjs")({
          q,
          origin,
          a,
          b,
          x,
          y,
          z,
          u,
          clean,
          legacy: first.access_token,
        });
      await q(sql("09_boundary_stop"));
      await q(sql("09_boundary_stop"));
      await q(sql("10_boundary_rollback"));
      await q(sql("07_boundary"));
      await q(sql("09_boundary_stop"));
      assert.equal(
        (await q("select * from tiyin_auth.sessions where revoked_at is null"))
          .length,
        0,
      );
    } finally {
      server.close();
      await pool.end();
    }
  }
}
main().catch((e) => {
  console.error(e.message.slice(0, 1600), e.stack.split("\n").slice(1, 4));
  process.exit(1);
});
