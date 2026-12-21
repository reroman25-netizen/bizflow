-- Logical rollback only. Stop new readers/writers first. Preserve shadow data.
begin;
set local lock_timeout='2s';
revoke all on schema tiyin_apps from public,anon,authenticated,service_role;
revoke all on all tables in schema tiyin_apps from public,anon,authenticated,service_role;
revoke update(name,settings) on tiyin_apps.apps from service_role;
revoke update(published,position) on tiyin_apps.placements from service_role;
revoke update(enabled,settings) on tiyin_apps.services from service_role;
revoke all on all functions in schema tiyin_apps from public,anon,authenticated,service_role;
do $$ begin
 if to_regprocedure('public.tiyin_catalog_sections(uuid,uuid,integer,jsonb)') is not null then
 revoke execute on function public.tiyin_catalog_sections(uuid,uuid,integer,jsonb) from public,anon,authenticated,service_role;
 end if;
 if to_regprocedure('public.tiyin_apps_management(uuid,text,uuid,jsonb)') is not null then
 revoke execute on function public.tiyin_apps_management(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
 end if;
 if to_regprocedure('public.tiyin_apps_orders(uuid,text,uuid,jsonb)') is not null then
 revoke execute on function public.tiyin_apps_orders(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
 end if;
 if to_regprocedure('public.tiyin_apps_library(uuid,text,uuid,jsonb)') is not null then
 revoke execute on function public.tiyin_apps_library(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
 end if;
 if to_regprocedure('public.tiyin_apps_history(uuid,text,uuid,jsonb)') is not null then
 revoke execute on function public.tiyin_apps_history(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
 end if;
 if to_regprocedure('public.tiyin_apps_catalog(uuid,text,uuid,jsonb)') is not null then
 revoke execute on function public.tiyin_apps_catalog(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
 end if;
 if to_regprocedure('public.tiyin_apps_workspace(uuid,text,uuid,jsonb)') is not null then
 revoke execute on function public.tiyin_apps_workspace(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
 end if;
end $$;
commit;
