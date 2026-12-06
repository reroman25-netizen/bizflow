-- Run once as the database administrator in the existing application database.
-- Run permission-check.sql as tiyin_auditor before enabling the HTTPS route.
-- Set its password separately using psql's interactive \password command.
BEGIN;
CREATE ROLE tiyin_auditor LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
ALTER ROLE tiyin_auditor SET search_path TO pg_catalog;
ALTER ROLE tiyin_auditor SET default_transaction_read_only TO on;
ALTER ROLE tiyin_auditor SET statement_timeout TO '2500ms';
ALTER ROLE tiyin_auditor SET lock_timeout TO '300ms';
ALTER ROLE tiyin_auditor SET idle_in_transaction_session_timeout TO '4s';
DO $role$
BEGIN
    EXECUTE pg_catalog.format('GRANT CONNECT ON DATABASE %I TO tiyin_auditor', pg_catalog.current_database());
END
$role$;
COMMIT;
