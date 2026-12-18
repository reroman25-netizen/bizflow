-- After 02_workspace. Restore through the existing compare-and-set save operation.
begin;
set local lock_timeout='2s';
create function public.tiyin_apps_history(p_actor uuid,p_action text,p_id uuid,p_args jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if current_user <> 'service_role' or p_action is distinct from 'history' then raise insufficient_privilege; end if;
 select jsonb_build_object('business',s.id,'id',a.id,'revision',d.revision,'state',d.state,
 'created',d.created_at,'document',d.document) into result
 from public.businesses s join tiyin_apps.apps a on a.business_id=s.id
 join tiyin_apps.designs d on d.business_id=s.id and d.app_id=a.id
 where s.owner_id=p_actor and s.is_active and s.id=(p_args->>'business')::uuid
 and a.id=p_id and d.revision=(p_args->>'revision')::integer;
 if result is null then raise no_data_found; end if;
 return result;
end $$;
revoke all on function public.tiyin_apps_history(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.tiyin_apps_history(uuid,text,uuid,jsonb) to service_role;
-- Metadata only. Archiving never changes Storage or a published design.
create table tiyin_apps.media_archive(
 business_id uuid not null references public.businesses(id) on delete cascade,
 asset text not null check(length(asset) between 1 and 64),
 primary key(business_id,asset)
);
alter table tiyin_apps.media_archive enable row level security;
revoke all on tiyin_apps.media_archive from public,anon,authenticated,service_role;
grant select,insert,delete on tiyin_apps.media_archive to service_role;
create function public.tiyin_apps_library(p_actor uuid,p_action text,p_id uuid,p_args jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare b uuid:=(p_args->>'business')::uuid;
begin
 if current_user <> 'service_role' or not exists(
 select from tiyin_apps.apps a join public.businesses s on a.business_id=s.id
 where s.id=b and a.id=p_id and s.owner_id=p_actor and s.is_active)
 then raise insufficient_privilege; end if;
 if p_action='archive' then
  perform tiyin_apps.lock_owner(b,p_actor);
  if (p_args->>'archived')::boolean then
   insert into tiyin_apps.media_archive values(b,p_args->>'asset') on conflict do nothing;
  else
   delete from tiyin_apps.media_archive where business_id=b and asset=p_args->>'asset';
  end if;
 elsif p_action is distinct from 'media' then raise invalid_parameter_value; end if;
 return coalesce((select jsonb_agg(asset) from tiyin_apps.media_archive where business_id=b),'[]');
end $$;
revoke all on function public.tiyin_apps_library(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.tiyin_apps_library(uuid,text,uuid,jsonb) to service_role;
commit;
