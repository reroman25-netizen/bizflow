-- Once after apps/01_foundation. Disabled until explicit isolated test opt-in.
begin;
set local lock_timeout='2s';
create schema tiyin_auth;
revoke all on schema tiyin_auth from public,anon,authenticated,service_role;
create table tiyin_auth.gate(enabled boolean primary key check(enabled));
alter table tiyin_auth.gate enable row level security;
create table tiyin_auth.customers(
 id uuid primary key default gen_random_uuid(),
 actor uuid not null unique references auth.users(id) on delete cascade,
 active boolean not null default true
);
-- Keep consumed proof even after logout. Never cascade into existing accounts.
create table tiyin_auth.sessions(
 id uuid primary key default gen_random_uuid(),
 upstream uuid not null unique,
 actor uuid not null references auth.users(id) on delete cascade,
 scope text not null check(scope in ('os','consumer','storefront')),
 business_id uuid, app_id uuid, client_id uuid,
 token_hash text not null unique check(token_hash ~ '^[a-f0-9]{64}$'),
 issued_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default clock_timestamp()+interval '30 minutes',
 revoked_at timestamptz,
 check(expires_at>issued_at and expires_at<=issued_at+interval '12 hours'),
 check(case scope when 'os' then business_id is not null and app_id is null and client_id is null
 when 'consumer' then business_id is null and app_id is null and client_id is null
 else business_id is not null and app_id is not null and client_id is not null end)
);
create index sessions_actor on tiyin_auth.sessions(actor) where revoked_at is null;
alter table tiyin_auth.customers enable row level security;
alter table tiyin_auth.sessions enable row level security;
revoke all on all tables in schema tiyin_auth from public,anon,authenticated,service_role;

-- Server only. No dynamic SQL, no direct table grants. UUIDs from verified
-- GoTrue results are accepted only for issue, never to identify a caller later.
create function public.tiyin_auth42(op text, space text, biz uuid, app uuid,
 digest_in text, digest_out text, subject_id uuid, proof uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 s tiyin_auth.sessions;
 cid uuid;
 customer uuid;
 stamp timestamptz;
begin
 perform 1 from tiyin_auth.gate where enabled for share;
 if not found then return null; end if;
 if op is null or op not in ('issue','check','rotate','logout') or space is null
    or space not in ('os','consumer','storefront') then return null; end if;
 if op='issue' then
   s.actor:=subject_id; s.upstream:=proof;
 else
   select * into s from tiyin_auth.sessions t where t.token_hash=digest_in
     and t.scope=space and t.business_id is not distinct from biz
     and t.app_id is not distinct from app and t.revoked_at is null for update;
   if not found then return null; end if;
   if op='logout' then
     update tiyin_auth.sessions set revoked_at=clock_timestamp() where id=s.id;
     return jsonb_build_object('revoked',true);
   end if;
   if s.expires_at<=clock_timestamp() then return null; end if;
 end if;
 select a.created_at into stamp from auth.sessions a join auth.users u on u.id=a.user_id
 where a.id=s.upstream and u.id=s.actor and u.deleted_at is null and not u.is_anonymous
   and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=clock_timestamp())
   and (a.not_after is null or a.not_after>clock_timestamp());
 if not found or stamp is null or (op='issue' and stamp<clock_timestamp()-interval '2 minutes') then return null; end if;

 if space='storefront' then
   select r.client_id into cid from tiyin_apps.registrations r
   join tiyin_apps.apps p on p.business_id=r.business_id and p.id=r.app_id
   join public.businesses b on b.id=r.business_id and b.is_active
   join public.clients c on c.business_id=r.business_id and c.id=r.client_id and c.user_id=r.actor
   where r.actor=s.actor and r.business_id=biz and r.app_id=app
     and (op='issue' or (r.client_id=s.client_id and r.registered_at<=s.issued_at));
   if not found then return null; end if;
 elsif space='os' then
   if app is not null or not exists(select from public.businesses b
     where b.id=biz and b.owner_id=s.actor and b.is_active) then return null; end if;
 else
   if app is not null or biz is not null then return null; end if;
   select id into customer from tiyin_auth.customers where actor=s.actor and active;
   if not found then return null; end if;
 end if;

 if op='issue' then
   insert into tiyin_auth.sessions(upstream,actor,scope,business_id,app_id,client_id,token_hash)
   values(proof,subject_id,space,biz,app,cid,digest_out)
   on conflict(upstream) do nothing returning * into s;
   if not found then return null; end if;
 elsif op='rotate' then
   if digest_in=digest_out then return null; end if;
   update tiyin_auth.sessions set token_hash=digest_out,
     expires_at=least(clock_timestamp()+interval '30 minutes',issued_at+interval '12 hours')
     where id=s.id and expires_at>clock_timestamp() returning * into s;
   if not found then return null; end if;
 end if;
 return jsonb_build_object('actor',s.actor,'scope',s.scope,'businessId',s.business_id,
   'appId',s.app_id,'clientId',s.client_id,'customerId',customer,'expiresAt',s.expires_at);
end $$;
revoke all on function public.tiyin_auth42(text,text,uuid,uuid,text,text,uuid,uuid)
 from public,anon,authenticated,service_role;
commit;
