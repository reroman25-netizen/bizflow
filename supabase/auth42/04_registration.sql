-- Isolated 4.3A after 01. Existing 4.2 sessions cannot enter this API.
begin;
set local lock_timeout='2s';
alter table tiyin_apps.registrations alter column client_id drop not null;
alter table tiyin_auth.sessions add column preview43 boolean not null default false;
-- Find only the original shape check, leaving lifetime and token checks intact.
do $$
declare k name;
begin
 select conname into strict k from pg_constraint where conrelid='tiyin_auth.sessions'::regclass
 and contype='c' and pg_get_constraintdef(oid) like '%business_id%client_id%';
 execute format('alter table tiyin_auth.sessions drop constraint %I',k);
end $$;
alter table tiyin_auth.sessions add constraint context_shape check(
 case scope when 'os' then (preview43 or business_id is not null) and app_id is null and client_id is null
 when 'consumer' then business_id is null and app_id is null and client_id is null
 else business_id is not null and app_id is not null and (preview43 or client_id is not null) end);
create function public.tiyin_auth43(op text, space text, biz uuid, app uuid,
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
   perform pg_advisory_xact_lock(hashtextextended(subject_id::text,43));
   s.actor:=subject_id; s.upstream:=proof;
 else
   select * into s from tiyin_auth.sessions t where t.preview43 and t.token_hash=digest_in
     and t.scope=space and (t.business_id is not distinct from biz or (space='os' and biz is null))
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
 if op='issue' and exists(select from tiyin_auth.sessions where upstream=proof) then return null; end if;
 if stamp is null or (op='issue' and stamp<clock_timestamp()-interval '2 minutes') then return null; end if;

 if space='storefront' then
   if not exists(select from tiyin_apps.apps p join public.businesses b on b.id=p.business_id
     where b.is_active and p.id=app and p.business_id=biz) then return null; end if;
   if op='issue' then
     insert into tiyin_apps.registrations(business_id,app_id,actor,client_id)
       values(biz,app,s.actor,null) on conflict(app_id,actor) do nothing;
   end if;
   select r.client_id into cid from tiyin_apps.registrations r
   left join public.clients c on c.business_id=r.business_id and c.id=r.client_id and c.user_id=r.actor
   where r.actor=s.actor and r.business_id=biz and r.app_id=app
     and (r.client_id is null or c.id is not null)
     and (op='issue' or (r.client_id is not distinct from s.client_id and r.registered_at<=s.issued_at));
   if not found then return null; end if;
 elsif space='os' then
   if app is not null or biz is not null then return null; end if;
   if op='issue' then
     select b.id into biz from public.businesses b where b.owner_id=s.actor and b.is_active order by b.id limit 1;
   else
     biz:=s.business_id;
   end if;
   if biz is null then
     if exists(select from public.businesses where owner_id=s.actor) then return null; end if;
   elsif not exists(select from public.businesses where owner_id=s.actor and id=biz and is_active) then
     return null;
   end if;
 else
   if app is not null or biz is not null then return null; end if;
   if op='issue' then
     insert into tiyin_auth.customers(actor) values(s.actor) on conflict(actor) do nothing;
   end if;
   select id into customer from tiyin_auth.customers where actor=s.actor and active;
   if not found then return null; end if;
 end if;

 if op='issue' then
   insert into tiyin_auth.sessions(upstream,actor,scope,business_id,app_id,client_id,token_hash,preview43)
   values(proof,subject_id,space,biz,app,cid,digest_out,true)
   on conflict(upstream) do nothing returning * into s;
   if not found then raise exception 'Confirmation consumed'; end if;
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
revoke all on function public.tiyin_auth43(text,text,uuid,uuid,text,text,uuid,uuid)
 from public,anon,authenticated,service_role;
commit;
