begin;
set local lock_timeout = '3s';

-- Depends on the existing TIYIN APPS foundation and published designs.
create schema tiyin_telegram;
revoke all on schema tiyin_telegram from public, anon, authenticated, service_role;

create table tiyin_telegram.managed_bots (
  bot_id bigint primary key check (bot_id between 1 and 9007199254740991),
  manager_id bigint not null check (manager_id between 1 and 9007199254740991 and manager_id <> bot_id),
  creator_id bigint not null check (creator_id between 1 and 9007199254740991),
  username text not null check (username ~ '^[a-zA-Z0-9_]{5,32}$'),
  token_ciphertext text check (token_ciphertext like 'enc:v1:%'),
  credential_revision uuid not null default gen_random_uuid(),
  business_id uuid,
  app_id uuid,
  webhook_id uuid not null default gen_random_uuid() unique,
  active boolean not null default false,
  provision_id uuid,
  provision_until timestamptz,
  check ((business_id is null) = (app_id is null)),
  check ((provision_id is null) = (provision_until is null)),
  check (not active or (app_id is not null and token_ciphertext is not null)),
  foreign key (business_id, app_id) references tiyin_apps.apps(business_id, id) on delete cascade
);
alter table tiyin_telegram.managed_bots enable row level security;
revoke all on tiyin_telegram.managed_bots from public, anon, authenticated, service_role;

create function public.tiyin_managed_bot_record(
  p_bot bigint, p_manager bigint, p_creator bigint, p_username text, p_ciphertext text
) returns void language sql security definer set search_path = '' as $$
  insert into tiyin_telegram.managed_bots as bot (bot_id, manager_id, creator_id, username, token_ciphertext)
  values (p_bot, p_manager, p_creator, p_username, p_ciphertext)
  on conflict (bot_id) do update
    set username = excluded.username, token_ciphertext = excluded.token_ciphertext,
      credential_revision = gen_random_uuid()
    where bot.manager_id = excluded.manager_id and bot.creator_id = excluded.creator_id
$$;

create function public.tiyin_managed_bot_claim(
  p_actor uuid, p_business uuid, p_app uuid, p_bot bigint, p_manager bigint,
  p_creator bigint, p_provision uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  storefront record;
  bot tiyin_telegram.managed_bots%rowtype;
begin
  select a.name, a.settings into storefront
    from tiyin_apps.apps a join public.businesses b on b.id = a.business_id
    where a.id = p_app and a.business_id = p_business and not a.legacy
      and b.owner_id = p_actor and b.is_active
      and exists (select from tiyin_apps.designs d
        where (d.business_id, d.app_id) = (a.business_id, a.id) and d.state = 'published')
    for share of a, b;
  if not found then return null; end if;

  select * into bot from tiyin_telegram.managed_bots
    where bot_id = p_bot and manager_id = p_manager and creator_id = p_creator
    for update;
  if not found or (bot.app_id is not null and (bot.app_id, bot.business_id) <> (p_app, p_business))
    then return null; end if;
  if bot.provision_until > now() then return jsonb_build_object('busy', true); end if;

  update tiyin_telegram.managed_bots set business_id = p_business, app_id = p_app,
    provision_id = p_provision, provision_until = now() + interval '3 minutes'
    where bot_id = p_bot;
  return jsonb_build_object('webhookId', bot.webhook_id, 'username', bot.username,
    'name', storefront.name, 'description', storefront.settings #>> '{profile,description}',
    'credentialRevision', bot.credential_revision);
end
$$;

create function public.tiyin_managed_bot_finish(
  p_bot bigint, p_provision uuid, p_revision uuid, p_username text, p_ciphertext text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update tiyin_telegram.managed_bots set
    username = case when credential_revision = p_revision then coalesce(p_username, username) else username end,
    token_ciphertext = case when credential_revision = p_revision then coalesce(p_ciphertext, token_ciphertext) else token_ciphertext end,
    credential_revision = case when p_ciphertext is not null and credential_revision = p_revision
      then gen_random_uuid() else credential_revision end,
    active = active or (p_ciphertext is not null),
    provision_id = null, provision_until = null
    where bot_id = p_bot and provision_id = p_provision and provision_until > now();
  return found;
end
$$;

create function public.tiyin_managed_bot_webhook(p_webhook uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('botId', m.bot_id, 'appId', m.app_id, 'name', a.name,
    'username', m.username, 'ciphertext', m.token_ciphertext, 'active', m.active)
  from tiyin_telegram.managed_bots m
  join tiyin_apps.apps a on (a.business_id, a.id) = (m.business_id, m.app_id)
  join public.businesses b on b.id = m.business_id
  where m.webhook_id = p_webhook and b.is_active and not a.legacy
    and exists (select from tiyin_apps.designs d
      where (d.business_id, d.app_id) = (a.business_id, a.id) and d.state = 'published')
$$;

revoke all on function public.tiyin_managed_bot_record(bigint,bigint,bigint,text,text),
  public.tiyin_managed_bot_claim(uuid,uuid,uuid,bigint,bigint,bigint,uuid),
  public.tiyin_managed_bot_finish(bigint,uuid,uuid,text,text),
  public.tiyin_managed_bot_webhook(uuid) from public, anon, authenticated;
grant execute on function public.tiyin_managed_bot_record(bigint,bigint,bigint,text,text),
  public.tiyin_managed_bot_claim(uuid,uuid,uuid,bigint,bigint,bigint,uuid),
  public.tiyin_managed_bot_finish(bigint,uuid,uuid,text,text),
  public.tiyin_managed_bot_webhook(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
