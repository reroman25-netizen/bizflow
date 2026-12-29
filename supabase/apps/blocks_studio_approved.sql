begin;
set local role postgres;

create or replace function public.tiyin_blocks_document(p_actor uuid,p_business uuid,p_app uuid,p_expected integer,p_plan jsonb)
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
      when b.value->>'kind'='social' then reference.id in ('telegram','instagram','whatsapp')
        and exists(select from tiyin_apps.apps a where a.business_id=p_business and a.id=p_app
          and nullif(btrim(a.settings->'profile'->>reference.id),'') is not null)
      else false end
  ) then raise exception 'Invalid catalog reference' using errcode='P4220'; end if;

  current_document:=jsonb_build_object('revision',version+1,'plan',p_plan);
  update tiyin_apps.apps
    set settings=jsonb_set(coalesce(settings,'{}'::jsonb),'{blocksStudio}',current_document)
    where business_id=p_business and id=p_app;
  return current_document;
end $$;

commit;
