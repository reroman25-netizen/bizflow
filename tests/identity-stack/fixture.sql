-- Disposable local id186 only. Never install in a Supabase project.
begin;
do $$ begin
 if current_database() <> 'id186' or current_setting('server_version_num') <> '150008' then raise exception 'fixture only'; end if;
end $$;
create table public.company_probe(id uuid primary key default gen_random_uuid(), company uuid default auth.uid(), buyer uuid default auth.uid(), label text);
alter table public.company_probe enable row level security;
create policy scoped on public.company_probe for all to authenticated
using (company=auth.uid() and buyer=auth.uid()) with check (company=auth.uid() and buyer=auth.uid());
grant select,insert on public.company_probe to authenticated;
alter publication supabase_realtime add table public.company_probe;
insert into storage.buckets(id,name,public) values('idprobe','idprobe',false);
create policy scoped_probe on storage.objects for all to authenticated using (
 bucket_id='idprobe' and split_part(name,'/',1)=auth.uid()::text and owner_id=auth.uid()::text
) with check (bucket_id='idprobe' and split_part(name,'/',1)=auth.uid()::text and owner_id=auth.uid()::text);
notify pgrst,'reload schema';
commit;
