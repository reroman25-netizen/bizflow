-- Install after identity_challenges.sql and managed_telegram_bots.sql.
begin;

-- Legacy notification bindings may be used only when they cannot be written
-- through the public profile API. Do not change production roles here.
do $$
begin
  if exists (
    select from (values ('anon'),('authenticated')) roles(name)
    cross join (values ('INSERT'),('UPDATE')) privileges(action)
    where has_column_privilege(roles.name,'public.profiles','telegram_id',privileges.action)
  ) then
    raise exception 'TIYIN ID requires server-owned profile identity columns';
  end if;
end $$;

-- Notification links are not login credentials. Enable login for an existing
-- personal account only after fresh proof of both the TIYIN session and Telegram.
create table tiyin_identity.telegram_login_factor (
  actor uuid primary key references public.profiles(id) on delete cascade,
  telegram text not null unique check(telegram ~ '^[1-9][0-9]{0,15}$'),
  enrolled_at timestamptz not null default now()
);
alter table tiyin_identity.telegram_login_factor enable row level security;
revoke all on tiyin_identity.telegram_login_factor from public,anon,authenticated,service_role;

create function public.tiyin_telegram_enroll(p_actor uuid,p_telegram text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_telegram is null or p_telegram !~ '^[1-9][0-9]{0,15}$' then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_telegram,2031));
  perform 1 from auth.users u where id=p_actor and not u.is_anonymous and u.email_confirmed_at is not null for update;
  if not found then return false; end if;
  update public.profiles set telegram_id=p_telegram
    where id=p_actor and (telegram_id is null or telegram_id=p_telegram)
      and not exists(select from public.profiles p where p.telegram_id=p_telegram and p.id<>p_actor);
  if not found then return false; end if;
  insert into tiyin_identity.telegram_login_factor(actor,telegram) values(p_actor,p_telegram)
    on conflict(actor) do nothing;
  if not exists(select from tiyin_identity.telegram_login_factor where actor=p_actor and telegram=p_telegram) then
    raise exception 'Telegram identity conflict' using errcode='23505';
  end if;
  return true;
exception when unique_violation then return false;
end $$;

create function public.tiyin_telegram_login_actor(p_telegram text,p_legacy boolean)
returns uuid language sql stable security definer set search_path='' as $$
  select p.id
    from public.profiles p join auth.users u on u.id=p.id
    left join tiyin_identity.telegram_login_factor f on f.actor=p.id
  where p.telegram_id=p_telegram and not u.is_anonymous and u.email_confirmed_at is not null
    and (select count(*) from public.profiles where telegram_id=p_telegram)=1
    and (
      f.telegram=p_telegram or (
        p_legacy and f.actor is null and lower(u.email)='tg_'||p_telegram||'@telegram.tiyin.kz'
        and lower(p.email)=lower(u.email) and p.role not in ('admin','superadmin')
      )
    )
$$;

-- Serialize with enrollment. A confirmed, non-technical mailbox remains usable
-- even if the user unlinks Google directly through its native Supabase endpoint.
create function public.tiyin_telegram_unlink(p_actor uuid,p_telegram text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_telegram,2031));
  perform 1 from auth.users u where u.id=p_actor and not u.is_anonymous
    and u.email_confirmed_at is not null and u.email is not null and coalesce(u.email_change,'')=''
    and lower(u.email) not like '%@telegram.tiyin.kz' for update;
  if not found then return false; end if;
  update public.profiles set telegram_id=null,telegram_username=null where id=p_actor and telegram_id=p_telegram;
  if not found then return false; end if;
  delete from tiyin_identity.telegram_login_factor where actor=p_actor and telegram=p_telegram;
  return true;
end $$;

create function public.tiyin_storefront_telegram_bots(p_business uuid,p_app uuid)
returns bigint[] language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(b.bot_id order by b.bot_id),array[]::bigint[]) from (
    select bot_id from tiyin_telegram.managed_bots
      where business_id=p_business and app_id=p_app and active order by bot_id limit 10
  ) b
$$;

revoke all on function public.tiyin_telegram_enroll(uuid,text),public.tiyin_telegram_login_actor(text,boolean),
  public.tiyin_telegram_unlink(uuid,text),public.tiyin_storefront_telegram_bots(uuid,uuid) from public,anon,authenticated;
grant execute on function public.tiyin_telegram_enroll(uuid,text),public.tiyin_telegram_login_actor(text,boolean),
  public.tiyin_telegram_unlink(uuid,text),public.tiyin_storefront_telegram_bots(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
