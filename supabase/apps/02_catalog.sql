-- After 02_workspace. Membership and ordering are separate from design revisions.
begin;
set local lock_timeout='2s';
set local search_path=pg_catalog;
do $$ begin
 if current_user <> 'postgres' or not has_table_privilege('service_role','public.products','select')
 or not has_function_privilege('service_role','tiyin_apps.lock_owner(uuid,uuid)','execute')
 then raise exception 'Missing product read or owner check'; end if;
end $$;

create function public.tiyin_apps_catalog(p_actor uuid,p_action text,p_id uuid,p_args jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 b uuid;
 current_ids uuid[];
 wanted uuid[];
 result jsonb;
begin
 if current_user <> 'service_role' then raise insufficient_privilege; end if;
 select id into b from public.businesses where owner_id=p_actor and is_active is true;
 if b is null or b::text is distinct from lower(p_args->>'business') then raise insufficient_privilege; end if;
 if p_action='arrange' then
   perform tiyin_apps.lock_owner(b,p_actor);
   perform 1 from tiyin_apps.apps where business_id=b and id=p_id for update;
   if not found then raise no_data_found; end if;
   select coalesce(array_agg(product_id order by position,product_id),'{}') into current_ids
    from tiyin_apps.placements where business_id=b and app_id=p_id and published;
   if to_jsonb(current_ids) is distinct from p_args->'expected' then
     raise exception 'Catalog changed' using errcode='P4090';
   end if;
   if jsonb_typeof(p_args->'selected') is distinct from 'array' then raise invalid_parameter_value; end if;
   wanted:=array(select value::uuid from jsonb_array_elements_text(p_args->'selected'));
   -- The count also rejects duplicate, deleted and foreign IDs.
   if (select count(*) from public.products where business_id=b and id=any(wanted))<>cardinality(wanted)
    then raise no_data_found; end if;
   if exists(select from public.products where business_id=b and id=any(wanted)
     and not(id=any(current_ids)) and is_available is not true) then raise invalid_parameter_value; end if;
   update tiyin_apps.placements set published=false
    where business_id=b and app_id=p_id and published and not(product_id=any(wanted));
   insert into tiyin_apps.placements as pl(business_id,app_id,product_id,published,position)
     select b,p_id,item,true,seq-1 from unnest(wanted) with ordinality as ids(item,seq)
   on conflict(app_id,product_id) do update set published=true,position=excluded.position
     where not pl.published or pl.position<>excluded.position;
 elsif p_action is distinct from 'catalog' then raise invalid_parameter_value;
 end if;
 select jsonb_build_object('business',b,'id',a.id,
  'selected',coalesce((select jsonb_agg(product_id order by position,product_id)
    from tiyin_apps.placements where business_id=b and app_id=a.id and published),'[]'),
  'products',coalesce((select jsonb_agg(jsonb_build_object(
   'id',p.id,'business_id',p.business_id,'name',p.name,'price',p.price,'category',p.category,
   'description',p.description,'is_available',p.is_available,'item_type',p.item_type,
   'duration_label',p.duration_label,'image_url',p.image_url,'gallery_urls',p.gallery_urls,
   'badges',p.badges,'old_price',p.old_price,'cashback_percent',p.cashback_percent)
   order by p.created_at desc,p.id) from public.products p where p.business_id=b),'[]'))
 into result from tiyin_apps.apps a join public.businesses s on a.business_id=s.id
 where a.id=p_id and a.business_id=b and s.owner_id=p_actor and s.is_active;
 if result is null then raise no_data_found; end if;
 return result;
end $$;
revoke all on function public.tiyin_apps_catalog(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.tiyin_apps_catalog(uuid,text,uuid,jsonb) to service_role;
do $$ begin
 if has_function_privilege('anon','public.tiyin_apps_catalog(uuid,text,uuid,jsonb)','execute')
 or has_function_privilege('authenticated','public.tiyin_apps_catalog(uuid,text,uuid,jsonb)','execute')
 then raise exception 'Unexpected client access'; end if;
end $$;
commit;
