-- Disposable test only. Stop workers, run 09 first. Never revive a session.
begin;
set local lock_timeout='3s';
do $$ begin
 if exists(select from tiyin_auth.gate) or exists(select from tiyin_auth.sessions where revoked_at is null) then
   raise exception 'Stop authorization before rollback';
 end if;
 if exists(select from tiyin_apps.apps where not auth_enabled) then
   raise exception 'Preserve disabled app state and keep authorization offline';
 end if;
end $$;
drop trigger auth43_live on tiyin_auth.sessions;
drop trigger auth43_ban on auth.users;
drop trigger auth43_business on public.businesses;
drop trigger auth43_registration on tiyin_apps.registrations;
drop trigger auth43_client on public.clients;
drop trigger auth43_customer on tiyin_auth.customers;
drop trigger auth43_app on tiyin_apps.apps;
drop function tiyin_auth.invalidate(),tiyin_auth.require_live_app(),public.tiyin_access,public.tiyin_attempt;
drop table tiyin_auth.attempts;
alter table tiyin_apps.apps drop column auth_enabled;
commit;
