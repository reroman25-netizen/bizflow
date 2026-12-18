-- Server only. $1 business, $2 resolved app, $3 authenticated actor, $4 session client.
select r.client_id
from tiyin_apps.registrations r
join public.clients c on c.business_id=r.business_id and c.id=r.client_id and c.user_id=r.actor
join public.businesses b on b.id=r.business_id and b.is_active is true
where r.business_id=$1 and r.app_id=$2 and r.actor=$3 and r.client_id=$4;
