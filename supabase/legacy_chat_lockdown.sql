-- Проект для ручного согласования и применения владельцем.
-- Сохраняет данные и действующие права service_role.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.tiyin_chat_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tiyin_chat_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES
ON TABLE public.tiyin_chat_threads, public.tiyin_chat_messages
FROM PUBLIC, anon, authenticated;

DO $lockdown$
DECLARE
  target regclass;
  columns_sql text;
  app_role name;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'service_role' AND rolbypassrls
  ) OR NOT has_schema_privilege('service_role', 'public', 'USAGE') THEN
    RAISE EXCEPTION 'Expected service_role with BYPASSRLS and public schema access';
  END IF;

  FOREACH target IN ARRAY ARRAY[
    'public.tiyin_chat_threads'::regclass,
    'public.tiyin_chat_messages'::regclass
  ]
  LOOP
    SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum)
    INTO columns_sql
    FROM pg_attribute
    WHERE attrelid = target AND attnum > 0 AND NOT attisdropped;

    EXECUTE format(
      'REVOKE ALL PRIVILEGES (%s) ON TABLE %s FROM PUBLIC, anon, authenticated',
      columns_sql, target
    );

    IF EXISTS (
      SELECT 1 FROM pg_policy WHERE polrelid = target
    ) THEN
      RAISE EXCEPTION 'Unexpected policies on %', target;
    END IF;

    IF NOT (
      has_table_privilege('service_role', target, 'SELECT')
      AND has_table_privilege('service_role', target, 'INSERT')
      AND has_table_privilege('service_role', target, 'UPDATE')
    ) THEN
      RAISE EXCEPTION 'Missing required service_role privileges on %', target;
    END IF;

    FOREACH app_role IN ARRAY ARRAY['anon', 'authenticated']::name[]
    LOOP
      IF has_any_column_privilege(app_role, target, 'SELECT, INSERT, UPDATE, REFERENCES')
        OR has_table_privilege(app_role, target, 'DELETE, TRUNCATE, TRIGGER')
      THEN
        RAISE EXCEPTION 'Residual privileges on % for %', target, app_role;
      END IF;

      IF current_setting('server_version_num')::integer >= 170000 THEN
        IF has_table_privilege(app_role, target, 'MAINTAIN') THEN
          RAISE EXCEPTION 'Residual MAINTAIN privilege on % for %', target, app_role;
        END IF;
      END IF;
    END LOOP;
  END LOOP;
END
$lockdown$;

COMMIT;
