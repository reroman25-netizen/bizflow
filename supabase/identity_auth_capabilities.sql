-- Optional owner-only metadata. Presence of tables does not establish server version or enablement.
BEGIN READ ONLY;
SELECT current_setting('server_version_num') AS postgres_version,
 to_regclass('auth.users') IS NOT NULL AS users_present,
 to_regclass('auth.identities') IS NOT NULL AS identities_present,
 to_regclass('auth.sessions') IS NOT NULL AS sessions_present,
 to_regclass('auth.oauth_clients') IS NOT NULL AS oauth_clients_present,
 to_regclass('auth.oauth_authorizations') IS NOT NULL AS oauth_authorizations_present,
 to_regprocedure('auth.uid()') IS NOT NULL AS uid_present,
 to_regclass('storage.objects') IS NOT NULL AS storage_present,
 EXISTS(SELECT FROM pg_publication WHERE pubname='supabase_realtime') AS realtime_present;
ROLLBACK;
