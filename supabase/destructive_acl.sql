-- Manual, before profile_security.sql. No DML. Never change shared role memberships.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='5s';
DO $acl$
DECLARE
 t regclass;
 server_before boolean[];
 privileges text[] := ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'];
BEGIN
 FOREACH t IN ARRAY ARRAY['public.business_invoices','public.businesses','public.cashback_transactions',
  'public.clients','public.order_access_grants','public.orders','public.profiles']::regclass[] LOOP
  EXECUTE format('LOCK TABLE ONLY %s IN ACCESS EXCLUSIVE MODE',t);
  IF NOT EXISTS (SELECT FROM pg_class WHERE oid=t AND relkind='r' AND relrowsecurity)
    OR EXISTS (SELECT FROM pg_policy WHERE polrelid=t AND polcmd IN ('d','*'))
    OR EXISTS (SELECT FROM pg_inherits WHERE inhparent=t)
  THEN RAISE EXCEPTION 'Review relation or delete policy on %',t; END IF;
  server_before := ARRAY(SELECT has_table_privilege('service_role',t,p) FROM unnest(privileges) p);
  EXECUTE format('REVOKE DELETE, TRUNCATE ON TABLE %s FROM PUBLIC, anon, authenticated RESTRICT',t);
  IF server_before IS DISTINCT FROM ARRAY(SELECT has_table_privilege('service_role',t,p) FROM unnest(privileges) p)
  THEN RAISE EXCEPTION 'Server privilege change on %',t; END IF;
  IF EXISTS (SELECT FROM pg_roles r JOIN pg_class c ON c.oid=t
    WHERE (pg_has_role('anon',r.oid,'MEMBER') OR pg_has_role('authenticated',r.oid,'MEMBER'))
      AND (r.rolsuper OR r.oid=c.relowner OR has_table_privilege(r.oid,t,'DELETE')
           OR has_table_privilege(r.oid,t,'TRUNCATE')))
  THEN RAISE EXCEPTION 'Residual destructive privilege on %',t; END IF;
 END LOOP;
END $acl$;
COMMIT;
