BEGIN;

CREATE TABLE public.connect_guest_sessions (
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id,token_hash)
);
CREATE TABLE public.connect_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  scope text NOT NULL CHECK (scope IN ('customer','support')),
  subject text NOT NULL,
  customer_name text NOT NULL DEFAULT 'Гость витрины',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  UNIQUE (business_id, scope, subject),
  CHECK (scope <> 'support' OR subject = 'support')
);
CREATE TABLE public.connect_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL,
  thread_id uuid NOT NULL,
  sender text NOT NULL CHECK (sender IN ('customer','business','operator')),
  operation_id uuid NOT NULL,
  body text NOT NULL CHECK (char_length(body) <= 4000),
  reply_to bigint,
  reference jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, thread_id) REFERENCES public.connect_threads(business_id, id),
  UNIQUE (business_id, thread_id, id),
  UNIQUE (thread_id, sender, operation_id),
  FOREIGN KEY (business_id, thread_id, reply_to) REFERENCES public.connect_messages(business_id, thread_id, id)
);
CREATE INDEX connect_messages_business_time ON public.connect_messages(business_id, created_at);
CREATE TABLE public.connect_thread_state (
  business_id uuid NOT NULL,
  thread_id uuid NOT NULL,
  actor text NOT NULL CHECK (actor IN ('customer','business','operator')),
  received_through bigint,
  read_through bigint,
  pinned boolean NOT NULL DEFAULT false,
  archived boolean NOT NULL DEFAULT false,
  typing_until timestamptz,
  PRIMARY KEY (business_id, thread_id, actor),
  FOREIGN KEY (business_id, thread_id) REFERENCES public.connect_threads(business_id,id),
  FOREIGN KEY (business_id, thread_id, read_through) REFERENCES public.connect_messages(business_id,thread_id,id),
  FOREIGN KEY (business_id, thread_id, received_through) REFERENCES public.connect_messages(business_id,thread_id,id)
);
CREATE TABLE public.connect_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  thread_id uuid NOT NULL,
  uploader text NOT NULL CHECK (uploader IN ('customer','business','operator')),
  object_path text NOT NULL UNIQUE,
  filename text NOT NULL,
  content_type text NOT NULL,
  message_id bigint,
  FOREIGN KEY (business_id,thread_id) REFERENCES public.connect_threads(business_id,id),
  FOREIGN KEY (business_id,thread_id,message_id) REFERENCES public.connect_messages(business_id,thread_id,id)
);
CREATE TABLE public.connect_chat_push (
  business_id uuid NOT NULL,
  thread_id uuid NOT NULL,
  message_id bigint NOT NULL,
  available_at timestamptz NOT NULL DEFAULT now(),
  attempted boolean NOT NULL DEFAULT false,
  PRIMARY KEY (business_id,thread_id,message_id),
  FOREIGN KEY (business_id,thread_id,message_id) REFERENCES public.connect_messages(business_id,thread_id,id)
);
CREATE INDEX connect_chat_push_ready ON public.connect_chat_push(available_at) WHERE NOT attempted;

CREATE TABLE public.connect_quick_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  UNIQUE (business_id, body)
);
CREATE TABLE public.connect_marketing_consents (
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  consent_version text NOT NULL DEFAULT 'connect-v1',
  opted_in boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id,user_id)
);
CREATE TABLE public.connect_support_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  operator_id uuid NOT NULL REFERENCES auth.users(id),
  thread_id uuid,
  event text NOT NULL CHECK (event IN ('case_list','case_read','attachment_read','passport_read')),
  accessed_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id,thread_id) REFERENCES public.connect_threads(business_id,id),
  CHECK ((thread_id IS NULL) = (event IN ('case_list','passport_read')))
);
CREATE INDEX connect_support_audit_business_time ON public.connect_support_audit(business_id,accessed_at);
ALTER TABLE public.connect_support_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.connect_support_audit FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.connect_support_audit TO service_role;

CREATE TABLE public.connect_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  segment integer NOT NULL CHECK (segment BETWEEN 0 AND 5),
  reference jsonb,
  available_at timestamptz,
  planned_at timestamptz,
  published_at timestamptz,
  edit_operation uuid,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id,id)
);
CREATE TABLE public.connect_campaign_deliveries (
  business_id uuid NOT NULL,
  campaign_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id),
  delivered_at timestamptz,
  read_at timestamptz,
  clicked_at timestamptz,
  revoked_at timestamptz,
  push_started_at timestamptz,
  push_attempts integer NOT NULL DEFAULT 0 CHECK (push_attempts BETWEEN 0 AND 3),
  push_available_at timestamptz NOT NULL DEFAULT now(),
  push_claim uuid,
  push_sent_at timestamptz,
  PRIMARY KEY (business_id,campaign_id,user_id),
  FOREIGN KEY (business_id,campaign_id) REFERENCES public.connect_campaigns(business_id,id)
);
CREATE INDEX connect_campaign_recipient ON public.connect_campaign_deliveries(business_id,user_id);

