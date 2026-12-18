-- PostgREST bridge. Do not expose the private schema. The server supplies
-- the verified actor; business scope is derived from the unique owner.
begin;
set local search_path=pg_catalog;
set local lock_timeout='2s';
do $$ begin
 if current_user <> 'postgres' or not has_table_privilege('service_role','public.businesses','select')
 or not has_function_privilege('service_role','tiyin_apps.write_design(uuid,uuid,uuid,integer,jsonb)','execute')
 then raise exception 'Missing owner or service privileges'; end if;
end $$;
-- FOR SHARE needs UPDATE privilege on businesses. Do not grant it for this API.
create function tiyin_apps.lock_owner(b uuid,actor uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.businesses where id=b and owner_id=actor and is_active is true for share;
 if not found then raise insufficient_privilege; end if;
end $$;
revoke all on function tiyin_apps.lock_owner(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function tiyin_apps.lock_owner(uuid,uuid) to service_role;
create function public.tiyin_apps_workspace(
 p_actor uuid,p_action text,p_id uuid,p_args jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 b uuid;
 target uuid := p_id;
 result jsonb;
begin
 if current_user <> 'service_role' then raise insufficient_privilege; end if;
 select id into b from public.businesses where owner_id=p_actor and is_active is true;
 if b is null or b::text is distinct from lower(p_args->>'business') then raise insufficient_privilege; end if;
 if p_action in ('create','settings','save','publish') then
   -- Lock the owner mapping for the entire mutation, including design creation.
   perform 1 from tiyin_apps.lock_owner(b,p_actor);
 end if;
 if p_action in ('create','settings') and (
   coalesce(length(btrim(p_args->>'name')),0) not between 1 and 40
   or jsonb_typeof(p_args->'shop') is distinct from 'boolean'
 ) then raise invalid_parameter_value; end if;
 if p_action='create' then
   insert into tiyin_apps.apps(business_id,name,settings)
   values(b,btrim(p_args->>'name'),jsonb_build_object('shop',p_args->'shop')) returning id into target;
   perform tiyin_apps.write_design(b,target,p_actor,0,p_args->'document');
 elsif p_action='list' then
   target:=null;
 else
   if not exists(select from tiyin_apps.apps where business_id=b and id=target)
     then raise no_data_found; end if;
   case p_action
    when 'settings' then
     update tiyin_apps.apps set name=btrim(p_args->>'name'),
      settings=settings||jsonb_build_object('shop',p_args->'shop') where id=target and business_id=b;
    when 'save','publish' then
     if p_action='save' and not(p_args ? 'document') then raise invalid_parameter_value; end if;
     perform tiyin_apps.write_design(b,target,p_actor,(p_args->>'expected')::integer,
       case when p_action='save' then p_args->'document' end);
    when 'get','draft','published' then null;
    else raise invalid_parameter_value;
   end case;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',a.id,'name',a.name,'business',a.business_id,'legacy',a.legacy,
   'shop',coalesce(a.settings->'shop','true'::jsonb),
   'revision',coalesce(h.revision,0),'published',l.revision,
   'draft',case when p_action not in ('list','published') then h.document end,
   'live',case when p_action not in ('list','draft') then l.document end
 ) order by a.created_at,a.id),'[]'::jsonb) into result
 from tiyin_apps.apps a
 left join lateral (select revision,document from tiyin_apps.designs where app_id=a.id order by revision desc limit 1) h on true
 left join lateral (select revision,document from tiyin_apps.designs where app_id=a.id and state='published' order by revision desc limit 1) l on true
 where a.business_id=b and (target is null or a.id=target)
 and exists(select from public.businesses where id=b and owner_id=p_actor and is_active is true);
 if p_action='list' then return result; end if;
 if result->0 is null then raise no_data_found; end if;
 return result->0;
end $$;
revoke all on function public.tiyin_apps_workspace(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tiyin_apps_workspace(uuid,text,uuid,jsonb) to service_role;
do $$
declare f regprocedure:='public.tiyin_apps_workspace(uuid,text,uuid,jsonb)'::regprocedure;
begin
 if has_function_privilege('anon',f,'execute') or has_function_privilege('authenticated',f,'execute')
 or has_schema_privilege('anon','tiyin_apps','usage') or has_schema_privilege('authenticated','tiyin_apps','usage')
 then raise exception 'Unexpected inherited client permissions'; end if;
end $$;
commit;
