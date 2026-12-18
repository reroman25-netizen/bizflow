-- Parameterized server statement, not a migration.
-- $1 authorized business, $2 resolved app, $3 verified client, $4 authenticated actor.
insert into tiyin_apps.registrations(business_id,app_id,client_id,actor)
select c.business_id,a.id,c.id,c.user_id
from public.clients c join tiyin_apps.apps a on a.business_id=c.business_id
where c.business_id=$1 and a.id=$2 and c.id=$3 and c.user_id=$4
on conflict do nothing returning app_id,client_id;
