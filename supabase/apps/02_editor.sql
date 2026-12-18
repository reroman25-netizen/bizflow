-- Editor only. No checkout dependency.
begin;
set local search_path=pg_catalog;
do $$ begin
 if current_user <> 'postgres' then raise exception 'Expected postgres'; end if;
end $$;
-- Compare against the head of BOTH states. NULL document publishes the exact draft.
create function tiyin_apps.write_design(b uuid,a uuid,actor uuid,expected integer,doc jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare head tiyin_apps.designs%rowtype;
begin
 perform 1 from tiyin_apps.apps x join public.businesses s on s.id=x.business_id
 where x.business_id=b and x.id=a and s.owner_id=actor for update of x for share of s;
 if not found then raise exception 'Owner required' using errcode='42501'; end if;
 select * into head from tiyin_apps.designs d where d.app_id=a order by revision desc limit 1;
 if expected is distinct from coalesce(head.revision,0) then
   raise exception 'Stale revision' using errcode='P4090';
 end if;
 if doc is null and head.state is distinct from 'draft' then raise exception 'No current draft'; end if;
 insert into tiyin_apps.designs(business_id,app_id,revision,state,document)
 values(b,a,expected+1,case when doc is null then 'published' else 'draft' end,coalesce(doc,head.document));
 return expected+1;
end $$;

revoke all on function tiyin_apps.write_design(uuid,uuid,uuid,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function tiyin_apps.write_design(uuid,uuid,uuid,integer,jsonb) to service_role;
commit;
