// Local disposable GoTrue only. Do not use deployment credentials.
import assert from "node:assert/strict";
import { createHmac, randomBytes, createHash } from "node:crypto";
const stack = process.argv.includes("--stack");
const issuer = "http://127.0.0.1:18999";
const host = stack ? "http://127.0.0.1:18800/auth/v1" : issuer;
if (stack) {
  const check = await fetch(host + "/health");
  assert.equal(check.status, 401);
  assert.equal(check.headers.get("server"), "kong/3.9.1");
}
const rand = () => randomBytes(32).toString("base64url");
const enc = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
const claims = (t) => JSON.parse(Buffer.from(t.split(".")[1], "base64url"));
const body =
  enc({ alg: "HS256", typ: "JWT" }) +
  "." +
  enc({ role: "service_role", exp: Math.floor(Date.now() / 1000) + 120 });
const admin =
  body +
  "." +
  createHmac("sha256", "isolated-fixture-only-12345678901234567890")
    .update(body)
    .digest("base64url");
async function call(
  path,
  data,
  token,
  method = data ? "POST" : "GET",
  deny = false,
) {
  const r = await fetch(host + path, {
    method,
    redirect: "manual",
    headers: {
      ...(stack ? { apikey: "local-public-fixture" } : {}),
      "content-type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  const o = await r.json().catch(() => ({}));
  if (deny) {
    assert.ok(r.status >= 400 && r.status < 500, path + " " + r.status);
    return;
  }
  if (!r.ok)
    throw Error(
      [
        path.split("?")[0],
        r.status,
        o.error_description || o.msg || o.message || o.error,
      ].join(" "),
    );
  return o;
}
assert.equal((await call("/health")).version, "v2.186.0");
const discovery = await call("/.well-known/openid-configuration");
assert.equal(discovery.token_endpoint, issuer + "/oauth/token");
const center = await call("/signup", {
  email: rand() + "@example.org",
  password: rand(),
});
const uuid = center.user.id;
for (const service of ["app", "business", "shop"]) {
  const redirect_uri = "https://" + service + ".tiyin.invalid/auth/sso";
  const client = await call(
    "/admin/oauth/clients",
    {
      client_name: service,
      redirect_uris: [redirect_uri],
      client_type: "public",
      token_endpoint_auth_method: "none",
    },
    admin,
  );
  const client_id = client.client_id || client.id;
  assert.ok(client_id);
  const code_verifier = rand(),
    nonce = rand(),
    state = rand();
  const p = new URLSearchParams({
    redirect_uri,
    client_id,
    nonce,
    state,
    scope: "email",
    response_type: "code",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256")
      .update(code_verifier)
      .digest("base64url"),
  });
  const r = await fetch(host + "/oauth/authorize?" + p, { redirect: "manual" });
  const landing = new URL(r.headers.get("location"));
  assert.equal(
    landing.origin + landing.pathname,
    "https://id.tiyin.invalid/auth/consent",
  );
  const path =
    "/oauth/authorizations/" + landing.searchParams.get("authorization_id");
  const details = await call(path, null, center.access_token);
  assert.equal(details.client.id, client_id);
  const callback = new URL(
    (await call(path + "/consent", { action: "approve" }, center.access_token))
      .redirect_url,
  );
  assert.equal(callback.searchParams.get("state"), state);
  const grant = {
    code: callback.searchParams.get("code"),
    client_id,
    redirect_uri,
    code_verifier,
    grant_type: "authorization_code",
  };
  const auth = await call("/oauth/token", grant);
  assert.equal(claims(auth.access_token).client_id, client_id);
  assert.equal(claims(auth.access_token).role, "authenticated");
  assert.equal((await call("/user", null, auth.access_token)).id, uuid);
  await call("/oauth/token", grant, null, "POST", true);
  const refresh = {
    grant_type: "refresh_token",
    refresh_token: auth.refresh_token,
  };
  await call("/token?grant_type=refresh_token", refresh, null, "POST", true);
  if (stack) await new Promise((resolve) => setTimeout(resolve, 1100));
  const short = stack && service === "app" && process.argv.includes("--expiry");
  const next = short
    ? await (
        await fetch("http://127.0.0.1:18996/oauth/token", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...refresh, client_id }),
          redirect: "error",
        })
      ).json()
    : await call("/oauth/token", { ...refresh, client_id });
  if (short) assert.equal(next.expires_in, 10);
  const rest = "http://127.0.0.1:18998/fixture";
  const headers = {
    authorization: "Bearer " + next.access_token,
    "content-type": "application/json",
  };
  assert.equal(
    (
      await fetch(rest, {
        headers,
        method: "POST",
        body: JSON.stringify({ label: service }),
      })
    ).status,
    201,
  );
  const rows = await (await fetch(rest, { headers })).json();
  assert.ok(rows.some((x) => x.label === service));
  assert.ok(rows.every((x) => x.owner_id === uuid));
  assert.equal(claims(next.access_token).sub, uuid);
  let afterRevoke;
  if (stack && service === "app") {
    assert.ok(next.access_token !== auth.access_token);
    const other = await call("/signup", {
      email: rand() + "@example.org",
      password: rand(),
    });
    afterRevoke = await (
      await import("./identity-stack/services.mjs")
    ).checkServices(
      uuid,
      auth.access_token,
      next.access_token,
      other.access_token,
    );
  }
  if (service === "app")
    await call(
      "/user/oauth/grants?client_id=" + client_id,
      null,
      center.access_token,
      "DELETE",
    );
  else await call("/logout?scope=local", null, next.access_token, "POST");
  await call(
    "/oauth/token",
    { ...refresh, client_id, refresh_token: next.refresh_token },
    null,
    "POST",
    true,
  );
  if (afterRevoke) await afterRevoke(short);
  console.log(
    "PASS",
    service,
    "UUID, RLS, PKCE, replay, refresh and revocation",
  );
}
