-- Minimal schema for the isolated integration tests. Apply on an empty test database.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role tiyin_runtime nologin;
create schema auth;
create schema tiyin_apps;
create schema tiyin_runtime_api;
grant usage on schema tiyin_apps to service_role;
grant usage on schema tiyin_runtime_api to tiyin_runtime;
create table public.businesses(
  id uuid primary key, owner_id uuid not null unique, is_active boolean default true, name text not null
);
create table public.products(
  id uuid primary key default gen_random_uuid(), business_id uuid not null references businesses(id),
  is_available boolean default true, name text, price integer, created_at timestamptz default now(),
  cashback_percent integer, description text, old_price integer, badges text[], duration_label text,
  gallery_urls jsonb, category text, item_type text, image_url text, unique(business_id,id)
);
create table tiyin_apps.apps (
  id uuid primary key, business_id uuid references public.businesses(id), name text not null,
  settings jsonb not null default '{}', legacy boolean default false, unique(business_id,id)
);
create table tiyin_apps.placements (
  app_id uuid, business_id uuid, product_id uuid, published boolean, position integer,
  unique(app_id,product_id), foreign key(business_id,app_id) references tiyin_apps.apps(business_id,id),
  foreign key(business_id,product_id) references public.products(business_id,id) on delete cascade
);
create table tiyin_apps.designs (
  app_id uuid, business_id uuid, state text, revision integer, document jsonb,
  foreign key(business_id,app_id) references tiyin_apps.apps(business_id,id)
);
alter table tiyin_apps.apps enable row level security;
alter table tiyin_apps.placements enable row level security;
alter table tiyin_apps.designs enable row level security;
alter table public.businesses enable row level security;
alter table public.products enable row level security;
grant select on public.businesses, public.products, tiyin_apps.apps to service_role;
grant update(settings) on tiyin_apps.apps to service_role;
grant select, insert, update on tiyin_apps.placements to service_role;
grant select,delete on public.products to authenticated;
create function public.blocks_test_uid() returns uuid language sql stable as $$
  select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid
$$;
create policy test_business_scope on public.businesses for select to authenticated
  using (owner_id=public.blocks_test_uid());
grant select(id,owner_id) on public.businesses to authenticated;
create policy test_product_scope on public.products to authenticated using (
  exists(select 1 from public.businesses b where b.id=business_id and b.owner_id=public.blocks_test_uid())
);
create function tiyin_apps.lock_owner(b uuid,actor uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.businesses where id=b and owner_id=actor and is_active for share;
  if not found then raise insufficient_privilege; end if;
end $$;
revoke all on function tiyin_apps.lock_owner(uuid,uuid) from public;
grant execute on function tiyin_apps.lock_owner(uuid,uuid) to service_role;

-- The existing CatalogV2 requests this workspace action for its placement controls.
-- Other workspace actions are outside the stage harness.
create function public.tiyin_apps_workspace(p_actor uuid,p_action text,p_id uuid,p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if p_action is distinct from 'list' then raise insufficient_privilege; end if;
  perform tiyin_apps.lock_owner((p_args->>'business')::uuid,p_actor);
  return (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'legacy',a.legacy)),'[]')
    from tiyin_apps.apps a where a.business_id=(p_args->>'business')::uuid);
end $$;
revoke all on function public.tiyin_apps_workspace(uuid,text,uuid,jsonb) from public;
grant execute on function public.tiyin_apps_workspace(uuid,text,uuid,jsonb) to service_role;
create table public.profiles(
  id uuid primary key, email text not null, role text not null, full_name text not null
);
alter table public.profiles enable row level security;
grant select,insert on public.profiles to authenticated;
create policy test_profile_read on public.profiles for select to authenticated
  using (id=public.blocks_test_uid());
create policy test_profile_insert on public.profiles for insert to authenticated
  with check (id=public.blocks_test_uid() and role='client');
notify pgrst,'reload schema';
