-- Owner only. Aggregate indicators, no user-level data or identifiers.
BEGIN READ ONLY;
SELECT count(*) FILTER (WHERE p.telegram_id IS NOT NULL) AS linked,
 count(*) FILTER (WHERE p.telegram_id IS NOT NULL AND p.telegram_id !~ '^[1-9][0-9]{0,19}$') AS malformed,
 count(*) FILTER (WHERE p.telegram_id IS NOT NULL AND u.id IS NULL) AS orphan,
 count(*) FILTER (WHERE p.telegram_id IS NOT NULL AND p.role='admin') AS privileged_review,
 count(*) FILTER (WHERE u.email ~ '^tg_[0-9]+@telegram[.]tiyin[.]kz$'
    AND u.email IS DISTINCT FROM 'tg_'||p.telegram_id||'@telegram.tiyin.kz') AS synthetic_mismatch,
 count(*) FILTER (WHERE p.telegram_id IS NOT NULL AND u.email_confirmed_at IS NULL
    AND u.phone_confirmed_at IS NULL) AS unconfirmed_review
FROM public.profiles p LEFT JOIN auth.users u ON u.id=p.id;
SELECT count(*) AS duplicate_id_groups FROM (
 SELECT telegram_id FROM public.profiles WHERE telegram_id IS NOT NULL
 GROUP BY telegram_id HAVING count(*)>1
) d;
SELECT count(*) FILTER (WHERE holders>1) AS conflicting_owners,
 count(*) FILTER (WHERE cards>1) AS ambiguous_phones
FROM (SELECT count(distinct user_id) holders,count(*) cards FROM public.clients
 WHERE phone IS NOT NULL AND btrim(phone)<>'' GROUP BY business_id,tiyin_finance.phone_key(phone)) d;
SELECT count(*) FILTER (WHERE client_id IS NULL AND payment_status='paid'
  AND cashback_awarded_at IS NULL) AS unassigned_paid_pending FROM public.orders;
ROLLBACK;
