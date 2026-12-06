-- An empty result is required. This same query gates every snapshot.
WITH user_schemas AS (
    SELECT oid, nspname, nspowner
    FROM pg_catalog.pg_namespace
    WHERE nspname NOT IN ('pg_catalog', 'information_schema')
      AND nspname !~ '^pg_(toast|temp)'
), identity AS (
    SELECT * FROM pg_catalog.pg_roles WHERE rolname = current_user
)
SELECT 'identity_or_role_attributes' AS violation
FROM identity
WHERE rolname <> 'tiyin_auditor' OR session_user <> current_user
   OR rolsuper OR rolcreaterole OR rolcreatedb OR rolinherit
   OR rolreplication OR rolbypassrls OR NOT rolcanlogin
   OR rolconnlimit NOT BETWEEN 1 AND 2
UNION ALL
SELECT 'role_membership'
WHERE EXISTS (
    SELECT 1 FROM pg_catalog.pg_auth_members WHERE member = (SELECT oid FROM identity)
)
UNION ALL
SELECT 'database_create'
WHERE pg_catalog.has_database_privilege(pg_catalog.current_database(), 'CREATE')
UNION ALL
SELECT 'dangerous_schema_privilege'
WHERE EXISTS (
    SELECT 1 FROM user_schemas
    WHERE nspowner = (SELECT oid FROM identity) OR pg_catalog.has_schema_privilege(oid, 'CREATE')
)
UNION ALL
SELECT 'relation_privilege'
WHERE EXISTS (
    SELECT 1 FROM pg_catalog.pg_class AS c JOIN user_schemas AS n ON n.oid = c.relnamespace
    WHERE c.relowner = (SELECT oid FROM identity)
       OR (pg_catalog.has_schema_privilege(n.oid, 'USAGE') AND CASE
            WHEN c.relkind IN ('r','p','v','m','f') THEN
               pg_catalog.has_table_privilege(c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
               OR pg_catalog.has_any_column_privilege(c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
            WHEN c.relkind = 'S' THEN pg_catalog.has_sequence_privilege(c.oid, 'USAGE,SELECT,UPDATE')
            ELSE false
          END)
)
UNION ALL
SELECT 'executable_user_routine'
WHERE EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc AS p JOIN user_schemas AS n ON n.oid = p.pronamespace
    WHERE p.proowner = (SELECT oid FROM identity)
       OR (p.prorettype NOT IN ('pg_catalog.trigger'::pg_catalog.regtype, 'pg_catalog.event_trigger'::pg_catalog.regtype)
           AND pg_catalog.has_schema_privilege(n.oid, 'USAGE')
           AND pg_catalog.has_function_privilege(p.oid, 'EXECUTE'))
);
