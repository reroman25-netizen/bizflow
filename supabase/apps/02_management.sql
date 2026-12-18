-- After 02_workspace. No changes to business credentials, checkout or client grants.
begin;
set local lock_timeout='2s';
do $$ begin
 if current_user <> 'postgres' or not has_table_privilege('service_role','public.business_payment_secrets','select')
 or not has_table_privilege('service_role','public.business_delivery_secrets','select')
 or not has_function_privilege('service_role','tiyin_apps.lock_owner(uuid,uuid)','execute')
 then raise exception 'Missing management permissions'; end if;
end $$;

create function public.tiyin_apps_management(p_actor uuid,p_action text,p_id uuid,p_args jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 b uuid; biz public.businesses%rowtype; app tiyin_apps.apps%rowtype;
 caps jsonb; pro boolean; until_at timestamptz; rev integer; group_name text:=p_args->>'section';
 v jsonb:=p_args->'value'; k text; on_flag boolean; svc jsonb; logo text;
begin
 if current_user <> 'service_role' or p_action is null or p_action not in ('management','configure','settings')
 then raise insufficient_privilege; end if;
 select id into b from public.businesses where owner_id=p_actor and is_active;
 if b is null or b::text is distinct from lower(p_args->>'business') then raise insufficient_privilege; end if;
 if p_action <> 'management' then
  perform tiyin_apps.lock_owner(b,p_actor);
  select * into app from tiyin_apps.apps where business_id=b and id=p_id for update;
 else
  select * into app from tiyin_apps.apps where business_id=b and id=p_id;
 end if;
 if not found then raise no_data_found; end if;
 select * into strict biz from public.businesses where id=b and owner_id=p_actor and is_active;
 rev:=coalesce((app.settings->>'managementRevision')::integer,0);
 -- Same PRO eligibility as lib/proPlan. Only statuses leave SQL.
 until_at:=greatest(biz.paid_until,biz.pro_trial_ends_at,biz.trial_ends_at);
 pro:=coalesce(biz.plan_tier in ('pro','ai_autopilot') and (until_at is null or until_at>=now()),false);
 select jsonb_build_object(
 'kaspi',case when nullif(btrim(biz.kaspi_pay_link),'') is null then 'missing' else 'ready' end,
 'manual',case when biz.halyk_enabled and not coalesce(biz.halyk_api_enabled,false) then 'ready' else 'off' end,
 'halyk',case when biz.halyk_api_enabled is not true then 'off' when not pro then 'plan'
 when nullif(btrim(p.halyk_client_secret),'') is null or nullif(btrim(p.halyk_terminal_id),'') is null or nullif(btrim(p.halyk_client_id),'') is null then 'missing'
 when p.halyk_test_mode is not false then 'test' else 'ready' end,
 'freedom',case when biz.freedom_api_enabled is not true then 'off' when not pro then 'plan'
 when nullif(btrim(p.freedom_secret_key),'') is null or nullif(btrim(p.freedom_merchant_id),'') is null then 'missing'
 when p.freedom_test_mode is not false then 'test' else 'ready' end,
 'cash','ready','pickup','ready','courier',case when biz.delivery_enabled then 'ready' else 'off' end,
 'yandex',case when biz.delivery_enabled is not true or biz.delivery_api_enabled is not true then 'off' when not pro then 'plan'
 when nullif(btrim(d.yandex_api_token),'') is null then 'missing' when d.yandex_test_mode then 'test' else 'ready' end,
 'bonuses',case when biz.cashback_enabled then 'ready' else 'off' end)
 into caps from (select b as id) scope
 left join public.business_payment_secrets p on p.business_id=scope.id
 left join public.business_delivery_secrets d on d.business_id=scope.id;
 if p_action <> 'management' then
  if rev is distinct from (p_args->>'expected')::integer then raise exception 'Stale settings' using errcode='P4090'; end if;
  if p_action='settings' then
   group_name:='profile';
   v:=coalesce(app.settings->'profile','{}')||jsonb_build_object('name',p_args->'name','shop',p_args->'shop');
  end if;
  if jsonb_typeof(v) is distinct from 'object' then raise invalid_parameter_value; end if;
  if group_name='profile' then
   if v-array['name','shop','description','phone','address','hours','telegram','instagram','whatsapp','logo'] <> '{}'
   or jsonb_typeof(v->'shop') is distinct from 'boolean' or coalesce(length(btrim(v->>'name')),0) not between 1 and 40
   or exists(select from jsonb_each(v-'shop') f where jsonb_typeof(f.value)<>'string' or length(v->>f.key)>500 or (v->>f.key) ~ '[<>[:cntrl:]]')
   then raise invalid_parameter_value; end if;
   app.name:=btrim(v->>'name');
   app.settings:=app.settings||jsonb_build_object('shop',v->'shop','profile',v-'name'-'shop');
  elsif group_name in ('payments','delivery','bonuses') then
   if group_name='payments' and v-array['kaspi','halyk','manual','freedom','cash'] <> '{}'
   or group_name='bonuses' and v-array['bonuses'] <> '{}'
   or group_name='delivery' and v-array['pickup','courier','yandex','mode','price','free','minimum','address'] <> '{}'
   then raise invalid_parameter_value; end if;
   on_flag:=false;
   for k in select jsonb_object_keys(v) loop
    if caps ? k then
     if jsonb_typeof(v->k)<>'boolean' then raise invalid_parameter_value; end if;
     if (v->>k)::boolean then
      if caps->>k not in ('ready','test') then raise exception 'Unavailable service' using errcode='P4220'; end if;
      on_flag:=true;
     end if;
    end if;
   end loop;
   insert into tiyin_apps.services(business_id,app_id,service,enabled,settings)
   values(b,p_id,group_name,on_flag,v)
   on conflict(app_id,service) do update set enabled=excluded.enabled,settings=excluded.settings;
  else raise invalid_parameter_value; end if;
  rev:=rev+1;
  update tiyin_apps.apps set name=app.name,settings=app.settings||jsonb_build_object('managementRevision',rev)
   where business_id=b and id=p_id;
 end if;
 -- Never forward arbitrary JSON from other service integrations.
 select jsonb_object_agg(service,filtered) into svc from (
   select service,jsonb_object_agg(f.key,f.value) filtered
   from tiyin_apps.services cross join lateral jsonb_each(settings) f
   where app_id=p_id and business_id=b and (
     (service='payments' and f.key in ('kaspi','halyk','manual','cash','freedom') and jsonb_typeof(f.value)='boolean')
     or (service='delivery' and f.key in ('pickup','courier','yandex','address','mode','price','minimum','free') and jsonb_typeof(f.value) in ('boolean','number','string'))
     or (service='bonuses' and f.key='bonuses' and jsonb_typeof(f.value)='boolean'))
   group by service
 ) allowed;
 select coalesce(jsonb_object_agg(f.key,f.value),'{}') into v from jsonb_each(app.settings->'profile') f
 where f.key in ('description','address','phone','hours','telegram','instagram','whatsapp','logo') and jsonb_typeof(f.value)='string';
 logo:=substring(biz.logo_url from ('/tiyin-media/'||b::text||'/logos/([a-f0-9-]{36}[.](jpg|jpeg|png|webp))$'));
 return jsonb_build_object('id',p_id,'business',b,'revision',rev,'name',app.name,
 'shop',coalesce((app.settings->>'shop')::boolean,true),'profile',v,
 'payments',coalesce(svc->'payments','{}'),'delivery',coalesce(svc->'delivery','{}'),
 'bonuses',coalesce(svc->'bonuses','{}'),'caps',caps,
 'defaults',jsonb_build_object('description',coalesce(nullif(biz.services_description,''),biz.tagline),
 'phone',biz.phone,'address',biz.address,'hours',biz.working_hours,'telegram',biz.telegram,'instagram',biz.instagram,
 'whatsapp',biz.whatsapp,'logo','l_'||replace(logo,'.','_'),
 'pickup',coalesce(nullif(biz.delivery_pickup_address,''),biz.address),'mode',biz.delivery_pricing_mode,
 'price',biz.delivery_fixed_price,'free',biz.delivery_free_from,'minimum',biz.delivery_min_order,
 'percent',biz.cashback_percent,'redeem',biz.cashback_max_redeem_percent));
end $$;
revoke all on function public.tiyin_apps_management(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.tiyin_apps_management(uuid,text,uuid,jsonb) to service_role;
commit;
