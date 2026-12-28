-- Read-only prerequisite check for the operator's SQL Editor.
begin read only;
select
  to_regclass('tiyin_apps.apps') is not null
    and to_regclass('tiyin_apps.designs') is not null
    and to_regclass('tiyin_apps.placements') is not null
    and to_regclass('tiyin_apps.catalog_sections') is not null
    and to_regclass('tiyin_apps.catalog_product_options') is not null as catalog_ready,
  exists (
    select from pg_attribute where attrelid=to_regclass('tiyin_apps.apps')
    and attname='auth_enabled' and not attisdropped
  ) as app_authorization_ready,
  to_regprocedure('public.tiyin_apps_workspace(uuid,text,uuid,jsonb)') is not null
    and to_regprocedure('tiyin_runtime_api.binding(uuid)') is not null
    and to_regprocedure('tiyin_runtime_api.snapshot(uuid,uuid)') is not null as runtime_ready,
  to_regclass('storage.objects') is not null as storage_ready,
  to_regprocedure('public.tiyin_blocks_document(uuid,uuid,uuid,integer,jsonb)') is not null as blocks_base_installed,
  to_regprocedure('public.tiyin_blocks_preflight(uuid)') is not null as release_installed,
  to_regprocedure('public.tiyin_blocks_activate_all()') is not null as final_installed;

-- Run this section only after catalog_ready and storage_ready are true.
select count(*) as businesses_with_ambiguous_category_names
from (
  select distinct business_id from (
    select cs.business_id,lower(c.name)
    from tiyin_apps.catalog_sections cs,
      lateral jsonb_array_elements(cs.sections) s,
      lateral jsonb_array_elements_text(s.value->'categories') c(name)
    group by 1,2 having count(*)>1
  ) collisions
) businesses;
select id,public,file_size_limit from storage.buckets
where id in ('tiyin-media','tiyin-storefront-video') order by id;
rollback;
