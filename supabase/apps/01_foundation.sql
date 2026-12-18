-- Proposal only. Run once, as schema owner, in a maintenance window.
begin;
set local lock_timeout='2s';
set local statement_timeout='60s';
set local search_path=pg_catalog;
create schema tiyin_apps;
revoke all on schema tiyin_apps from public,anon,authenticated,service_role;

-- A single-column FK would allow cross-business links. Keep legacy PKs unchanged.
create unique index apps_product_scope on public.products(business_id,id);
-- secure_order_access already supplies orders_business_order_key.
do $$ begin
 if not exists(select from pg_constraint where conrelid='public.orders'::regclass
   and contype in ('u','p') and not condeferrable and conkey = array[
   (select attnum from pg_attribute where attrelid='public.orders'::regclass and attname='business_id'),
   (select attnum from pg_attribute where attrelid='public.orders'::regclass and attname='id')]) then
   create unique index apps_order_scope on public.orders(business_id,id);
 end if;
end $$;
create unique index apps_client_scope on public.clients(business_id,id);

create table tiyin_apps.apps (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 160),
 legacy boolean not null default false,
 settings jsonb not null default '{}' check(jsonb_typeof(settings)='object'),
 created_at timestamptz not null default now(),
 unique(business_id,id)
);
create unique index apps_one_legacy on tiyin_apps.apps(business_id) where legacy;

create table tiyin_apps.placements (
 business_id uuid not null, app_id uuid not null, product_id uuid not null,
 published boolean not null default false,
 position bigint not null check(position>=0),
 primary key(app_id,product_id),
 foreign key(business_id,app_id) references tiyin_apps.apps(business_id,id) on delete cascade,
 foreign key(business_id,product_id) references public.products(business_id,id) on delete cascade
);
create index placements_display on tiyin_apps.placements(app_id,position,product_id);
create index placements_product on tiyin_apps.placements(business_id,product_id);

-- Only verified attribution. Orders from independent channels may have no app.
create table tiyin_apps.order_origins (
 order_id uuid primary key, business_id uuid not null, app_id uuid,
 channel text not null check(channel in ('web','pwa','telegram','whatsapp','instagram','tiyin_app','manual')),
 check(app_id is null or channel not in ('tiyin_app','manual')),
 foreign key(business_id,app_id) references tiyin_apps.apps(business_id,id) on delete no action deferrable initially deferred,
 foreign key(business_id,order_id) references public.orders(business_id,id) on delete cascade
);
create index origins_app on tiyin_apps.order_origins(business_id,app_id,order_id);

create table tiyin_apps.registrations (
 business_id uuid not null, app_id uuid not null, client_id uuid not null,
 actor uuid not null references auth.users(id) on delete cascade,
 registered_at timestamptz not null default now(),
 primary key(app_id,actor), unique(app_id,client_id),
 foreign key(business_id,app_id) references tiyin_apps.apps(business_id,id) on delete cascade,
 foreign key(business_id,client_id) references public.clients(business_id,id) on delete cascade
);
create index registrations_client on tiyin_apps.registrations(business_id,client_id);
create index registrations_actor on tiyin_apps.registrations(actor);

create table tiyin_apps.services (
 business_id uuid not null, app_id uuid not null,
 service text not null check(service in ('payments','delivery','bonuses','clients','promotion')),
 enabled boolean not null default false,
 settings jsonb not null default '{}' check(jsonb_typeof(settings)='object'),
 primary key(app_id,service),
 foreign key(business_id,app_id) references tiyin_apps.apps(business_id,id) on delete cascade
);

-- Latest published revision determines live design. Restore via a new snapshot.
create table tiyin_apps.designs (
 business_id uuid not null, app_id uuid not null,
 revision integer not null check(revision>0),
 state text not null check(state in ('draft','published')),
 document jsonb not null check(jsonb_typeof(document)='object'),
 created_at timestamptz not null default now(),
 primary key(app_id,revision),
 foreign key(business_id,app_id) references tiyin_apps.apps(business_id,id) on delete cascade
);
create index designs_live on tiyin_apps.designs(app_id,revision desc) where state='published';

-- Never expose through PostgREST. Fail closed if the server role cannot bypass RLS.
do $$
declare t text;
begin
 if not exists(select from pg_roles where rolname='service_role' and rolbypassrls) then
   raise exception 'Expected Supabase service_role BYPASSRLS';
 end if;
 foreach t in array array['apps','placements','order_origins','registrations','services','designs'] loop
   execute format('alter table tiyin_apps.%I enable row level security',t);
   execute format('alter table tiyin_apps.%I force row level security',t);
 end loop;
end $$;
revoke all on all tables in schema tiyin_apps from public,anon,authenticated,service_role;
grant usage on schema tiyin_apps to service_role;
grant select on all tables in schema tiyin_apps to service_role;
grant insert on tiyin_apps.apps,tiyin_apps.services,tiyin_apps.placements to service_role;
grant update(name,settings) on tiyin_apps.apps to service_role;
grant update(published,position) on tiyin_apps.placements to service_role;
grant update(enabled,settings) on tiyin_apps.services to service_role;
commit;
