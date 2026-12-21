-- Install only while locked. Do not grant access.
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
do $pending$
begin
 if not exists(select from pg_constraint where conrelid='tiyin_auth.gate'::regclass
 and conname='auth43_pending_triggers' and convalidated) then raise exception 'Missing activation lock'; end if;
end $pending$;
create function public.tiyin_buyer44(space text,biz uuid,app uuid,digest_in text,operation text,order_key uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 ctx jsonb;
 who uuid;
 linked uuid;
 candidate uuid;
 candidates uuid[];
 profile jsonb;
 wallet jsonb;
 history jsonb;
begin
 if space is distinct from 'storefront' or biz is null or app is null
    or operation is null or operation not in ('link','overview','order')
    or (operation='order')<>(order_key is not null) then return null; end if;
 -- Serialize two devices before locking their sessions. Registration changes revoke
 -- all sessions for this actor/app via auth43_registration.
 if operation='link' then
   perform pg_advisory_xact_lock(hashtextextended(app::text,44));
 end if;
 ctx:=public.tiyin_auth43('check',space,biz,app,digest_in,null,null,null);
 if ctx is null then return null; end if;
 who:=(ctx->>'actor')::uuid;
 linked:=(ctx->>'clientId')::uuid;
 perform 1 from tiyin_apps.apps p join public.businesses b on b.id=p.business_id
   where p.id=app and p.business_id=biz and p.auth_enabled and b.is_active for share of p,b;
 if not found then return null; end if;
 -- Same uniqueness rule as buyerWallet. A contact is never evidence of ownership.
 select array_agg(t.id) into candidates from (
   select c.id from public.clients c where c.business_id=biz and c.user_id=who
     order by c.id limit 2 for share
 ) t;
 if cardinality(candidates)=1 then candidate:=candidates[1]; end if;
 if linked is null then
   if operation='overview' then
     return jsonb_build_object('state','pending','canLink',candidate is not null and not exists(
       select from tiyin_apps.registrations where app_id=app and client_id=candidate));
   end if;
   if operation<>'link' or candidate is null then return null; end if;
   update tiyin_apps.registrations r set client_id=candidate
     where r.actor=who and r.business_id=biz and r.app_id=app and r.client_id is null
       and not exists(select from tiyin_apps.registrations where app_id=app and client_id=candidate)
       and exists(select from public.clients where id=candidate and business_id=biz and user_id=who);
   if not found then return null; end if;
   return jsonb_build_object('state','reauthenticate');
 end if;
 if candidate is distinct from linked or operation='link' then return null; end if;
 select jsonb_build_object('name',c.name) into profile from public.clients c
 join tiyin_apps.registrations r on r.business_id=c.business_id and r.client_id=c.id and r.actor=c.user_id
 where r.app_id=app and r.actor=who and c.id=linked and c.business_id=biz for share of r;
 if not found then return null; end if;
 -- Never include raw items, links, client contacts, courier details or payment references.
 select coalesce(jsonb_agg(row_data order by created_at desc,id desc),'[]'::jsonb) into history from (
   select o.created_at,o.id,jsonb_build_object(
    'id',o.id,'order_code',o.order_code,'status',o.status,'created_at',o.created_at,
    'total_price',o.total_price,'payment_method',o.payment_method,'payment_status',o.payment_status,
    'delivery_method',o.delivery_method,'delivery_fee',o.delivery_fee,
    'delivery_status',(select d.status from public.deliveries d where d.order_id=o.id and d.business_id=biz
                       order by d.created_at desc,d.id desc limit 1),
    'bonus_earned',o.bonus_earned,'bonus_spent',o.bonus_spent,
    'items',coalesce((select jsonb_agg(jsonb_build_object('name',item->>'name','quantity',item->>'quantity',
                'price',item->>'price') order by n) from jsonb_array_elements(
                case when jsonb_typeof(to_jsonb(o.items))='array' then to_jsonb(o.items) else '[]'::jsonb end
                ) with ordinality as lines(item,n)),'[]'::jsonb)
   ) row_data
   from public.orders o join tiyin_apps.order_origins src on src.business_id=o.business_id and src.order_id=o.id
   where o.business_id=biz and src.app_id=app and o.client_id=linked
     and (o.user_id is null or o.user_id=who) and (order_key is null or o.id=order_key)
     and exists(select from public.order_access_grants g where g.business_id=biz and g.order_id=o.id
       and g.buyer_id=who and g.revoked_at is null and g.actions @> array['history']::text[])
   order by o.created_at desc,o.id desc limit 100
 ) allowed;
 if operation='order' then return history->0; end if;
 select jsonb_build_object('balance',c.bonus_balance,'expiresAt',c.bonus_expires_at,
   'expireDays',b.cashback_expire_days,'percent',b.cashback_percent,'limit',b.cashback_max_redeem_percent) into wallet
 from public.clients c join public.businesses b on b.id=c.business_id
 join tiyin_apps.services s on s.business_id=b.id and s.app_id=app and s.service='bonuses'
 where c.id=linked and c.user_id=who and b.id=biz and b.is_active and b.cashback_enabled
   and s.enabled and s.settings @> '{"bonuses":true}';
 return jsonb_build_object('state','linked','profile',profile,'orders',history,'wallet',wallet);
end $$;
revoke all on function public.tiyin_buyer44 from public,anon,authenticated,service_role;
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
