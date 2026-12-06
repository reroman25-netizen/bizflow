WITH relations AS (
    SELECT c.oid, c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f')
)
SELECT pg_catalog.jsonb_build_object(
    'format_version', 1,
    'database_version', pg_catalog.current_setting('server_version_num')::integer,
    'captured_at', pg_catalog.transaction_timestamp(),
    'schema', 'public',
    'relations', COALESCE((
        SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'name', r.relname, 'kind', CASE r.relkind WHEN 'r' THEN 'table' WHEN 'p' THEN 'partitioned_table'
                WHEN 'v' THEN 'view' WHEN 'm' THEN 'materialized_view' ELSE 'foreign_table' END,
            'rls_enabled', r.relrowsecurity, 'rls_forced', r.relforcerowsecurity,
            'publications', COALESCE((
                SELECT pg_catalog.jsonb_agg(pub.pubname ORDER BY pub.pubname)
                FROM pg_catalog.pg_publication_tables AS pub
                WHERE pub.schemaname = 'public' AND pub.tablename = r.relname
            ), '[]'::jsonb),
            'columns', COALESCE((
                SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                    'name', a.attname, 'type', pg_catalog.format_type(a.atttypid, a.atttypmod),
                    'nullable', NOT (a.attnotnull OR ty.typnotnull), 'has_default', a.atthasdef,
                    'identity', a.attidentity <> '', 'generated', a.attgenerated <> ''
                ) ORDER BY a.attnum)
                FROM pg_catalog.pg_attribute AS a JOIN pg_catalog.pg_type AS ty ON ty.oid = a.atttypid
                WHERE a.attrelid = r.oid AND a.attnum > 0 AND NOT a.attisdropped
            ), '[]'::jsonb),
            'constraints', COALESCE((
                SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                    'name', c.conname, 'type', c.contype, 'validated', c.convalidated,
                    'columns', COALESCE((SELECT pg_catalog.jsonb_agg(a.attname ORDER BY k.ordinal)
                        FROM pg_catalog.unnest(c.conkey) WITH ORDINALITY AS k(number, ordinal)
                        JOIN pg_catalog.pg_attribute AS a ON a.attrelid = r.oid AND a.attnum = k.number), '[]'::jsonb),
                    'references_schema', target_ns.nspname, 'references_table', target.relname,
                    'references_columns', COALESCE((SELECT pg_catalog.jsonb_agg(a.attname ORDER BY k.ordinal)
                        FROM pg_catalog.unnest(c.confkey) WITH ORDINALITY AS k(number, ordinal)
                        JOIN pg_catalog.pg_attribute AS a ON a.attrelid = target.oid AND a.attnum = k.number), '[]'::jsonb),
                    'on_update', NULLIF(c.confupdtype, ' '), 'on_delete', NULLIF(c.confdeltype, ' ')
                ) ORDER BY c.conname)
                FROM pg_catalog.pg_constraint AS c
                LEFT JOIN pg_catalog.pg_class AS target ON target.oid = c.confrelid
                LEFT JOIN pg_catalog.pg_namespace AS target_ns ON target_ns.oid = target.relnamespace
                WHERE c.conrelid = r.oid AND c.contype IN ('p','f','u','c','x')
            ), '[]'::jsonb),
            'indexes', COALESCE((
                SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                    'name', idx.relname, 'method', am.amname, 'unique', ix.indisunique,
                    'valid', ix.indisvalid, 'immediate', ix.indimmediate, 'partial', ix.indpred IS NOT NULL,
                    'key_columns', COALESCE((SELECT pg_catalog.jsonb_agg(a.attname ORDER BY k.ordinal)
                        FROM pg_catalog.unnest(ix.indkey) WITH ORDINALITY AS k(number, ordinal)
                        LEFT JOIN pg_catalog.pg_attribute AS a ON a.attrelid = r.oid AND a.attnum = k.number
                        WHERE k.ordinal <= ix.indnkeyatts), '[]'::jsonb),
                    'included_columns', COALESCE((SELECT pg_catalog.jsonb_agg(a.attname ORDER BY k.ordinal)
                        FROM pg_catalog.unnest(ix.indkey) WITH ORDINALITY AS k(number, ordinal)
                        JOIN pg_catalog.pg_attribute AS a ON a.attrelid = r.oid AND a.attnum = k.number
                        WHERE k.ordinal > ix.indnkeyatts), '[]'::jsonb)
                ) ORDER BY idx.relname)
                FROM pg_catalog.pg_index AS ix
                JOIN pg_catalog.pg_class AS idx ON idx.oid = ix.indexrelid
                JOIN pg_catalog.pg_am AS am ON am.oid = idx.relam
                WHERE ix.indrelid = r.oid
            ), '[]'::jsonb),
            'triggers', COALESCE((
                SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                    'name', t.tgname, 'type_flags', t.tgtype, 'enabled', t.tgenabled, 'internal', t.tgisinternal,
                    'function', p.proname, 'function_schema', ns.nspname,
                    'has_condition', t.tgqual IS NOT NULL
                ) ORDER BY t.tgname)
                FROM pg_catalog.pg_trigger AS t
                JOIN pg_catalog.pg_proc AS p ON p.oid = t.tgfoid
                JOIN pg_catalog.pg_namespace AS ns ON ns.oid = p.pronamespace
                WHERE t.tgrelid = r.oid
            ), '[]'::jsonb),
            'policies', COALESCE((
                SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                    'name', p.polname, 'command', CASE p.polcmd WHEN '*' THEN 'ALL' WHEN 'r' THEN 'SELECT'
                        WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' ELSE 'DELETE' END,
                    'permissive', p.polpermissive, 'has_using', p.polqual IS NOT NULL,
                    'has_with_check', p.polwithcheck IS NOT NULL,
                    'referenced_columns', COALESCE((
                        SELECT pg_catalog.jsonb_agg(DISTINCT a.attname ORDER BY a.attname)
                        FROM pg_catalog.pg_depend AS d
                        JOIN pg_catalog.pg_attribute AS a ON a.attrelid = r.oid AND a.attnum = d.refobjsubid
                        WHERE d.classid = 'pg_catalog.pg_policy'::pg_catalog.regclass AND d.objid = p.oid
                          AND d.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass AND d.refobjid = r.oid
                    ), '[]'::jsonb),
                    'roles', (SELECT pg_catalog.jsonb_agg(CASE WHEN target.oid = 0 THEN 'PUBLIC'
                                                       ELSE roles.rolname END ORDER BY target.oid)
                              FROM pg_catalog.unnest(p.polroles) AS target(oid)
                              LEFT JOIN pg_catalog.pg_roles AS roles USING (oid))
                ) ORDER BY p.polname)
                FROM pg_catalog.pg_policy AS p WHERE p.polrelid = r.oid
            ), '[]'::jsonb)
        ) ORDER BY r.relname) FROM relations AS r
    ), '[]'::jsonb)
);
