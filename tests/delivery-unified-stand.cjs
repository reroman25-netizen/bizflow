const assert = require("node:assert/strict");
const { Client } = require("pg");
const { test } = require("node:test");
const path = require("node:path");

const base = "http://127.0.0.1:3000";
const business = "10000000-0000-4000-8000-000000000001";
const actor = "20000000-0000-4000-8000-000000000001";
const oil = "30000000-0000-4000-8000-000000000001";
const parts = "30000000-0000-4000-8000-000000000002";
const other = "30000000-0000-4000-8000-000000000003";
const order = "60000000-0000-4000-8000-000000000001";
const active = "60000000-0000-4000-8000-000000000003";
const yandex = "60000000-0000-4000-8000-000000000005";
const courier = "50000000-0000-4000-8000-000000000001";

async function hub(query = "", owner = 1, body) {
  const response = await fetch(base + "/api/dashboard/couriers" + query, {
    signal: AbortSignal.timeout(25000),
    headers: { Authorization: "Bearer delivery-stand-owner-" + owner, "Content-Type": "application/json" },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json() };
}

test("isolated delivery stand: app filters, ownership, concurrent assignment and atomic payroll", async () => {
  const pg = new Client({ host:path.resolve("../.cache/tiyin-delivery-unified"),port:3193,user:"postgres",database:"postgres" });
  const otherConnection = new Client({ host:path.resolve("../.cache/tiyin-delivery-unified"),port:3193,user:"postgres",database:"postgres" });
  await Promise.all([pg.connect(),otherConnection.connect()]);
  const q = async (sql, bindings, client = pg) => (await client.query(sql,bindings)).rows;
  let originals, baseCourier;
  try {
    originals = await q("select id,status,delivered_at,updated_at from deliveries where order_id=$1",[active]);
    [baseCourier] = await q("select completed_count,total_earned from business_couriers where id=$1",[courier]);
    const global = (await hub()).data;
    assert.deepEqual(global.apps.map(app => app.id),[oil,parts]);
    assert.equal(global.deliveries.some(d => d.order_id === yandex),false);
    const specific = (await hub("?app="+oil)).data;
    assert.deepEqual(specific.pendingOrders.map(x => x.id),[order]);
    assert.equal((await hub("?app="+other)).status,404);
    assert.equal((await fetch(base+"/api/dashboard/couriers")).status,401);
    const summary = await hub("?resource=dispatch-overview&period=month");
    assert.equal(summary.status,200);
    assert.ok(summary.data.total > 0);
    assert.equal(summary.data.points.reduce((total,count) => total+count,0),summary.data.total);
    const otherSummary = await hub("?resource=dispatch-overview&period=month",2);
    assert.equal(otherSummary.status,200);
    assert.equal(otherSummary.data.total,0);
    assert.equal((await hub("?resource=dispatch-overview&period=invalid")).status,400);
    assert.equal((await fetch(base+"/api/dashboard/couriers?resource=dispatch-overview")).status,401);
    assert.equal((await hub("?resource=payroll&courier="+courier,2)).data.total,0);
    assert.equal((await hub("?app="+oil,2)).status,404);
    assert.deepEqual((await hub("",2)).data.apps.map(app => app.id),[other]);
    assert.equal((await hub("",1,{action:"assign_order",orderId:yandex,courierId:courier})).status,409);

    const request = { action:"assign_order",orderId:order,courierId:courier };
    const both = await Promise.all([hub("",1,request),hub("?app="+oil,1,request)]);
    for (const result of both) assert.equal(result.status,200,JSON.stringify(result.data));
    assert.equal(both[0].data.delivery.id,both[1].data.delivery.id);
    assert.equal(both.filter(r=>r.data.alreadyExisted === false).length,1);
    const work = "70000000-0000-4000-8000-000000000001";
    const lease = "70000000-0000-4000-8000-000000000002";
    await q("insert into tiyin_outbox(id,business_id,order_id,kind,state,claim_token,lease_until) values($1,$2,$3,'assign_courier','running',$4,now()+interval '1 hour')",
      [work,business,order,lease]);
    const winner = both[0].data.delivery;
    const [outbox] = await q("select state,last_result from tiyin_outbox where id=$1",[work]);
    assert.deepEqual(outbox,{state:"failed",last_result:"manual_assignment_required"});
    await assert.rejects(q("select save_outbox_courier_assignment($1,$2,$3,$4,'{}') id",
      [business,work,lease,winner]), /Assignment lease lost/);
    const assigned = (await hub("?app="+oil)).data;
    assert.equal(assigned.pendingOrders.length,0);
    assert.equal(assigned.deliveries.find(d=>d.order_id===order).pickup_address,"Алматы, Абая, 44");

    await q("BEGIN");
    try {
      await q("SET LOCAL ROLE service_role");
      const [management] = await q("select tiyin_apps_management($1,'management',$2,$3) cfg",[actor,oil,{business}]);
      const [configured] = await q("select tiyin_apps_management($1,'configure',$2,$3) cfg",[actor,oil,{
        business, section:"delivery",expected:management.cfg.revision,value:{pickup:true,courier:true,yandex:false,price:1234},
        pickupDetails:{city:"Алматы",address:"Новая точка теста",phone:"+77001230000",lat:43.3,lng:76.9,comment:"Тест"},
      }]);
      assert.equal(configured.cfg.delivery.price,1234);
      const [snapshot] = await q("select pickup,fee from order_delivery_terms where business_id=$1 and order_id=$2",[business,order]);
      assert.equal(snapshot.pickup.address,"Алматы, Абая, 44");
      assert.equal(snapshot.fee,500);
      const [unchanged] = await q("select tiyin_apps_management($1,'management',$2,$3) cfg",[actor,parts,{business}]);
      assert.equal(unchanged.cfg.delivery.price,1000);
    } finally { await q("ROLLBACK"); }

    const args = [business, originals[0].id,courier,new Date().toISOString()];
    const complete = client => q("select (delivery_complete_own($1,$2,$3,$4)).id",[...args],client);
    const finishes = await Promise.all([complete(pg), complete(otherConnection)]);
    assert.equal(finishes.flat().filter(row => row.id !== null).length,1);
    const [after] = await q("select completed_count,total_earned from business_couriers where id=$1",[courier]);
    assert.equal(after.completed_count,baseCourier.completed_count+1);
    assert.equal(after.total_earned,baseCourier.total_earned+800);
    const payout = (await hub("?resource=payroll&courier="+courier+"&period=all")).data;
    assert.deepEqual(payout,{count:1,total:800});
    const final = (await hub("?app="+oil)).data;
    assert.equal(final.overview.payroll,800);
    assert.equal(final.deliveries.find(d=>d.order_id===active).status,"delivered");
  } finally {
    if (baseCourier && originals?.length) {
      await q("delete from tiyin_outbox where order_id=$1",[order]);
      await q("delete from delivery_events where delivery_id in (select id from deliveries where order_id=$1)",[order]);
      await q("delete from deliveries where order_id=$1",[order]);
      await q("update deliveries set status=$2,delivered_at=$3,updated_at=$4 where id=$1",
        [originals[0].id,originals[0].status,originals[0].delivered_at,originals[0].updated_at]);
      await q("update business_couriers set completed_count=$2,total_earned=$3 where id=$1",
        [courier,baseCourier.completed_count,baseCourier.total_earned]);
      await q("update orders set status='in_progress' where id=$1",[active]);
    }
    await Promise.all([pg.end(),otherConnection.end()]);
  }
});
