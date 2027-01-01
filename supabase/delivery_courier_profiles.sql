-- Apply once after courier_auth.sql, before deploying the courier profiles UI.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.business_couriers
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN courier_confirmation_attempts integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT business_couriers_archived_inactive CHECK (
    archived_at IS NULL OR is_active IS FALSE
  ),
  ADD CONSTRAINT courier_confirmation_attempts_range CHECK (
    courier_confirmation_attempts BETWEEN 0 AND 5
  );

-- Keep the existing confirmation RPC and the bot's code format.
CREATE OR REPLACE FUNCTION public.confirm_courier_invite(
  p_business_id uuid, p_courier_id uuid, p_confirmation_hash text
) RETURNS TABLE(courier_id uuid, telegram_id text)
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = pg_catalog
AS $$
DECLARE invite public.business_couriers%ROWTYPE;
BEGIN
  SELECT c.* INTO invite
  FROM public.business_couriers AS c
  WHERE c.id = p_courier_id AND c.business_id = p_business_id
    AND c.is_active AND c.courier_verified_at IS NULL
    AND c.courier_invite_expires_at > clock_timestamp()
    AND c.courier_pending_telegram_id IS NOT NULL
    AND c.courier_confirmation_attempts < 5
  FOR UPDATE;

  IF NOT FOUND THEN RETURN; END IF;
  IF invite.courier_confirmation_hash IS DISTINCT FROM p_confirmation_hash THEN
    UPDATE public.business_couriers AS c
    SET courier_confirmation_attempts = c.courier_confirmation_attempts + 1
    WHERE c.id = invite.id AND c.business_id = p_business_id;
    RETURN;
  END IF;

  RETURN QUERY
    UPDATE public.business_couriers AS c
    SET telegram_chat_id = invite.courier_pending_telegram_id,
        courier_verified_at = clock_timestamp(),
        courier_auth_version = gen_random_uuid(),
        courier_invite_hash = NULL,
        courier_invite_expires_at = NULL,
        courier_pending_telegram_id = NULL,
        courier_confirmation_hash = NULL,
        courier_confirmation_attempts = 0
    WHERE c.id = invite.id AND c.business_id = p_business_id
    RETURNING c.id, c.telegram_chat_id;
END;
$$;

CREATE FUNCTION public.delivery_courier_earnings(p_business uuid, p_since timestamptz)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$
WITH earned AS (
  SELECT d.courier_id AS id, count(*) AS count, coalesce(sum(d.courier_payout), 0) AS total
  FROM public.deliveries AS d
  WHERE d.business_id = p_business AND d.provider = 'own_courier' AND d.status = 'delivered'
    AND coalesce(d.delivered_at, d.created_at) >= p_since
  GROUP BY d.courier_id
), detail AS (
  SELECT e.*, coalesce(c.name, 'Удалённый курьер') AS name, c.archived_at IS NOT NULL AS archived
  FROM earned AS e
  LEFT JOIN public.business_couriers AS c ON c.business_id = p_business AND c.id = e.id
), working AS (
  SELECT DISTINCT d.courier_id
  FROM public.deliveries AS d
  JOIN public.business_couriers AS c ON c.business_id = d.business_id AND c.id = d.courier_id
  WHERE d.business_id = p_business AND d.provider = 'own_courier'
    AND d.status IN ('queued','request_sent','courier_found','picked_up') AND c.is_active
)
SELECT jsonb_build_object(
  'total', coalesce((SELECT sum(total) FROM earned), 0),
  'count', coalesce((SELECT sum(count) FROM earned), 0),
  'couriers', coalesce((SELECT jsonb_agg(to_jsonb(detail) ORDER BY total DESC, name, id) FROM detail), '[]'::jsonb),
  'workingIds', coalesce((SELECT jsonb_agg(courier_id) FROM working), '[]'::jsonb)
);
$$;

REVOKE ALL ON FUNCTION public.confirm_courier_invite(uuid,uuid,text),
  public.delivery_courier_earnings(uuid,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_courier_invite(uuid,uuid,text),
  public.delivery_courier_earnings(uuid,timestamptz) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
