-- Owner-applied after secure_order_access.sql. Apply before starting the new app/worker.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.tiyin_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  order_id uuid,
  kind text NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_]{0,63}$'),
  delivery_mode text NOT NULL DEFAULT 'external' CHECK (delivery_mode IN ('external', 'internal')),
  CHECK (kind NOT IN ('business_telegram','assign_courier','courier_telegram') OR order_id IS NOT NULL),
  operation_key text NOT NULL,
  target text,
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'running', 'sending', 'succeeded', 'failed', 'uncertain')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  claim_token uuid,
  last_result text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, order_id) REFERENCES public.orders(business_id, id),
  UNIQUE NULLS NOT DISTINCT (business_id, order_id, kind, operation_key)
);
CREATE INDEX tiyin_outbox_pending_idx ON public.tiyin_outbox (available_at, created_at) WHERE state = 'pending';
CREATE INDEX tiyin_outbox_lease_idx ON public.tiyin_outbox (lease_until) WHERE state IN ('running','sending');

ALTER TABLE public.tiyin_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tiyin_outbox FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.tiyin_outbox TO service_role;

CREATE FUNCTION public.claim_tiyin_outbox(
  p_kinds text[] DEFAULT ARRAY['business_telegram','assign_courier','courier_telegram']
) RETURNS SETOF public.tiyin_outbox
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  WITH expired AS (
    SELECT id FROM public.tiyin_outbox WHERE state IN ('running','sending')
      AND lease_until <= clock_timestamp() ORDER BY lease_until LIMIT 100 FOR UPDATE SKIP LOCKED
  )
  UPDATE public.tiyin_outbox j SET
    state = CASE WHEN j.state = 'sending' THEN 'uncertain'
                 WHEN attempts >= 5 THEN 'failed' ELSE 'pending' END,
    last_result = CASE WHEN j.state = 'sending' THEN 'telegram_ack_missing' ELSE 'lease_expired' END,
    available_at = clock_timestamp() + make_interval(secs => 15 * power(2, attempts - 1)),
    lease_until = NULL, claim_token = NULL, updated_at = clock_timestamp()
  FROM expired WHERE j.id = expired.id;

  RETURN QUERY WITH next_job AS (
    SELECT id FROM public.tiyin_outbox WHERE state = 'pending'
      AND kind = ANY(p_kinds) AND attempts < 5 AND available_at <= clock_timestamp()
    ORDER BY available_at, created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
  )
  UPDATE public.tiyin_outbox j SET state = 'running', attempts = attempts + 1,
    lease_until = clock_timestamp() + interval '2 minutes',
    claim_token = gen_random_uuid(), updated_at = clock_timestamp()
  FROM next_job WHERE j.id = next_job.id RETURNING j.*;
END;
$$;

CREATE FUNCTION public.advance_tiyin_outbox(
  p_business uuid, p_id uuid, p_token uuid, p_result text, p_delay integer DEFAULT 0
) RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE public.tiyin_outbox SET
    state = CASE p_result
      WHEN 'send' THEN 'sending'
      WHEN 'ok' THEN 'succeeded'
      WHEN 'uncertain' THEN 'uncertain'
      WHEN 'retry' THEN CASE WHEN attempts < 5 THEN 'pending' ELSE 'failed' END
      WHEN 'reject' THEN 'failed' END,
    available_at = clock_timestamp() + make_interval(secs => greatest(15 * power(2, attempts - 1), least(86400, greatest(0, p_delay)))),
    lease_until = CASE WHEN p_result = 'send' THEN clock_timestamp() + interval '2 minutes' END,
    claim_token = CASE WHEN p_result = 'send' THEN claim_token END,
    updated_at = clock_timestamp(), last_result = p_result
  WHERE business_id = p_business AND id = p_id AND claim_token = p_token
    AND lease_until > clock_timestamp() AND (
      (p_result = 'send' AND state = 'running' AND delivery_mode = 'external')
      OR (p_result IN ('retry','reject') AND state = 'running')
      OR (p_result = 'ok' AND state = 'running' AND delivery_mode = 'internal')
      OR (p_result IN ('ok','retry','reject','uncertain') AND state = 'sending')
    );
  RETURN FOUND;
