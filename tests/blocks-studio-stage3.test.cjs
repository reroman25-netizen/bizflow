const { PGlite } = require("@electric-sql/pglite");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const test = require("node:test");

test("Blocks Studio uses scoped revisions and preserves both catalog identities and legacy settings", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const sql = filename => readFileSync(filename,"utf8");
  const one = async (statement, args=[]) => (await db.query(statement,args)).rows[0]?.result;
  for(const file of ["tests/support/blocks-stage3-base.sql","supabase/apps/catalog_sections.sql","supabase/apps/catalog_v2.sql"])
    await db.exec(sql(file));
  const [business, otherBusiness, owner, otherOwner, app, second, foreign, product, foreignProduct]=
    Array.from({length:9},randomUUID);
  await db.query("insert into businesses values ($1,$2,true,'A'),($3,$4,true,'B')",[business,owner,otherBusiness,otherOwner]);
  const legacy={version:1,theme:"ocean",menu:true,pages:[{title:"Главная",blocks:[]}]};
  for (const [id,scope] of [[app,business],[second,business],[foreign,otherBusiness]]) {
    await db.query("insert into tiyin_apps.apps values($1,$2,'Store', $3,false)", [id,scope,{shop:true,other:"retained"}]);
    await db.query("insert into tiyin_apps.designs values($1,$2,'published',1,$3)", [id,scope,legacy]);
  }
  await db.query("insert into products(id,business_id,name,category,price,item_type) values($1,$2,'Product','Old',100,'product'),($3,$4,'Foreign','Old',999,'product')",
    [product,business,foreignProduct,otherBusiness]);
  await db.query("insert into tiyin_apps.placements values($1,$2,$3,true,1)",[app,business,product]);
  const sections=[{name:"Section",categories:["Old"],products:[product],slides:[]}];
  await db.query("insert into tiyin_apps.catalog_sections values($1,1,$2)",[business,JSON.stringify(sections)]);
  await db.exec(sql("supabase/apps/blocks_studio_v1.sql"));
  const old=await one("select sections result from tiyin_apps.catalog_sections where business_id=$1",[business]);
  const category=old[0].categoryIds.Old;
  assert.match(category,/^[a-f0-9-]{36}$/);
  const plan={settings:{},blocks:[
    {id:randomUUID(),kind:"product",ids:[product]},
    {id:randomUUID(),kind:"category",ids:[category]},
    {id:randomUUID(),kind:"product",page:"overview",ids:[product]},
  ]};
  const write=(actor,scope,id,version,document)=>one("select public.tiyin_blocks_document($1,$2,$3,$4,$5) result",[actor,scope,id,version,document]);
  await db.exec("set role service_role");
  assert.equal((await write(owner,business,app,0,plan)).revision,1);
  const changes=await Promise.allSettled([write(owner,business,app,1,plan),write(owner,business,app,1,plan)]);
  assert.equal(changes.filter(change=>change.status==="fulfilled").length,1);
  assert.equal(changes.find(change=>change.status==="rejected").reason.code,"P4090");
  assert.equal((await write(owner,business,second,0,plan)).revision,1);
  await assert.rejects(write(otherOwner,business,app,2,plan),{code:"42501"});
  await assert.rejects(write(owner,business,foreign,0,plan),{code:"P0002"});
  const invalid=structuredClone(plan);
  invalid.blocks[2].ids=[foreignProduct];
  await assert.rejects(write(owner,business,app,2,invalid),{code:"P4220"});

  const renamed=[{...old[0],categories:["New"],categoryIds:{New:category}}];
  const saved=await one("select public.tiyin_catalog_sections_stable($1,$2,2,$3) result",[owner,business,JSON.stringify(renamed)]);
  assert.equal(saved.sections[0].categoryIds.New,category);
  const publicSnapshot=await one("select public.tiyin_blocks_snapshot($1,null) result",[app]);
  assert.equal(publicSnapshot.snapshot.products[0].category,"New");
  assert.equal(publicSnapshot.document.plan.blocks[1].ids[0],category);
  assert.deepEqual(publicSnapshot.document.plan.blocks[2],plan.blocks[2]);
  assert.deepEqual(publicSnapshot.snapshot.document,legacy);
  assert.equal(await one("select public.tiyin_blocks_snapshot($1,$2) result",[app,otherBusiness]),null);
  await db.exec("reset role; set role authenticated");
  await assert.rejects(one("select public.tiyin_blocks_snapshot($1,null) result",[app]),{code:"42501"});
  await assert.rejects(one("select settings result from tiyin_apps.apps where id=$1",[app]),{code:"42501"});
  await db.exec("reset role");
  await db.exec(sql("supabase/apps/blocks_studio_v1_rollback.sql"));
  const retained=await one("select settings result from tiyin_apps.apps where id=$1",[app]);
  assert.equal(retained.other,"retained");
  assert.equal(retained.blocksStudio.revision,2);
  assert.equal((await one("select sections result from tiyin_apps.catalog_sections where business_id=$1",[business]))[0].categoryIds.New,category);
});
