-- Only after stopping challenge issuance and disabling Telegram sign-in/linking.
BEGIN;
SET LOCAL lock_timeout='5s';
REVOKE EXECUTE ON FUNCTION public.tiyin_identity_challenge(text,text,text,uuid,text,text,text) FROM service_role;
DO $$ BEGIN
 IF has_function_privilege('service_role','public.tiyin_identity_challenge(text,text,text,uuid,text,text,text)','EXECUTE')
 THEN RAISE EXCEPTION 'Residual service execution'; END IF;
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
