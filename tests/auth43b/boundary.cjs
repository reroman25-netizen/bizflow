const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = async ({ q, origin, a, b, x, y, z, u, clean, legacy }) => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const device = await browser.newContext({ ignoreHTTPSErrors: true });
    const p = await device.newPage();
    const response = await p.goto(origin + "/auth43/");
    assert.match(
      response.headers()["content-security-policy"],
      /frame-ancestors 'none'/,
    );
    const post = async (k, action, data = {}, headers = {}) => {
      const r = await device.request.post(
        origin + "/auth43/" + k + "/" + action,
        { data, headers: { origin, "x-tiyin-csrf": "1", ...headers } },
      );
      assert.match(r.headers()["cache-control"], /no-store/);
      assert.ok(!r.headers()["access-control-allow-origin"]);
      return { ok: r.ok(), ...(await r.json()) };
    };
    const login = async (k, email = "owner@example.org") => {
      await delay(1600);
      const attempt = await post(k, "start", { email });
      assert.ok(attempt.state, "Missing OTP for " + k);
      assert.ok(
        (
          await post(k, "finish", {
            state: attempt.state,
            code: attempt.testCode,
          })
        ).ok,
      );
    };
    const test = async (k, action, id, allow, headers = {}, extra = {}) => {
      const r = await post(k, "access", { action, id, ...extra }, headers);
      assert.equal(r.ok, allow, k + " " + action);
      if (allow) assert.equal(r.id, id);
      else assert.equal(r.id, undefined);
    };
    await login("os");
    await test("os", "business.read", a, true);
    await test("os", "business.read", b, false);
    await test("os", "app.manage", x, true);
    await test("os", "app.manage", z, false);
    await test("os", "business.read", a, false, {
      authorization: "Bearer " + legacy,
    });
    await test("os", "business.read", a, false, {
      origin: "https://other.invalid",
    });
    await test("os", "business.read", a, false, { "x-tiyin-csrf": "" });
    await test("os", "business.read", a, false, {}, { business_id: b });
    assert.equal((await post("coffee", "check")).ok, false);
    await login("coffee");
    await test("coffee", "registration.read", x, true);
    await test("coffee", "registration.read", y, false);
    await test("coffee", "registration.read", z, false);
    await test("coffee", "business.read", a, false);
    await test(
      "coffee",
      "registration.read",
      x,
      false,
      {},
      { app_id: y, client_id: u },
    );
    await test("coffee", "registration.delete", x, false);
    await login("bakery");
    await test("bakery", "registration.read", y, false);
    await login("app");
    const [{ id }] = await q(
      "select id from tiyin_auth.customers where actor=$1",
      [u],
    );
    await test("app", "profile.read", id, true);
    await test("app", "business.read", a, false);
    await test("app", "registration.read", x, false);
    await test("coffee", "profile.read", id, false);
    await test("os", "profile.read", id, false);
    const cookies = (await device.cookies()).filter((c) =>
      c.name.startsWith("__Host-t43-"),
    );
    assert.equal(cookies.length, 4);
    assert.ok(
      cookies.every((c) => c.secure && c.httpOnly && c.sameSite === "Lax"),
    );
    assert.deepEqual(
      await p.evaluate(async () => [
        localStorage.length,
        sessionStorage.length,
        (await caches.keys()).length,
        (await navigator.serviceWorker.getRegistrations()).length,
      ]),
      [0, 0, 0, 0],
    );
    await post("app", "logout");
    assert.ok(
      !(await device.cookies()).some((c) =>
        ["__Host-entry-app", "__Host-t43-consumer"].includes(c.name),
      ),
    );
    await test("app", "profile.read", id, false);
    await test("coffee", "registration.read", x, true);
    await login("app", "another@example.org");
    await test("app", "profile.read", id, false);
    await q("update tiyin_apps.apps set auth_enabled=false where id=$1", [x]);
    await test("coffee", "registration.read", x, false);
    await q("update tiyin_apps.apps set auth_enabled=true where id=$1", [x]);
    await test("coffee", "registration.read", x, false);
    await login("coffee");
    await q(
      "delete from tiyin_apps.registrations where app_id=$1 and actor=$2",
      [x, u],
    );
    await test("coffee", "registration.read", x, false);
    const second = (
      await q(
        "select actor from tiyin_auth.customers where actor<>$1 limit 1",
        [u],
      )
    )[0].actor;
    await q("update businesses set owner_id=$1 where id=$2", [second, b]);
    await login("os", "owner@example.org");
    await q("update businesses set owner_id=null where id=$1", [a]);
    await q("update businesses set owner_id=$1 where id=$2", [u, a]);
    await test("os", "business.read", a, false);
    const [{ email }] = await q("select email from auth.users where id=$1", [
      second,
    ]);
    await login("os", email);
    await test("os", "business.read", b, true);
    await test("os", "business.read", a, false);
    await q(
      "update auth.users set banned_until=now()+interval '1 hour' where id=$1",
      [second],
    );
    await q("update auth.users set banned_until=null where id=$1", [second]);
    await test("os", "business.read", b, false);
    await login("os", "preliminary@example.org");
    await test("os", "business.read", a, false);
    const t = await post("coffee", "start", { email: "ttl@example.org" });
    assert.ok(t.state);
    await q(
      "update tiyin_auth.attempts set created_at=now()-interval '4 minutes'",
    );
    assert.equal(
      (await post("coffee", "finish", { state: t.state, code: t.testCode })).ok,
      false,
    );
    await clean();
    assert.equal((await q("select * from tiyin_auth.attempts")).length, 0);
    console.log(
      "PASS 4.3B ownership, registration, scope, legacy JWT, cookies, CSRF, caches, revocation, expiry, cleanup",
    );
  } finally {
    await browser.close();
  }
};
