-- Optional owner review only. Aggregate counts, no identifiers or contact details.
BEGIN READ ONLY;
SELECT has_schema_privilege('postgres','tiyin_app','USAGE') AS links_schema,
       has_table_privilege('postgres','tiyin_app.links','SELECT') AS links_read,
       (SELECT r.rolbypassrls OR r.rolsuper OR (c.relowner=r.oid AND NOT c.relforcerowsecurity)
          FROM pg_class c CROSS JOIN pg_roles r WHERE c.oid='tiyin_app.links'::regclass
          AND r.rolname='postgres') AS links_visible,
       encode(sha256(convert_to(prosrc,'UTF8')),'hex') AS checkout_sha256
FROM pg_proc WHERE oid='public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid)'::regprocedure;

SELECT count(*) AS ambiguous_wallets FROM (
 SELECT business_id,user_id FROM public.clients WHERE user_id IS NOT NULL
 GROUP BY business_id,user_id HAVING count(*)>1
) d;

SELECT count(*) AS historical_links_without_wallet FROM tiyin_app.links l
 JOIN public.clients c ON c.business_id=l.shop AND c.id=l.client
 WHERE c.user_id IS NULL AND NOT EXISTS (
 SELECT FROM public.clients own WHERE own.business_id=l.shop AND own.user_id=l.actor);

-- A nonzero count requires confirming ownership before enabling independent delivery.
WITH destinations AS (
 SELECT nullif(btrim(ch.owner_telegram_chat_id::text),'') AS configured,
        nullif(btrim(p.telegram_id::text),'') AS linked
 FROM public.businesses b LEFT JOIN public.business_channels ch ON ch.business_id=b.id
 LEFT JOIN public.profiles p ON p.id=b.owner_id
)
SELECT count(*) FILTER (WHERE configured IS NOT NULL AND configured IS DISTINCT FROM linked) AS review_channel,
       count(*) FILTER (WHERE configured IS NULL AND linked IS NOT NULL) AS missing_owner_channel
FROM destinations;
ROLLBACK;
