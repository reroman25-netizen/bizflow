-- Requires managed_telegram_v2.sql and tiyin_id_telegram_v2.sql.
begin;
set local lock_timeout='5s';

create table public.telegram_shop_destinations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  app_id uuid not null,
  bot_id bigint not null,
  kind text not null check(kind in ('channel','group')),
  chat_id bigint not null check(chat_id<0),
  title text not null,
  unique(business_id,app_id,kind),
  unique(chat_id),
  foreign key(business_id,app_id,bot_id) references tiyin_telegram.managed_bots(business_id,app_id,bot_id) on delete cascade
);
alter table public.telegram_shop_destinations enable row level security;
revoke all on public.telegram_shop_destinations from public,anon,authenticated;
grant select,insert,update,delete on public.telegram_shop_destinations to service_role;

alter table public.telegram_shop_jobs alter column recipient drop not null,
  add column destination_id uuid,
  add constraint telegram_shop_job_address check ((recipient is null) <> (destination_id is null)),
  add constraint telegram_shop_job_destination_key unique(campaign_id,destination_id);

create function public.telegram_shop_workspace(p_owner uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',a.id,'businessId',a.business_id,'name',a.name,'botId',m.bot_id,'username',m.username
  ) order by a.name,a.id),'[]'::jsonb)
  from tiyin_apps.apps a
  join public.businesses b on b.id=a.business_id and b.is_active and b.owner_id=p_owner
  left join lateral (
    select bot_id,username from tiyin_telegram.managed_bots
    where business_id=a.business_id and app_id=a.id and active order by bot_id limit 1
  ) m on true
  where not a.legacy and exists (
    select from tiyin_apps.designs d where d.app_id=a.id and d.business_id=a.business_id and d.state='published'
  )
$$;

create function public.telegram_shop_publish(
  p_owner uuid,p_business uuid,p_app uuid,p_bot bigint,p_id uuid,p_kind text,p_payload jsonb,
  p_audience boolean,p_destinations uuid[]
) returns boolean language plpgsql security definer set search_path='' as $$
declare targets integer;
begin
  if public.telegram_shop_binding(p_owner,p_business,p_app,p_bot) is null or
    not exists(select from tiyin_apps.designs where business_id=p_business and app_id=p_app and state='published') or
    cardinality(p_destinations)>2 then return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_bot::text,7024));
  if exists(select from public.telegram_shop_campaigns where id=p_id and bot_id=p_bot and business_id=p_business and app_id=p_app)
    then return true;
  end if;
  select count(*) into targets from public.telegram_shop_destinations where
    (business_id,app_id,bot_id)=(p_business,p_app,p_bot) and id=any(p_destinations);
  if targets<>cardinality(p_destinations) or (targets=0 and not p_audience) or
    (p_audience and not exists(select from public.telegram_shop_audience where bot_id=p_bot and available and marketing_at is not null))
    then return false;
  end if;
  insert into public.telegram_shop_settings(bot_id,business_id,app_id)
    values(p_bot,p_business,p_app) on conflict(bot_id) do nothing;
  perform 1 from public.telegram_shop_settings where bot_id=p_bot and enabled for update;
  if not found then return false; end if;

  insert into public.telegram_shop_campaigns(id,bot_id,business_id,app_id,kind,payload,scheduled_at,expanded)
    values(p_id,p_bot,p_business,p_app,p_kind,p_payload,now(),not p_audience) on conflict(id) do nothing;
  if not found then return false; end if;
  insert into public.telegram_shop_jobs(bot_id,kind,event_key,campaign_id,payload,destination_id)
    select p_bot,'campaign','campaign:'||p_id,p_id,p_payload,d.id
    from public.telegram_shop_destinations d
    where (d.business_id,d.app_id,d.bot_id)=(p_business,p_app,p_bot) and d.id=any(p_destinations);
  if (select count(*) from public.telegram_shop_jobs where campaign_id=p_id)<>targets then
    raise exception 'Publication destinations changed';
  end if;
  return true;
end $$;

alter function public.telegram_shop_dispatch(uuid,uuid) rename to telegram_shop_dispatch_private;
create function public.telegram_shop_dispatch(p_job uuid,p_claim uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(public.telegram_shop_dispatch_private(p_job,p_claim),(
    select jsonb_build_object('botId',b.bot_id,'appId',b.app_id,'businessId',b.business_id,'name',a.name,
      'username',b.username,'ciphertext',b.token_ciphertext,'active',b.active,'recipient',d.chat_id,
      'destinationKind',d.kind,'settings',to_jsonb(s))
    from public.telegram_shop_jobs j
    join public.telegram_shop_campaigns c on (c.bot_id,c.id)=(j.bot_id,j.campaign_id) and not c.cancelled
    join public.telegram_shop_destinations d on (d.business_id,d.app_id,d.bot_id,d.id)=(c.business_id,c.app_id,c.bot_id,j.destination_id)
    join tiyin_telegram.managed_bots b on (b.business_id,b.app_id,b.bot_id)=(d.business_id,d.app_id,d.bot_id) and b.active
    join public.businesses o on o.id=b.business_id and o.is_active and o.owner_id::text=j.payload->>'actor'
    join tiyin_apps.apps a on (a.business_id,a.id)=(b.business_id,b.app_id) and not a.legacy
    join public.telegram_shop_settings s on s.bot_id=b.bot_id and s.enabled
    where j.id=p_job and j.claim_token=p_claim and j.kind='campaign' and j.state='sending'
      and exists(select from tiyin_apps.designs x where x.business_id=b.business_id and x.app_id=b.app_id and x.state='published')
  ))
$$;

revoke all on function public.telegram_shop_dispatch_private(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.telegram_shop_workspace(uuid),public.telegram_shop_publish(uuid,uuid,uuid,bigint,uuid,text,jsonb,boolean,uuid[]),
  public.telegram_shop_dispatch(uuid,uuid) from public,anon,authenticated;
grant execute on function public.telegram_shop_workspace(uuid),public.telegram_shop_publish(uuid,uuid,uuid,bigint,uuid,text,jsonb,boolean,uuid[]),
  public.telegram_shop_dispatch(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
