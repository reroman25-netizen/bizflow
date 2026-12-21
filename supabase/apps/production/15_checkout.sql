-- Production, separate checkout approval required. No activation.
BEGIN;
SET LOCAL ROLE postgres;
set local lock_timeout='3s';
set local statement_timeout='60s';
create table tiyin_apps.purchase_gate(enabled boolean primary key check(enabled));
alter table tiyin_apps.purchase_gate add constraint purchase_pending_activation check(false);
alter table tiyin_apps.purchase_gate enable row level security;
revoke all on tiyin_apps.purchase_gate from public,anon,authenticated,service_role;
alter table tiyin_apps.checkout_scopes add column actor uuid references auth.users(id),
 add column loyalty boolean not null default false;
revoke insert on tiyin_apps.checkout_scopes from service_role;
alter table public.order_access_grants add column pwa_only boolean not null default false,
 add constraint restricted_pwa check(not pwa_only or cardinality(actions)=0);
do $guard$
declare f regprocedure:='public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid)'::regprocedure;
begin
 if exists(select from tiyin_apps.checkout_scopes where channel='pwa')
 or not has_function_privilege('service_role',f,'execute')
 or has_function_privilege('anon',f,'execute') or has_function_privilege('authenticated',f,'execute')
 then raise exception 'Unexpected PWA scopes or checkout grants'; end if;
end $guard$;
do $patch$
declare
 f regprocedure:='public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid)'::regprocedure;
 src text;
 old_acl aclitem[];
begin
 select pg_get_functiondef(oid),proacl into strict src,old_acl from pg_proc
 where oid=f and proowner=current_user::regrole and prosecdef and
 encode(sha256(convert_to(prosrc,'UTF8')),'hex')='83641c11e9968e371fe51b79a01c2f55d391fe1f20dc625c1e58d47a4110a1a0';
 -- Use LF for the exact source match and both inserted fragments, even after CRLF paste.
 src:=replace(src,'  IF p_order->>''wallet_scope'' = ''buyer-v1'' THEN',replace($new$
  IF EXISTS (select from tiyin_apps.checkout_scopes s where s.business_id=p_business and s.session_hash=p_session and s.channel='pwa') THEN
    perform 1 from tiyin_apps.purchase_gate where enabled for share;
    if not found then raise exception 'Disabled'; end if;
    IF NOT EXISTS (select from tiyin_apps.checkout_scopes s
      join tiyin_apps.apps a on a.business_id=s.business_id and a.id=s.app_id
      where s.business_id=p_business and s.session_hash=p_session and s.channel='pwa'
      and s.actor is not distinct from p_buyer and a.auth_enabled and not a.legacy
      and (not s.loyalty or (draft.client_id is not null and exists(
       select from tiyin_apps.services svc where svc.business_id=p_business and svc.app_id=a.id
       and svc.service='bonuses' and svc.enabled and svc.settings @> '{"bonuses":true}')))
      and (s.loyalty or not (p_order ? 'checkout_use_bonus'))
      and (case when p_buyer is null then draft.client_id is null else exists(
        select from tiyin_apps.registrations r where r.app_id=s.app_id and r.business_id=p_business
        and r.actor=p_buyer and r.client_id is not distinct from draft.client_id
        and (r.client_id is null or exists(select from public.clients c where c.business_id=p_business
          and c.user_id=p_buyer and c.id=r.client_id for update)) for share) end))
    THEN RAISE EXCEPTION 'Scope mismatch'; END IF;
    -- Never resolve a PWA client by unverified checkout contact.
  ELSIF p_order->>'wallet_scope' = 'buyer-v1' THEN$new$,chr(13),''));
 src:=replace(src,'  INSERT INTO public.order_access_grants (business_id, order_id, session_hash, buyer_id)' || chr(10) ||
 '  VALUES (p_business, new_id, p_session, p_buyer);',replace($new$
  IF EXISTS(select from tiyin_apps.checkout_scopes s where s.business_id=p_business and s.session_hash=p_session and s.channel='pwa') THEN
    INSERT INTO public.order_access_grants(business_id,order_id,session_hash,buyer_id,pwa_only,actions)
    VALUES(p_business,new_id,p_session,p_buyer,true,'{}');
  ELSE
    INSERT INTO public.order_access_grants(business_id,order_id,session_hash,buyer_id)
    VALUES(p_business,new_id,p_session,p_buyer);
  END IF;$new$,chr(13),''));
 if strpos(src,'Scope mismatch')=0 or strpos(src,'pwa_only')=0 then raise exception 'Patch mismatch';end if;
 execute src;
 if (select proacl from pg_proc where oid=f) is distinct from old_acl then raise exception 'ACL drift';end if;
 if not exists(select from pg_proc where oid=f and proowner=current_user::regrole and prosecdef and
  encode(sha256(convert_to(prosrc,'UTF8')),'hex')='02e16c9dcc3bd88dd5c02bd056368464624e21ba2fbeb10741bcd91db5b7d7a6')
 then raise exception 'Unexpected checkout body or owner'; end if;
end $patch$;
-- Keep pre-existing read grants, but only accept new grants on the matching PWA.
do $history$
declare src text;
begin
 src:=pg_get_functiondef('public.tiyin_buyer44(text,uuid,uuid,text,text,uuid)'::regprocedure);
 src:=replace(src,'if linked is null then','if linked is null and (operation=''link'' or not exists(
 select from public.order_access_grants g join tiyin_apps.order_origins s on s.order_id=g.order_id and s.business_id=g.business_id
 where g.pwa_only and g.buyer_id=who and g.revoked_at is null and s.business_id=biz and s.app_id=app and s.channel=''pwa'')) then');
 src:=replace(src,'if candidate is distinct from linked','if linked is null then profile:=''{"name":""}''::jsonb; else
 if candidate is distinct from linked');
 src:=replace(src,'-- Never include raw','end if;
 -- Never include raw');
 src:=replace(src,'and o.client_id=linked','and (o.client_id=linked or o.client_id is null)');
 src:=replace(src,'and g.actions @> array[''history'']::text[]','and ((g.pwa_only and src.channel=''pwa'') or (o.client_id=linked and g.actions @> array[''history'']::text[]))');
 src:=replace(src,'''state'',''linked''','''state'',case when linked is null then ''unlinked'' else ''linked'' end');
 if strpos(src,'unlinked')=0 or strpos(src,'g.pwa_only and src.channel')=0 then raise exception 'Buyer drift'; end if;
 execute src;
end $history$;
do $offline$
begin
 if exists(select from tiyin_auth.gate) or exists(select from tiyin_apps.purchase_gate)
 or not exists(select from pg_constraint where conrelid='tiyin_apps.purchase_gate'::regclass and conname='purchase_pending_activation' and convalidated)
 or has_function_privilege('service_role','public.tiyin_buyer44(text,uuid,uuid,text,text,uuid)','execute')
 then raise exception 'Unexpected activation or buyer permissions'; end if;
end $offline$;
COMMIT;
