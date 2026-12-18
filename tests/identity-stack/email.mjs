import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const host = "http://127.0.0.1:18997";
const email = "tg_" + Date.now() + "@telegram.tiyin.kz",
  personal = randomUUID() + "@example.org",
  password = randomUUID();
async function call(path, body, access, method = "POST") {
  const r = await fetch(host + path, {
    method,
    redirect: "error",
    headers: {
      "content-type": "application/json",
      ...(access ? { authorization: "Bearer " + access } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json();
  if (!r.ok) throw Error([method, path, r.status, d.error_code].join(" "));
  return d;
}
async function confirm(address, type) {
  const m = await fetch("http://127.0.0.1:18126/" + address, {
    redirect: "error",
  });
  assert.equal(m.status, 200, "expected local message");
  return call("/verify", { type, token_hash: await m.text() });
}
assert.equal((await call("/health", null, null, "GET")).version, "v2.186.0");
await call("/signup", { email, password });
const original = await confirm(email, "signup");
const actor = original.user.id;
const read = () => call("/user", null, original.access_token, "GET");
await call("/user", { email: personal }, original.access_token, "PUT");
await confirm(personal, "email_change");
assert.equal((await read()).email, email);
console.log("PASS new address alone does not change technical mailbox");
await confirm(email, "email_change");
const login = await call("/token?grant_type=password", {
  email: personal,
  password,
});
assert.equal(login.user.id, actor);
assert.equal(login.user.email, personal);
console.log("PASS both confirmations preserve original UUID");
