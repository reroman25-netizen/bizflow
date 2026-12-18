-- After 02_workspace. Read only. Never infer an app from a source or legacy URL.
begin;
set local lock_timeout='2s';
do $$ begin
 if not has_table_privilege('service_role','public.orders','select')
 or not has_table_privilege('service_role','tiyin_apps.order_origins','select')
 then raise exception 'Missing order read access'; end if;
end $$;
create function public.tiyin_apps_orders(p_actor uuid,p_action text,p_id uuid,p_args jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
 if current_user <> 'service_role' or p_action is distinct from 'orders' then raise insufficient_privilege; end if;
 select jsonb_build_object('business',s.id,'id',a.id,'orders',coalesce((
   select jsonb_agg(to_jsonb(scoped) order by scoped.created_at desc, scoped.id)
   from (
     select o.id,o.business_id,o.order_code,o.client_name,o.client_phone,o.comment,o.items,
            o.total_price,o.status,o.payment_method,o.payment_status,o.payment_provider,
            o.receipt_url,o.receipt_uploaded_at,o.delivery_method,o.delivery_fee,
            o.delivery_address,o.bonus_spent,o.bonus_earned,o.created_at,
            coalesce(o.source,case when origin.channel='pwa' then 'web' else origin.channel end) as source
     from tiyin_apps.order_origins origin
     join public.orders o on o.business_id=origin.business_id and o.id=origin.order_id
     where origin.business_id=s.id and origin.app_id=a.id
   ) scoped
 ),'[]'::jsonb)) into result
 from public.businesses s join tiyin_apps.apps a on a.business_id=s.id
 where s.owner_id=p_actor and s.is_active and s.id=(p_args->>'business')::uuid and a.id=p_id;
 if result is null then raise no_data_found; end if;
 return result;
end $$;
revoke all on function public.tiyin_apps_orders(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.tiyin_apps_orders(uuid,text,uuid,jsonb) to service_role;
commit;
