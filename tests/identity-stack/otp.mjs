// Disposable GoTrue, local SMTP only. The fixture uses a two-second SMTP cooldown.
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
const url = "http://127.0.0.1:18995";
const { auth } = createClient("http://127.0.0.1:18995", "local-fixture", {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    flowType: "pkce",
    detectSessionInUrl: false,
  },
  global: {
    fetch: (input, init) => {
      const u = new URL(input);
      assert.equal(u.origin, url);
      return fetch(url + u.pathname.replace(/^\/auth\/v1/, "") + u.search, {
        ...init,
        redirect: "error",
      });
    },
  },
});
const email = randomUUID() + "@example.org";
const send = () =>
  auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
const verify = (token) => auth.verifyOtp({ type: "email", email, token });
async function read(address = email) {
  const m = await fetch("http://127.0.0.1:18127/" + address, {
    redirect: "error",
  });
  assert.equal(m.status, 200);
  const code = await m.text();
  assert.ok(/^\d{6}$/.test(code), "mail must contain exactly six digits");
  return code;
}
const first = await send();
assert.equal(first.error?.code, undefined);
assert.equal(first.data.session, null);
const code = await read();
assert.equal((await send()).error?.status, 429);
assert.ok((await verify(code === "000000" ? "000001" : "000000")).error);
const verified = await verify(code);
assert.ok(verified.data.user?.email_confirmed_at);
const id = verified.data.user.id;
assert.ok((await verify(code)).error);
await auth.signOut({ scope: "local" });
await sleep(2200);
assert.ok(!(await send()).error);
const again = await verify(await read());
assert.equal(again.data.user?.id, id);
console.log(
  "PASS six-digit signup, cooldown, wrong code, single use and repeat UUID",
);
// Regression: a previously proposed password is not a verified credential.
// Run only with the first-confirmation guard installed in the fixture.
const prior = randomUUID(),
  personal = randomUUID() + "@example.org";
const pending = await auth.signUp({ email: personal, password: prior });
assert.ok(!pending.error && !pending.data.session);
await sleep(2200);
assert.ok(!(await auth.signInWithOtp({ email: personal })).error);
const owner = await auth.verifyOtp({
  email: personal,
  token: await read(personal),
  type: "email",
});
assert.ok(owner.data.session);
await auth.signOut({ scope: "local" });
assert.ok(
  (await auth.signInWithPassword({ email: personal, password: prior })).error,
);
const chosen = randomUUID();
await sleep(2200);
assert.ok(!(await auth.signInWithOtp({ email: personal })).error);
const reentry = await auth.verifyOtp({
  email: personal,
  token: await read(personal),
  type: "email",
});
assert.equal(reentry.data.user.id, owner.data.user.id);
assert.ok(!(await auth.updateUser({ password: chosen })).error);
await auth.signOut({ scope: "local" });
await sleep(2200);
assert.ok(!(await auth.signInWithOtp({ email: personal })).error);
assert.equal(
  (
    await auth.verifyOtp({
      email: personal,
      token: await read(personal),
      type: "email",
    })
  ).data.user.id,
  owner.data.user.id,
);
await auth.signOut({ scope: "local" });
assert.equal(
  (await auth.signInWithPassword({ email: personal, password: chosen })).data
    .user.id,
  owner.data.user.id,
);
console.log(
  "PASS prior unverified password discarded and verified password retained across OTP",
);
