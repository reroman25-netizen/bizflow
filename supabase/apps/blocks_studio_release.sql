-- Install after blocks_studio_v1.sql. Installation does not switch existing apps.
begin;
set local role postgres;
set local lock_timeout = '3s';

create or replace function public.tiyin_blocks_modes(p_business uuid, p_apps uuid[])
returns uuid[] language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(a.id), '{}'::uuid[]) from tiyin_apps.apps a
  where a.business_id=p_business and a.id=any(p_apps) and not a.legacy
    and a.settings->'blocksRenderer'='1'::jsonb
$$;

create or replace function public.tiyin_blocks_snapshot(p_app uuid,p_business uuid default null)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'business',a.business_id,'document',a.settings->'blocksStudio',
    'released',coalesce(a.settings->'blocksRenderer'='1'::jsonb,false),
    'authEnabled',a.auth_enabled,
    'snapshot',tiyin_runtime_api.snapshot(a.business_id,a.id)
  )
  from tiyin_apps.apps a
  join public.businesses b on b.id=a.business_id and b.is_active
  where a.id=p_app and not a.legacy and (p_business is null or a.business_id=p_business)
    and exists(select 1 from tiyin_apps.designs d where d.business_id=a.business_id
      and d.app_id=a.id and d.state='published')
$$;

-- Keep the original publication for existing bindings and for rollback. This
-- guard also covers a legacy save that was queued before the switch.
create or replace function tiyin_apps.blocks_legacy_write() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from tiyin_apps.apps a where a.id=new.app_id
    and a.business_id=new.business_id and a.settings->'blocksRenderer'='1'::jsonb)
  then raise exception 'Blocks Studio is the active editor' using errcode='P4090'; end if;
  return new;
end $$;
drop trigger if exists blocks_legacy_write on tiyin_apps.designs;
create trigger blocks_legacy_write before insert on tiyin_apps.designs
  for each row execute function tiyin_apps.blocks_legacy_write();

