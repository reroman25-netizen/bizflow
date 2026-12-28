// Run only in the disposable Blocks Studio cluster, after GoTrue migrations.
const { readFileSync } = require("node:fs");
const { Client } = require("pg");

const read = (name) => readFileSync("supabase/" + name + ".sql", "utf8");
const statement = (source, start, end) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  if (from < 0 || to <= from) throw Error("Isolated SQL fixture contract changed");
  return source.slice(from, to);
};
module.exports = async function prepare() {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3233" ||
      process.env.TIYIN_BLOCKS_STUDIO_STAGE_5 !== "1" ||
      process.env.SUPABASE_INTERNAL_URL) throw Error("Isolated Blocks Studio required");
  const db = new Client({ connectionString: "postgresql://postgres@127.0.0.1:55463/blocks_stage3" });
  await db.connect();
  const run = async (name, sql) => {
    try { await db.query(sql); }
    catch (error) { throw new Error(name + ": " + error.message, { cause: error }); }
  };
  try {
    const marker = await db.query("select to_regprocedure('public.blocks_test_uid()') as fixture");
    if (!marker.rows[0].fixture) throw Error("Missing isolated database marker");

    await run("fixture columns", readFileSync("tests/support/blocks-stage5-commerce.sql", "utf8"));
    // The local schema starts with the same checkout contract used in the
    // existing unified PWA integration tests. Install the original routines.
    await run("guest checkout", read("secure_order_access"));
    const ledger = read("secure_bonus_ledger");
    await run("outbox", read("secure_order_outbox"));
    await run("finance routines", statement(ledger, "CREATE SCHEMA", "CREATE FUNCTION tiyin_finance.guard_write"));
    const settlement = read("finance_identity").split("$ddl$").find((body) =>
      body.startsWith("CREATE OR REPLACE FUNCTION public.settle_order_bonus"));
    if (!settlement) throw Error("Missing settlement routine");
    await run("settlement", settlement);
    await run("wallet checkout", statement(read("storefront_wallet"), "CREATE OR REPLACE FUNCTION", "DO $verify$"));
    await run("wallet ACL", `
      revoke all on function public.create_order_with_access,public.settle_order_bonus from public,authenticated,anon;
      grant execute on function public.create_order_with_access,public.settle_order_bonus to service_role;
    `);
    await run("existing order attribution", read("apps/02_guard"));
    for (const file of ["01_sessions", "04_registration", "07_boundary", "11_buyer"]) {
      await run(file, read("auth42/" + file));
    }
    await run("PWA checkout", read("apps/04_pwa_checkout"));
    await run("runtime", read("apps/06_next_runtime"));
    await run("PWA services", read("apps/07_next_services"));
    await run("catalog snapshot", statement(read("apps/catalog_v2"),
      "create or replace function tiyin_runtime_api.snapshot", "create or replace function public.tiyin_apps_catalog"));
    await run("runtime login", "alter role tiyin_runtime login");
    await run("local activation", read("apps/08_next_enable"));
    await run("test offers", `
      update public.businesses set delivery_enabled=true,delivery_pricing_mode='fixed',
        delivery_fixed_price=650,cashback_enabled=true,cashback_percent=5,cashback_max_redeem_percent=50;
      update tiyin_apps.apps set auth_enabled=true where not legacy;
      insert into tiyin_apps.services(business_id,app_id,service,enabled,settings)
        select business_id,id,cfg.service,true,cfg.settings from tiyin_apps.apps
        cross join (values ('payments','{"cash":true}'::jsonb),
          ('delivery','{"courier":true,"pickup":true,"mode":"fixed","price":650}'::jsonb),
          ('bonuses','{"bonuses":true}'::jsonb)) cfg(service,settings)
        where not legacy on conflict do nothing;
      notify pgrst,'reload schema';
    `);
  } finally {
    await db.end();
  }
};

if (require.main === module) {
  module.exports().catch((error) => { console.error(error); process.exitCode = 1; });
}
