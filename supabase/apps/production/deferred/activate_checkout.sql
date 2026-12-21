-- Owner only. Enable new PWA checkout after separate approval.
BEGIN;
SET LOCAL ROLE postgres;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
LOCK TABLE tiyin_auth.gate IN SHARE MODE;
LOCK TABLE tiyin_apps.purchase_gate IN ACCESS EXCLUSIVE MODE;
DO $guard$
BEGIN
 IF NOT EXISTS (SELECT FROM tiyin_auth.gate WHERE enabled)
 OR EXISTS (SELECT FROM pg_constraint WHERE conrelid='tiyin_auth.gate'::regclass AND conname='auth43_pending_triggers')
 OR NOT has_function_privilege('service_role','public.tiyin_buyer44(text,uuid,uuid,text,text,uuid)','execute')
 THEN RAISE EXCEPTION 'AUTH not ready'; END IF;
 IF EXISTS (SELECT FROM tiyin_apps.purchase_gate)
 OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='tiyin_apps.purchase_gate'::regclass
 AND conname='purchase_pending_activation' AND convalidated AND pg_get_expr(conbin,conrelid)='false')
 THEN RAISE EXCEPTION 'Expected initial checkout lock'; END IF;
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid='public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid)'::regprocedure
 AND proowner=current_user::regrole AND prosecdef AND
 encode(sha256(convert_to(prosrc,'UTF8')),'hex')='02e16c9dcc3bd88dd5c02bd056368464624e21ba2fbeb10741bcd91db5b7d7a6')
 THEN RAISE EXCEPTION 'Checkout signature mismatch'; END IF;
END $guard$;
ALTER TABLE tiyin_apps.purchase_gate DROP CONSTRAINT purchase_pending_activation;
INSERT INTO tiyin_apps.purchase_gate(enabled) VALUES(true);
SELECT EXISTS(SELECT FROM tiyin_auth.gate WHERE enabled) AS auth_enabled,
 EXISTS(SELECT FROM tiyin_apps.purchase_gate WHERE enabled) AS checkout_enabled;
COMMIT;
