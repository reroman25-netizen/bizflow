const test = require("node:test");
const assert = require("node:assert/strict");
const { confirmed, summarize, day } = require("../app/dashboard/finance.ts");
const now = Date.parse("2026-12-17T09:00:00Z");
const row = {
  business_id: "a",
  id: "x",
  created_at: new Date(now).toISOString(),
  source: "web",
  payment_provider: "kaspi",
  payment_status: "paid",
  total_price: 4000,
};
test("Finance accepts a paid order once and isolates businesses", () => {
  const rows = [
    row,
    row,
    { ...row, business_id: "b", total_price: 21 },
    ...["unpaid", "pending_review", "failed"].map((payment_status) => ({
      ...row,
      id: payment_status,
      payment_status,
    })),
  ];
  const items = confirmed(rows, "a");
  assert.equal(items.length, 1);
  assert.equal(confirmed(rows, "b")[0].amount, 21);
  assert.deepEqual(confirmed(rows, "c"), []);
  for (const d of [1, 7, 30, 90, 365]) {
    for (const [s, m] of [
      ["", ""],
      ["web", ""],
      ["", "Kaspi"],
      ["web", "Kaspi"],
    ]) {
      const stats = summarize(items, d, now, s, m);
      assert.equal(stats.total, 4000);
      assert.equal(
        stats.bins.reduce((a, b) => a + b.amount, 0),
        4000,
      );
      assert.equal(stats.change, null);
    }
  }
});
test("Finance compares equal elapsed intervals and intersects independent filters", () => {
  const entries = confirmed(
    [
      row,
      {
        ...row,
        id: "b",
        source: "invoice",
        payment_provider: "halyk",
        total_price: 1000,
      },
      {
        ...row,
        id: "old",
        created_at: new Date(now - 7 * day).toISOString(),
        total_price: 2000,
      },
    ],
    "a",
  );
  assert.equal(summarize(entries, 7, now).change, 150);
  assert.equal(summarize(entries, 7, now, "web").change, 100);
  assert.equal(summarize(entries, 7, now, "invoice", "Kaspi").total, 0);
  assert.equal(summarize(entries, 7, now, "invoice", "Halyk ePay").total, 1000);
  assert.equal(summarize([], 7, now).total, 0);
});
