-- Install after blocks_studio_release.sql, then run the operator's activation
-- separately. Old revisions and catalog/storage rows are retained verbatim.
begin;
set local role postgres;
set local lock_timeout='3s';

create or replace function public.tiyin_blocks_activate_all()
returns table(state text, apps bigint)
language plpgsql set search_path='' as $$
declare target record; report jsonb; plan jsonb; source_revision integer;
  outcome text; asset_refs jsonb; catalog_hidden boolean;
  outcomes text[]:='{}';
begin
  -- Serialize bulk activation and rollback. Individual edits still use app locks.
  perform pg_advisory_xact_lock(60613001);
  for target in
    select a.* from tiyin_apps.apps a join public.businesses b
    on b.id=a.business_id and b.is_active
    where not a.legacy order by a.id for update of a
  loop
    if target.settings->'blocksRenderer'='1'::jsonb then
      outcomes:=array_append(outcomes,'already_active');
      continue;
    end if;
    report:=tiyin_apps.blocks_conversion(target.id);
    source_revision:=coalesce((report->>'revision')::integer,0);
    plan:=report->'plan';
    select d.document into asset_refs from tiyin_apps.designs d
      where d.business_id=target.business_id and d.app_id=target.id and d.state='published'
      order by d.revision desc limit 1;
    catalog_hidden:=not coalesce((asset_refs->>'catalog')::boolean,(target.settings->>'shop')::boolean,false)
      or asset_refs is null or coalesce(asset_refs->'pages'->0->'hidden'='true'::jsonb,false);
    if target.settings ? 'blocksStudio' then
      outcome:='saved_blocks_retained';
    elsif plan is not null and report->>'state'='ready' then
      outcome:='converted';
    else
      outcome:=case when asset_refs is null then 'private_starter' else 'legacy_revision_retained' end;
      -- The existing product/catalog paths populate this approved starter.
      -- Only mapped blocks are used when the old revision is incompatible.
      plan:=coalesce(plan,jsonb_build_object(
        'settings',jsonb_build_object('background','#FFFFFF','accent','#DB4545','padding',8,'gap',12,
          'nav','floating','navLabels',true,'header','compact','search',true),
        'blocks','[]'::jsonb
      ));
      if jsonb_array_length(plan->'blocks')=0 then
        plan:=jsonb_set(plan,'{blocks}',jsonb_build_array(
          jsonb_build_object('id',gen_random_uuid(),'kind','info','title','Информация',
            'visible',true,'ids','[]'::jsonb,'layout','rail','size','M','ratio','1:1',
            'radius',12,'gap',8,'showAll',false)));
      end if;
    end if;
    update tiyin_apps.apps set settings=settings||jsonb_build_object(
      'blocksRenderer',1,'blocksOriginRevision',source_revision,
      'blocksRetainCatalogScope',catalog_hidden,'blocksMigrationReport',report-'plan',
      'blocksStudio',coalesce(settings->'blocksStudio',jsonb_build_object('revision',1,'plan',plan))
    ) where id=target.id;
    outcomes:=array_append(outcomes,outcome);
  end loop;
  return query select entry, count(*) from unnest(outcomes) entry group by entry order by entry;
end $$;

create or replace function public.tiyin_blocks_snapshot(p_app uuid,p_business uuid default null)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('business',a.business_id,'document',a.settings->'blocksStudio',
    'released',coalesce(a.settings->'blocksRenderer'='1'::jsonb,false),
    'retainCatalogScope',coalesce(a.settings->'blocksRetainCatalogScope'='true'::jsonb,false),
    'authEnabled',a.auth_enabled,
    'snapshot',coalesce(live.item, jsonb_build_object('name',a.name,'profile',a.settings->'profile',
      'shop',coalesce(a.settings->'shop','true'::jsonb),'products','[]'::jsonb,
      'sections',(select sections from tiyin_apps.catalog_sections where business_id=a.business_id),
      'document','{"version":1,"theme":"ocean","menu":true,"catalog":false,"pages":[{"title":"Главная","blocks":[]}]}'::jsonb)))
  from tiyin_apps.apps a join public.businesses b on b.id=a.business_id and b.is_active
  cross join lateral (select tiyin_runtime_api.snapshot(a.business_id,a.id) item) live
  where a.id=p_app and not a.legacy and (p_business is null or a.business_id=p_business)
    and (live.item is not null or (p_business is not null and a.settings->'blocksRenderer'='1'::jsonb))
$$;

create or replace function public.tiyin_blocks_live_document(p_actor uuid,p_business uuid,p_app uuid,p_expected integer,p_plan jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare next_revision integer;
begin
  perform tiyin_apps.lock_owner(p_business,p_actor);
  perform 1 from tiyin_apps.apps where id=p_app and business_id=p_business
    and not legacy and settings->'blocksRenderer'='1'::jsonb for update;
  if not found then raise no_data_found; end if;
  if not exists(select from tiyin_apps.designs where app_id=p_app and business_id=p_business and state='published') then
    select coalesce(max(revision),0)+1 into next_revision from tiyin_apps.designs where app_id=p_app and business_id=p_business;
    -- The unreviewed old draft remains archived. Only the new, validated
    -- Blocks save can expose the previously private app.
    update tiyin_apps.apps set settings=settings-'blocksRenderer' where id=p_app;
    insert into tiyin_apps.designs(business_id,app_id,revision,state,document) values(
      p_business,p_app,next_revision,'published',
      '{"version":1,"theme":"ocean","menu":true,"catalog":false,"pages":[{"title":"Главная","blocks":[]}]}');
    update tiyin_apps.apps set settings=settings||jsonb_build_object('blocksRenderer',1,
      'blocksStarterPublication',next_revision) where id=p_app;
  end if;
  return public.tiyin_blocks_document(p_actor,p_business,p_app,p_expected,p_plan);
end $$;

create or replace function public.tiyin_blocks_rollback_all()
returns bigint language plpgsql set search_path='' as $$
declare affected bigint;
begin
  perform pg_advisory_xact_lock(60613001);
  perform 1 from tiyin_apps.apps where settings->'blocksRenderer'='1'::jsonb order by id for update;
  update tiyin_apps.designs d set state='draft' from tiyin_apps.apps a
    where a.settings->'blocksRenderer'='1'::jsonb and d.app_id=a.id and d.business_id=a.business_id
      and d.revision=(a.settings->>'blocksStarterPublication')::integer and d.state='published';
  update tiyin_apps.apps set settings=settings-'blocksRenderer'-'blocksStarterPublication'
    where settings->'blocksRenderer'='1'::jsonb;
  get diagnostics affected=row_count;
  return affected;
end $$;

revoke all on function public.tiyin_blocks_activate_all(),public.tiyin_blocks_rollback_all()
  from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
