-- Internal scope selector, not an endpoint. Apply existing access rules to these IDs.
-- $1 authorized business, $2 application, $3 page size, $4 offset.
select o.id
from public.orders o
join tiyin_apps.order_origins s on s.business_id=o.business_id and s.order_id=o.id
where o.business_id=$1 and s.app_id=$2
order by o.created_at desc, o.id desc
limit least(100,greatest(1,$3::integer)) offset greatest(0,$4::integer);
