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
-- Supabase can grant EXECUTE to postgres by default even when supabase_admin
-- owns the function. Remove that explicit grant without changing default ACLs.
DO $revoke_postgres$
BEGIN
  IF current_user <> 'postgres' THEN
    REVOKE ALL ON FUNCTION public.claim_courier_invite(text,text,text) FROM postgres;
    REVOKE ALL ON FUNCTION public.confirm_courier_invite(uuid,uuid,text) FROM postgres;
  END IF;
END
$revoke_postgres$;

DO $check_courier_access$
DECLARE
  rpc_oids CONSTANT oid[] := ARRAY[
    'public.claim_courier_invite(text,text,text)'::pg_catalog.regprocedure,
    'public.confirm_courier_invite(uuid,uuid,text)'::pg_catalog.regprocedure
  ];
  courier_table CONSTANT oid := 'public.business_couriers'::pg_catalog.regclass;
  server_role CONSTANT oid := 'service_role'::pg_catalog.regrole;
  reachable_roles oid[];
  table_owner oid;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    CROSS JOIN LATERAL pg_catalog.aclexplode(
      COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
    ) AS a
    WHERE p.oid = ANY(rpc_oids)
      AND (a.grantee NOT IN (p.proowner, server_role)
           OR (a.grantee = server_role AND a.is_grantable))
  ) THEN
    RAISE EXCEPTION 'Unexpected direct grants on courier authorization RPCs';
  END IF;

  -- PostgreSQL 15 MEMBER covers transitive SET ROLE, including NOINHERIT.
  SELECT ARRAY(
    SELECT target.oid
    FROM pg_catalog.pg_roles AS target
    WHERE pg_catalog.pg_has_role('anon'::pg_catalog.regrole, target.oid, 'MEMBER')
       OR pg_catalog.pg_has_role('authenticated'::pg_catalog.regrole, target.oid, 'MEMBER')
  ) INTO reachable_roles;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.unnest(reachable_roles) AS client(role_oid)
    CROSS JOIN pg_catalog.unnest(rpc_oids) AS rpc(fn_oid)
    WHERE pg_catalog.has_function_privilege(client.role_oid, rpc.fn_oid, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'A client role can execute a courier authorization RPC through role membership or a grant';
  END IF;

  SELECT c.relowner INTO table_owner
  FROM pg_catalog.pg_class AS c WHERE c.oid = courier_table AND c.relrowsecurity;
  IF table_owner IS NULL OR EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid = courier_table) OR EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles AS r
    WHERE r.oid = ANY(reachable_roles)
      AND (r.rolsuper OR r.rolbypassrls OR pg_catalog.pg_has_role(r.oid, table_owner, 'MEMBER'))
  ) THEN
    RAISE EXCEPTION 'Courier table must deny direct client row access through RLS';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles AS r WHERE r.oid = server_role AND r.rolbypassrls
  ) OR NOT pg_catalog.has_schema_privilege(server_role, 'public', 'USAGE')
    OR NOT pg_catalog.has_table_privilege(server_role, courier_table, 'SELECT')
    OR NOT pg_catalog.has_table_privilege(server_role, courier_table, 'UPDATE')
    OR EXISTS (
      SELECT 1 FROM pg_catalog.unnest(rpc_oids) AS rpc(fn_oid)
      WHERE NOT pg_catalog.has_function_privilege(server_role, rpc.fn_oid, 'EXECUTE')
    )
  THEN
    RAISE EXCEPTION 'service_role lacks access required by the courier authorization RPCs';
  END IF;
END
$check_courier_access$;
NOTIFY pgrst, 'reload schema';
COMMIT;
