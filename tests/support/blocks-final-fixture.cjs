const { Client } = require("pg");
const { readFileSync, writeFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
(async () => {
  if (process.env.TIYIN_BLOCKS_STUDIO_STAGE_6 !== "1" || process.env.TIYIN_BLOCKS_STUDIO_FINAL !== "1" ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3233") throw Error("Final release fixture required");
  const db = new Client({ connectionString: "postgresql://postgres@127.0.0.1:55463/blocks_stage3" });
  await db.connect();
  try {
    if (!(await db.query("select to_regprocedure('public.blocks_test_uid()') as fixture")).rows[0].fixture)
      throw Error("Wrong database");
    const f = process.env.BLOCKS_STAGE3_FIXTURE;
    const fixture = JSON.parse(readFileSync(f, "utf8"));
    const cafe = fixture.businesses.find((row) => row.key === "cafe");
    fixture.privateApp = randomUUID();
    fixture.legacyShadow = randomUUID();
    await db.query(`insert into tiyin_apps.apps(id,business_id,name,settings,legacy)
      values($1,$3,'Закрытый черновик','{"shop":true}',false),
        ($2,$3,'Историческая запись','{"renderer":"legacy"}',true)`, [fixture.privateApp, fixture.legacyShadow, cafe.id]);
    await db.query(`insert into tiyin_apps.designs(app_id,business_id,state,revision,document)
      values($1,$2,'draft',1,'{"version":1,"theme":"ocean","menu":true,"pages":[{"title":"Главная","blocks":[{"kind":"text","text":"Личный черновик"}]}]}')`, [
      fixture.privateApp, cafe.id,
    ]);
    await db.query("insert into tiyin_apps.placements values($1,$2,$3,true,0)", [fixture.privateApp,cafe.id,cafe.products[0]]);
    await db.query(readFileSync("supabase/apps/blocks_studio_final.sql", "utf8"));
    await db.query(readFileSync("supabase/apps/blocks_studio_approved.sql", "utf8"));
    await db.query(readFileSync("supabase/apps/blocks_studio_catalog.sql", "utf8"));
    writeFileSync(f, JSON.stringify(fixture));
  } finally {
    await db.end();
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
