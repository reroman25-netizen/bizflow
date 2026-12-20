// Synthetic provider confirmation is a DB fixture. This test sends no SMS.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  { Client } = require("pg");
const socket = process.env.TIYIN_APPS_LOCAL_SOCKET;
assert.match(socket, /^\/tmp\/a42-\w+$/);
const { coffee } = JSON.parse(fs.readFileSync(socket + "/bindings"));
const db = new Client({
  host: socket,
  port: 5432,
  database: "postgres",
  user: "postgres",
  ssl: false,
});
const cookies = new Map(),
  url = "http://127.0.0.1:3007/apps/" + coffee.app + "/";
const email = "crm" + crypto.randomUUID().slice(0, 8) + "@example.org";
const headers = {
  origin: process.env.TIYIN_APPS_ORIGIN,
  "x-pwa-app": coffee.app,
  "x-tiyin-csrf": "1",
  "content-type": "application/json",
};
async function api(op, body, status = 200) {
  const r = await fetch(url + op, {
    method: "POST",
    headers: { ...headers, cookie: [...cookies.values()].join("; ") },
    body: JSON.stringify(body),
  });
  for (const c of r.headers.getSetCookie())
    cookies.set(c.split("=")[0], c.split(";")[0]);
  assert.equal(r.status, status, op);
  return r.json();
}
(async () => {
  await db.connect();
  const v = await (await fetch(url + "view")).json();
  assert.equal(v.scope.business, coffee.business);
  const { state } = await api("start", { email });
  const code = await (await fetch("http://127.0.0.1:18126/" + email)).text();
  await api("finish", { state, code });
  const {
    rows: [{ id: actor }],
  } = await db.query("select id from auth.users where email=$1", [email]);
  const count = async () =>
    Number(
      (
        await db.query(
          "select count(*) n from clients where user_id=$1 and business_id=$2",
          [actor, coffee.business],
        )
      ).rows[0].n,
    );
  const buy = async (phone) => {
    const draft = {
      id: crypto.randomUUID(),
      lines: [{ id: v.products[0].id, quantity: 1 }],
    };
    const { stamp } = await api("checkout", { ...draft, action: "quote" });
    const order = {
      ...draft,
      stamp,
      phone,
      action: "confirm",
      name: "CRM Тест",
      address: "",
      comment: "",
      pay: "cash",
      receive: "pickup",
      use: false,
    };
    const a = await api("checkout", order);
    assert.equal(
      a.receipt.order_code,
      (await api("checkout", order)).receipt.order_code,
    );
  };
  await buy("+77000000000");
  assert.equal(await count(), 0);
  const phone = "777" + require("node:crypto").randomInt(10000000, 99999999);
  await db.query(
    "update auth.users set phone=$1,phone_confirmed_at=now() where id=$2",
    [phone, actor],
  );
  await buy("+77000000000");
  assert.equal(await count(), 0);
  await buy("+" + phone);
  assert.equal(await count(), 1);
  const result = await api("buyer", { operation: "overview" });
  assert.equal(result.state, "unlinked");
  assert.equal(result.canLink, true);
  assert.equal(
    (await api("buyer", { operation: "link" })).state,
    "reauthenticate",
  );
  await api("check", {}, 400);
  console.log(
    "PASS unverified CRM, mismatch, verified contact, replay and explicit link with session revocation",
  );
})()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
