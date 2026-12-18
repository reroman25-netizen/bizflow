-- Proposal for the private schema. Apply after 01, before any server integration.
begin;
set local search_path=pg_catalog;
set local lock_timeout='2s';
do $$
begin
 if current_user <> 'postgres' or
    to_regprocedure('public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid)') is null
 then raise exception 'Check owner and six-argument checkout contract'; end if;
end $$;

-- Only bind fresh server-issued guest sessions, never reassign them.
create table tiyin_apps.checkout_scopes (
 business_id uuid not null, session_hash text not null,
 app_id uuid not null, channel text not null check(channel in ('web','pwa')),
 primary key(business_id,session_hash),
 foreign key(business_id,session_hash) references public.order_guest_sessions(business_id,token_hash) on delete cascade,
 foreign key(business_id,app_id) references tiyin_apps.apps(business_id,id) on delete cascade
);
create index checkout_scopes_app on tiyin_apps.checkout_scopes(business_id,app_id);
alter table tiyin_apps.checkout_scopes enable row level security;
alter table tiyin_apps.checkout_scopes force row level security;
revoke all on tiyin_apps.checkout_scopes from public,anon,authenticated,service_role;
grant insert on tiyin_apps.checkout_scopes to service_role;
revoke insert on tiyin_apps.designs,tiyin_apps.order_origins,tiyin_apps.registrations from service_role;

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

create function tiyin_apps.register_client(b uuid,a uuid,c uuid,u uuid)
returns table(app_id uuid,client_id uuid) language sql security definer set search_path='' as $$
 insert into tiyin_apps.registrations(business_id,app_id,client_id,actor)
 select b,a,c,u from public.clients cl join tiyin_apps.apps x on x.business_id=cl.business_id
 where cl.business_id=b and x.id=a and cl.id=c and cl.user_id=u for share of cl
 on conflict do nothing returning registrations.app_id,registrations.client_id
$$;

-- Dormant adapter. No trigger, no public API. Never infer origin on a legacy replay.
create function tiyin_apps.place_order(b uuid,s text,r uuid,f text,payload jsonb,buyer uuid,resolved_app uuid)
returns table(id uuid,created boolean,client_id uuid)
language plpgsql security definer set search_path='' as $$
declare binding tiyin_apps.checkout_scopes%rowtype; result record;
begin
 if jsonb_typeof(payload) is distinct from 'object' or
    payload ?| array['app_id','appId','business_id','channel','source'] then
   raise exception 'Invalid checkout fields';
 end if;
 select * into strict binding from tiyin_apps.checkout_scopes cs
 where cs.business_id=b and cs.session_hash=s and cs.app_id=resolved_app
 and exists(select from public.businesses shop where shop.id=b and shop.is_active is true);
 select * into strict result from public.create_order_with_access(
    b,s,r,f,payload || jsonb_build_object('source','web'),buyer);
 if result.created then
   insert into tiyin_apps.order_origins(order_id,business_id,app_id,channel)
   values(result.id,b,binding.app_id,binding.channel);
 elsif not exists(select from tiyin_apps.order_origins o where o.order_id=result.id
   and o.business_id=b and o.app_id=binding.app_id and o.channel=binding.channel)
 then raise exception 'Unattributed or conflicting replay'; end if;
 return query select result.id,result.created,result.client_id;
end $$;

revoke all on all functions in schema tiyin_apps from public,anon,authenticated,service_role;
grant execute on function tiyin_apps.write_design(uuid,uuid,uuid,integer,jsonb),
 tiyin_apps.register_client(uuid,uuid,uuid,uuid),
 tiyin_apps.place_order(uuid,text,uuid,text,jsonb,uuid,uuid) to service_role;
commit;
