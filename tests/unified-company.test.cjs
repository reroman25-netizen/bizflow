const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const ts = require("typescript");

const source = ts.transpileModule(readFileSync("lib/companyStorefront.server.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const store = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const app = "30000000-0000-4000-8000-000000000001";

function scenario({ directory = { [store]: app }, owner = store, host = "tiyin.kz", active = true } = {}) {
  const env = { NEXT_PUBLIC_TIYIN_APPS: "1", TIYIN_APPS_ORIGIN: "https://tiyin.kz",
    TIYIN_COMPANY_STOREFRONTS: JSON.stringify(directory) };
  const queries = [];
  const read = async (sql, args) => {
    queries.push([sql, args]);
    return { rows: owner ? [{ business: owner }] : [] };
  };
  const mocks = {
    react: { cache: fn => fn },
    "next/headers": { headers: async () => new Headers({ host }) },
    "./appsPool.server.cjs": { appsPool: () => ({ query: read }) },
    "./storefrontPwaServer": { getStorefrontPwa: async () => active ? { id: store } : null },
  };
  const exports = {};
  new Function("require", "exports", "process", source)(key => mocks[key], exports, { env });
  return { companyApp: exports.companyApp, queries };
}

test("Unified company route binds only a published app of that active company", async () => {
  const allowed = scenario();
  assert.equal(await allowed.companyApp("fixture"), app);
  assert.deepEqual(allowed.queries, [["select * from tiyin_runtime_api.binding($1)", [app]]]);
  for (const owner of [other, null]) {
    assert.equal(await scenario({ owner }).companyApp("fixture"), null);
  }
});

test("Unified company route preserves legacy rendering without a usable origin and mapping", async () => {
  for (const options of [
    { host: "app.tiyin.kz" }, { directory: { [other]: app } },
    { directory: { [store]: "invalid" } }, { active: false },
  ]) {
    const { companyApp, queries } = scenario(options);
    assert.equal(await companyApp("fixture"), null);
    assert.deepEqual(queries, []);
  }
});
