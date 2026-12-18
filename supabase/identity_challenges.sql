-- Owner only. New objects only. Never expose tiyin_identity through PostgREST.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL search_path=pg_catalog;
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='tiyin_identity_challenge')
 THEN RAISE EXCEPTION 'Identity RPC already exists'; END IF;
END $$;
CREATE SCHEMA tiyin_identity;
REVOKE ALL ON SCHEMA tiyin_identity FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE tiyin_identity.challenge (
 id text PRIMARY KEY CHECK(id ~ '^[a-f0-9]{64}$'),
 purpose text NOT NULL CHECK(purpose IN ('login','register','link','replay')),
 actor uuid, browser text, telegram text, proof text,
 attempts smallint NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 expires timestamptz NOT NULL, used boolean NOT NULL DEFAULT false,
 CHECK ((purpose='link')=(actor IS NOT NULL))
);
CREATE INDEX ON tiyin_identity.challenge(expires);
CREATE INDEX ON tiyin_identity.challenge(telegram) WHERE telegram IS NOT NULL;
REVOKE ALL ON tiyin_identity.challenge FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE tiyin_identity.challenge ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.tiyin_identity_challenge(
 op text, key_id text, intent text, subject uuid, binding text, tg text, digest text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c tiyin_identity.challenge;
BEGIN
 DELETE FROM tiyin_identity.challenge WHERE expires<=clock_timestamp();
 IF op='replay' THEN
  INSERT INTO tiyin_identity.challenge(id,purpose,expires)
   VALUES(key_id,'replay',clock_timestamp()+interval '11 minutes') ON CONFLICT DO NOTHING;
  IF FOUND THEN RETURN 'ok'; END IF;
  RETURN NULL;
 END IF;
 IF op='start' AND intent IN ('login','register','link') AND binding ~ '^[a-f0-9]{64}$' THEN
  IF subject IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended(subject::text,42));
   IF (SELECT count(*) FROM tiyin_identity.challenge WHERE actor=subject)>=5 THEN RETURN NULL; END IF;
   UPDATE tiyin_identity.challenge SET used=true WHERE actor=subject AND NOT used;
  END IF;
  INSERT INTO tiyin_identity.challenge(id,purpose,actor,browser,expires)
    VALUES(key_id,intent,subject,binding,clock_timestamp()+interval '3 minutes');
  RETURN 'ok';
 END IF;
 IF op='issue' AND tg ~ '^[1-9][0-9]{0,19}$' AND digest ~ '^[a-f0-9]{64}$' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(tg,43));
  IF (SELECT count(*) FROM tiyin_identity.challenge WHERE telegram=tg)>=5 THEN RETURN NULL; END IF;
  SELECT * INTO c FROM tiyin_identity.challenge WHERE id=key_id AND NOT used AND telegram IS NULL
    AND purpose<>'replay' FOR UPDATE;
  IF NOT FOUND OR c.expires<=clock_timestamp() THEN RETURN NULL; END IF;
  UPDATE tiyin_identity.challenge SET used=true WHERE telegram=tg AND NOT used;
  UPDATE tiyin_identity.challenge SET telegram=tg,proof=digest WHERE id=c.id;
  RETURN c.purpose;
 END IF;
 IF op='consume' THEN
  SELECT * INTO c FROM tiyin_identity.challenge WHERE id=key_id AND purpose=intent AND browser=binding
    AND actor IS NOT DISTINCT FROM subject AND NOT used AND proof IS NOT NULL FOR UPDATE;
  IF NOT FOUND OR c.expires<=clock_timestamp() THEN RETURN NULL; END IF;
  IF c.proof IS DISTINCT FROM digest THEN
   UPDATE tiyin_identity.challenge SET attempts=attempts+1,used=(attempts>=4) WHERE id=c.id;
   RETURN NULL;
  END IF;
  UPDATE tiyin_identity.challenge SET used=true,proof=NULL WHERE id=c.id;
  RETURN c.telegram;
 END IF;
 RETURN NULL;
END $$;
-- Default ACLs can include project-specific roles and grant options.
-- Normalize only this new signature, before the creating transaction commits.
REVOKE ALL ON FUNCTION public.tiyin_identity_challenge(text,text,text,uuid,text,text,text) FROM PUBLIC;
DO $normalize$
DECLARE
 f oid := 'public.tiyin_identity_challenge(text,text,text,uuid,text,text,text)'::regprocedure;
 recipient name;
BEGIN
 FOR recipient IN
   SELECT DISTINCT pg_get_userbyid(a.grantee)
   FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   WHERE p.oid=f AND a.grantee NOT IN (0,p.proowner)
 LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION public.tiyin_identity_challenge(text,text,text,uuid,text,text,text) FROM %I RESTRICT',recipient);
 END LOOP;
END $normalize$;
GRANT EXECUTE ON FUNCTION public.tiyin_identity_challenge(text,text,text,uuid,text,text,text) TO CURRENT_USER,service_role;
DO $$ DECLARE r text; f oid:='public.tiyin_identity_challenge(text,text,text,uuid,text,text,text)'::regprocedure;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
 IF has_schema_privilege(r,'tiyin_identity','USAGE,CREATE') OR
 has_table_privilege(r,'tiyin_identity.challenge','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') OR
 has_function_privilege(r,f,'EXECUTE') IS DISTINCT FROM (r='service_role') OR
 (r<>'service_role' AND pg_has_role(r,'service_role','MEMBER'))
 THEN RAISE EXCEPTION 'Identity access check failed for %',r; END IF;
 END LOOP;
 IF NOT EXISTS (
   SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
   WHERE p.oid=f AND p.proowner=current_user::regrole AND p.proowner<>'service_role'::regrole
   HAVING count(*)=2 AND bool_and(a.privilege_type='EXECUTE' AND a.grantor=p.proowner AND NOT a.is_grantable)
      AND count(*) FILTER (WHERE a.grantee=p.proowner)=1
      AND count(*) FILTER (WHERE a.grantee='service_role'::regrole)=1
 )
 THEN RAISE EXCEPTION 'Unexpected identity RPC grant'; END IF;
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
