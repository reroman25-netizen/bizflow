-- Only for a fresh disposable PostgreSQL 15.8 test database with the three fixture roles.
do $$ begin
 if current_database() <> 'tiyin_profile_fixture' or current_setting('server_version_num') <> '150008'
 or to_regclass('public.profiles') is not null or to_regnamespace('auth') is not null
 then raise exception 'Expected dedicated fresh test database'; end if;
end $$;
create schema auth;
grant usage on schema auth to authenticated,anon,service_role;
create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table public.profiles(id uuid primary key,email text,full_name text,role text not null,
 created_at timestamptz default now(),telegram_id text unique,telegram_username text not null default '');
alter table public.profiles enable row level security;
create policy own_read on public.profiles for select using(auth.uid()=id);
create policy own_create on public.profiles for insert with check(auth.uid()=id and role in ('client','business'));
create policy own_edit on public.profiles for update using(auth.uid()=id)
 with check(auth.uid()=id and role in ('client','business'));
grant select,insert,update on public.profiles to anon,authenticated,service_role;
grant update(telegram_id) on public.profiles to authenticated;
set role authenticated;
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
insert into public.profiles(id,role) values(auth.uid(),'client');
do $$ begin
 if not has_column_privilege('public.profiles','telegram_id','UPDATE') then raise exception 'Wrong baseline'; end if;
 update public.profiles set telegram_id='synthetic',role='business' where id=auth.uid();
 if not found then raise exception 'Baseline changed'; end if;
 update public.profiles set telegram_id=null,role='client' where id=auth.uid();
 begin
  update public.profiles set role='admin' where id=auth.uid();
  raise exception 'Unexpected admin assignment';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
