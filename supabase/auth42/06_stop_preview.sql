begin;
delete from tiyin_auth.gate;
revoke all on function public.tiyin_auth42(text,text,uuid,uuid,text,text,uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.tiyin_auth43(text,text,uuid,uuid,text,text,uuid,uuid) from public,anon,authenticated,service_role;
update tiyin_auth.sessions set revoked_at=clock_timestamp() where revoked_at is null;
commit;
