const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const url = "http://127.0.0.1:18998";
function jwt(role, sub) {
  const prefix = [
    { alg: "HS256", typ: "JWT" },
    { role, sub, exp: Math.floor(Date.now() / 1000) + 3600 },
  ]
    .map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"))
    .join(".");
  return (
    prefix +
    "." +
    createHmac("sha256", process.env.A42_KEY).update(prefix).digest("base64url")
  );
}
exports.jwt = jwt;
exports.start = async (q, legacy) => {
  await q(require("node:fs").readFileSync("supabase/consumer_v1.sql", "utf8"));
  await q(`create role rest43 login noinherit;grant anon,authenticated,service_role to rest43;
 alter table public.clients enable row level security;
 alter table public.businesses enable row level security;
 alter table public.orders enable row level security;
 grant select,update on public.clients to authenticated;
 create table public.catalog_demo(label text,listed boolean);
 insert into public.catalog_demo values('public',true),('private',false);
 alter table public.catalog_demo enable row level security;
 grant select on public.catalog_demo to anon,authenticated;
 create policy listed on public.catalog_demo for select to anon,authenticated using(listed);
 create function public.old_profile_demo() returns int language sql security definer set search_path=pg_catalog as 'select 1';
 revoke all on function public.old_profile_demo from public,anon,authenticated;`);
  const child = require("child_process").spawn(process.env.PGRST_BIN, [], {
    env: {
      PGRST_DB_URI:
        "postgresql://rest43@localhost/postgres?host=" +
        process.env.A42_SOCKET +
        "&sslmode=disable",
      PGRST_DB_ANON_ROLE: "anon",
      PGRST_JWT_SECRET: process.env.A42_KEY,
      PGRST_SERVER_HOST: "127.0.0.1",
      PGRST_SERVER_PORT: "18998",
      PGRST_DB_SCHEMAS: "public",
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  child.unref();
  process.on("exit", () => child.kill());
  const service = jwt("service_role");
  async function request(path, key, method = "GET", body) {
    const res = await fetch(url + "/" + path, {
      redirect: "error",
      method,
      headers: {
        "Content-Type": "application/json",
        Prefer: "return=representation",
        ...(key ? { Authorization: "Bearer " + key } : {}),
      },
      body: JSON.stringify(body),
    });
    return {
      status: res.status,
      data: await res.json().catch(() => null),
      ok: res.ok,
    };
  }
  for (let n = 0; n < 80; n++) {
    if (child.exitCode !== null) throw Error("PostgREST stopped");
    if (
      await request("catalog_demo").then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await new Promise((r) => setTimeout(r, 100));
  }
  for (const key of [null, legacy]) {
    assert.deepEqual((await request("catalog_demo", key)).data, [
      { label: "public", listed: true },
    ]);
    for (const call of [
      ...(process.env.AUTH44 === "1"
        ? [
            ["cashback_transactions"],
            ["order_access_grants"],
            [
              "rpc/tiyin_buyer44",
              "POST",
              {
                space: "storefront",
                biz: null,
                app: null,
                digest_in: null,
                operation: "overview",
                order_key: null,
              },
            ],
          ]
        : []),
      ["clients"],
      ["clients?id=not.is.null", "PATCH", { bonus_balance: 0 }],
      ["orders"],
      ["businesses"],
      ["rpc/old_profile_demo", "POST", {}],
      ["rpc/consumer_v1", "POST", { uid: null, op: "read" }],
      [
        "rpc/tiyin_attempt",
        "POST",
        {
          cmd: "clean",
          ticket: null,
          browser_key: null,
          destination: null,
          address: null,
          verifier_in: null,
          pin: null,
        },
      ],
      [
        "rpc/tiyin_access",
        "POST",
        {
          space: "os",
          biz: null,
          app: null,
          digest_in: null,
          action_name: "business.read",
          object_id: null,
        },
      ],
      [
        "rpc/tiyin_auth43",
        "POST",
        {
          op: "check",
          space: "consumer",
          biz: null,
          app: null,
          digest_in: null,
          digest_out: null,
          subject_id: null,
          proof: null,
        },
      ],
    ]) {
      const r = await request(call[0], key, call[1], call[2]);
      if (call[0].startsWith("rpc/")) assert.ok(!r.ok);
      if (r.ok) assert.deepEqual(r.data, []);
      else
        assert.ok([401, 403, 404].includes(r.status), call[0] + " " + r.status);
    }
  }
  console.log(
    "PASS PostgREST anon, GoTrue JWT, RPC grants, RLS select/update, public catalog",
  );
  return async (name, args) => {
    const r = await request("rpc/" + name, service, "POST", args);
    if (!r.ok) throw Error("RPC " + name + " " + r.status + " " + r.data?.code);
    return { data: r.data };
  };
};
