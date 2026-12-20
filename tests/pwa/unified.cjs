// A single disposable cluster behind the two loopback HTTP listeners.
const fs = require("node:fs");
const read = (n) => fs.readFileSync("supabase/" + n + ".sql", "utf8");
module.exports = async ({ q, auth, a, x }) => {
  const ledger = read("secure_bonus_ledger"),
    identity = read("finance_identity"),
    wallet = read("storefront_wallet");
  const settlement = identity
    .split("$ddl$")
    .find((s) =>
      s.startsWith("CREATE OR REPLACE FUNCTION public.settle_order_bonus"),
    );
  await q(`
 update business_payment_secrets set freedom_secret_key='local-only';
 alter table clients add bonus_balance integer default 0,add bonus_expires_at timestamptz;
 alter table businesses add cashback_expire_days int default 90,add cashback_welcome_bonus int default 0,add invoice_cashback_enabled boolean;
 alter table orders add terms_accepted_at timestamptz,add cashback_refunded_at timestamptz,add cashback_awarded_at timestamptz;
 create table cashback_transactions(id uuid primary key default gen_random_uuid(),business_id uuid,client_id uuid,order_id uuid,order_code text,type text,amount int,balance_after int,note text,created_at timestamptz default now());
 create table deliveries(id uuid primary key default gen_random_uuid(),business_id uuid,order_id uuid,status text,created_at timestamptz default now());
 create table tiyin_outbox(business_id uuid,order_id uuid,kind text,operation_key text,target text,delivery_mode text);
 ${read("secure_order_access")
   .split("CREATE FUNCTION public.create_order_with_access")[0]
   .replace(/ALTER TABLE public.orders ADD CONSTRAINT .*;/, "")}commit;
 alter table order_checkout_requests add checkout_response jsonb;
 ${ledger.slice(ledger.indexOf("CREATE SCHEMA"), ledger.indexOf("CREATE FUNCTION tiyin_finance.guard_write"))}
 ${settlement}
 ${wallet.slice(wallet.indexOf("CREATE OR REPLACE FUNCTION"), wallet.indexOf("DO $verify$"))}
 revoke all on function public.create_order_with_access,public.settle_order_bonus from public,authenticated,anon;
 grant execute on function public.create_order_with_access,public.settle_order_bonus to service_role;
 ${read("apps/02_guard")}
 ${["01_sessions", "04_registration", "07_boundary", "05_preview_only", "08_boundary_test_only", "11_buyer", "12_buyer_test_only"].map((n) => read("auth42/" + n)).join("\n")}
 ${read("apps/04_pwa_checkout")}
 insert into tiyin_apps.purchase_gate values(true);
 insert into tiyin_apps.services(business_id,app_id,service,enabled,settings)
 select business_id,id,v.k,true,v.cfg from tiyin_apps.apps cross join (values
 ('payments','{"cash":true,"halyk":true,"freedom":true,"kaspi":true}'::jsonb),
 ('delivery','{"pickup":true,"courier":true,"yandex":true}'::jsonb),('bonuses','{"bonuses":true}'::jsonb))v(k,cfg)
 where not legacy on conflict do nothing;
 `);
  const email = "demo@example.org";
  await auth("otp", { email, create_user: true });
  const token = await (await fetch("http://127.0.0.1:18126/" + email)).text();
  const { user } = await auth("verify", { email, token, type: "email" });
  await q(
    "with c as (insert into clients(business_id,user_id,name,phone,bonus_balance) values($1,$2,'Алия','+77000000000',3500) returning id) insert into tiyin_apps.registrations(business_id,app_id,actor,client_id) select $1,$3,$2,id from c",
    [a, user.id, x],
  );
};
