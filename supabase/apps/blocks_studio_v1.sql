-- Apply only in the isolated Blocks Studio Supabase environment.
begin;
set local role postgres;
set local lock_timeout = '3s';

-- Keep the existing section format. Only add identities, used independently of names.
create function tiyin_apps.catalog_material_ids(next_sections jsonb, previous_sections jsonb)
returns jsonb language sql volatile set search_path = '' as $$
  with previous as (
    select c.name, s.value->'categoryIds'->>c.name id
    from jsonb_array_elements(previous_sections) s,
      lateral jsonb_array_elements_text(s.value->'categories') c(name)
  )
  select coalesce(jsonb_agg(
    section.value || jsonb_build_object(
      'categoryIds', coalesce((
        select jsonb_object_agg(c.name, coalesce(
          section.value->'categoryIds'->>c.name,
          (select p.id from previous p where p.name=c.name and p.id is not null limit 1),
          gen_random_uuid()::text
        ))
        from jsonb_array_elements_text(section.value->'categories') c(name)
      ), '{}'::jsonb),
      'slides', coalesce((
        select jsonb_agg( slide.value || jsonb_build_object(
          'key', coalesce(nullif(slide.value->>'key',''),gen_random_uuid()::text)) order by slide.pos )
        from jsonb_array_elements(section.value->'slides') with ordinality slide(value,pos)
      ),'[]'::jsonb)
    ) order by section.pos), '[]'::jsonb)
  from jsonb_array_elements(next_sections) with ordinality section(value,pos)
$$;
revoke all on function tiyin_apps.catalog_material_ids(jsonb,jsonb) from public,anon,authenticated,service_role;

-- Reject existing ambiguous category names before changing any data.
do $$
begin
  if exists (
    select 1 from tiyin_apps.catalog_sections cs,
      lateral jsonb_array_elements(cs.sections) s,
      lateral jsonb_array_elements_text(s.value->'categories') c(name)
    group by cs.business_id, lower(c.name) having count(*)>1
  ) then raise exception 'Duplicate category names within a business'; end if;
end $$;

update tiyin_apps.catalog_sections
set sections=tiyin_apps.catalog_material_ids(sections,sections), revision=revision+1
where jsonb_array_length(sections)>0;

