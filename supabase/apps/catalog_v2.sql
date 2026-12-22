-- Isolated test first. Additive; previous app code works with the new column.
begin;
set local role postgres;
set local lock_timeout='3s';
alter table public.products add column catalog_pwa_available boolean, add column catalog_variants jsonb
 check (catalog_variants is null or (jsonb_typeof(catalog_variants)='object' and octet_length(catalog_variants::text)<=100000));
create table tiyin_apps.parameter_templates (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 revision integer not null check (revision>0),
 parameters jsonb not null check (jsonb_typeof(parameters)='array' and jsonb_array_length(parameters)<=50)
);
alter table tiyin_apps.parameter_templates enable row level security;
revoke all on tiyin_apps.parameter_templates from public,anon,authenticated,service_role;
create function public.tiyin_parameter_templates(p_actor uuid,p_business uuid,p_expected integer,p_parameters jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r tiyin_apps.parameter_templates;
begin
 perform tiyin_apps.lock_owner(p_business,p_actor);
 if p_parameters is null then
  select * into r from tiyin_apps.parameter_templates where business_id=p_business;
 elsif p_expected=0 then
  insert into tiyin_apps.parameter_templates values(p_business,1,p_parameters) on conflict do nothing returning * into r;
 else
  update tiyin_apps.parameter_templates set revision=revision+1,parameters=p_parameters
   where business_id=p_business and revision=p_expected returning * into r;
 end if;
 if p_parameters is not null and r.revision is null then raise exception 'Conflict' using errcode='P4090'; end if;
 return jsonb_build_object('revision',coalesce(r.revision,0),'parameters',coalesce(r.parameters,'[]'::jsonb));
end $$;
revoke all on function public.tiyin_parameter_templates(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.tiyin_parameter_templates(uuid,uuid,integer,jsonb) to service_role;

create function tiyin_runtime_api.consume_variant(p_business uuid,p_app uuid,p_product uuid,p_variant uuid,p_qty integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare cfg jsonb; v jsonb; idx integer; stock integer;
begin
 if p_qty is null or p_qty not between 1 and 99 then return false; end if;
 select p.catalog_variants into cfg from public.products p
 join tiyin_apps.placements m on (m.business_id,m.product_id)=(p.business_id,p.id)
 where p.business_id=p_business and p.id=p_product and coalesce(p.catalog_pwa_available,p.is_available)
 and m.app_id=p_app and m.published for update of p;
 select val,(n-1)::integer into v,idx from jsonb_array_elements(cfg->'variants') with ordinality t(val,n)
 where val->>'id'=p_variant::text;
 if v is null or coalesce(v->>'available','true') <> 'true' then return false; end if;
 if v->>'stock' is null then return true; end if;
 stock := (v->>'stock')::integer;
 if stock<p_qty then return false; end if;
 update public.products set catalog_variants=jsonb_set(cfg,array['variants',idx::text,'stock'],to_jsonb(stock-p_qty))
  where business_id=p_business and id=p_product;
 return true;
end $$;
revoke all on function tiyin_runtime_api.consume_variant(uuid,uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.consume_variant(uuid,uuid,uuid,uuid,integer) to tiyin_runtime;

create or replace function tiyin_runtime_api.snapshot(uuid,uuid) returns jsonb
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
select to_jsonb(t) from (
select a.name,a.settings->'profile' profile,a.settings->'shop' shop,d.document,
 (select sections from tiyin_apps.catalog_sections cs where cs.business_id=a.business_id) sections,
 coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'price',p.price,
 'description',p.description,'old_price',p.old_price,'badges',p.badges,'duration_label',p.duration_label,'gallery_urls',p.gallery_urls,'category',p.category,'item_type',p.item_type,'image_url',p.image_url,'catalog_variants',p.catalog_variants) order by m.position,p.id)
 from tiyin_apps.placements m join public.products p on p.business_id=m.business_id and p.id=m.product_id
 where m.business_id=a.business_id and m.app_id=a.id and m.published and coalesce(p.catalog_pwa_available,p.is_available)), '[]') products
 from tiyin_apps.apps a join public.businesses b on b.id=a.business_id and b.is_active
 join tiyin_apps.designs d on d.business_id=a.business_id and d.app_id=a.id and d.state='published'
 where a.business_id=$1 and a.id=$2 and not a.legacy order by d.revision desc limit 1) t
$fn$;
revoke all on function tiyin_runtime_api.snapshot from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.snapshot to tiyin_runtime;

create or replace function public.tiyin_apps_catalog(p_actor uuid,p_action text,p_id uuid,p_args jsonb)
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
     and not(id=any(current_ids)) and coalesce(catalog_pwa_available,is_available) is not true) then raise invalid_parameter_value; end if;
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
   'description',p.description,'is_available',coalesce(p.catalog_pwa_available,p.is_available),'catalog_variants',p.catalog_variants,'item_type',p.item_type,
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

notify pgrst,'reload schema';
commit;
