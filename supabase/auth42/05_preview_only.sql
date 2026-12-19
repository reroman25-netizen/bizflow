begin;
insert into tiyin_auth.gate values(true) on conflict do nothing;
revoke execute on function public.tiyin_auth42(text,text,uuid,uuid,text,text,uuid,uuid) from service_role;
grant execute on function public.tiyin_auth43(text,text,uuid,uuid,text,text,uuid,uuid) to service_role;
commit;
