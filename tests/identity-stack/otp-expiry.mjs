import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const email = randomUUID() + "@example.org";
const send = (path, data) =>
  fetch("http://127.0.0.1:18994/" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
    redirect: "error",
  });
assert.ok((await send("otp", { email, create_user: true })).ok);
const token = await (await fetch("http://127.0.0.1:18127/" + email)).text();
assert.ok(/^\d{6}$/.test(token));
await new Promise((r) => setTimeout(r, 5100));
const response = await send("verify", { email, type: "email", token });
const data = await response.json();
assert.ok(!response.ok && !data.access_token);
console.log("PASS short expiry", response.status, data.error_code);
