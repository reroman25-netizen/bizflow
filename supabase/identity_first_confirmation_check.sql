-- Before and after, owner only. Metadata and counts, no identifiers.
BEGIN READ ONLY;
SELECT current_setting('server_version_num') AS postgres_version,
 has_table_privilege(current_user,'auth.users','TRIGGER') AS trigger_privilege,
 to_regnamespace('tiyin_confirmation') IS NULL AS namespace_free,
 EXISTS(SELECT FROM pg_attribute WHERE attrelid='auth.users'::regclass
   AND attname='encrypted_password' AND NOT attnotnull AND NOT attisdropped) AS password_nullable,
 EXISTS(SELECT FROM pg_trigger WHERE tgrelid='auth.users'::regclass
   AND tgname='tiyin_first_confirmation' AND tgenabled='O'
   AND tgfoid=to_regprocedure('tiyin_confirmation.discard_unverified_password()')) AS guard_active;
SELECT count(*) AS pending_password_review,
 count(*) FILTER (WHERE confirmation_sent_at IS NULL OR invited_at IS NOT NULL
  OR phone_confirmed_at IS NOT NULL OR is_sso_user OR is_anonymous) AS outside_guard_review
FROM auth.users WHERE email_confirmed_at IS NULL AND email IS NOT NULL
 AND nullif(encrypted_password,'') IS NOT NULL;
SELECT tgname,tgenabled FROM pg_trigger
WHERE tgrelid='auth.users'::regclass AND NOT tgisinternal ORDER BY tgname;
ROLLBACK;
