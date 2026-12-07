-- Read-only. Counts and queue timing only, without chat IDs, contacts or API responses.
SELECT business_id, kind, state, last_result, count(*) AS jobs,
       min(created_at) AS oldest, min(available_at) FILTER (WHERE state = 'pending') AS next_retry
FROM public.tiyin_outbox
GROUP BY business_id, kind, state, last_result
ORDER BY business_id, kind, state, last_result;