CREATE TABLE public.connect_push_subscriptions (
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  PRIMARY KEY (business_id,user_id)
);
CREATE INDEX connect_campaign_push_ready ON public.connect_campaign_deliveries(push_available_at)
  WHERE revoked_at IS NULL AND push_started_at IS NULL AND push_attempts<3;

DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['connect_guest_sessions','connect_threads','connect_messages','connect_thread_state',
    'connect_attachments','connect_chat_push','connect_quick_replies','connect_marketing_consents',
    'connect_campaigns','connect_campaign_deliveries','connect_push_subscriptions']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', tbl);
  END LOOP;
END;
$$;

CREATE INDEX connect_guest_sessions_rate ON public.connect_guest_sessions(business_id,created_at);
CREATE FUNCTION public.connect_create_guest(p_business uuid,p_hash text,p_expiry timestamptz)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('connect_guest:'||p_business::text,0));
  IF (SELECT count(*) FROM public.connect_guest_sessions
      WHERE business_id=p_business AND created_at>now()-interval '1 minute')>=30
  THEN RAISE EXCEPTION 'connect_rate_limit'; END IF;
  INSERT INTO public.connect_guest_sessions(business_id,token_hash,expires_at) VALUES(p_business,p_hash,p_expiry);
END;
$$;
REVOKE ALL ON FUNCTION public.connect_create_guest(uuid,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.connect_create_guest(uuid,text,timestamptz) TO service_role;

CREATE FUNCTION public.connect_list_threads(p_business uuid,p_actor text,p_subject text,p_search text DEFAULT NULL)
RETURNS TABLE(id uuid,scope text,name text,updated_at timestamptz,snippet text,unread bigint,pinned boolean,archived boolean)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT t.id,t.scope,t.customer_name,t.updated_at,coalesce(last.body,''),counter.total,
    coalesce(st.pinned,false),coalesce(st.archived,false)
  FROM public.connect_threads t
  LEFT JOIN public.connect_thread_state st ON (st.business_id,st.thread_id,st.actor)=(t.business_id,t.id,p_actor)
  LEFT JOIN LATERAL (
    SELECT m.body FROM public.connect_messages m
    WHERE (m.business_id,m.thread_id)=(t.business_id,t.id) ORDER BY m.id DESC LIMIT 1
  ) last ON true
  LEFT JOIN LATERAL (
    SELECT count(*) AS total FROM public.connect_messages m
    WHERE (m.business_id,m.thread_id)=(t.business_id,t.id) AND m.sender<>p_actor AND m.id>coalesce(st.read_through,0)
  ) counter ON true
  WHERE t.business_id=p_business AND (
    p_actor='business' OR (p_actor='operator' AND t.scope='support')
      OR (p_actor='customer' AND t.scope='customer' AND nullif(p_subject,'')=t.subject)
  )
  AND (nullif(p_search,'') IS NULL OR strpos(lower(t.customer_name),lower(p_search))>0 OR EXISTS (
    SELECT 1 FROM public.connect_messages m
      WHERE (m.business_id,m.thread_id)=(t.business_id,t.id) AND strpos(lower(m.body),lower(p_search))>0
  ))
  ORDER BY (t.scope='support') DESC,coalesce(st.pinned,false) DESC,t.updated_at DESC LIMIT 60;
$$;
REVOKE ALL ON FUNCTION public.connect_list_threads(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.connect_list_threads(uuid,text,text,text) TO service_role;

CREATE FUNCTION public.connect_send(
  p_business uuid, p_thread uuid, p_sender text, p_operation uuid, p_body text,
  p_reply bigint, p_reference jsonb, p_attachment uuid
) RETURNS bigint LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_id bigint;
BEGIN
  PERFORM 1 FROM public.connect_threads
    WHERE business_id = p_business AND id = p_thread
      AND ((scope='support' AND p_sender IN ('business','operator'))
        OR (scope='customer' AND p_sender IN ('business','customer'))) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'thread not found'; END IF;
  SELECT id INTO v_id FROM public.connect_messages
    WHERE business_id = p_business AND thread_id = p_thread AND sender = p_sender AND operation_id = p_operation;
  IF FOUND THEN RETURN v_id; END IF;
  IF (SELECT count(*) FROM public.connect_messages WHERE business_id = p_business
      AND thread_id = p_thread AND sender = p_sender AND created_at > now() - interval '1 minute') >= 20
    THEN RAISE EXCEPTION 'connect_rate_limit'; END IF;
  IF char_length(p_body) = 0 AND p_reference IS NULL AND p_attachment IS NULL
    THEN RAISE EXCEPTION 'empty message'; END IF;
  INSERT INTO public.connect_messages(business_id,thread_id,sender,operation_id,body,reply_to,reference)
    VALUES (p_business,p_thread,p_sender,p_operation,p_body,p_reply,p_reference)
    RETURNING id INTO v_id;
  IF p_attachment IS NOT NULL THEN
    UPDATE public.connect_attachments SET message_id = v_id
      WHERE business_id = p_business AND thread_id = p_thread AND uploader = p_sender
        AND id = p_attachment AND message_id IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'attachment not available'; END IF;
  END IF;
  IF p_sender='customer' THEN
    INSERT INTO public.connect_chat_push (business_id,thread_id,message_id) VALUES (p_business,p_thread,v_id);
  END IF;
  UPDATE public.connect_threads SET updated_at = now() WHERE business_id = p_business AND id = p_thread;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.connect_send(uuid,uuid,text,uuid,text,bigint,jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.connect_send(uuid,uuid,text,uuid,text,bigint,jsonb,uuid) TO service_role;

CREATE FUNCTION public.connect_mark_read(p_business uuid,p_thread uuid,p_actor text,p_message bigint,p_read boolean DEFAULT true)
RETURNS void LANGUAGE sql SET search_path = '' AS $$
  INSERT INTO public.connect_thread_state (business_id,thread_id,actor,received_through,read_through)
  SELECT business_id,thread_id,p_actor,id,CASE WHEN p_read THEN id END FROM public.connect_messages
    WHERE business_id=p_business AND thread_id=p_thread AND id=p_message
  ON CONFLICT (business_id,thread_id,actor) DO UPDATE
    SET read_through=greatest(public.connect_thread_state.read_through,excluded.read_through),
        received_through=greatest(public.connect_thread_state.received_through,excluded.received_through);
$$;
REVOKE ALL ON FUNCTION public.connect_mark_read(uuid,uuid,text,bigint,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.connect_mark_read(uuid,uuid,text,bigint,boolean) TO service_role;

CREATE FUNCTION public.connect_campaign_overview(p_business uuid)
RETURNS TABLE(id uuid,title text,body text,segment integer,reference jsonb,planned_at timestamptz,edit_operation uuid,
  available_at timestamptz,cancelled_at timestamptz,counts bigint[])
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT c.id,c.title,c.body,c.segment,c.reference,c.planned_at,c.edit_operation,c.available_at,c.cancelled_at,
    ARRAY[count(d.campaign_id),count(d.delivered_at),count(d.read_at),count(d.clicked_at)]
  FROM (
    SELECT * FROM public.connect_campaigns WHERE business_id=p_business ORDER BY created_at DESC LIMIT 30
  ) c LEFT JOIN public.connect_campaign_deliveries d ON (d.business_id,d.campaign_id)=(c.business_id,c.id)
  GROUP BY c.id,c.title,c.body,c.segment,c.reference,c.planned_at,c.edit_operation,c.available_at,c.cancelled_at,c.created_at
  ORDER BY c.created_at DESC;
$$;
REVOKE ALL ON FUNCTION public.connect_campaign_overview(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.connect_campaign_overview(uuid) TO service_role;

CREATE FUNCTION public.connect_campaign_recipients(p_business uuid,p_segment integer,p_product uuid,p_category text)
RETURNS TABLE (user_id uuid) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT consent.user_id FROM public.connect_marketing_consents consent
  WHERE consent.business_id=p_business AND consent.opted_in AND EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.business_id=p_business AND c.user_id=consent.user_id AND CASE p_segment
      WHEN 0 THEN true
      WHEN 1 THEN c.orders_count=1 AND c.last_order_at>=now()-interval '30 days'
      WHEN 2 THEN c.orders_count>=2
      WHEN 3 THEN c.last_order_at<now()-interval '90 days'
      WHEN 4 THEN EXISTS (
        SELECT 1 FROM public.orders o, LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(o.items)='array' THEN o.items ELSE '[]'::jsonb END
        ) AS item WHERE o.business_id=p_business AND o.user_id=consent.user_id
          AND o.status <> 'cancelled' AND (
            item->>'productId'=p_product::text OR (p_product IS NULL AND p_category IS NOT NULL AND EXISTS (
              SELECT 1 FROM public.products p
              WHERE p.business_id=p_business AND p.id::text=item->>'productId' AND p.category=p_category
            ))
          )
      )
      WHEN 5 THEN c.bonus_balance>0 AND (c.bonus_expires_at IS NULL OR c.bonus_expires_at>now())
      ELSE false END
  );
$$;

CREATE FUNCTION public.connect_create_campaign(p_business uuid,p_operation uuid,p_title text,p_body text,
  p_segment integer,p_product uuid,p_category text,p_reference jsonb,p_available timestamptz,
  p_draft_id uuid DEFAULT NULL,p_revision uuid DEFAULT NULL,p_planned timestamptz DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  n integer;
  v_id uuid := coalesce(p_draft_id,p_operation);
  previous public.connect_campaigns%ROWTYPE;
BEGIN
  -- The same lock serializes publishing and consent withdrawal for this business.
  PERFORM 1 FROM public.businesses WHERE id=p_business FOR UPDATE;
  SELECT * INTO previous FROM public.connect_campaigns WHERE business_id=p_business AND id=v_id;
  IF p_draft_id IS NOT NULL THEN
    IF NOT FOUND THEN RAISE EXCEPTION 'connect_draft_missing'; END IF;
    IF previous.edit_operation=p_operation THEN RETURN v_id; END IF;
    IF previous.available_at IS NOT NULL OR previous.cancelled_at IS NOT NULL
      OR previous.edit_operation IS DISTINCT FROM p_revision THEN
      RAISE EXCEPTION 'connect_draft_conflict';
    END IF;
  ELSIF FOUND THEN RETURN v_id;
  END IF;
  IF p_available IS NOT NULL AND (
    SELECT count(*) FROM public.connect_campaigns
    WHERE business_id=p_business AND published_at>now()-interval '24 hours'
  )>=3 THEN RAISE EXCEPTION 'connect_campaign_rate_limit'; END IF;
  IF p_draft_id IS NULL THEN
    INSERT INTO public.connect_campaigns(id,business_id,title,body,segment,reference,available_at,planned_at,published_at)
      VALUES(v_id,p_business,p_title,p_body,p_segment,p_reference,p_available,p_planned,
        CASE WHEN p_available IS NOT NULL THEN now() END);
  ELSE
    UPDATE public.connect_campaigns SET title=p_title,body=p_body,segment=p_segment,reference=p_reference,
      available_at=p_available,planned_at=p_planned,edit_operation=p_operation,
      published_at=CASE WHEN p_available IS NOT NULL THEN now() END
      WHERE business_id=p_business AND id=v_id;
  END IF;
  IF p_available IS NOT NULL THEN
    INSERT INTO public.connect_campaign_deliveries(business_id,campaign_id,user_id)
      SELECT p_business,v_id,r.user_id FROM public.connect_campaign_recipients(p_business,p_segment,p_product,p_category) r
      LIMIT 5001;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n=0 OR n>5000 THEN RAISE EXCEPTION 'connect_campaign_audience_limit'; END IF;
  END IF;
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.connect_set_consent(p_business uuid,p_user uuid,p_opted_in boolean)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.businesses WHERE id=p_business FOR UPDATE;
  INSERT INTO public.connect_marketing_consents(business_id,user_id,opted_in)
    VALUES(p_business,p_user,p_opted_in)
    ON CONFLICT (business_id,user_id) DO UPDATE SET opted_in=excluded.opted_in,updated_at=now()
    WHERE public.connect_marketing_consents.opted_in IS DISTINCT FROM excluded.opted_in;
  IF NOT p_opted_in THEN
    UPDATE public.connect_campaign_deliveries SET revoked_at=now()
    WHERE business_id=p_business AND user_id=p_user AND revoked_at IS NULL;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.connect_set_consent(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.connect_set_consent(uuid,uuid,boolean) TO service_role;

REVOKE ALL ON FUNCTION public.connect_campaign_recipients(uuid,integer,uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.connect_create_campaign(uuid,uuid,text,text,integer,uuid,text,jsonb,timestamptz,uuid,uuid,timestamptz)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.connect_campaign_recipients(uuid,integer,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.connect_create_campaign(uuid,uuid,text,text,integer,uuid,text,jsonb,timestamptz,uuid,uuid,timestamptz) TO service_role;

CREATE FUNCTION public.connect_claim_chat_push(p_limit integer)
RETURNS TABLE(business_id uuid,thread_id uuid) LANGUAGE sql SET search_path = '' AS $$
  WITH ready AS (
    SELECT q.business_id,q.thread_id,q.message_id FROM public.connect_chat_push q
    WHERE NOT q.attempted AND q.available_at<=now()
    ORDER BY q.available_at FOR UPDATE SKIP LOCKED LIMIT least(greatest(p_limit,1),20)
  )
  UPDATE public.connect_chat_push q SET attempted=true FROM ready
  WHERE (q.business_id,q.thread_id,q.message_id)=(ready.business_id,ready.thread_id,ready.message_id)
  RETURNING q.business_id,q.thread_id;
$$;
REVOKE ALL ON FUNCTION public.connect_claim_chat_push(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.connect_claim_chat_push(integer) TO service_role;

CREATE FUNCTION public.connect_claim_push(p_limit integer)
RETURNS TABLE (business_id uuid,campaign_id uuid,user_id uuid,push_claim uuid)
LANGUAGE sql SET search_path = '' AS $$
  WITH ready AS (
    SELECT d.business_id,d.campaign_id,d.user_id
    FROM public.connect_campaign_deliveries d
      JOIN public.connect_campaigns c ON c.business_id=d.business_id AND c.id=d.campaign_id
      JOIN public.connect_marketing_consents consent ON consent.business_id=d.business_id AND consent.user_id=d.user_id
      JOIN public.connect_push_subscriptions sub ON sub.business_id=d.business_id AND sub.user_id=d.user_id
    WHERE c.available_at<=now() AND c.cancelled_at IS NULL AND consent.opted_in
      AND d.revoked_at IS NULL AND d.push_started_at IS NULL AND d.push_attempts<3 AND d.push_available_at<=now()
    ORDER BY d.push_available_at
    FOR UPDATE OF d SKIP LOCKED LIMIT least(greatest(p_limit,1),20)
  )
  UPDATE public.connect_campaign_deliveries d SET push_attempts=d.push_attempts+1,
    push_available_at=now()+interval '2 minutes',push_claim=gen_random_uuid()
  FROM ready WHERE (d.business_id,d.campaign_id,d.user_id)=(ready.business_id,ready.campaign_id,ready.user_id)
  RETURNING d.business_id,d.campaign_id,d.user_id,d.push_claim;
$$;
REVOKE ALL ON FUNCTION public.connect_claim_push(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.connect_claim_push(integer) TO service_role;

CREATE FUNCTION public.connect_begin_push(p_business uuid,p_campaign uuid,p_user uuid,p_claim uuid,p_endpoint text)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.businesses WHERE id=p_business AND is_active FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  -- Commit the reservation before touching the provider. A lost response must not cause a duplicate.
  UPDATE public.connect_campaign_deliveries d SET push_started_at=now()
  FROM public.connect_campaigns c, public.connect_marketing_consents consent, public.connect_push_subscriptions sub
  WHERE (d.business_id,d.campaign_id,d.user_id)=(p_business,p_campaign,p_user)
    AND d.push_claim=p_claim AND d.push_available_at>now() AND d.push_started_at IS NULL AND d.revoked_at IS NULL
    AND (c.business_id,c.id)=(p_business,p_campaign) AND c.available_at<=now() AND c.cancelled_at IS NULL
    AND (consent.business_id,consent.user_id)=(p_business,p_user) AND consent.opted_in
    AND (sub.business_id,sub.user_id,sub.endpoint)=(p_business,p_user,p_endpoint);
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.connect_begin_push(uuid,uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.connect_begin_push(uuid,uuid,uuid,uuid,text) TO service_role;

DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='storage.objects'::regclass) THEN
    RAISE EXCEPTION 'Connect requires RLS on storage.objects';
  END IF;
END;
$$;
INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('tiyin-connect-private','tiyin-connect-private',false,10485760,
 ARRAY['image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/webm','video/quicktime','application/pdf','audio/ogg','audio/webm'])
ON CONFLICT (id) DO NOTHING;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id='tiyin-connect-private' AND public IS FALSE
    AND file_size_limit=10485760
    AND allowed_mime_types @> ARRAY['image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/webm','video/quicktime','application/pdf','audio/ogg','audio/webm']
    AND allowed_mime_types <@ ARRAY['image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/webm','video/quicktime','application/pdf','audio/ogg','audio/webm']) THEN
    RAISE EXCEPTION 'Unsafe or incompatible Connect bucket';
  END IF;
END;
$$;
CREATE POLICY connect_private_server_only ON storage.objects AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (bucket_id IS DISTINCT FROM 'tiyin-connect-private')
  WITH CHECK (bucket_id IS DISTINCT FROM 'tiyin-connect-private');

COMMIT;
