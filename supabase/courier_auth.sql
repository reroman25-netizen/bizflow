-- Apply once as the database owner after applying the preflight in the release guide.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '5min';
ALTER TABLE public.business_couriers
  ADD COLUMN courier_invite_hash text,
  ADD COLUMN courier_invite_expires_at timestamptz,
  ADD COLUMN courier_pending_telegram_id text,
  ADD COLUMN courier_confirmation_hash text,
  ADD COLUMN courier_verified_at timestamptz,
  ADD COLUMN courier_auth_version uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
  ADD CONSTRAINT courier_invite_pair CHECK (
    (courier_invite_hash IS NULL) = (courier_invite_expires_at IS NULL)
  ),
  ADD CONSTRAINT courier_pending_pair CHECK (
    (courier_pending_telegram_id IS NULL) = (courier_confirmation_hash IS NULL)
    AND (courier_pending_telegram_id IS NULL OR courier_invite_hash IS NOT NULL)
  ),
  ADD CONSTRAINT courier_verified_binding CHECK (
    courier_verified_at IS NULL OR (telegram_chat_id ~ '^[1-9][0-9]{0,15}$' AND courier_invite_hash IS NULL)
  );

CREATE UNIQUE INDEX business_couriers_auth_invite_idx
  ON public.business_couriers(courier_invite_hash) WHERE courier_invite_hash IS NOT NULL;
CREATE INDEX business_couriers_verified_telegram_idx
  ON public.business_couriers(telegram_chat_id)
  WHERE courier_verified_at IS NOT NULL AND is_active;

CREATE FUNCTION public.claim_courier_invite(p_invite_hash text, p_telegram_id text, p_confirmation_hash text)
RETURNS TABLE(courier_id uuid)
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog
AS $$
  UPDATE public.business_couriers AS c
  SET courier_pending_telegram_id = p_telegram_id,
      courier_confirmation_hash = p_confirmation_hash
  WHERE c.courier_invite_hash = p_invite_hash
    AND c.courier_invite_expires_at > pg_catalog.clock_timestamp()
    AND c.is_active AND c.courier_verified_at IS NULL
    AND p_invite_hash ~ '^[a-f0-9]{64}$'
    AND p_telegram_id ~ '^[1-9][0-9]{0,15}$'
    AND p_confirmation_hash ~ '^[a-f0-9]{64}$'
    AND (c.courier_pending_telegram_id IS NULL OR c.courier_pending_telegram_id = p_telegram_id)
  RETURNING c.id;
$$;

CREATE FUNCTION public.confirm_courier_invite(p_business_id uuid, p_courier_id uuid, p_confirmation_hash text)
RETURNS TABLE(courier_id uuid, telegram_id text)
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog
AS $$
  UPDATE public.business_couriers AS c
  SET telegram_chat_id = c.courier_pending_telegram_id,
      courier_verified_at = pg_catalog.clock_timestamp(),
      courier_auth_version = pg_catalog.gen_random_uuid(),
      courier_invite_hash = NULL,
      courier_invite_expires_at = NULL,
      courier_pending_telegram_id = NULL,
      courier_confirmation_hash = NULL
  WHERE c.id = p_courier_id AND c.business_id = p_business_id
    AND c.is_active AND c.courier_verified_at IS NULL
    AND c.courier_invite_expires_at > pg_catalog.clock_timestamp()
    AND c.courier_pending_telegram_id IS NOT NULL
    AND c.courier_confirmation_hash = p_confirmation_hash
  RETURNING c.id, c.telegram_chat_id;
$$;

REVOKE ALL ON FUNCTION public.claim_courier_invite(text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_courier_invite(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_courier_invite(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_courier_invite(uuid,uuid,text) TO service_role;
DO $check_rpc_acl$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    CROSS JOIN LATERAL pg_catalog.aclexplode(p.proacl) AS a
    WHERE p.oid IN (
      'public.claim_courier_invite(text,text,text)'::pg_catalog.regprocedure,
      'public.confirm_courier_invite(uuid,uuid,text)'::pg_catalog.regprocedure
    ) AND a.grantee NOT IN (p.proowner, 'service_role'::pg_catalog.regrole)
  ) THEN
    RAISE EXCEPTION 'Unexpected default grants on courier authorization RPCs';
  END IF;
END
$check_rpc_acl$;
NOTIFY pgrst, 'reload schema';
COMMIT;
