begin;
delete from tiyin_auth.gate;
revoke all on function public.tiyin_attempt,public.tiyin_access,public.tiyin_auth43,public.tiyin_auth42 from public,anon,authenticated,service_role;
update tiyin_auth.sessions set revoked_at=clock_timestamp() where revoked_at is null;
delete from tiyin_auth.attempts;
commit;