END;
$$;

-- The assignment, audit event and courier notification are committed together.
CREATE FUNCTION public.save_outbox_courier_assignment(
  p_business uuid, p_job uuid, p_token uuid, p_delivery jsonb, p_event jsonb
) RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  job public.tiyin_outbox;
  draft public.deliveries;
  new_id uuid;
BEGIN
  SELECT * INTO job FROM public.tiyin_outbox
    WHERE business_id = p_business AND id = p_job AND kind = 'assign_courier'
    AND state = 'running' AND claim_token = p_token AND lease_until > clock_timestamp()
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Assignment lease lost'; END IF;

  draft := jsonb_populate_record(NULL::public.deliveries, p_delivery);
  IF draft.business_id IS DISTINCT FROM p_business OR draft.order_id IS DISTINCT FROM job.order_id
    OR NOT EXISTS (SELECT 1 FROM public.business_couriers c WHERE c.id = draft.courier_id
      AND c.business_id = p_business AND c.is_active AND c.courier_verified_at IS NOT NULL)
  THEN RAISE EXCEPTION 'Invalid courier assignment'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = job.order_id AND o.business_id = p_business
    AND o.status NOT IN ('cancelled','done') FOR UPDATE)
  THEN RAISE EXCEPTION 'Order unavailable for assignment'; END IF;

  INSERT INTO public.deliveries (business_id, order_id, provider, provider_price, courier_id, courier_name,
    courier_phone, courier_payout, assigned_at, updated_at, status, pickup_address, pickup_lat, pickup_lng,
    dropoff_address, dropoff_lat, dropoff_lng, distance_km, eta_minutes)
  VALUES (p_business, job.order_id, 'own_courier', 0, draft.courier_id, draft.courier_name, draft.courier_phone,
    draft.courier_payout, draft.assigned_at, draft.updated_at, draft.status, draft.pickup_address, draft.pickup_lat,
    draft.pickup_lng, draft.dropoff_address, draft.dropoff_lat, draft.dropoff_lng, draft.distance_km, draft.eta_minutes)
  ON CONFLICT (order_id) DO NOTHING RETURNING id INTO new_id;

  IF new_id IS NOT NULL THEN
    INSERT INTO public.delivery_events (delivery_id, event_type, status_to, payload)
      VALUES (new_id, 'own_courier_auto_assigned', draft.status, p_event);
    INSERT INTO public.tiyin_outbox (business_id, order_id, kind, operation_key, target)
      VALUES (p_business, job.order_id, 'courier_telegram', new_id::text, draft.courier_id::text);
  ELSE
    SELECT id INTO new_id FROM public.deliveries
      WHERE business_id = p_business AND order_id = job.order_id AND status NOT IN ('cancelled','failed');
    IF NOT FOUND THEN RAISE EXCEPTION 'Conflicting delivery'; END IF;
  END IF;
  UPDATE public.tiyin_outbox SET state = 'succeeded', claim_token = NULL, lease_until = NULL,
    last_result = 'ok', updated_at = clock_timestamp() WHERE id = job.id;
  RETURN new_id;
END;
$$;
ALTER TABLE public.order_checkout_requests ADD COLUMN checkout_response jsonb;

CREATE OR REPLACE FUNCTION public.create_order_with_access(
  p_business uuid, p_session text, p_request uuid, p_fingerprint text, p_order jsonb, p_buyer uuid DEFAULT NULL
) RETURNS TABLE (id uuid, created boolean, client_id uuid)
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  prior public.order_checkout_requests;
  draft public.orders;
  shop public.businesses;
  client public.clients;
  new_id uuid;
  recipient text;
  balance integer := 0;
  maximum integer;
  requested numeric;
