-- Disposable cluster only. No deployment grant.
begin;
insert into tiyin_auth.gate values(true) on conflict do nothing;
grant execute on function public.tiyin_auth42(text,text,uuid,uuid,text,text,uuid,uuid) to service_role;
commit;
