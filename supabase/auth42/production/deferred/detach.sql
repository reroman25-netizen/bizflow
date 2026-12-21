-- Only after attach. Stop new AUTH workers and drain traffic first.
BEGIN;
SET LOCAL ROLE postgres;
set local lock_timeout='3s';
set local statement_timeout='60s';
lock table tiyin_auth.gate in access exclusive mode;
delete from tiyin_auth.gate;
revoke all on function public.tiyin_attempt,public.tiyin_access,public.tiyin_auth43,public.tiyin_auth42,public.tiyin_buyer44 from public,anon,authenticated,service_role;
update tiyin_auth.sessions set revoked_at=clock_timestamp() where revoked_at is null;
update tiyin_auth.attempts set consumed=true,verifier=null,pin_hash=null where not consumed;
alter table tiyin_auth.gate add constraint auth43_pending_triggers check (false);
RESET ROLE;
drop trigger auth43_ban on auth.users;
SET LOCAL ROLE postgres;
drop trigger auth43_business on public.businesses;
drop trigger auth43_client on public.clients;
COMMIT;
