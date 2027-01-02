const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const finance = require("../app/dashboard/finance.ts");
const output = ts.transpileModule(readFileSync("app/dashboard/appAnalytics.ts", "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
const methods = {};
new Function("exports", "require", output.outputText)(methods, name => {
  assert.equal(name, "./finance");
  return finance;
});
const { appAnalytics } = methods;
const now = Date.parse("2027-01-02T10:00:00Z");
const order = (id, created_at, fields = {}) => ({
  id, created_at, business_id: "business-a", payment_status: "paid", status: "done", source: "web", total_price: 700, ...fields,
});
test("App analytics uses the same period for sales, orders and sources, while new counts stay current", () => {
  const rows = [
    order("in", "2027-01-01T19:00:00Z"),
    order("before", "2027-01-01T09:00:00Z", { total_price: 350 }),
    order("open", "2026-05-01T00:00:00Z", { payment_status: "unpaid", status: "new" }),
    order("later", "2027-01-02T11:00:00Z"),
    order("outside", "2027-01-02T05:00:00Z", { business_id: "business-b", status: "new", source: "telegram" }),
  ];
  const sameDay = appAnalytics(rows, "business-a", 1, now);
  assert.equal(sameDay.sales.total, 700);
  assert.equal(sameDay.sales.change, 100);
  assert.deepEqual(sameDay.recent.map(item => item.id), ["in"]);
  assert.deepEqual(sameDay.sources, [["web", 1]]);
  assert.equal(sameDay.newOrders, 1);
  const allTime = appAnalytics(rows, "business-a", "all", now);
  assert.equal(allTime.recent.length, 3);
  assert.equal(allTime.sales.total, 1050);
  assert.equal(allTime.sales.change, null);
  assert.equal(allTime.sales.bins.reduce((sum, bin) => sum + bin.amount, 0), 1050);
  assert.deepEqual(appAnalytics([], "business-a", "all", now).sales.bins, []);
});
