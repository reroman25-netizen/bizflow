BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.orders ADD CONSTRAINT orders_business_order_key UNIQUE (business_id, id);
ALTER TABLE public.orders ADD COLUMN access_completed_at timestamptz;

CREATE FUNCTION public.mark_order_access_completion() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.status IN ('done', 'cancelled') AND NEW.access_completed_at IS NULL THEN
    NEW.access_completed_at := now();
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER mark_order_access_completion BEFORE UPDATE OF status ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.mark_order_access_completion();

CREATE TABLE public.order_guest_sessions (
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  token_hash text NOT NULL CHECK (length(token_hash) = 64),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (business_id, token_hash)
);

CREATE TABLE public.order_access_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  order_id uuid NOT NULL,
  session_hash text,
  buyer_id uuid REFERENCES auth.users(id),
  recovery_hash text UNIQUE,
  recovery_expires_at timestamptz,
  consumed_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id),
  actions text[] NOT NULL DEFAULT ARRAY['history','track','rate']
    CHECK (actions <@ ARRAY['history','track','rate']),
  issued_by uuid REFERENCES auth.users(id),
  verification_method text CHECK (verification_method IN ('in_person', 'verified_existing_channel')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, order_id) REFERENCES public.orders(business_id, id),
  FOREIGN KEY (business_id, session_hash) REFERENCES public.order_guest_sessions(business_id, token_hash),
  CHECK (num_nonnulls(session_hash, buyer_id, recovery_hash) >= 1)
);
CREATE INDEX order_access_grants_session_idx ON public.order_access_grants(business_id, session_hash);
CREATE INDEX order_access_grants_buyer_idx ON public.order_access_grants(business_id, buyer_id);
CREATE INDEX order_access_grants_order_idx ON public.order_access_grants(business_id, order_id);

CREATE TABLE public.order_checkout_requests (
  business_id uuid NOT NULL,
  session_hash text NOT NULL,
  request_id uuid NOT NULL,
  fingerprint text NOT NULL,
  order_id uuid NOT NULL,
  PRIMARY KEY (business_id, session_hash, request_id),
  FOREIGN KEY (business_id, session_hash) REFERENCES public.order_guest_sessions(business_id, token_hash),
  FOREIGN KEY (business_id, order_id) REFERENCES public.orders(business_id, id)
);
CREATE TABLE public.order_access_ratings (
  business_id uuid NOT NULL,
  order_id uuid NOT NULL,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL CHECK (length(comment) <= 500),
  PRIMARY KEY (business_id, order_id),
  FOREIGN KEY (business_id, order_id) REFERENCES public.orders(business_id, id)
);

ALTER TABLE public.order_guest_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_checkout_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_access_ratings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_guest_sessions, public.order_access_grants,
  public.order_checkout_requests, public.order_access_ratings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.order_guest_sessions, public.order_access_grants,
  public.order_checkout_requests, public.order_access_ratings TO service_role;

CREATE FUNCTION public.create_order_with_access(
  p_business uuid, p_session text, p_request uuid, p_fingerprint text, p_order jsonb, p_buyer uuid DEFAULT NULL
) RETURNS TABLE (id uuid, created boolean, client_id uuid)
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE prior public.order_checkout_requests; draft public.orders; new_id uuid;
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

  INSERT INTO public.order_access_grants (business_id, order_id, session_hash, buyer_id)
  VALUES (p_business, new_id, p_session, p_buyer);
  INSERT INTO public.order_checkout_requests VALUES (p_business, p_session, p_request, p_fingerprint, new_id);
  RETURN QUERY SELECT new_id, true, draft.client_id;
END;
$$;

CREATE FUNCTION public.redeem_order_access(p_business uuid, p_recovery text, p_session text, p_buyer uuid, p_new_session boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE target public.order_access_grants;
BEGIN
  SELECT * INTO target FROM public.order_access_grants
  WHERE business_id = p_business AND recovery_hash = p_recovery AND recovery_expires_at > now()
    AND consumed_at IS NULL AND revoked_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF p_new_session THEN
    INSERT INTO public.order_guest_sessions (business_id, token_hash, expires_at)
    VALUES (p_business, p_session, now() + interval '2160 hours');
  ELSE
    PERFORM 1 FROM public.order_guest_sessions WHERE business_id = p_business
      AND token_hash = p_session AND expires_at > now();
    IF NOT FOUND THEN RETURN NULL; END IF;
  END IF;
  UPDATE public.order_access_grants SET consumed_at = now(), session_hash = p_session, buyer_id = p_buyer
  WHERE id = target.id;

  RETURN target.order_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid),
  public.redeem_order_access(uuid,text,text,uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid),
  public.redeem_order_access(uuid,text,text,uuid,boolean) TO service_role;
COMMIT;
