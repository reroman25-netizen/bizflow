begin;

alter table tiyin_telegram.managed_bots add unique (business_id, app_id, bot_id);

create table public.telegram_shop_settings (
  bot_id bigint primary key,
  business_id uuid not null,
  app_id uuid not null,
  enabled boolean not null default true,
  welcome jsonb not null default '{}',
  notifications jsonb not null default '{}',
  menu_label text,
  retry_until timestamptz,
  foreign key (business_id, app_id, bot_id) references tiyin_telegram.managed_bots(business_id, app_id, bot_id) on delete cascade
);

create table public.telegram_shop_audience (
  id bigint generated always as identity unique,
  bot_id bigint not null,
  business_id uuid not null,
  app_id uuid not null,
  user_id bigint not null,
  chat_id bigint not null check (chat_id > 0 and chat_id = user_id),
  display_name text not null,
  username text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  marketing_at timestamptz,
  available boolean not null default true,
  thread_id uuid unique,
  primary key (bot_id, user_id),
  foreign key (business_id, app_id, bot_id) references tiyin_telegram.managed_bots(business_id, app_id, bot_id) on delete cascade,
  foreign key (business_id, thread_id) references public.connect_threads(business_id, id)
);

create table public.telegram_shop_campaigns (
  id uuid primary key,
  bot_id bigint not null,
  business_id uuid not null,
  app_id uuid not null,
  kind text not null check (kind in ('product', 'publication')),
  payload jsonb not null,
  scheduled_at timestamptz not null,
  created_at timestamptz not null default now(),
  cursor_after bigint not null default 0,
  expanded boolean not null default false,
  cancelled boolean not null default false,
  unique (bot_id, id),
  foreign key (business_id, app_id, bot_id) references tiyin_telegram.managed_bots(business_id, app_id, bot_id) on delete cascade
);

create table public.telegram_shop_jobs (
  id uuid primary key default gen_random_uuid(),
  bot_id bigint not null,
  recipient bigint not null,
  kind text not null check (kind in ('incoming','start','consent','notification','reply','test','campaign')),
  event_key text not null,
  campaign_id uuid,
  payload jsonb not null default '{}',
  due_at timestamptz not null default now(),
  state text not null default 'queued' check (state in ('queued','sending','sent','failed','uncertain','skipped')),
  started_at timestamptz,
  claim_token uuid,
  attempts int not null default 0,
  unique (bot_id, event_key, recipient),
  foreign key (bot_id, recipient) references public.telegram_shop_audience(bot_id, user_id) on delete cascade,
  foreign key (bot_id, campaign_id) references public.telegram_shop_campaigns(bot_id, id) on delete cascade
);
create index telegram_shop_jobs_recent ON public.telegram_shop_jobs(started_at) where started_at is not null;
create index telegram_shop_jobs_ready on public.telegram_shop_jobs(due_at) where state = 'queued';
create index telegram_shop_jobs_target on public.telegram_shop_jobs(bot_id, recipient, started_at desc);
create index telegram_shop_jobs_campaign on public.telegram_shop_jobs(bot_id, campaign_id);
create index telegram_shop_audience_ready on public.telegram_shop_audience(bot_id,id) where available and marketing_at is not null;
create index telegram_shop_campaigns_ready on public.telegram_shop_campaigns(scheduled_at) where not expanded and not cancelled;
create unique index telegram_shop_single_dispatch on public.telegram_shop_jobs((1)) where state = 'sending';

do $$
declare name text;
begin
  foreach name in array array['telegram_shop_settings','telegram_shop_audience','telegram_shop_campaigns','telegram_shop_jobs'] loop
    execute format('alter table public.%I enable row level security', name);
    execute format('revoke all on table public.%I from public,anon,authenticated', name);
    execute format('grant select,insert,update,delete on table public.%I to service_role', name);
  end loop;
end $$;

-- Only the server can obtain credentials after checking the exact storefront owner.
create function public.telegram_shop_binding(p_actor uuid,p_business uuid,p_app uuid,p_bot bigint)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('botId',m.bot_id,'businessId',m.business_id,'appId',m.app_id,'name',a.name,
    'username',m.username,'ciphertext',m.token_ciphertext,'active',m.active)
  from tiyin_telegram.managed_bots m join tiyin_apps.apps a on (a.business_id,a.id)=(m.business_id,m.app_id)
  join public.businesses b on b.id=a.business_id
  where (m.business_id,m.app_id,m.bot_id)=(p_business,p_app,p_bot)
    and b.owner_id=p_actor and b.is_active and not a.legacy and m.active