create or replace function public.tiyin_blocks_create(p_actor uuid,p_args jsonb,p_plan jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare created jsonb; target uuid; business uuid:=(p_args->>'business')::uuid;
begin
  if current_user <> 'service_role' then raise insufficient_privilege; end if;
  created:=public.tiyin_apps_workspace(p_actor,'create',null,p_args);
  target:=(created->>'id')::uuid;
  created:=public.tiyin_apps_workspace(p_actor,'publish',target,
    jsonb_build_object('business',business,'expected',created->'revision'));
  perform public.tiyin_blocks_document(p_actor,business,target,0,p_plan);
  update tiyin_apps.apps
    set settings=settings||jsonb_build_object('blocksRenderer',1,'blocksOriginRevision',created->'published')
    where id=target and business_id=business;
  if not found then raise insufficient_privilege; end if;
  return created - 'draft' - 'live' || '{"blocksWorkspace":true}'::jsonb;
end $$;

create or replace function public.tiyin_blocks_live_document(p_actor uuid,p_business uuid,p_app uuid,p_expected integer,p_plan jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform tiyin_apps.lock_owner(p_business,p_actor);
  perform 1 from tiyin_apps.apps where id=p_app and business_id=p_business
    and not legacy and settings->'blocksRenderer'='1'::jsonb for update;
  if not found then raise no_data_found; end if;
  return public.tiyin_blocks_document(p_actor,p_business,p_app,p_expected,p_plan);
end $$;

revoke all on function public.tiyin_blocks_modes(uuid,uuid[]),
  public.tiyin_blocks_create(uuid,jsonb,jsonb),
  public.tiyin_blocks_live_document(uuid,uuid,uuid,integer,jsonb),
  tiyin_apps.blocks_legacy_write() from public,anon,authenticated,service_role;
grant execute on function public.tiyin_blocks_modes(uuid,uuid[]),
  public.tiyin_blocks_create(uuid,jsonb,jsonb),
  public.tiyin_blocks_live_document(uuid,uuid,uuid,integer,jsonb) to service_role;

-- Confirm the original object exists under the owned Storage prefix.
create or replace function tiyin_apps.blocks_storage_has(b uuid, asset text)
returns boolean language plpgsql stable set search_path='' as $$
declare folder text; bucket text; object_name text; present boolean;
begin
  if asset is null or asset !~ '^[slpcv]_[0-9a-fA-F-]{36}_(jpg|jpeg|png|webp|gif|avif|mp4|mov|webm|3gp)$'
    or to_regclass('storage.objects') is null then return false; end if;
  folder:=case left(asset,1) when 's' then 'slides' when 'v' then 'slides'
    when 'l' then 'logos' when 'p' then 'products' when 'c' then 'covers' end;
  bucket:=case when left(asset,1)='v' then 'tiyin-storefront-video' else 'tiyin-media' end;
  object_name:=b::text||'/'||folder||'/'||replace(substr(asset,3),'_','.');
  execute 'select exists(select from storage.objects where bucket_id=$1 and name=$2)'
    into present using bucket,object_name;
  return present;
end $$;

-- Conservative conversion of one publication. Return blockers alongside the
-- plan so the caller cannot apply a partial conversion.
create or replace function tiyin_apps.blocks_conversion(target uuid)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  app tiyin_apps.apps%rowtype; live tiyin_apps.designs%rowtype; head integer;
  sections jsonb; page jsonb; page_blocks jsonb; doc jsonb; profile jsonb;
  b jsonb; g jsonb; item jsonb; ids jsonb; blocks jsonb:='[]'; block jsonb;
  issues jsonb:='[]'; positions integer:=0; kind text; item_id text;
  material jsonb; count_matches integer; ratio text; title text;
  ratios text[]:=array['21:9','16:9','1:1','4:5'];
  settings jsonb;
begin
  select * into app from tiyin_apps.apps where id=target;
  if not found then return '{"state":"missing"}'; end if;
  if app.legacy then return '{"state":"legacy_business_storefront"}'; end if;
  if app.settings->'blocksRenderer'='1'::jsonb then
    return jsonb_build_object('state','active','revision',app.settings->'blocksOriginRevision');
  end if;
  select max(d.revision) into head from tiyin_apps.designs d
    where d.app_id=app.id and d.business_id=app.business_id;
  select * into live from tiyin_apps.designs d where d.app_id=app.id and d.business_id=app.business_id
    and d.state='published' order by d.revision desc limit 1;
  if not found then return '{"state":"unpublished"}'; end if;
  if head<>live.revision then issues:=issues||'"unpublished_changes"'::jsonb; end if;
  if not exists(select from public.businesses x where x.id=app.business_id and x.is_active)
    then issues:=issues||'"inactive_business"'::jsonb; end if;
  if app.settings ? 'blocksStudio' and app.settings->'blocksOriginRevision' is distinct from to_jsonb(live.revision)
    then issues:=issues||'"unreviewed_saved_blocks"'::jsonb; end if;

  doc:=live.document;
  profile:=coalesce(app.settings->'profile','{}');
  page:=doc->'pages'->0;
  page_blocks:=coalesce(page->'blocks','[]');
  if doc->'version' is distinct from '1'::jsonb
    or jsonb_array_length(doc->'pages') is distinct from 1
    or page->'hidden'='true'::jsonb or page ? 'label'
    or not coalesce(page->>'title','') in ('Главная','Магазин')
    then issues:=issues||'"custom_pages_or_navigation"'::jsonb; end if;
  if doc ? 'shortcuts' then issues:=issues||'"custom_shortcuts"'::jsonb; end if;
  if not coalesce((doc->>'catalog')::boolean,(app.settings->>'shop')::boolean,false)
    and exists(select from tiyin_apps.placements where app_id=app.id
      and business_id=app.business_id and published)
    then issues:=issues||'"catalog_visibility_differs"'::jsonb; end if;
  if profile ? 'logo' and not tiyin_apps.blocks_storage_has(app.business_id,profile->>'logo')
    then issues:=issues||'"logo_object_missing"'::jsonb; end if;
  if profile ?| array['telegram','instagram','whatsapp'] then
    issues:=issues||'"custom_contact_links"'::jsonb;
  end if;
  select coalesce((select cs.sections from tiyin_apps.catalog_sections cs
    where cs.business_id=app.business_id),'[]') into sections;
  settings:=jsonb_build_object('background','#FFFFFF','accent',coalesce(doc->>'accent',
    case doc->>'theme' when 'clay' then '#994b29' when 'forest' then '#106354' else '#096ce1' end),
    'padding',8,'gap',12,'nav',case when doc->'menu'='true'::jsonb then 'floating' else 'none' end,
    'navLabels',true,'header','compact','search',coalesce((doc->>'catalog')::boolean,(app.settings->>'shop')::boolean,false));

  for b in select value from jsonb_array_elements(page_blocks) loop
    positions:=positions+1;
    g:=b->'group'; ids:='[]'; ratio:='1:1'; title:=b->>'text';
    kind:=case g->>'type' when 'products' then 'product' when 'services' then 'service'
      when 'categories' then 'category' when 'slides' then 'banner' when 'gallery' then 'media' end;
    if b->>'kind'='product' then
      select case p.item_type when 'service' then 'service' else 'product' end into kind
      from public.products p where p.business_id=app.business_id and p.id::text=b->>'product';
      if kind is not null then
        g:=jsonb_build_object('items',jsonb_build_array(jsonb_build_object('id',b->>'product')),'layout','grid');
      end if;
    elsif b->>'kind' in ('cover','image','slide') then
      kind:=case when b->>'kind'='image' then 'media' else 'banner' end;
      g:=jsonb_build_object('items',jsonb_build_array(jsonb_build_object('id',b->>'media')),'layout','rail');
    end if;
    if kind is null then
      issues:=issues||jsonb_build_object('block',positions,'reason','unsupported_block','kind',b->>'kind');
      continue;
    end if;
    if length(title)>120 then
      issues:=issues||jsonb_build_object('block',positions,'reason','title_too_long');
    end if;
    for item in select value from jsonb_array_elements(g->'items') loop
      item_id:=item->>'id';
      if kind in ('product','service') then
        if not exists(select from public.products p join tiyin_apps.placements m
          on m.business_id=p.business_id and m.product_id=p.id and m.app_id=app.id and m.published
          where p.business_id=app.business_id and p.id::text=item_id
            and (coalesce(p.item_type,'product')='service')=(kind='service')) then item_id:=null; end if;
      elsif kind='category' then
        select count(*),min(c.value) into count_matches,item_id
        from jsonb_array_elements(sections) s,
          lateral jsonb_each_text(coalesce(s.value->'categoryIds','{}')) c
        where c.key=item->>'id' and
          (not item ? 'icon' or item->>'icon'=s.value->'icons'->>c.key)
          and exists(select from public.products p join tiyin_apps.placements m
            on m.business_id=p.business_id and m.product_id=p.id
            left join tiyin_apps.catalog_product_options opt on (opt.business_id,opt.product_id)=(p.business_id,p.id)
            where m.app_id=app.id and m.business_id=app.business_id and m.published
              and coalesce(opt.available,p.is_available) and p.category=c.key)
          and (not(coalesce(s.value->'icons','{}') ? c.key)
            or tiyin_apps.blocks_storage_has(app.business_id,s.value->'icons'->>c.key));
        if count_matches<>1 then item_id:=null; end if;
      else
        select count(*),(jsonb_agg(z.value)->0) into count_matches,material
        from jsonb_array_elements(sections) s, lateral jsonb_array_elements(s.value->'slides') z
        where case when item ? 'librarySlide' then z.value->>'key'=item->>'librarySlide'
                   else z.value->>'id'=item_id end;
        if count_matches=1 and tiyin_apps.blocks_storage_has(app.business_id,material->>'id')
          and (not item ? 'caption' or item->>'caption'=material->>'title')
          and (not item ? 'ratio' or item->'ratio'=g->'ratio')
          and (kind<>'banner' or g->>'layout'='rail')
        then item_id:=material->>'key'; else item_id:=null; end if;
      end if;
      if item_id is null or ids ? item_id then
        issues:=issues||jsonb_build_object('block',positions,'reason','unmapped_reference','id',item->>'id');
      else ids:=ids||to_jsonb(item_id); end if;
    end loop;
    if kind in ('banner','media') then ratio:=coalesce(ratios[1+coalesce((g->>'ratio')::int,1)],'16:9'); end if;
    block:=jsonb_build_object('id',gen_random_uuid(),'kind',kind,'title',
      case when g->'hideTitle'='true'::jsonb then '' else title end,'visible',true,'ids',ids,
      'layout',case when kind='banner' then 'rail' else coalesce(g->>'layout','rail') end,
      'size',coalesce((array['S','M','L'])[1+(g->>'size')::int],'M'),
      'ratio',ratio,'radius',12,'gap',8,'showAll',false);
    if kind='media' then block:=block||'{"mode":"photo","labels":true,"linked":true}'::jsonb; end if;
    if kind='banner' then block:=block||'{"bannerMode":"full","autoplay":true,"interval":5,"indicator":true}'::jsonb; end if;
    if kind='category' then block:=block||'{"categoryStyle":"icons","categorySize":64}'::jsonb; end if;
    blocks:=blocks||block;
  end loop;
  if (doc->'catalog'='true'::jsonb or not doc ? 'catalog' and app.settings->'shop'='true'::jsonb) then
    for kind,ids in
      select case when p.item_type='service' then 'service' else 'product' end,
        jsonb_agg(p.id order by m.position,p.id)
      from tiyin_apps.placements m join public.products p on p.business_id=m.business_id and p.id=m.product_id
      where m.business_id=app.business_id and m.app_id=app.id and m.published
      group by 1 order by 1
    loop
      if jsonb_array_length(ids)>200 then
        issues:=issues||'"catalog_block_limit"'::jsonb;
      else
        blocks:=blocks||jsonb_build_object('id',gen_random_uuid(),'kind',kind,'title',
          case when kind='service' then 'Услуги' else 'Каталог' end,
          'visible',true,'ids',ids,'layout','grid','size','M','ratio','1:1','radius',12,'gap',8,'showAll',true);
      end if;
    end loop;
  end if;
  return jsonb_build_object('state',case when issues='[]'::jsonb then 'ready' else 'blocked' end,
    'revision',live.revision,'issues',issues,'plan',jsonb_build_object('settings',settings,'blocks',blocks));
exception when data_exception then
  return jsonb_build_object('state','blocked','revision',live.revision,'issues',jsonb_build_array('invalid_legacy_document'));
end $$;

-- SQL Editor/operator only. Report excludes customer data and full designs.
create or replace function public.tiyin_blocks_preflight(p_app uuid default null)
returns table(app_id uuid, compatibility jsonb) language sql stable set search_path='' as $$
  select a.id,tiyin_apps.blocks_conversion(a.id)-'plan'
  from tiyin_apps.apps a where p_app is null or a.id=p_app order by a.id
$$;

create or replace function public.tiyin_blocks_switch(p_app uuid,p_expected integer,p_enable boolean)
returns jsonb language plpgsql set search_path='' as $$
declare app tiyin_apps.apps%rowtype; report jsonb; latest integer;
begin
  select * into app from tiyin_apps.apps where id=p_app for update;
  if not found then return '{"state":"missing"}'; end if;
  if p_enable is null or p_expected is null then raise invalid_parameter_value; end if;
  if not p_enable then
    if app.settings->'blocksOriginRevision' is distinct from to_jsonb(p_expected)
      then return '{"state":"stale"}'; end if;
    update tiyin_apps.apps set settings=settings-'blocksRenderer' where id=p_app;
    return '{"state":"rolled_back"}';
  end if;
  if app.settings->'blocksRenderer'='1'::jsonb then
    return case when app.settings->'blocksOriginRevision'=to_jsonb(p_expected)
      then '{"state":"active"}'::jsonb else '{"state":"stale"}'::jsonb end;
  end if;
  perform 1 from public.businesses where id=app.business_id for share;
  perform 1 from tiyin_apps.catalog_sections where business_id=app.business_id for share;
  perform 1 from tiyin_apps.placements m where m.business_id=app.business_id and m.app_id=p_app for share;
  report:=tiyin_apps.blocks_conversion(p_app);
  if report->>'state'<>'ready' then return report-'plan'; end if;
  latest:=(report->>'revision')::integer;
  if latest is distinct from p_expected then return '{"state":"stale"}'; end if;
  update tiyin_apps.apps set settings=settings||jsonb_build_object('blocksRenderer',1,
    'blocksOriginRevision',latest,'blocksStudio',coalesce(settings->'blocksStudio',
      jsonb_build_object('revision',1,'plan',report->'plan'))) where id=p_app;
  return jsonb_build_object('state','active','revision',latest);
end $$;

revoke all on function tiyin_apps.blocks_storage_has(uuid,text), tiyin_apps.blocks_conversion(uuid),
  public.tiyin_blocks_preflight(uuid), public.tiyin_blocks_switch(uuid,integer,boolean)
  from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