BEGIN
  PERFORM 1 FROM public.order_guest_sessions AS s WHERE s.business_id = p_business
    AND s.token_hash = p_session AND s.expires_at > now() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order session expired'; END IF;

  SELECT * INTO prior FROM public.order_checkout_requests AS q
    WHERE q.business_id = p_business AND q.session_hash = p_session AND q.request_id = p_request;
  IF FOUND THEN
    IF prior.fingerprint <> p_fingerprint THEN RAISE EXCEPTION 'Checkout request conflict'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.order_access_grants g WHERE g.business_id = p_business
      AND g.order_id = prior.order_id AND g.session_hash = p_session AND g.revoked_at IS NULL)
    THEN RAISE EXCEPTION 'Order access revoked'; END IF;
    RETURN QUERY SELECT o.id, false, o.client_id FROM public.orders o WHERE o.business_id = p_business AND o.id = prior.order_id;
    RETURN;
  END IF;

  draft := jsonb_populate_record(NULL::public.orders, p_order);
  IF draft.client_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.clients AS c WHERE c.id = draft.client_id AND c.business_id = p_business
  ) THEN RAISE EXCEPTION 'Invalid order client'; END IF;

  IF draft.client_id IS NULL AND draft.client_phone NOT IN ('', 'Не указан', 'Ожидает клиента') THEN
    INSERT INTO public.clients AS c (business_id, name, phone, orders_count, total_spent)
    VALUES (p_business, draft.client_name, draft.client_phone, 0, 0)
    ON CONFLICT (business_id, phone) DO UPDATE SET name = c.name
    RETURNING c.id INTO draft.client_id;
  END IF;

  -- The route supplies the server-priced subtotal before bonuses.
  IF p_order ? 'checkout_use_bonus' THEN
    SELECT * INTO STRICT shop FROM public.businesses b WHERE b.id = p_business;
    draft.total_price := greatest(0, draft.total_price);
    draft.bonus_spent := 0;
    draft.bonus_earned := 0;
    IF draft.client_id IS NOT NULL THEN
      SELECT * INTO STRICT client FROM public.clients c
        WHERE c.business_id = p_business AND c.id = draft.client_id FOR UPDATE;
      balance := greatest(0, coalesce(client.bonus_balance, 0));
      IF shop.cashback_expire_days > 0 AND client.bonus_expires_at < clock_timestamp() THEN
        balance := 0;
      END IF;
    END IF;
    IF shop.cashback_enabled THEN
      maximum := least(balance, draft.total_price, floor(draft.total_price::numeric *
        least(100, greatest(0, coalesce(shop.cashback_max_redeem_percent, 50))) / 100));
      requested := coalesce((p_order->>'checkout_requested_bonus')::numeric, 0);
      IF (p_order->>'checkout_use_bonus')::boolean THEN
        draft.bonus_spent := CASE WHEN requested > 0 THEN least(maximum, round(requested)) ELSE maximum END;
      END IF;
      draft.total_price := draft.total_price - draft.bonus_spent;
      draft.bonus_earned := floor(draft.total_price::numeric *
        least(100, greatest(0, coalesce(shop.cashback_percent, 5))) / 100);
    END IF;
  ELSIF coalesce(draft.bonus_spent, 0) <> 0 THEN
    RAISE EXCEPTION 'Missing atomic checkout bonus calculation';
  END IF;

  INSERT INTO public.orders (business_id, order_code, client_id, client_name, client_phone,
    comment, items, total_price, bonus_spent, bonus_earned, status, source, payment_method,
    payment_provider, payment_status, delivery_method, delivery_fee, delivery_address, terms_accepted_at)
  VALUES (p_business, draft.order_code, draft.client_id, draft.client_name, draft.client_phone,
    draft.comment, draft.items, draft.total_price, draft.bonus_spent, draft.bonus_earned, 'new',
    draft.source, draft.payment_method, draft.payment_provider, 'unpaid', draft.delivery_method,
    draft.delivery_fee, draft.delivery_address, draft.terms_accepted_at)
  RETURNING orders.id INTO new_id;

  UPDATE public.clients AS c SET orders_count = coalesce(c.orders_count, 0) + 1,
    total_spent = coalesce(c.total_spent, 0) + draft.total_price, last_order_at = now()
  WHERE c.business_id = p_business AND c.id = draft.client_id;

  IF draft.bonus_spent > 0 THEN
    UPDATE public.clients SET bonus_balance = balance - draft.bonus_spent
    WHERE business_id = p_business AND clients.id = draft.client_id;
    INSERT INTO public.cashback_transactions
      (business_id, client_id, order_id, order_code, type, amount, balance_after, note)
    VALUES (p_business, draft.client_id, new_id, draft.order_code, 'spend',
      -draft.bonus_spent, balance - draft.bonus_spent, 'Списано при оформлении заказа');
  END IF;

  FOR recipient IN SELECT DISTINCT value FROM jsonb_array_elements_text(
    coalesce(p_order->'checkout_telegram_recipients', '[]'::jsonb)
  ) LOOP
    INSERT INTO public.tiyin_outbox(business_id, order_id, kind, operation_key, target)
      VALUES (p_business, new_id, 'business_telegram', recipient, recipient);
  END LOOP;

  IF coalesce((p_order->>'checkout_auto_assign')::boolean, false) THEN
    INSERT INTO public.tiyin_outbox(business_id, order_id, kind, operation_key, delivery_mode)
      VALUES (p_business, new_id, 'assign_courier', '', 'internal');
  END IF;

  INSERT INTO public.order_access_grants (business_id, order_id, session_hash, buyer_id)
  VALUES (p_business, new_id, p_session, p_buyer);
  INSERT INTO public.order_checkout_requests
    (business_id, session_hash, request_id, fingerprint, order_id, checkout_response)
  VALUES (p_business, p_session, p_request, p_fingerprint, new_id,
    jsonb_build_object('ok', true, 'orderId', new_id, 'orderCode', draft.order_code,
      'totalPrice', draft.total_price, 'deliveryFee', draft.delivery_fee,
      'paymentProvider', draft.payment_provider,
      'requiresOnlinePayment', coalesce((p_order->>'checkout_requires_online')::boolean, false)));
  RETURN QUERY SELECT new_id, true, draft.client_id;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_tiyin_outbox(text[]),
  public.advance_tiyin_outbox(uuid,uuid,uuid,text,integer),
  public.save_outbox_courier_assignment(uuid,uuid,uuid,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_tiyin_outbox(text[]),
  public.advance_tiyin_outbox(uuid,uuid,uuid,text,integer),
  public.save_outbox_courier_assignment(uuid,uuid,uuid,jsonb,jsonb) TO service_role;
DO $$
DECLARE app_role name;
BEGIN
  FOREACH app_role IN ARRAY ARRAY['anon','authenticated']::name[] LOOP
    IF has_any_column_privilege(app_role,'public.tiyin_outbox','SELECT,INSERT,UPDATE,REFERENCES')
      OR has_table_privilege(app_role,'public.tiyin_outbox','DELETE,TRUNCATE,TRIGGER')
      OR has_function_privilege(app_role,'public.claim_tiyin_outbox(text[])','EXECUTE')
      OR has_function_privilege(app_role,'public.advance_tiyin_outbox(uuid,uuid,uuid,text,integer)','EXECUTE')
      OR has_function_privilege(app_role,'public.save_outbox_courier_assignment(uuid,uuid,uuid,jsonb,jsonb)','EXECUTE')
      OR has_function_privilege(app_role,'public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid)','EXECUTE')
    THEN RAISE EXCEPTION 'Unexpected inherited outbox privileges for %', app_role; END IF;
  END LOOP;
END;
$$;
COMMIT;
