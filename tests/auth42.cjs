// Requires the private socket and real GoTrue started by auth42.sh.
const assert = require("node:assert/strict"),
  { randomUUID: uuid, createHmac } = require("node:crypto");
const read = (f) => require("node:fs").readFileSync(f, "utf8");
const sql = (n) => read("supabase/auth42/" + n + ".sql");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = "http://127.0.0.1:18995";
const mail = uuid() + "@example.org",
  other = uuid() + "@example.org";
const socket = process.env.A42_SOCKET;
assert.match(socket, /^\/tmp\/a42-\w+$/);
const pool = new (require("pg").Pool)({
  host: socket,
  user: "postgres",
  database: "postgres",
  port: 5432,
  ssl: false,
});
const q = async (text, args) => (await pool.query(text, args)).rows;
async function api(path, body, key, method = "POST") {
  const r = await fetch(root + path, {
    method,
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: "Bearer " + key } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(path + " " + r.status + " " + data.error_code);
  return data;
}
async function inbox(email) {
  for (let i = 0; i < 30; i++) {
    const res = await fetch("http://127.0.0.1:18126/" + email, {
      redirect: "error",
    });
    if (res.ok) {
      const token = await res.text();
      assert.ok(/^\d{6}$/.test(token));
      return token;
    }
    await sleep(100);
  }
  throw Error("SMTP timeout");
}
async function otp(email = mail) {
  await sleep(1150);
  await api("/otp", { email, create_user: true });
  const token = await inbox(email);
  const verify = () => api("/verify", { email, token, type: "email" });
  const session = await verify();
  await assert.rejects(verify);
  return session;
}
async function main() {
  const verifier = uuid() + uuid();
  const challenge = require("node:crypto")
    .createHash("sha256")
    .update(verifier)
    .digest("base64url");
  const address = uuid() + "@example.org";
  await api("/otp", {
    email: address,
    create_user: true,
    code_challenge: challenge,
    code_challenge_method: "s256",
  });
  const pin = await inbox(address);
  const fingerprint = require("node:crypto")
    .createHash("sha224")
    .update(address + pin)
    .digest("hex");
  const redir = await fetch(
    root + "/verify?type=signup&token=pkce_" + fingerprint,
    { redirect: "manual" },
  );
  const code = new URL(redir.headers.get("location")).searchParams.get("code");
  assert.ok(code, "Missing local PKCE code");
  const exchange = () =>
    api("/token?grant_type=pkce", { auth_code: code, code_verifier: verifier });
  assert.ok((await exchange()).access_token);
  await assert.rejects(exchange);
  console.log("PASS email PKCE exchange and replay");
  const simultaneous = uuid() + "@example.org";
  const sends = await Promise.allSettled(
    [1, 2].map(() => api("/otp", { email: simultaneous, create_user: true })),
  );
  assert.ok(sends.some((s) => s.status === "fulfilled"));
  console.log(
    "Concurrent same-email OTP sends accepted",
    sends.filter((s) => s.status === "fulfilled").length,
  );
  const [first, second] = await Promise.all([otp(), otp(other)]);
  console.log(
    "PASS parallel GoTrue OTP and replay",
    JSON.parse(
      Buffer.from(first.access_token.split(".")[1], "base64url"),
    ).amr.map((v) => v.method),
  );
  const u = first.user.id,
    v = second.user.id;
  const [a, b, x, y, z, c, d] = Array.from({ length: 7 }, () => uuid());
  await q(`create table businesses(id uuid primary key,owner_id uuid,is_active boolean default true);
 create table products(id uuid primary key,business_id uuid);
 create table orders(id uuid primary key,business_id uuid);
 create table clients(id uuid primary key,business_id uuid,user_id uuid,bonus_balance int default 300);
 insert into businesses(id,owner_id) values('${a}','${u}'),('${b}','${v}');
 insert into clients(id,business_id,user_id) values('${c}','${a}','${u}'),('${d}','${b}','${v}');
 insert into orders values(gen_random_uuid(),'${a}');
 ${read("supabase/apps/01_foundation.sql")}
 insert into tiyin_apps.apps(id,business_id,name) values('${x}','${a}','A1'),('${y}','${a}','A2'),('${z}','${b}','B1');
 insert into tiyin_apps.registrations(business_id,app_id,client_id,actor) values
 ('${a}','${x}','${c}','${u}'),('${a}','${y}','${c}','${u}'),('${b}','${z}','${d}','${v}');`);
  const snapshot = () =>
    q(
      "select (select jsonb_agg(b order by id) from businesses b) businesses,(select jsonb_agg(c order by id) from clients c) clients,(select jsonb_agg(o) from orders o) orders,(select jsonb_agg(id order by id) from auth.users) users",
    );
  const before = await snapshot();
  await q(sql("01_sessions"));
  const migration = await pool.connect();
  try {
    await assert.rejects(migration.query(sql("01_sessions")), {
      code: "42P06",
    });
  } finally {
    await migration.query("rollback");
    migration.release();
  }
  const rpc = async (_, args, role = "service_role") => {
    const conn = await pool.connect();
    try {
      await conn.query("begin");
      await conn.query("set local role " + role);
      const r = await conn.query(
        "select public.tiyin_auth42($1,$2,$3,$4,$5,$6,$7,$8) as data",
        Object.values(args),
      );
      await conn.query("commit");
      return r.rows[0];
    } finally {
      await conn.query("rollback");
      conn.release();
    }
  };
  const denied = (role) =>
    assert.rejects(rpc("", Array(8).fill(null), role), { code: "42501" });
  await denied("service_role");
  await q(sql("02_test_only"));
  await denied("anon");
  await denied("authenticated");
  await q("insert into tiyin_auth.customers(actor) values($1)", [u]);
  const ts = require("typescript"),
    mod = {};
  new Function(
    "exports",
    "require",
    ts.transpileModule(read("lib/auth/session.server.ts"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )(mod, require);
  const origin = "https://test.invalid";
  const req = (cookie = "", extra = {}) =>
    new Request(origin, {
      method: "POST",
      headers: { origin, "x-tiyin-csrf": "1", cookie, ...extra },
    });
  const service = (scope, businessId, appId) =>
    mod.isolatedAuth({ rpc }, origin, { scope, businessId, appId });
  const os = service("os", a),
    consumer = service("consumer"),
    store = (id, biz = a) => service("storefront", biz, id);
  const A = store(x),
    B = store(y),
    C = store(z, b);
  const cookieOf = (result) => {
    const h = result.headers.get("set-cookie");
    assert.match(h, /HttpOnly; Secure; SameSite=Lax/);
    assert.ok(!h.includes("Domain="));
    return h.split(";")[0];
  };
  const login = async (s, p) =>
    cookieOf(await s.issue(req("fake=fixation"), async () => p));
  await assert.rejects(login(os, first));
  process.env.NODE_ENV = "test";
  process.env.TIYIN_AUTH42 = "isolated";
  await assert.rejects(login(store(z, a), second));
  await assert.rejects(login(C, first));
  await assert.rejects(login(os, second));
  await assert.rejects(login(consumer, second));
  const race = await Promise.allSettled([login(A, first), login(B, first)]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  const [ca, cb] = race[0].value
    ? [race[0].value, await login(B, await otp())]
    : [await login(A, await otp()), race[1].value];
  const cc = await login(C, second),
    osProof = await otp(),
    co = await login(os, osProof);
  const consumerProof = await otp(),
    cu = await login(consumer, consumerProof);
  const deviceProof = await otp(),
    device = await login(A, deviceProof);
  const jar = [ca, cb, cc, co, cu].join("; ");
  const check = async (s, cookie) => s.authorize(req(cookie));
  const demo = async () =>
    Promise.all(
      [os, A, B, C, consumer].map((s) =>
        check(s, jar).then(
          () => true,
          (e) => {
            assert.equal(e.message, "Session denied");
            return false;
          },
        ),
      ),
    );
  assert.deepEqual(await demo(), [true, true, true, true, true]);
  console.log("OS A1 A2 B1 Consumer", await demo());
  assert.equal((await check(A, jar)).context.clientId, c);
  await assert.rejects(check(B, ca.replace(x, y)));
  await assert.rejects(check(store(x, b), ca));
  await assert.rejects(check(service("os", b), co));
  await assert.rejects(check(A, ca + "; " + ca));
  for (const h of [
    { origin: "https://foreign.invalid" },
    { "x-tiyin-csrf": "" },
    { "sec-fetch-site": "cross-site" },
    { authorization: "Bearer fake" },
  ])
    await assert.rejects(A.logout(req(ca, h)));
  await A.logout(req(jar));
  await assert.rejects(login(A, first));
  assert.deepEqual(await demo(), [true, false, true, true, true]);
  console.log(
    "Logout A1",
    await demo(),
    "second device",
    !!(await check(A, device)),
  );
  const rotations = await Promise.allSettled([
    A.rotate(req(device)),
    A.rotate(req(device)),
  ]);
  assert.equal(rotations.filter((r) => r.status === "fulfilled").length, 1);
  const next = cookieOf(rotations.find((r) => r.value).value);
  await assert.rejects(check(A, device));
  await check(A, next);
  const refresh = (p) =>
    api("/token?grant_type=refresh_token", { refresh_token: p.refresh_token });
  const refreshed = await refresh(deviceProof);
  assert.ok(refreshed.refresh_token !== deviceProof.refresh_token);
  await check(A, next);
  await api("/logout?scope=local", {}, refreshed.access_token);
  await assert.rejects(check(A, next));
  await check(B, cb);
  console.log("PASS rotation, local GoTrue logout and concurrent refresh");
  const adminHeader = [
    { alg: "HS256", typ: "JWT" },
    { role: "service_role", exp: Math.floor(Date.now() / 1000) + 180 },
  ]
    .map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"))
    .join(".");
  const admin =
    adminHeader +
    "." +
    createHmac("sha256", process.env.A42_KEY)
      .update(adminHeader)
      .digest("base64url");
  const ban = (duration) =>
    api("/admin/users/" + u, { ban_duration: duration }, admin, "PUT");
  await ban("1h");
  await assert.rejects(check(os, co));
  await assert.rejects(check(consumer, cu));
  await check(C, cc);
  await ban("none");
  console.log("PASS GoTrue admin ban");

  await q("update businesses set is_active=false where id=$1", [b]);
  await assert.rejects(check(C, cc));
  await q("update businesses set is_active=true where id=$1", [b]);
  await q("delete from tiyin_apps.registrations where app_id=$1", [z]);
  await assert.rejects(check(C, cc));
  const globalProof = await otp();
  const globalCookie = await login(os, globalProof);
  const freshConsumer = await login(consumer, await otp());
  await api("/logout?scope=global", {}, globalProof.access_token);
  await assert.rejects(check(os, globalCookie));
  await assert.rejects(check(consumer, freshConsumer));
  console.log("PASS global GoTrue logout");
  await sleep(1300);
  await api("/recover", { email: mail });
  const recover = await api("/verify", {
    email: mail,
    type: "recovery",
    token: await inbox(mail),
  });
  await api("/user", { password: uuid() }, recover.access_token, "PUT");
  console.log("PASS GoTrue recovery and password reset");
  const final = await login(os, await otp());
  await q("update businesses set owner_id=$1 where id=$2", [v, a]);
  await assert.rejects(check(os, final));
  await q("update businesses set owner_id=$1 where id=$2", [u, a]);
  await q(
    "update tiyin_auth.sessions set issued_at=now()-interval '1 hour', expires_at=now()-interval '1 minute' where scope='os'",
  );
  await assert.rejects(check(os, final));
  await assert.rejects(os.rotate(req(final)));
  const live = await login(consumer, await otp());
  await check(consumer, live);
  await q("update tiyin_auth.customers set active=false");
  await assert.rejects(check(consumer, live));
  await q("update tiyin_auth.customers set active=true");
  await check(consumer, live);
  const activeCookie = live.split("=")[1];
  assert.equal(
    (
      await q(
        "select count(*) n from tiyin_auth.sessions where token_hash=$1",
        [activeCookie],
      )
    )[0].n,
    "0",
  );
  await q("delete from tiyin_auth.gate");
  await assert.rejects(check(consumer, live));
  await q(sql("02_test_only"));
  await q(sql("03_disable"));
  await q(sql("03_disable"));
  await denied("service_role");
  await q(sql("02_test_only"));
  await assert.rejects(check(consumer, live));
  await q(sql("03_disable"));
  assert.deepEqual(await snapshot(), before);
  console.log(
    "PASS expiry, permission changes, disable twice, no resurrection, data preservation",
  );
}
main()
  .catch((e) => {
    console.error(e.message, e.stack.split("\n").slice(1, 5));
    process.exitCode = 1;
  })
  .finally(() => pool.end());
