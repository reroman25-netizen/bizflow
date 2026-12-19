// Diagnostic of the pre-5.4A contract only. Never use outside the disposable finance fixture.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
module.exports = async ({ a, u, card, customer, first, q, x, buy }) => {
  const phone = "+77000000008";
  const old = randomUUID();
  const snapshot = () =>
    first(`select
    (select count(*) from cashback_transactions) ledger,
    (select count(*) from tiyin_outbox) outbox,
    (select count(*) from orders) orders,
    (select count(*) from order_access_grants) grants,
    (select count(*) from order_checkout_requests) requests,
    (select count(*) from clients) clients,
    (select jsonb_agg(jsonb_build_array(oid,prosrc,proacl) order by oid)
     from pg_proc where pronamespace='public'::regnamespace and proname in
     ('adjust_client_bonus','create_order_with_access','merge_bonus_clients',
      'prepare_invoice_bonus_order','settle_order_bonus')) protected`);
  const before = await snapshot();
  await q(
    "insert into clients(id,business_id,phone,name,orders_count,total_spent) values($1,$2,$3,'Original',7,800)",
    [old, a, phone],
  );
  await x.query("begin");
  try {
    const guest = await buy(x, null, phone);
    assert.equal(guest.client_id, old);
    const stats = (
      await x.query(
        "select orders_count,total_spent from clients where id=$1",
        [old],
      )
    ).rows[0];
    assert.equal(Number(stats.orders_count), 8);
    assert.equal(Number(stats.total_spent), 900);
    const pending = await buy(x, customer, phone);
    assert.equal(pending.client_id, null);
    const linked = await buy(x, u, phone);
    assert.equal(linked.client_id, card);
    const grants = (
      await x.query(
        "select buyer_id,actions from order_access_grants where order_id=$1 and business_id=$2",
        [pending.id, a],
      )
    ).rows;
    assert.equal(grants[0].buyer_id, customer);
    assert.ok(grants[0].actions.includes("history"));
    console.log(
      "REPRODUCED guest contact match 7/800 -> 8/900, pending null CRM with grant, implicit actor lookup",
    );
  } finally {
    await x.query("rollback");
    await q("delete from clients where id=$1 and business_id=$2", [old, a]);
  }
  assert.deepEqual(await snapshot(), before);
  console.log("PASS rollback, protected bodies and ACL unchanged");
};
