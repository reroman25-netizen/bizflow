begin;
-- Keep the SQL Editor session role: it owns both existing tracking tables.
set local lock_timeout='3s';

-- Null keeps the original business storefront and its historical attribution.
alter table public.business_tracking_links add column app_id uuid,
  add constraint business_tracking_links_app_scope foreign key (business_id, app_id)
  references tiyin_apps.apps(business_id,id) on delete cascade;
alter table public.business_visits add column app_id uuid,
  add constraint business_visits_app_scope foreign key (business_id, app_id)
  references tiyin_apps.apps(business_id,id) on delete cascade;

create index business_tracking_links_app_lookup
  on public.business_tracking_links(business_id,app_id);
create index business_visits_app_period
  on public.business_visits(business_id,app_id,created_at);

-- The public caller supplies an app, never its business or an unverified campaign.
create function public.tiyin_record_storefront_visit(p_app uuid,p_ref text)
returns boolean language sql volatile security definer set search_path='' as $$
  with visit as (
    insert into public.business_visits(business_id,app_id,ref_code)
    select a.business_id,a.id,case when p_ref='qr' then 'qr'
      when exists(select from public.business_tracking_links l
        where l.business_id=a.business_id and l.app_id=a.id and l.code=p_ref) then p_ref
      else 'direct' end
    from tiyin_apps.apps a join public.businesses b on b.id=a.business_id and b.is_active
    where a.id=p_app and not a.legacy
      and exists(select from tiyin_apps.designs d where d.business_id=a.business_id
        and d.app_id=a.id and d.state='published')
    returning 1
  )
  select exists(select from visit)
$$;
revoke all on function public.tiyin_record_storefront_visit(uuid,text) from public,anon,authenticated;
grant execute on function public.tiyin_record_storefront_visit(uuid,text) to service_role;

create function public.tiyin_storefront_traffic(p_actor uuid,p_business uuid,p_app uuid,p_since timestamptz)
returns jsonb language sql stable security definer set search_path='' as $$
  with owned as (
    select b.id from public.businesses b
    where b.id=p_business and b.owner_id=p_actor and b.is_active
  ), scopes as (
    select a.id,a.name from tiyin_apps.apps a join owned on owned.id=a.business_id
    where not a.legacy and (p_app is null or a.id=p_app)
    union all
    select null::uuid,'Прежняя витрина' from owned where p_app is null
  ), counts as (
    select v.app_id,v.ref_code,count(*) as visits
    from public.business_visits v join owned on owned.id=v.business_id
    where (p_since is null or v.created_at>=p_since) and (p_app is null or v.app_id=p_app)
    group by v.app_id,v.ref_code
  ), sources as (
    select c.app_id,c.ref_code as code,c.visits,
      case c.ref_code when 'direct' then 'Главная ссылка' when 'qr' then 'QR-код'
      else coalesce(l.label,c.ref_code) end as label
    from counts c left join public.business_tracking_links l
      on l.business_id=p_business and l.app_id is not distinct from c.app_id and l.code=c.ref_code
  ), reports as (
    select s.id,s.name,coalesce(sum(v.visits),0) total,
      coalesce(jsonb_agg(jsonb_build_object('code',v.code,'label',v.label,'count',v.visits)
        order by v.visits desc,v.code) filter(where v.code is not null),'[]'::jsonb) sources
    from scopes s left join sources v on v.app_id is not distinct from s.id
    group by s.id,s.name
  )
  select case when exists(select from owned) and
    (p_app is null or exists(select from scopes)) then
    coalesce((select jsonb_agg(to_jsonb(r) order by r.id is null,r.name,r.id) from reports r),'[]'::jsonb)
  end
$$;
revoke all on function public.tiyin_storefront_traffic(uuid,uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.tiyin_storefront_traffic(uuid,uuid,uuid,timestamptz) to service_role;

notify pgrst,'reload schema';
commit;
