-- Separate proposal, GoTrue v2.186.0. Only after owner review.
-- Applies to ALL first email confirmations matching the predicate, including legacy signups.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $guard$
BEGIN
 IF to_regclass('auth.users') IS NULL OR
    NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='auth.users'::regclass AND attname='encrypted_password' AND NOT attnotnull AND NOT attisdropped)
    OR NOT has_table_privilege(current_user,'auth.users','TRIGGER')
    OR EXISTS (SELECT FROM pg_trigger WHERE tgrelid='auth.users'::regclass AND tgname='tiyin_first_confirmation')
 THEN RAISE EXCEPTION 'Unexpected Auth schema, privileges or existing TIYIN trigger'; END IF;
END $guard$;
CREATE SCHEMA tiyin_confirmation;
REVOKE ALL ON SCHEMA tiyin_confirmation FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION tiyin_confirmation.discard_unverified_password() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
  NEW.encrypted_password := NULL;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION tiyin_confirmation.discard_unverified_password() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER tiyin_first_confirmation BEFORE UPDATE OF email_confirmed_at ON auth.users
FOR EACH ROW WHEN (
 OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL
 AND OLD.confirmation_sent_at IS NOT NULL
 AND OLD.phone_confirmed_at IS NULL AND OLD.invited_at IS NULL
 AND NOT OLD.is_sso_user AND NOT OLD.is_anonymous
 AND OLD.encrypted_password IS NOT NULL
 AND OLD.encrypted_password IS NOT DISTINCT FROM NEW.encrypted_password
) EXECUTE FUNCTION tiyin_confirmation.discard_unverified_password();
DO $guard$
BEGIN
 IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='auth.users'::regclass
  AND tgname='tiyin_first_confirmation' AND tgenabled='O'
  AND tgfoid='tiyin_confirmation.discard_unverified_password()'::regprocedure)
 THEN RAISE EXCEPTION 'First confirmation guard is not enabled'; END IF;
END $guard$;
COMMIT;
