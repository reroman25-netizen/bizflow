begin;

-- Wake the local listener only after an eligible transaction commits.
create function tiyin_telegram.wake_priority()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform pg_notify('tiyin_telegram_priority','');
  return new;
end $$;
revoke all on function tiyin_telegram.wake_priority() from public,anon,authenticated,service_role;

create trigger telegram_shop_priority_insert after insert on public.telegram_shop_jobs
  for each row when (new.state='queued' and new.kind in ('start','reply','notification'))
  execute function tiyin_telegram.wake_priority();
create trigger telegram_shop_priority_retry after update of state on public.telegram_shop_jobs
  for each row when (old.state='failed' and new.state='queued' and new.kind='reply')
  execute function tiyin_telegram.wake_priority();

-- The normal cron owns campaign expansion and stale-lease recovery.
-- Both entry points use the same lock, transition and claim token.
create function public.telegram_shop_claim_priority()
returns jsonb language plpgsql security definer set search_path='' as $$
declare job public.telegram_shop_jobs;
begin
  if not pg_try_advisory_xact_lock(9120883) then return null; end if;
  if exists(select from public.telegram_shop_jobs where state='sending') or
     exists(select from public.telegram_shop_jobs where kind<>'incoming' and started_at>now()-interval '1 second')
  then return null; end if;

  update public.telegram_shop_jobs set state='sending',started_at=now(),claim_token=gen_random_uuid(),attempts=attempts+1
  where id=(
    select q.id from public.telegram_shop_jobs q
    where q.state='queued' and q.kind in ('start','reply','notification') and q.due_at<=now()
      and not exists(select from public.telegram_shop_settings s where s.bot_id=q.bot_id and s.retry_until>now())
    order by case q.kind when 'notification' then 0 else 1 end,q.due_at,q.id limit 1
  ) returning * into job;
  if not found then return null; end if;
  return to_jsonb(job);
end $$;
revoke all on function public.telegram_shop_claim_priority() from public,anon,authenticated;
grant execute on function public.telegram_shop_claim_priority() to service_role;
notify pgrst,'reload schema';
commit;
