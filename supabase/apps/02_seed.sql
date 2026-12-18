-- Shadow seed. Only newly imported shops receive placements. Never overwrite edits.
begin;
set local lock_timeout='2s';
set local statement_timeout='60s';
set local search_path=pg_catalog;
with imported as (
 insert into tiyin_apps.apps(business_id,name,legacy,settings)
 select b.id,b.name,true,'{"renderer":"legacy"}'::jsonb from public.businesses b
 on conflict (business_id) where legacy do nothing
 returning id,business_id
)
insert into tiyin_apps.placements(business_id,app_id,product_id,published,position)
select i.business_id,i.id,p.id,p.is_available is true,
 row_number() over (partition by i.id order by p.created_at desc,p.id)-1
from imported i join public.products p on p.business_id=i.business_id;
commit;
