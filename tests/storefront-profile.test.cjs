const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
function compile(path, imports = {}) {
  const js = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText;
  const out = {};
  new Function("exports", "require", js)(
    out,
    (id) => id === "./phoneCheckout" ? compile("lib/phoneCheckout.ts") : imports[id] ?? require(id),
  );
  return out;
}
const db = {};
const imports = {
  "@/lib/supabaseAdmin": { getSupabaseAdmin: () => db },
  "@/lib/webPush": {},
  "@/lib/cashback": {},
};
const notify = compile("lib/telegramNotify.ts", imports);
test("owner always receives once, independently of manager order", () => {
  const resolve = notify.resolveOrderRecipientChatIds;
  const a = { chat_id: "101" },
    b = { chat_id: "102" };
  assert.deepEqual(resolve("103", [a, b, a]), ["101", "102", "103"]);
  assert.deepEqual(resolve("101", [b, a]), ["102", "101"]);
  assert.deepEqual(resolve("101", []), ["101"]);
  assert.deepEqual(resolve("", [b]), ["102"]);
});
test("manager edits preserve owner; owner connection uses authenticated profile only", async () => {
  const { PATCH } = compile("app/api/dashboard/order-recipients/route.ts", {
    ...imports,
    "@/lib/telegramNotify": notify,
  });
  const patch = (body) =>
    PATCH(
      new Request("https://example.test", {
        method: "PATCH",
        headers: { authorization: "Bearer synthetic" },
        body: JSON.stringify(body),
      }),
    );
  db.auth = { getUser: async () => ({ data: { user: { id: "owner" } } }) };
  const channel = { owner_telegram_chat_id: "123" };
  db.from = (table) => ({
    select() {
      return this;
    },
    eq(k, v) {
      assert.equal(k, table === "profiles" ? "id" : "owner_id");
      assert.equal(v, "owner");
      return this;
    },
    async maybeSingle() {
      return { data: { id: "shop" } };
    },
    async single() {
      return { data: { telegram_id: "456" } };
    },
    async upsert(row) {
      assert.equal(row.business_id, "shop");
      Object.assign(channel, row);
      return {};
    },
  });
  assert.equal((await patch({ recipients: [{ chat_id: "789" }] })).status, 200);
  assert.equal(channel.owner_telegram_chat_id, "123");
  assert.equal((await patch({ connectOwner: true, owner: "999" })).status, 200);
  assert.equal(channel.owner_telegram_chat_id, "456");
  assert.equal(channel.telegram_order_recipients[0].chat_id, "789");
  assert.equal((await patch({ recipients: [] })).status, 200);
  assert.equal(channel.owner_telegram_chat_id, "456");
});
test("wallet lookup requires buyer and business, rejects ambiguity", async () => {
  const { buyerWallet } = compile("lib/cashback.ts", imports);
  const rows = [{ id: "one" }];
  db.from = (table) => {
    assert.equal(table, "clients");
    const filters = {};
    return {
      select() {
        return this;
      },
      eq(k, v) {
        filters[k] = v;
        return this;
      },
      limit(n) {
        assert.equal(n, 2);
        assert.deepEqual(filters, { business_id: "A", user_id: "X" });
        return { data: rows };
      },
    };
  };
  assert.equal(await buyerWallet("A", null), null);
  assert.equal((await buyerWallet("A", "X")).id, "one");
  rows.push({ id: "two" });
  await assert.rejects(buyerWallet("A", "X"), /Ambiguous/);
});
