-- Turn off the stage route before running. Preserve compositions and category IDs.
begin;
set local role postgres;
drop function if exists public.tiyin_blocks_snapshot(uuid,uuid);
drop function if exists public.tiyin_blocks_document(uuid,uuid,uuid,integer,jsonb);
drop function if exists public.tiyin_blocks_storefronts(uuid,uuid);
drop function if exists public.tiyin_catalog_sections_stable(uuid,uuid,integer,jsonb);
drop function if exists tiyin_apps.catalog_material_ids(jsonb,jsonb);
notify pgrst,'reload schema';
commit;
