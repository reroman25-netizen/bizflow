-- Apply only after reviewing secure_order_access_diagnostics.sql and verifying the
-- owner-only SELECT is compatible with the live dashboard and Realtime.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
DECLARE
  policy_name name;
  target regclass;
  columns_sql text;
  role_name name;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.orders'::regclass AND relrowsecurity)
    OR (SELECT count(*) FROM pg_policy WHERE polrelid = 'public.orders'::regclass AND polcmd = 'r') <> 1
    OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.orders'::regclass AND polcmd = '*')
  THEN RAISE EXCEPTION 'Unexpected orders RLS baseline'; END IF;
  SELECT polname INTO policy_name FROM pg_policy
  WHERE polrelid = 'public.orders'::regclass AND polcmd = 'r';
  IF policy_name <> 'Owner read orders' THEN RAISE EXCEPTION 'Unexpected orders SELECT policy'; END IF;
  EXECUTE format('DROP POLICY %I ON public.orders', policy_name);

  FOREACH target IN ARRAY ARRAY['public.orders'::regclass, 'public.deliveries'::regclass] LOOP
    SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO columns_sql
    FROM pg_attribute WHERE attrelid = target AND attnum > 0 AND NOT attisdropped;
    EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon, authenticated', target);
    EXECUTE format('REVOKE ALL (%s) ON TABLE %s FROM PUBLIC, anon, authenticated', columns_sql, target);

    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated']::name[] LOOP
      IF has_any_column_privilege(role_name, target, 'SELECT,INSERT,UPDATE,REFERENCES')
        OR has_table_privilege(role_name, target, 'DELETE,TRUNCATE,TRIGGER')
      THEN RAISE EXCEPTION 'Residual privileges on % for %', target, role_name; END IF;
    END LOOP;

    IF NOT (
      has_table_privilege('service_role', target, 'SELECT')
      AND has_table_privilege('service_role', target, 'INSERT')
      AND has_table_privilege('service_role', target, 'UPDATE')
      AND has_table_privilege('service_role', target, 'DELETE')
    ) THEN RAISE EXCEPTION 'Missing service_role CRUD on %', target; END IF;
  END LOOP;
END;
$$;

CREATE POLICY order_access_owner_select ON public.orders
AS PERMISSIVE FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.businesses b WHERE b.id = orders.business_id AND b.owner_id = (SELECT auth.uid())
));
-- Prevent another permissive SELECT policy from reopening direct buyer reads.
CREATE POLICY order_access_owner_boundary ON public.orders
AS RESTRICTIVE FOR SELECT TO anon, authenticated
USING (EXISTS (
  SELECT 1 FROM public.businesses b WHERE b.id = orders.business_id AND b.owner_id = (SELECT auth.uid())
));
GRANT SELECT ON public.orders, public.deliveries TO authenticated;
GRANT UPDATE (status, payment_status) ON public.orders TO authenticated;
ALTER POLICY "Owner update order status" ON public.orders TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.businesses b WHERE b.id = orders.business_id AND b.owner_id = (SELECT auth.uid())
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.businesses b WHERE b.id = orders.business_id AND b.owner_id = (SELECT auth.uid())
));

-- DELETE events cannot be authorized against a row after that row is deleted.
-- The owner dashboard uses its existing authenticated polling path.
ALTER PUBLICATION supabase_realtime DROP TABLE public.orders;
COMMIT;
