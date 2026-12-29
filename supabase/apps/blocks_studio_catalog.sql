-- Install after blocks_studio_final.sql. Legacy catalog placement is untouched.
begin;
set local role postgres;
set local lock_timeout='3s';

create or replace function tiyin_apps.block_catalog_items(settings jsonb)
returns table(product_id text, kind text, block_position bigint, item_position bigint)
language sql immutable set search_path='' as $$
  select distinct on (item.id, block.value->>'kind') item.id, block.value->>'kind', block.position, item.position
  from jsonb_array_elements(coalesce(settings->'blocksStudio'->'plan'->'blocks','[]'::jsonb))
    with ordinality as block(value,position)
  cross join lateral jsonb_array_elements_text(block.value->'ids') with ordinality as item(id,position)
  where block.value->'visible'='true'::jsonb and block.value->>'kind' in ('product','service')
  order by item.id, block.value->>'kind', block.position, item.position
$$;
revoke all on function tiyin_apps.block_catalog_items(jsonb) from public,anon,authenticated,service_role;

create or replace function tiyin_runtime_api.blocks_catalog_snapshot(uuid,uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('name',a.name,'profile',a.settings->'profile','shop',a.settings->'shop',
    'document',d.document,'sections',cs.sections,'products',coalesce(items.products,'[]'::jsonb))
  from tiyin_apps.apps a
  join public.businesses b on b.id=a.business_id and b.is_active
  join lateral (
    select document from tiyin_apps.designs
    where business_id=a.business_id and app_id=a.id and state='published'
    order by revision desc limit 1
  ) d on true
  left join tiyin_apps.catalog_sections cs on cs.business_id=a.business_id
  cross join lateral (
    select jsonb_agg(jsonb_build_object(
      'id',p.id,'name',p.name,'price',p.price,'description',p.description,
      'old_price',p.old_price,'badges',p.badges,'duration_label',p.duration_label,
      'gallery_urls',p.gallery_urls,'category',p.category,'item_type',p.item_type,
      'image_url',p.image_url,'catalog_variants',opt.variants)
      order by item.block_position,item.item_position,p.id) products
    from tiyin_apps.block_catalog_items(a.settings) item
    join public.products p on p.business_id=a.business_id and p.id::text=item.product_id
      and (coalesce(p.item_type,'product')='service')=(item.kind='service')
    left join tiyin_apps.catalog_product_options opt
      on (opt.business_id,opt.product_id)=(p.business_id,p.id)
    where coalesce(opt.available,p.is_available)
  ) items
  where a.business_id=$1 and a.id=$2 and not a.legacy and a.settings->'blocksRenderer'='1'::jsonb
$$;
revoke all on function tiyin_runtime_api.blocks_catalog_snapshot(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.blocks_catalog_snapshot(uuid,uuid) to tiyin_runtime;

-- Checkout already locks the app in shop(). Lock the canonical product rows
-- too, just as Catalog 2.0 does when it changes prices, variants or availability.
create or replace function tiyin_runtime_api.blocks_products_lock(uuid,uuid) returns table(id uuid)
language sql security definer set search_path='' as $$
  select p.id from public.products p
  join tiyin_apps.apps a on a.business_id=p.business_id and a.id=$2
  where p.business_id=$1 and not a.legacy and a.settings->'blocksRenderer'='1'::jsonb
    and exists(select from tiyin_apps.block_catalog_items(a.settings) item
      where item.product_id=p.id::text and (coalesce(p.item_type,'product')='service')=(item.kind='service'))
  order by p.id for share of p
$$;
revoke all on function tiyin_runtime_api.blocks_products_lock(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.blocks_products_lock(uuid,uuid) to tiyin_runtime;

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
  cross join lateral (select case when a.settings->'blocksRenderer'='1'::jsonb
    then tiyin_runtime_api.blocks_catalog_snapshot(a.business_id,a.id)
    else tiyin_runtime_api.snapshot(a.business_id,a.id) end item) live
  where a.id=p_app and not a.legacy and (p_business is null or a.business_id=p_business)
    and (live.item is not null or (p_business is not null and a.settings->'blocksRenderer'='1'::jsonb))
$$;

commit;
