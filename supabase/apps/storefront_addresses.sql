begin;
-- Keep the SQL Editor session role, which owns the original business routes.
set local lock_timeout='3s';

create table tiyin_apps.storefront_addresses (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$'),
  business_id uuid not null,
  app_id uuid not null,
  primary_address boolean not null default true,
  foreign key(business_id,app_id) references tiyin_apps.apps(business_id,id) on delete cascade
);
create unique index storefront_addresses_one_primary
  on tiyin_apps.storefront_addresses(app_id) where primary_address;
alter table tiyin_apps.storefront_addresses enable row level security;
revoke all on tiyin_apps.storefront_addresses from public,anon,authenticated,service_role;

-- Serialize claims in both namespaces, including business registration.
create function tiyin_apps.check_business_address() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(lower(new.slug),847202));
  if exists(select from tiyin_apps.storefront_addresses a
    where a.slug=lower(new.slug) and a.business_id<>new.id)
  then raise unique_violation using message='Storefront address already assigned'; end if;
  return new;
end $$;
revoke all on function tiyin_apps.check_business_address() from public,anon,authenticated,service_role;
create trigger businesses_storefront_address before insert or update of slug on public.businesses
  for each row execute function tiyin_apps.check_business_address();

create function public.tiyin_storefront_address(p_actor uuid,p_business uuid,p_app uuid,p_slug text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from public.businesses where id=p_business and owner_id=p_actor and is_active)
    or not exists(select from tiyin_apps.apps where id=p_app and business_id=p_business and not legacy)
  then return null; end if;
  if p_slug is not null then
    perform tiyin_apps.lock_owner(p_business,p_actor);
    perform 1 from tiyin_apps.apps where id=p_app and business_id=p_business and not legacy for update;
    if not found then return null; end if;
    if p_slug !~ '^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$'
      or p_slug=any(array['about','admin','api','apps','apps-demo','auth','blocks-studio','business','company',
        'consumer','courier','dashboard','delivery','design-system','fonts','legacy','mail','offer',
        'pay','privacy','pwa','pwa51','terms','track','www'])
    then raise invalid_parameter_value; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_slug,847202));
    if exists(select from public.businesses b where b.id<>p_business and lower(b.slug)=p_slug)
      or exists(select from tiyin_apps.storefront_addresses s where s.slug=p_slug and s.app_id<>p_app)
    then raise unique_violation; end if;
    update tiyin_apps.storefront_addresses set primary_address=false
      where app_id=p_app and primary_address and slug<>p_slug;
    insert into tiyin_apps.storefront_addresses(slug,business_id,app_id)
      values(p_slug,p_business,p_app)
      on conflict(slug) do update set primary_address=true;
  end if;
  return jsonb_build_object('slug',(select slug from tiyin_apps.storefront_addresses
    where app_id=p_app and business_id=p_business and primary_address));
end $$;
revoke all on function public.tiyin_storefront_address(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.tiyin_storefront_address(uuid,uuid,uuid,text) to service_role;

create function public.tiyin_resolve_storefront_address(p_slug text,p_ref text,p_new_qr boolean)
returns uuid language sql stable security definer set search_path='' as $$
  select s.app_id
  from tiyin_apps.storefront_addresses s
  join tiyin_apps.apps a on (a.business_id,a.id)=(s.business_id,s.app_id) and not a.legacy
  join public.businesses b on b.id=s.business_id and b.is_active
  where s.slug=p_slug
    and exists(select from tiyin_apps.designs d where (d.business_id,d.app_id)=(s.business_id,s.app_id)
      and d.state='published')
    -- Previously printed QR codes and tracked legacy links keep their destination.
    and not coalesce(lower(b.slug)=p_slug and (
      (p_ref='qr' and not p_new_qr) or exists(select from public.business_tracking_links l
        where l.business_id=b.id and l.app_id is null and l.code=p_ref)
    ),false)
$$;
revoke all on function public.tiyin_resolve_storefront_address(text,text,boolean) from public,anon,authenticated;
grant execute on function public.tiyin_resolve_storefront_address(text,text,boolean) to service_role;

notify pgrst,'reload schema';
commit;
