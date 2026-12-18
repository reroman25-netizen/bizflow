-- Shadow comparison only, before creating new apps or editing placements.
with expected as (
 select b.id as business_id,p.id as product_id,p.is_available is true as published,
 row_number() over(partition by b.id order by p.created_at desc,p.id)-1 as position
 from public.businesses b join public.products p on p.business_id=b.id
), actual as (
 select a.business_id,p.product_id,p.published,
 row_number() over(partition by a.id order by p.position,p.product_id)-1 as position
 from tiyin_apps.apps a join tiyin_apps.placements p on p.app_id=a.id where a.legacy
)
select
 (select count(*)::integer from public.businesses b where not exists
   (select from tiyin_apps.apps a where a.legacy and a.business_id=b.id)) as missing_apps,
 (select count(*)::integer from (
   (select * from expected except select * from actual)
   union all
   (select * from actual except select * from expected)
 ) delta) as placement_diffs;
