-- Owner only. Additive. Rollback the client first, then revoke EXECUTE to disable.
begin;
set local role postgres;
create table tiyin_apps.catalog_sections (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 revision integer not null check (revision>0),
 sections jsonb not null check(jsonb_typeof(sections)='array' and jsonb_array_length(sections)<=100)
);
alter table tiyin_apps.catalog_sections enable row level security;
revoke all on tiyin_apps.catalog_sections from public,anon,authenticated,service_role;
create function public.tiyin_catalog_sections(p_actor uuid,p_business uuid,p_expected integer,p_sections jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r tiyin_apps.catalog_sections;
begin
 perform tiyin_apps.lock_owner(p_business,p_actor);
 if p_sections is null then
  select * into r from tiyin_apps.catalog_sections where business_id=p_business;
 else
  if exists(select from jsonb_array_elements(p_sections) s cross join lateral jsonb_array_elements_text(s->'products') pid
    where not exists(select from public.products p where p.business_id=p_business and p.id=pid::uuid))
  then raise insufficient_privilege; end if;
  if p_expected=0 then
   insert into tiyin_apps.catalog_sections values(p_business,1,p_sections) on conflict do nothing returning * into r;
  else
   update tiyin_apps.catalog_sections set revision=revision+1,sections=p_sections
    where business_id=p_business and revision=p_expected returning * into r;
  end if;
  if r.revision is null then raise exception 'Conflict' using errcode='P4090'; end if;
 end if;
 return jsonb_build_object('revision',coalesce(r.revision,0),'sections',coalesce(r.sections,'[]'::jsonb));
end $$;
revoke all on function public.tiyin_catalog_sections(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.tiyin_catalog_sections(uuid,uuid,integer,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
