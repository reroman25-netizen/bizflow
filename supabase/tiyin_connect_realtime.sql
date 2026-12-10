-- Apply in the same release after tiyin_connect.sql. If Realtime is
-- unavailable, the application can continue using the authorized HTTP API.
BEGIN;
DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='realtime.messages'::regclass)
    OR to_regprocedure('realtime.topic()') IS NULL
    OR to_regprocedure('realtime.send(jsonb,text,text,boolean)') IS NULL THEN
    RAISE EXCEPTION 'Connect requires Realtime Broadcast and RLS';
  END IF;
END;
$$;
CREATE FUNCTION public.connect_topic_member(p_topic text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.connect_threads t
    JOIN public.businesses b ON b.id=t.business_id
    WHERE p_topic='connect:' || t.business_id::text || ':' || t.id::text
      AND (b.owner_id=auth.uid() OR (t.scope='customer' AND t.subject='user:' || auth.uid()::text))
  );
$$;
REVOKE ALL ON FUNCTION public.connect_topic_member(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.connect_topic_member(text) TO anon,authenticated;

CREATE POLICY connect_broadcast_allow ON realtime.messages FOR SELECT TO authenticated
USING (extension='broadcast' AND realtime.topic() LIKE 'connect:%' AND public.connect_topic_member(realtime.topic()));

CREATE POLICY connect_broadcast_isolation ON realtime.messages AS RESTRICTIVE FOR SELECT TO PUBLIC
USING (COALESCE(realtime.topic(),'') NOT LIKE 'connect:%' OR
  (extension='broadcast' AND public.connect_topic_member(realtime.topic())));

CREATE POLICY connect_broadcast_no_client_publish ON realtime.messages AS RESTRICTIVE FOR INSERT TO PUBLIC
WITH CHECK (COALESCE(realtime.topic(),'') NOT LIKE 'connect:%');

CREATE FUNCTION public.connect_realtime_signal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- The broadcast contains only a signal, never message, buyer or file data.
  PERFORM realtime.send('{}'::jsonb,'changed','connect:' || NEW.business_id::text || ':' || NEW.thread_id::text,true);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Connect Realtime signal failed, SQLSTATE %',SQLSTATE;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.connect_realtime_signal() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER connect_message_signal AFTER INSERT ON public.connect_messages
  FOR EACH ROW EXECUTE FUNCTION public.connect_realtime_signal();
CREATE TRIGGER connect_state_signal AFTER INSERT OR UPDATE ON public.connect_thread_state
  FOR EACH ROW EXECUTE FUNCTION public.connect_realtime_signal();

COMMIT;
