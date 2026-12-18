-- Read-only. Clean isolated Supabase copy only.
do $$
begin
 if current_user <> 'postgres' or current_setting('server_version_num')::int < 150000 or
    to_regnamespace('tiyin_apps') is not null or
    to_regprocedure('public.tiyin_apps_workspace(uuid,text,uuid,jsonb)') is not null or
    not exists(select from pg_roles where rolname='service_role' and rolbypassrls) or
    not has_table_privilege('service_role','public.businesses','select') or
    not has_schema_privilege('service_role','public','usage') or
    not has_schema_privilege('postgres','public','create') or
    not has_column_privilege('postgres','auth.users','id','references')
 then raise exception 'Stop: incompatible schema, version or privileges'; end if;
 if to_regclass('public.apps_product_scope') is not null or to_regclass('public.apps_client_scope') is not null
 or not exists(select from pg_index i join pg_attribute c on c.attrelid=i.indrelid and c.attname='owner_id'
  where i.indrelid='public.businesses'::regclass and i.indisunique and i.indisvalid and i.indimmediate
  and i.indpred is null and i.indnkeyatts=1 and i.indkey[0]=c.attnum)
 then raise exception 'Stop: conflicting index names or missing unique business owner'; end if;
 if exists(select from public.businesses where length(btrim(name)) not between 1 and 160 or name is null)
 or exists(select owner_id from public.businesses group by owner_id having count(*)>1)
 then raise exception 'Stop: legacy business identity or name'; end if;
 perform b.id,b.owner_id,b.slug,b.is_active,p.id,p.business_id,p.created_at,p.is_available,
 o.id,o.business_id,c.id,c.business_id,c.user_id from public.businesses b,
 public.products p,public.orders o,public.clients c where false;
end $$;
