begin;
set local lock_timeout = '3s';

create function public.tiyin_managed_bot_options(
  p_actor uuid, p_business uuid, p_app uuid, p_manager bigint, p_creator bigint
) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'canRecover', a.id = '6b3ec153-31f0-4c67-8a5a-0cf6a2a2a937'::uuid,
    'bots', coalesce((
      select jsonb_agg(jsonb_build_object('botId', m.bot_id, 'username', m.username, 'active', m.active)
        order by m.active desc, lower(m.username), m.bot_id)
      from tiyin_telegram.managed_bots m
      where ((m.business_id, m.app_id) = (b.id, a.id) and m.active)
         or ((m.manager_id, m.creator_id) = (p_manager, p_creator)
           and (m.app_id is null or (m.business_id, m.app_id) = (b.id, a.id)))
    ), '[]'::jsonb))
  from tiyin_apps.apps a join public.businesses b on b.id = a.business_id
  where a.id = p_app and a.business_id = p_business and not a.legacy
    and b.owner_id = p_actor and b.is_active
    and exists (select from tiyin_apps.designs d
      where (d.business_id, d.app_id) = (a.business_id, a.id) and d.state = 'published')
$$;

create function public.tiyin_managed_bot_titan_owner()
returns uuid language sql stable security definer set search_path = '' as $$
  select b.owner_id from tiyin_apps.apps a join public.businesses b on b.id = a.business_id
  where a.id = '6b3ec153-31f0-4c67-8a5a-0cf6a2a2a937'::uuid and not a.legacy and b.is_active
    and exists (select from tiyin_apps.designs d
      where (d.business_id, d.app_id) = (a.business_id, a.id) and d.state = 'published')
$$;

-- Pilot recovery is limited to the approved Titan bot and its existing storefront.
-- The service invokes this only after validating the owner-issued Telegram ticket.
create function public.tiyin_managed_bot_recover_titan(
  p_actor uuid, p_bot bigint, p_manager bigint, p_creator bigint, p_username text, p_ciphertext text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if lower(p_username) <> 'titantiyinshopbot' or p_ciphertext is null then return false; end if;

  insert into tiyin_telegram.managed_bots as m
    (bot_id, manager_id, creator_id, username, token_ciphertext, business_id, app_id)
  select p_bot, p_manager, p_creator, p_username, p_ciphertext, b.id, a.id
  from tiyin_apps.apps a join public.businesses b on b.id = a.business_id
  where a.id = '6b3ec153-31f0-4c67-8a5a-0cf6a2a2a937'::uuid and not a.legacy and b.is_active and b.owner_id = p_actor
    and exists (select from tiyin_apps.designs d
      where (d.business_id, d.app_id) = (a.business_id, a.id) and d.state = 'published')
  on conflict (bot_id) do update
    set business_id = excluded.business_id, app_id = excluded.app_id,
      token_ciphertext = coalesce(m.token_ciphertext, excluded.token_ciphertext)
    where (m.manager_id, m.creator_id) = (excluded.manager_id, excluded.creator_id)
      and (m.app_id is null or (m.business_id, m.app_id) = (excluded.business_id, excluded.app_id));
  return found;
end
$$;

revoke all on function public.tiyin_managed_bot_options(uuid,uuid,uuid,bigint,bigint),
  public.tiyin_managed_bot_titan_owner(),
  public.tiyin_managed_bot_recover_titan(uuid,bigint,bigint,bigint,text,text)
  from public, anon, authenticated;
grant execute on function public.tiyin_managed_bot_options(uuid,uuid,uuid,bigint,bigint),
  public.tiyin_managed_bot_titan_owner(),
  public.tiyin_managed_bot_recover_titan(uuid,bigint,bigint,bigint,text,text)
  to service_role;

notify pgrst, 'reload schema';
commit;