create function public.tiyin_catalog_sections_stable(p_actor uuid,p_business uuid,p_expected integer,p_sections jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  previous jsonb;
  normalized jsonb;
  result jsonb;
begin
  if p_sections is null then
    return public.tiyin_catalog_sections(p_actor,p_business,p_expected,null);
  end if;
  -- Serialize catalog membership changes with card writes and Blocks Studio saves.
  perform 1 from public.businesses
    where id=p_business and owner_id=p_actor and is_active for update;
  if not found then raise insufficient_privilege; end if;
  select sections into previous from tiyin_apps.catalog_sections where business_id=p_business;
  previous:=coalesce(previous,'[]'::jsonb);
  if exists(
    select 1 from jsonb_array_elements(p_sections) s,
      lateral jsonb_each_text(s.value->'categoryIds') c
    where not exists (
      select 1 from jsonb_array_elements(previous) old,
        lateral jsonb_each_text(old.value->'categoryIds') ref
      where ref.value=c.value
    )
  ) then raise invalid_parameter_value; end if;
  normalized:=tiyin_apps.catalog_material_ids(p_sections,previous);
  if exists(
    select 1 from jsonb_array_elements(normalized) s,
      lateral jsonb_each_text(s.value->'categoryIds') c
    group by lower(c.key) having count(*)>1
  ) or exists(
    select 1 from jsonb_array_elements(normalized) s,
      lateral jsonb_each_text(s.value->'categoryIds') c
    group by c.value having count(*)>1
  ) then raise invalid_parameter_value; end if;

  result:=public.tiyin_catalog_sections(p_actor,p_business,p_expected,normalized);
  -- Products still carry category labels for existing storefront consumers.
  -- Rewrite them atomically when the same identity is renamed.
  update public.products p set category=renamed.new_name
  from (
    select old_id.key old_name,new_id.key new_name
    from jsonb_array_elements(previous) old_section,
      lateral jsonb_each_text(old_section.value->'categoryIds') old_id
    join (
      select c.key,c.value
      from jsonb_array_elements(normalized) s,
        lateral jsonb_each_text(s.value->'categoryIds') c
    ) new_id on new_id.value=old_id.value and new_id.key<>old_id.key
  ) renamed
  where p.business_id=p_business and p.category=renamed.old_name;
  return result;
end $$;
revoke all on function public.tiyin_catalog_sections_stable(uuid,uuid,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tiyin_catalog_sections_stable(uuid,uuid,integer,jsonb) to service_role;

create function public.tiyin_blocks_storefronts(p_actor uuid,p_business uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform tiyin_apps.lock_owner(p_business,p_actor);
  return coalesce((
    select jsonb_agg(jsonb_build_object('app',a.id,'name',a.name) order by a.name,a.id)
    from tiyin_apps.apps a
    where a.business_id=p_business and not a.legacy and exists (
      select 1 from tiyin_apps.designs d where d.business_id=a.business_id
      and d.app_id=a.id and d.state='published'
    )
  ),'[]'::jsonb);
end $$;

create function public.tiyin_blocks_document(p_actor uuid,p_business uuid,p_app uuid,p_expected integer,p_plan jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  current_document jsonb;
  version integer;
  catalog jsonb;
begin
  perform tiyin_apps.lock_owner(p_business,p_actor);
  select a.settings->'blocksStudio' into current_document
    from tiyin_apps.apps a
    where a.business_id=p_business and a.id=p_app and not a.legacy
      and exists(select 1 from tiyin_apps.designs d where d.business_id=a.business_id
        and d.app_id=a.id and d.state='published')
    for update of a;
  if not found then raise no_data_found; end if;
  version:=coalesce((current_document->>'revision')::integer,0);
  if p_expected is distinct from version then
    raise exception 'Blocks Studio revision conflict' using errcode='P4090';
  end if;
  if p_plan is null or p_expected<0 or p_expected>=2147483647
    or octet_length(p_plan::text)>100000
    or jsonb_typeof(p_plan->'blocks') is distinct from 'array'
    or jsonb_typeof(p_plan->'settings') is distinct from 'object'
    or jsonb_array_length(p_plan->'blocks')>80
  then raise invalid_parameter_value; end if;
  select sections into catalog from tiyin_apps.catalog_sections where business_id=p_business;

  if exists (
    select 1 from jsonb_array_elements(p_plan->'blocks') b,
      lateral jsonb_array_elements_text(b.value->'ids') reference(id)
    where not exists (
      select 1 from jsonb_array_elements(current_document->'plan'->'blocks') previous
      where previous.value->>'id'=b.value->>'id' and previous.value->>'kind'=b.value->>'kind'
      and (previous.value->'ids') ? reference.id
    ) and not case
      when b.value->>'kind' in ('product','service') then exists(
        select 1 from public.products p where p.business_id=p_business
        and p.id::text=reference.id
        and (coalesce(p.item_type,'product')='service')=(b.value->>'kind'='service'))
      when b.value->>'kind'='category' then exists(
        select 1 from jsonb_array_elements(catalog) s,
          lateral jsonb_each_text(s.value->'categoryIds') c where c.value=reference.id)
      when b.value->>'kind' in ('banner','media') then exists(
        select 1 from jsonb_array_elements(catalog) s,
          lateral jsonb_array_elements(s.value->'slides') slide
        where slide.value->>'key'=reference.id)
      else false end
  ) then raise exception 'Invalid catalog reference' using errcode='P4220'; end if;

  current_document:=jsonb_build_object('revision',version+1,'plan',p_plan);
  update tiyin_apps.apps
    set settings=jsonb_set(coalesce(settings,'{}'::jsonb),'{blocksStudio}',current_document)
    where business_id=p_business and id=p_app;
  return current_document;
end $$;

-- Called only by the server, which projects the buyer payload before responding.
create function public.tiyin_blocks_snapshot(p_app uuid,p_business uuid default null)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'business',a.business_id,'document',a.settings->'blocksStudio',
    'snapshot',tiyin_runtime_api.snapshot(a.business_id,a.id)
  )
  from tiyin_apps.apps a
  join public.businesses b on b.id=a.business_id and b.is_active
  where a.id=p_app and not a.legacy and (p_business is null or a.business_id=p_business)
    and exists(select 1 from tiyin_apps.designs d where d.business_id=a.business_id
      and d.app_id=a.id and d.state='published')
$$;

revoke all on function public.tiyin_blocks_storefronts(uuid,uuid),
  public.tiyin_blocks_document(uuid,uuid,uuid,integer,jsonb),
  public.tiyin_blocks_snapshot(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tiyin_blocks_storefronts(uuid,uuid),
  public.tiyin_blocks_document(uuid,uuid,uuid,integer,jsonb),
  public.tiyin_blocks_snapshot(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
