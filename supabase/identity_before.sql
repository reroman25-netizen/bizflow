BEGIN READ ONLY;
SELECT to_regnamespace('tiyin_identity') IS NULL AS schema_free,
 NOT EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='tiyin_identity_challenge') AS rpc_free,
 has_database_privilege(current_user,current_database(),'CREATE') AS can_create_schema,
 has_schema_privilege(current_user,'public','CREATE') AS can_create_function,
 has_schema_privilege('service_role','public','USAGE') AS service_usage,
 NOT EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated') AND
 (rolsuper OR rolbypassrls OR pg_has_role(oid,'service_role','MEMBER') OR pg_has_role(oid,current_user,'MEMBER'))) AS isolated,
 EXISTS(SELECT FROM pg_index WHERE indrelid='public.profiles'::regclass AND indisunique AND indisvalid
 AND indnkeyatts=1 AND indkey[0]=(SELECT attnum FROM pg_attribute WHERE attrelid='public.profiles'::regclass AND attname='telegram_id')) AS telegram_unique;
ROLLBACK;
