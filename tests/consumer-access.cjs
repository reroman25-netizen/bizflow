// Requires clean disposable consumer fixture and TIYIN_APP_V1=1.
const assert = require("node:assert/strict");
const url = "http://127.0.0.1:3004/api/consumer";
const shop = "10000000-0000-4000-8000-000000000001",
  client = "40000000-0000-4000-8000-000000000001";
async function call(actor, payload, status = 200) {
  const headers = { "Content-Type": "application/json" };
  if (actor) headers.Authorization = "Bearer fixture-" + actor;
  const r = await fetch(url, {
    headers,
    ...(payload
      ? { method: "POST", body: JSON.stringify({ shop, ...payload }) }
      : {}),
  });
  assert.equal(r.status, status, actor + " " + payload?.op);
  return r.json();
}
(async () => {
  await call(null, { op: "issue" }, 401);
  await call("new", { op: "issue" }, 403);
  await call("owner-b", { op: "publish", published: false }, 409);
  await call("owner", { op: "publish", published: false });
  assert(!(await call(null)).companies.some((c) => c.id === shop));
  assert(
    (await call("buyer")).companies.some((c) => c.id === shop && !c.listed),
  );
  await call("owner", { op: "publish", published: true });
  const op = "operator";
  const withdrawn = await call(op, { op: "issue" });
  await call("owner", { op: "publish", published: false });
  await call("owner", { op: "publish", published: true });
  await call("owner", { op: "confirm", client, code: withdrawn.code }, 409);
  const old = await call(op, { op: "issue" });
  const { code } = await call(op, { op: "issue" });
  await call("owner", { op: "confirm", client, code: old.code }, 409);
  await call("owner-b", { op: "confirm", client, code }, 409);
  await call("owner", { op: "confirm", client, code });
  await call("owner", { op: "confirm", client, code }, 409);
  const account = await call(op);
  assert.deepEqual(account.balances, [{ business_id: shop, amount: 456 }]);
  assert.deepEqual(account.orders, []);
  await call(op, { op: "unlink" });
  assert.deepEqual((await call(op)).balances, []);
  const save = {
    op: "save",
    rev: 0,
    prefs: {
      city: "Алматы",
      favorites: [shop],
      alerts: true,
      remember: false,
      hidden: [],
      layout: ["bonus"],
    },
  };
  await call(op, save);
  await call(op, save, 409);
  assert.equal((await call(op)).sync.rev, 1);
  assert.equal((await call("owner")).sync, null);
  await call(
    op,
    { ...save, rev: 1, prefs: { ...save.prefs, layout: ["earn"] } },
    400,
  );
  console.log(
    "PASS consent, cross-shop, identity, rotation, replay, balance isolation, unlink, preferences CAS",
  );
})();