$$;

create function public.telegram_shop_ingest(p_webhook uuid,p_update bigint,p_user bigint,p_name text,
  p_username text,p_kind text,p_payload jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare m tiyin_telegram.managed_bots;
begin
  select b.* into m from tiyin_telegram.managed_bots b
    join public.businesses o on o.id=b.business_id and o.is_active
    join tiyin_apps.apps a on (a.business_id,a.id)=(b.business_id,b.app_id) and not a.legacy
    left join public.telegram_shop_settings s on s.bot_id=b.bot_id
    where b.webhook_id=p_webhook and coalesce(s.enabled,true)
      and exists(select from tiyin_apps.designs d where (d.business_id,d.app_id)=(b.business_id,b.app_id) and d.state='published');
  if not found then return false; end if;
  -- Telegram may deliver a queued /start between setWebhook and activation.
  if not m.active then raise exception using errcode='55000', message='Telegram bot provisioning'; end if;
  -- Serialize updates for this bot/user before changing opt-in or enqueuing a response.
  perform pg_advisory_xact_lock(hashtextextended(m.bot_id::text||':'||p_user::text,90230));
  if exists(select 1 from public.telegram_shop_jobs where bot_id=m.bot_id and recipient=p_user
    and event_key='telegram:'||p_update) then return true; end if;
  insert into public.telegram_shop_audience(bot_id,business_id,app_id,user_id,chat_id,display_name,username,marketing_at)
    values(m.bot_id,m.business_id,m.app_id,p_user,p_user,p_name,p_username,
      case when p_payload->>'choice'='subscribe' then now() end)
    on conflict (bot_id,user_id) do update set display_name=excluded.display_name, username=excluded.username,
      last_seen=now(),available=true,marketing_at=case
        when p_payload->>'choice'='subscribe' then now()
        when p_payload->>'choice'='unsubscribe' then null else telegram_shop_audience.marketing_at end;
  insert into public.telegram_shop_jobs(bot_id,recipient,kind,event_key,payload)
    values(m.bot_id,p_user,p_kind,'telegram:'||p_update,p_payload);
  return true;
end $$;

create function public.telegram_shop_thread(p_bot bigint,p_user bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare recipient public.telegram_shop_audience; thread uuid;
begin
  select * into recipient from public.telegram_shop_audience where bot_id=p_bot and user_id=p_user for update;
  if not found then return null; end if;
  if recipient.thread_id is not null then return recipient.thread_id; end if;
  insert into public.connect_threads(business_id,scope,subject,customer_name)
    values(recipient.business_id,'customer','telegram:'||p_bot||':'||p_user,recipient.display_name)
    on conflict (business_id,scope,subject) do update set customer_name=excluded.customer_name
    returning id into thread;
  update public.telegram_shop_audience set thread_id=thread where bot_id=p_bot and user_id=p_user;
  return thread;
end $$;

-- Triggered by the existing Connect send transaction. Its attachment is resolved
-- by the worker after Connect has attached the file to the saved message.
create function tiyin_telegram.queue_connect_reply()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.telegram_shop_jobs(bot_id,recipient,kind,event_key,payload)
    select a.bot_id,a.user_id,'reply','connect:'||new.id,jsonb_build_object('messageId',new.id)
    from public.telegram_shop_audience a
    join tiyin_telegram.managed_bots b on b.bot_id=a.bot_id and b.active
    left join public.telegram_shop_settings s on s.bot_id=a.bot_id
    where a.thread_id=new.thread_id and a.business_id=new.business_id and a.available and coalesce(s.enabled,true)
    on conflict do nothing;
  return new;
exception when others then
  raise warning 'Telegram shop reply queue unavailable (%)', sqlstate;
  return new;
end $$;
create trigger telegram_shop_connect_reply after insert on public.connect_messages
  for each row when (new.sender='business') execute function tiyin_telegram.queue_connect_reply();

-- A Telegram identity comes from the existing verified TIYIN ID link and a
-- current order access grant for this business. Guest/phone-only matches are ineligible.
create function tiyin_telegram.queue_order(p_business uuid,p_order uuid,p_event text)
returns void language sql security definer set search_path='' as $$
  insert into public.telegram_shop_jobs(bot_id,recipient,kind,event_key,payload)
  select distinct a.bot_id,a.user_id,'notification','order:'||o.id||':'||p_event,
    jsonb_build_object('event',p_event,'orderId',o.id)
  from public.orders o
  join tiyin_apps.order_origins ori on (ori.business_id,ori.order_id)=(o.business_id,o.id)
  join public.order_access_grants g on (g.business_id,g.order_id)=(o.business_id,o.id) and g.revoked_at is null
    and g.actions @> array['history']::text[]
  join public.profiles p on p.id=g.buyer_id and p.telegram_id is not null
  join public.telegram_shop_audience a on (a.business_id,a.app_id)=(ori.business_id,ori.app_id)
     and p.telegram_id::text=a.user_id::text and a.available
  join public.telegram_shop_settings s on s.bot_id=a.bot_id and s.enabled
    and s.notifications->p_event->'enabled'='true'::jsonb
  join tiyin_telegram.managed_bots b on b.bot_id=a.bot_id and b.active
  where (o.business_id,o.id)=(p_business,p_order)
    and not has_column_privilege('authenticated','public.profiles','telegram_id','UPDATE')
    and not has_column_privilege('authenticated','public.profiles','telegram_id','INSERT')
    and not has_column_privilege('anon','public.profiles','telegram_id','UPDATE')
    and not has_column_privilege('anon','public.profiles','telegram_id','INSERT')
    and (select count(*) from public.profiles p2 where p2.telegram_id=p.telegram_id)=1
    and (p_event<>'placed' or o.created_at>=now()-interval '10 minutes')
  on conflict do nothing
$$;

create function tiyin_telegram.order_signal()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name in ('order_origins','order_access_grants') then
    perform tiyin_telegram.queue_order(new.business_id,new.order_id,'placed');
  elsif tg_table_name='deliveries' then
    if new.status='picked_up' and (tg_op='INSERT' or old.status is distinct from new.status) then
      perform tiyin_telegram.queue_order(new.business_id,new.order_id,'courier');
    end if;
  else
    if old.status is distinct from new.status then
      if new.status='in_progress' then perform tiyin_telegram.queue_order(new.business_id,new.id,'accepted');
      elsif new.status='done' then perform tiyin_telegram.queue_order(new.business_id,new.id,'completed');
      elsif new.status='cancelled' then perform tiyin_telegram.queue_order(new.business_id,new.id,'cancelled');
      end if;
    end if;
    if new.payment_status='paid' and old.payment_status is distinct from new.payment_status then
      perform tiyin_telegram.queue_order(new.business_id,new.id,'paid');
    end if;
    if new.bonus_earned>0 and new.bonus_earned is distinct from old.bonus_earned then
      perform tiyin_telegram.queue_order(new.business_id,new.id,'bonus');
    end if;
  end if;
  return new;
exception when others then
  raise warning 'Telegram shop order signal unavailable (%)', sqlstate;
  return new;
end $$;
create trigger telegram_shop_order_origin after insert on tiyin_apps.order_origins for each row execute function tiyin_telegram.order_signal();
create trigger telegram_shop_order_grant after insert on public.order_access_grants for each row execute function tiyin_telegram.order_signal();
create trigger telegram_shop_order_update after update of status,payment_status,bonus_earned on public.orders for each row execute function tiyin_telegram.order_signal();
create trigger telegram_shop_delivery after insert or update of status on public.deliveries for each row execute function tiyin_telegram.order_signal();

-- Explicit operational signals: the existing order status remains unchanged.
create table public.telegram_shop_order_milestones (
  business_id uuid not null,
  order_id uuid not null,
  event text not null check(event in ('preparing','ready')),
  recorded_at timestamptz not null default now(),
  primary key (business_id,order_id,event),
  foreign key (business_id,order_id) references public.orders(business_id,id)
);
alter table public.telegram_shop_order_milestones enable row level security;
revoke all on public.telegram_shop_order_milestones from public,anon,authenticated;

create function public.telegram_shop_order_milestone(p_actor uuid,p_business uuid,p_order uuid,p_event text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_event not in ('preparing','ready') then return false; end if;
  perform 1 from public.orders o join public.businesses b on b.id=o.business_id
    join tiyin_apps.order_origins ori on (ori.business_id,ori.order_id)=(o.business_id,o.id)
    join tiyin_telegram.managed_bots bot on (bot.business_id,bot.app_id)=(ori.business_id,ori.app_id)
    where (o.business_id,o.id)=(p_business,p_order) and b.owner_id=p_actor and b.is_active
      and o.status='in_progress' and bot.active for update of o;
  if not found then return false; end if;
  if p_event='preparing' and exists(select from public.telegram_shop_order_milestones
    where (business_id,order_id,event)=(p_business,p_order,'ready')) then return false; end if;
  insert into public.telegram_shop_order_milestones(business_id,order_id,event)
    values(p_business,p_order,p_event) on conflict do nothing;
  if found then perform tiyin_telegram.queue_order(p_business,p_order,p_event); end if;
  return true;
end $$;
revoke all on function public.telegram_shop_order_milestone(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.telegram_shop_order_milestone(uuid,uuid,uuid,text) to service_role;

create function public.telegram_shop_disable(p_bot bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
  update public.telegram_shop_settings set enabled=false where bot_id=p_bot;
  update public.telegram_shop_campaigns c set cancelled=true where bot_id=p_bot and not cancelled
    and (not expanded or exists(select from public.telegram_shop_jobs j where j.campaign_id=c.id and j.state in ('queued','sending')));
  update public.telegram_shop_jobs set state='skipped' where bot_id=p_bot and state='queued';
end $$;

-- One in-flight job across cron instances. Expired sends become uncertain,
-- since Telegram does not expose an idempotency key for sendMessage.
create function public.telegram_shop_claim()
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.telegram_shop_jobs; batch public.telegram_shop_campaigns; next_cursor bigint;
begin
  if not pg_try_advisory_xact_lock(9120883) then return null; end if;
  update public.telegram_shop_jobs set state=case when kind='incoming' and attempts<4 then 'queued' else 'uncertain' end,claim_token=null
    where state='sending' and started_at<now()-interval '2 minutes';
  if exists(select 1 from public.telegram_shop_jobs where state='sending') then return null; end if;
  if not exists(select 1 from public.telegram_shop_jobs where state='queued' and due_at<=now()) then
    select c.* into batch from public.telegram_shop_campaigns c
    join public.telegram_shop_settings s on s.bot_id=c.bot_id and s.enabled
    where not c.expanded and not c.cancelled and c.scheduled_at<=now()
    order by c.scheduled_at,c.id limit 1;
    if found then
      with batch_recipients as materialized (
        select id,user_id from public.telegram_shop_audience
          where bot_id=batch.bot_id and available and marketing_at<=batch.scheduled_at and id>batch.cursor_after
          order by id limit 100
      ), written as (
        insert into public.telegram_shop_jobs(bot_id,recipient,kind,event_key,campaign_id,payload)
          select batch.bot_id,user_id,'campaign','campaign:'||batch.id,batch.id,batch.payload from batch_recipients
          on conflict do nothing
      )
      select max(id) into next_cursor from batch_recipients;
      update public.telegram_shop_campaigns set cursor_after=coalesce(next_cursor,cursor_after),expanded=next_cursor is null
        where id=batch.id;
    end if;
  end if;
  update public.telegram_shop_jobs set state='sending',started_at=now(),claim_token=gen_random_uuid(),attempts=attempts+1
    where id=(
      select id from public.telegram_shop_jobs q where state='queued' and due_at<=now()
      and (kind='incoming' or (
        not exists(select from public.telegram_shop_settings s where s.bot_id=q.bot_id and s.retry_until>now())
        and not exists(select from public.telegram_shop_jobs r where r.kind<>'incoming'
          and r.started_at>now()-interval '1 second')
      ))
      order by case kind when 'notification' then 0 when 'incoming' then 1 when 'campaign' then 3 else 2 end,
        due_at,id limit 1
    ) returning * into j;
  if not found then return null; end if;
  return to_jsonb(j);
end $$;

create function public.telegram_shop_dispatch(p_job uuid,p_claim uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('botId',b.bot_id,'appId',b.app_id,'businessId',b.business_id,'name',a.name,
    'username',b.username,'ciphertext',b.token_ciphertext,'active',b.active,'recipient',r.chat_id,
    'threadId',r.thread_id,'settings',to_jsonb(s))
  from public.telegram_shop_jobs j
  join public.telegram_shop_audience r on (r.bot_id,r.user_id)=(j.bot_id,j.recipient) and r.available
  join tiyin_telegram.managed_bots b on b.bot_id=j.bot_id and b.active
  join tiyin_apps.apps a on (a.business_id,a.id)=(b.business_id,b.app_id)
  join public.businesses o on o.id=b.business_id and o.is_active
  left join public.telegram_shop_settings s on s.bot_id=b.bot_id
  left join public.telegram_shop_campaigns c on (c.bot_id,c.id)=(j.bot_id,j.campaign_id)
  where j.id=p_job and j.claim_token=p_claim and j.state='sending' and coalesce(s.enabled,true) and not a.legacy
    and exists(select from tiyin_apps.designs d where (d.business_id,d.app_id)=(b.business_id,b.app_id) and d.state='published')
    and (j.kind<>'campaign' or (not c.cancelled and r.marketing_at is not null))
    and (j.kind<>'notification' or exists (
      select 1 from public.order_access_grants g
      join public.profiles p on p.id=g.buyer_id and p.telegram_id::text=r.user_id::text
      join tiyin_apps.order_origins ori on (ori.business_id,ori.order_id)=(g.business_id,g.order_id)
      where g.business_id=b.business_id and g.order_id::text=j.payload->>'orderId' and ori.app_id=b.app_id
        and g.revoked_at is null and g.actions @> array['history']::text[]
        and (select count(*) from public.profiles p2 where p2.telegram_id=p.telegram_id)=1
    ))
$$;

-- Reuse Connect's private Broadcast policies. The feed is owner-only and
-- the broadcast contains an invalidation signal, never a message or identity.
create or replace function public.connect_topic_member(p_topic text)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and (
    exists(select from public.connect_threads t join public.businesses b on b.id=t.business_id
      where p_topic='connect:'||t.business_id::text||':'||t.id::text
        and (b.owner_id=auth.uid() or (t.scope='customer' and t.subject='user:'||auth.uid()::text)))
    or exists(select from public.businesses b where p_topic='connect:'||b.id::text||':feed'
      and b.owner_id=auth.uid() and b.is_active)
  )
$$;
revoke all on function public.connect_topic_member(text) from public,anon,authenticated;
grant execute on function public.connect_topic_member(text) to anon,authenticated;

create function tiyin_telegram.signal_inbox()
returns trigger language plpgsql security definer set search_path='' as $$
declare tenant uuid; thread uuid;
begin
  if tg_table_name='connect_messages' then
    select a.business_id into tenant from public.telegram_shop_audience a
      where (a.business_id,a.thread_id)=(new.business_id,new.thread_id);
    if found then perform realtime.send('{}','changed','connect:'||tenant||':feed',true); end if;
  elsif new.kind='reply' and old.state is distinct from new.state then
    select a.business_id,a.thread_id into tenant,thread from public.telegram_shop_audience a
      where (a.bot_id,a.user_id)=(new.bot_id,new.recipient);
    if thread is not null then perform realtime.send('{}','changed','connect:'||tenant||':'||thread,true); end if;
  end if;
  return new;
exception when others then
  raise warning 'Telegram Connect Realtime signal unavailable (%)',sqlstate;
  return new;
end $$;
create trigger telegram_shop_feed_signal after insert on public.connect_messages
  for each row execute function tiyin_telegram.signal_inbox();
create trigger telegram_shop_reply_signal after update of state on public.telegram_shop_jobs
  for each row execute function tiyin_telegram.signal_inbox();
revoke all on function tiyin_telegram.signal_inbox() from public,anon,authenticated,service_role;

create function public.telegram_shop_reply_status(p_business uuid,p_thread uuid,p_ids bigint[])
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_object_agg(m.id,coalesce(j.state,'skipped')),'{}')
  from public.telegram_shop_audience a
  join public.connect_messages m on (m.business_id,m.thread_id)=(a.business_id,a.thread_id)
  left join public.telegram_shop_jobs j on (j.bot_id,j.recipient,j.event_key)=(a.bot_id,a.user_id,'connect:'||m.id)
  where (a.business_id,a.thread_id)=(p_business,p_thread) and m.id=any(p_ids) and m.sender='business'
$$;
create function public.telegram_shop_retry_reply(p_business uuid,p_thread uuid,p_message bigint)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  update public.telegram_shop_jobs j set state='queued',due_at=now(),attempts=0
  from public.telegram_shop_audience a
  join public.connect_messages m on (m.business_id,m.thread_id)=(a.business_id,a.thread_id)
  join tiyin_telegram.managed_bots b on b.bot_id=a.bot_id and b.active
  left join public.telegram_shop_settings s on s.bot_id=a.bot_id
  where (a.business_id,a.thread_id)=(p_business,p_thread) and m.id=p_message and m.sender='business'
    and (j.bot_id,j.recipient,j.event_key)=(a.bot_id,a.user_id,'connect:'||m.id)
    and a.available and coalesce(s.enabled,true) and j.state='failed';
  return found;
end $$;
revoke all on function public.telegram_shop_reply_status(uuid,uuid,bigint[]),
  public.telegram_shop_retry_reply(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.telegram_shop_reply_status(uuid,uuid,bigint[]),
  public.telegram_shop_retry_reply(uuid,uuid,bigint) to service_role;

create table tiyin_telegram.owner_command_slots (
  bot_id bigint not null references tiyin_telegram.managed_bots(bot_id) on delete cascade,
  action text not null,
  used_at timestamptz not null,
  primary key(bot_id,action)
);
alter table tiyin_telegram.owner_command_slots enable row level security;
revoke all on tiyin_telegram.owner_command_slots from public,anon,authenticated,service_role;
create function public.telegram_shop_rate_limit(p_bot bigint,p_action text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_action not in ('profile','avatar','upload','test','campaign') then return false; end if;
  insert into tiyin_telegram.owner_command_slots as slot(bot_id,action,used_at)
    values(p_bot,p_action,clock_timestamp())
    on conflict(bot_id,action) do update set used_at=excluded.used_at
    where slot.used_at<excluded.used_at-interval '3 seconds';
  return found;
end $$;
revoke all on function public.telegram_shop_rate_limit(bigint,text) from public,anon,authenticated;
grant execute on function public.telegram_shop_rate_limit(bigint,text) to service_role;

create function public.telegram_shop_campaign_counts(p_bot bigint,p_ids uuid[])
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_object_agg(campaign_id,counts),'{}'::jsonb)
  from (select campaign_id,jsonb_object_agg(state,n) counts
    from (select campaign_id,state,count(*) n from public.telegram_shop_jobs
      where bot_id=p_bot and campaign_id=any(p_ids) group by campaign_id,state) t
    group by campaign_id) grouped
$$;
revoke all on function public.telegram_shop_campaign_counts(bigint,uuid[]) from public,anon,authenticated;
grant execute on function public.telegram_shop_campaign_counts(bigint,uuid[]) to service_role;

revoke all on function tiyin_telegram.queue_connect_reply(),tiyin_telegram.queue_order(uuid,uuid,text),
  tiyin_telegram.order_signal() from public,anon,authenticated,service_role;
revoke all on function public.telegram_shop_binding(uuid,uuid,uuid,bigint),
  public.telegram_shop_ingest(uuid,bigint,bigint,text,text,text,jsonb),public.telegram_shop_thread(bigint,bigint),
  public.telegram_shop_disable(bigint), public.telegram_shop_claim(),public.telegram_shop_dispatch(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.telegram_shop_binding(uuid,uuid,uuid,bigint),
  public.telegram_shop_ingest(uuid,bigint,bigint,text,text,text,jsonb),public.telegram_shop_thread(bigint,bigint),
  public.telegram_shop_disable(bigint), public.telegram_shop_claim(),public.telegram_shop_dispatch(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
