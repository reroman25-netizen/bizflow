-- Inbox metadata. Existing orders, delivery records, notifications and message state remain authoritative.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.tiyin_inbox_payment_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL,
  order_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('paid','failed')),
  happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (business_id,order_id) REFERENCES public.orders(business_id,id) ON DELETE CASCADE
);
CREATE INDEX tiyin_inbox_payment_business_recent ON public.tiyin_inbox_payment_events (business_id,happened_at DESC);
ALTER TABLE public.tiyin_inbox_payment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tiyin_inbox_payment_events FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.tiyin_inbox_payment_events TO service_role;

CREATE TABLE public.tiyin_inbox_marks (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  entry_key text NOT NULL,
  read_at timestamptz,
  archived boolean NOT NULL DEFAULT false,
  PRIMARY KEY (business_id,actor_id,entry_key)
);
ALTER TABLE public.tiyin_inbox_marks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tiyin_inbox_marks FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.tiyin_inbox_marks TO service_role;

CREATE FUNCTION public.tiyin_inbox_note_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.tiyin_inbox_payment_events (business_id,order_id,status)
    VALUES (NEW.business_id,NEW.id,NEW.payment_status);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tiyin_inbox_note_payment() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER tiyin_inbox_note_payment
AFTER UPDATE OF payment_status ON public.orders
FOR EACH ROW WHEN (NEW.payment_status IS DISTINCT FROM OLD.payment_status AND NEW.payment_status IN ('paid','failed'))
EXECUTE FUNCTION public.tiyin_inbox_note_payment();

CREATE FUNCTION public.tiyin_inbox_feed(p_business uuid,p_actor uuid,p_orders uuid[])
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF NOT EXISTS (SELECT FROM public.businesses WHERE id=p_business AND owner_id=p_actor AND is_active)
  THEN RAISE insufficient_privilege; END IF;
  IF coalesce(cardinality(p_orders),0)>1000 THEN RAISE invalid_parameter_value; END IF;
  WITH visible AS (
    SELECT o.id,o.order_code,o.source,o.receipt_uploaded_at
    FROM public.orders o WHERE o.business_id=p_business AND o.id=ANY(p_orders)
  ), delivery_updates AS (
    SELECT DISTINCT ON (d.id,e.status_to)
      d.order_id, e.id::text AS id, e.created_at AS at, e.status_to AS kind
    FROM public.delivery_events e
    JOIN public.deliveries d ON d.id=e.delivery_id AND d.business_id=p_business
    JOIN visible v ON v.id=d.order_id
    WHERE e.status_to IN ('courier_found','picked_up','delivered','cancelled','failed')
      AND e.status_to IS DISTINCT FROM e.status_from
    ORDER BY d.id,e.status_to,e.created_at DESC,e.id DESC
  ), events AS (
    SELECT 'payment:'||e.id AS key,e.order_id,e.happened_at AS at,'payment_'||e.status AS kind
    FROM public.tiyin_inbox_payment_events e JOIN visible v ON v.id=e.order_id
    WHERE e.business_id=p_business
    UNION ALL
    SELECT 'paid_invoice:'||v.id,v.id,i.paid_at,'payment_paid'
    FROM visible v JOIN public.business_invoices i ON i.business_id=p_business AND i.code=v.order_code
    WHERE v.source='invoice' AND i.paid_at IS NOT NULL
      AND NOT EXISTS (SELECT FROM public.tiyin_inbox_payment_events e WHERE e.business_id=p_business AND e.order_id=v.id AND e.status='paid')
    UNION ALL
    SELECT 'receipt:'||v.id||':'||extract(epoch FROM v.receipt_uploaded_at)::bigint,v.id,v.receipt_uploaded_at,'receipt'
    FROM visible v WHERE v.receipt_uploaded_at IS NOT NULL
    UNION ALL
    SELECT 'delivery:'||e.id,e.order_id,e.at,'delivery_'||e.kind FROM delivery_updates e
    UNION ALL
    SELECT 'delivered:'||d.id,d.order_id,d.delivered_at,'delivery_delivered'
    FROM public.deliveries d JOIN visible v ON v.id=d.order_id
    WHERE d.business_id=p_business AND d.status='delivered' AND d.delivered_at IS NOT NULL
      AND NOT EXISTS (SELECT FROM public.delivery_events e WHERE e.delivery_id=d.id AND e.status_to='delivered'
        AND e.status_to IS DISTINCT FROM e.status_from AND e.created_at IS NOT NULL)
  ), recent AS (
    SELECT * FROM events WHERE at IS NOT NULL ORDER BY at DESC,key LIMIT 250
  ), origins AS (
    SELECT v.id,a.id AS app,a.name FROM visible v
    JOIN tiyin_apps.order_origins r ON r.business_id=p_business AND r.order_id=v.id
    JOIN tiyin_apps.apps a ON a.business_id=p_business AND a.id=r.app_id
  )
  SELECT jsonb_build_object(
    'origins',coalesce((SELECT jsonb_agg(to_jsonb(origins)) FROM origins),'[]'::jsonb),
    'events',coalesce((SELECT jsonb_agg(to_jsonb(recent) ORDER BY at DESC,key) FROM recent),'[]'::jsonb),
    'marks',coalesce((SELECT jsonb_object_agg(m.entry_key,jsonb_build_object('read',m.read_at IS NOT NULL,'archived',m.archived))
      FROM public.tiyin_inbox_marks m
      WHERE m.business_id=p_business AND m.actor_id=p_actor
        AND m.entry_key IN (SELECT 'order:'||id FROM visible UNION ALL SELECT key FROM recent)),'{}'::jsonb)
  ) INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.tiyin_inbox_feed(uuid,uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tiyin_inbox_feed(uuid,uuid,uuid[]) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
