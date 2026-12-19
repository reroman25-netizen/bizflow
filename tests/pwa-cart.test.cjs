const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { parseLines, quote, totals } = require("../lib/pwaCart.ts");
const id = require("node:crypto").randomUUID(),
  line = { id, quantity: 2 };
test("PWA guest cart validates transport and rejects invalid and duplicate lines", () => {
  for (const quantity of [
    0,
    -1,
    1.5,
    "1",
    null,
    Infinity,
    NaN,
    {},
    100,
    Number.MAX_SAFE_INTEGER,
  ])
    assert.equal(parseLines([{ id, quantity }]), null);
  for (const raw of [
    null,
    {},
    [line, line],
    [{ ...line, price: 1 }],
    [{ ...line, seen: 5 }],
    [{ ...line, app_id: id }],
    [{ ...line, id: "__proto__" }],
    Array(101).fill(line),
  ])
    assert.equal(parseLines(raw), null);
  assert.deepEqual(parseLines([line]), [line]);
});
test("PWA unavailable products never contribute to totals and stored prices do not set prices", () => {
  const lines = parseLines(
    [
      { ...line, seen: 2 },
      { id: require("node:crypto").randomUUID(), quantity: 3 },
    ],
    true,
  );
  const cart = quote(lines, [{ id, name: "Кофе", price: 1250 }]);
  assert.equal(cart.total, 2500);
  assert.equal(cart.count, 2);
  assert.deepEqual(Object.keys(cart.items[1]), ["id", "quantity"]);
  assert.deepEqual(totals([]), { total: 0, count: 0 });
});
