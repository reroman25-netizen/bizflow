-- Production preparation only. Block activation until all invalidation triggers exist.
BEGIN;
SET LOCAL ROLE postgres;
set local lock_timeout='3s';
set local statement_timeout='60s';
lock table tiyin_auth.gate in access exclusive mode;
do $guard$
begin
 if exists(select from tiyin_auth.gate) or exists(select from tiyin_auth.sessions where revoked_at is null)
 then raise exception 'AUTH must be offline'; end if;
end $guard$;
alter table tiyin_auth.gate add constraint auth43_pending_triggers check (false);
create table tiyin_auth.attempts(
 state_hash text primary key, browser_hash text not null, target text not null,
 email text, verifier text, pin_hash text,
 tries int not null default 0 check(tries between 0 and 5),
 created_at timestamptz not null default clock_timestamp(),
 consumed boolean not null default false,
 check(consumed or (email is null)<>(verifier is null))
);
create index attempts_ttl on tiyin_auth.attempts(created_at);
create index attempts_email on tiyin_auth.attempts(email,created_at);
alter table tiyin_auth.attempts enable row level security;
revoke all on tiyin_auth.attempts from public,anon,authenticated,service_role;
create function public.tiyin_attempt(cmd text, ticket text, browser_key text,
 destination text, address text, verifier_in text, pin text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare a tiyin_auth.attempts; t timestamptz;
begin
 perform 1 from tiyin_auth.gate where enabled for share;
 if not found then return null; end if;
 if cmd in ('reserve','clean') then
   -- Bound outstanding sends across processes, including failed deliveries.
   perform pg_advisory_xact_lock(43001);
   t:=clock_timestamp();
   delete from tiyin_auth.attempts where created_at<=t-interval '180 seconds';
   if cmd='clean' then return 'true'; end if;
   if (select count(*) from tiyin_auth.attempts)>=100 or
     (select count(*) from tiyin_auth.attempts where email=address and created_at>t-interval '60 seconds')>=10
     or exists(select from tiyin_auth.attempts where email=address and
      (created_at>t-interval '1500 milliseconds' or (not consumed and pin_hash is null and created_at>t-interval '15 seconds')))
     then return null; end if;
   update tiyin_auth.attempts set consumed=true,pin_hash=null where email=address;
   insert into tiyin_auth.attempts(state_hash,browser_hash,target,email,verifier)
     values(ticket,browser_key,destination,address,verifier_in);
   return 'true';
 end if;
 select * into a from tiyin_auth.attempts where state_hash=ticket and browser_hash=browser_key
   and target=destination and not consumed for update;
 if not found or a.created_at<=clock_timestamp()-interval '180 seconds' then return null; end if;
 if cmd='ready' and a.email=address and a.pin_hash is null and pin is not null then
   update tiyin_auth.attempts set pin_hash=pin where state_hash=ticket;
   return 'true';
 elsif cmd='claim' then
   if a.email is not null and (a.pin_hash is null or pin is distinct from a.pin_hash) then
     update tiyin_auth.attempts set tries=tries+1, consumed=(tries>=4) where state_hash=ticket;
     return null;
   end if;
   update tiyin_auth.attempts set consumed=true,verifier=null,pin_hash=null where state_hash=ticket;
   return jsonb_build_object('email',a.email,'verifier',a.verifier);
 end if;
 return null;
end $$;
revoke all on function public.tiyin_attempt from public,anon,authenticated,service_role;

alter table tiyin_apps.apps add column auth_enabled boolean not null default true;
-- Persist invalidation even after restoring the old attribute.
create function tiyin_auth.invalidate() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 if tg_table_schema='auth' then
   update tiyin_auth.sessions set revoked_at=clock_timestamp() where actor=old.id and revoked_at is null;
 elsif tg_table_name='businesses' then
   update tiyin_auth.sessions set revoked_at=clock_timestamp() where business_id=old.id and revoked_at is null;
 elsif tg_table_name='apps' then
   update tiyin_auth.sessions set revoked_at=clock_timestamp() where app_id=old.id and revoked_at is null;
 elsif tg_table_name='registrations' then
   update tiyin_auth.sessions set revoked_at=clock_timestamp() where app_id=old.app_id and actor=old.actor and revoked_at is null;
 elsif tg_table_name='customers' then
   update tiyin_auth.sessions set revoked_at=clock_timestamp() where actor=old.actor and scope='consumer' and revoked_at is null;
 elsif tg_table_name='clients' then
   update tiyin_auth.sessions set revoked_at=clock_timestamp() where client_id=old.id and revoked_at is null;
 end if;
 return null;
end $$;
revoke all on function tiyin_auth.invalidate from public,anon,authenticated,service_role;
create trigger auth43_app after update of auth_enabled,business_id or delete on tiyin_apps.apps for each row execute function tiyin_auth.invalidate();
create trigger auth43_registration after update or delete on tiyin_apps.registrations for each row execute function tiyin_auth.invalidate();
create trigger auth43_customer after update of active,actor or delete on tiyin_auth.customers for each row execute function tiyin_auth.invalidate();
create function tiyin_auth.require_live_app() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 -- Serialize issuance with changes that can invalidate a confirmed login.
 perform 1 from auth.users u join auth.sessions s on s.user_id=u.id
   where u.id=new.actor and s.id=new.upstream and u.deleted_at is null
   and u.email_confirmed_at is not null and not u.is_anonymous
   and (u.banned_until is null or u.banned_until<=clock_timestamp())
   and (s.not_after is null or s.not_after>clock_timestamp()) for share of u,s;
 if not found then raise exception 'Inactive identity'; end if;
 if new.business_id is not null then
   perform 1 from public.businesses where id=new.business_id and is_active
     and (new.scope<>'os' or owner_id=new.actor) for share;
   if not found then raise exception 'Inactive business'; end if;
 end if;
 if new.scope='consumer' then
   perform 1 from tiyin_auth.customers where actor=new.actor and active for share;
   if not found then raise exception 'Inactive profile'; end if;
 elsif new.scope='storefront' then
   perform 1 from tiyin_apps.registrations where actor=new.actor and app_id=new.app_id
     and business_id=new.business_id and client_id is not distinct from new.client_id for share;
   if not found then raise exception 'Inactive registration'; end if;
   if new.client_id is not null then
     perform 1 from public.clients where id=new.client_id and business_id=new.business_id and user_id=new.actor for share;
     if not found then raise exception 'Inactive client'; end if;
   end if;
   perform 1 from tiyin_apps.apps where id=new.app_id and business_id=new.business_id and auth_enabled for share;
   if not found then raise exception 'Disabled'; end if;
 end if;
 return new;
end $$;
revoke all on function tiyin_auth.require_live_app from public,anon,authenticated,service_role;
create trigger auth43_live before insert on tiyin_auth.sessions for each row execute function tiyin_auth.require_live_app();

-- One atomic decision and projection. No general-purpose grants or data-bearing JWT.
create function public.tiyin_access(space text,biz uuid,app uuid,digest_in text,action_name text,object_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare ctx jsonb; actor_id uuid; business uuid; client uuid;
begin
 ctx:=public.tiyin_auth43('check',space,biz,app,digest_in,null,null,null);
 if ctx is null or object_id is null then return null; end if;
 actor_id:=(ctx->>'actor')::uuid;
 business:=(ctx->>'businessId')::uuid;
 client:=(ctx->>'clientId')::uuid;
 if space='os' and action_name='business.read' and business=object_id then
   return (select jsonb_build_object('id',id) from public.businesses where id=object_id and owner_id=actor_id and is_active);
 elsif space='os' and action_name='app.manage' and business is not null then
   return (select jsonb_build_object('id',id) from tiyin_apps.apps where id=object_id and business_id=business and auth_enabled);
 elsif space='consumer' and action_name='profile.read' then
   return (select jsonb_build_object('id',id) from tiyin_auth.customers where id=object_id and actor=actor_id and active);
 elsif space='storefront' and action_name='registration.read' and client is not null and app=object_id then
   return (select jsonb_build_object('id',r.app_id) from tiyin_apps.registrations r
    join tiyin_apps.apps p on p.id=r.app_id and p.business_id=r.business_id and p.auth_enabled
    where r.business_id=business and r.actor=actor_id and r.app_id=app and r.client_id=client);
 end if;
 return null;
end $$;
revoke all on function public.tiyin_access from public,anon,authenticated,service_role;
do $acl$
begin
 if exists (
  select from pg_proc p cross join (values ('anon'),('authenticated'),('service_role')) r(role_name)
  where p.pronamespace='public'::regnamespace
    and p.proname in ('tiyin_auth42','tiyin_auth43','tiyin_attempt','tiyin_access','tiyin_buyer44')
    and has_function_privilege(r.role_name,p.oid,'EXECUTE')
 ) or exists (
  select from (values ('anon'),('authenticated'),('service_role')) r(role_name)
  where has_schema_privilege(r.role_name,'tiyin_auth','USAGE')
 ) then raise exception 'Unexpected AUTH access'; end if;
end $acl$;
COMMIT;
