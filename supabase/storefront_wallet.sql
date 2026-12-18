-- PROPOSAL ONLY. Requires finance_identity and consumer_v1. Apply before enabling buyer-v1.
-- Rollback: restore prior API (old payload still supported). Do not undo ownership or balances.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL search_path=pg_catalog;
CREATE TEMP TABLE tiyin_rpc_guard (id oid PRIMARY KEY, acl aclitem[], expected text) ON COMMIT DROP;
DO $gate$
DECLARE f record;
BEGIN
 IF NOT has_schema_privilege('postgres','tiyin_app','USAGE')
    OR NOT has_table_privilege('postgres','tiyin_app.links','SELECT')
    OR NOT EXISTS (SELECT FROM pg_class c JOIN pg_roles r ON r.rolname='postgres'
      WHERE c.oid='tiyin_app.links'::regclass AND (r.rolbypassrls OR r.rolsuper
        OR (c.relowner=r.oid AND NOT c.relforcerowsecurity))) THEN
   RAISE EXCEPTION 'Stop: function owner cannot reliably check historical links';
 END IF;
 FOR f IN SELECT * FROM (VALUES
 ('public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid)','22aef3e7ae38454b88ecefded6d8de4b61867a4c47c74e5638484da0a86095f2','83641c11e9968e371fe51b79a01c2f55d391fe1f20dc625c1e58d47a4110a1a0')
 ) v(sig,baseline,hardened) LOOP
  IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid=to_regprocedure(f.sig)
   AND p.prosecdef AND (p.proowner='postgres'::regrole
   AND current_user IN ('postgres','supabase_admin')
   AND session_user IN ('postgres','supabase_admin')
   AND pg_has_role(current_user,p.proowner,'USAGE')
   AND pg_has_role(session_user,p.proowner,'USAGE')
   AND has_schema_privilege(current_user,'public','CREATE')
   AND has_database_privilege(current_user,current_database(),'TEMP')) AND p.prolang=(select oid from pg_language where lanname='plpgsql')
   AND p.proconfig=ARRAY['search_path=""']
   AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=f.baseline
   AND has_function_privilege('service_role',p.oid,'EXECUTE')
   AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
   AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
   AND NOT EXISTS(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      where a.grantee not in (p.proowner,'service_role'::regrole::oid))
   AND (SELECT count(*) FROM pg_proc q WHERE q.pronamespace=p.pronamespace AND q.proname=p.proname)=1)
  THEN RAISE EXCEPTION 'Finance release gate failed for %',f.sig; END IF;
  INSERT INTO pg_temp.tiyin_rpc_guard SELECT oid,proacl,f.hardened FROM pg_proc WHERE oid=to_regprocedure(f.sig);
 END LOOP;
END $gate$;
CREATE OR REPLACE FUNCTION public.create_order_with_access(
  p_business uuid, p_session text, p_request uuid, p_fingerprint text, p_order jsonb, p_buyer uuid DEFAULT NULL
) RETURNS TABLE (id uuid, created boolean, client_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
  PERFORM tiyin_finance.lock_business(p_business);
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

  IF p_order->>'wallet_scope' = 'buyer-v1' THEN
    -- lock_business has already serialized checkouts. Never claim a historic card by phone.
    IF draft.client_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.clients c WHERE c.business_id=p_business AND c.id=draft.client_id
        AND p_buyer IS NOT NULL AND c.user_id=p_buyer FOR UPDATE
    ) THEN RAISE EXCEPTION 'Wallet ownership changed' USING ERRCODE='42501'; END IF;

    IF p_buyer IS NOT NULL THEN
      -- Scalar subquery deliberately fails on ambiguous ownership.
      draft.client_id := (SELECT c.id FROM public.clients c
        WHERE c.business_id=p_business AND c.user_id=p_buyer FOR UPDATE);
    END IF;
    -- Do not create a second wallet alongside an unclaimed historical link.
    IF draft.client_id IS NULL AND NOT EXISTS (
      SELECT FROM tiyin_app.links l JOIN public.clients old ON old.id=l.client AND old.business_id=l.shop
      WHERE l.actor=p_buyer AND l.shop=p_business AND old.user_id IS NULL
    ) AND draft.client_phone NOT IN ('', 'Не указан', 'Ожидает клиента') THEN
      INSERT INTO public.clients AS c (business_id,name,phone,user_id,orders_count,total_spent)
        VALUES (p_business,draft.client_name,draft.client_phone,p_buyer,0,0)
        ON CONFLICT (business_id,phone) DO NOTHING RETURNING c.id INTO draft.client_id;
      IF draft.client_id IS NULL AND p_buyer IS NULL THEN
        SELECT c.id INTO draft.client_id FROM public.clients c
          WHERE c.business_id=p_business AND c.phone=draft.client_phone AND c.user_id IS NULL
          AND NOT EXISTS (SELECT FROM tiyin_app.links l WHERE l.shop=p_business AND l.client=c.id)
          FOR UPDATE;
      END IF;
      -- Conflicting contact: keep order and grant, leave cashback pending for verified reconciliation.
    END IF;
  ELSIF draft.client_id IS NULL AND draft.client_phone NOT IN ('', 'Не указан', 'Ожидает клиента') THEN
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
      balance := tiyin_finance.balance(client,shop.cashback_expire_days);
    END IF;
    -- The selected row is locked above, including the INSERT ... ON CONFLICT path.
    IF (p_order->>'checkout_use_bonus')::boolean AND
      (client.id IS NULL OR p_buyer IS NULL OR client.user_id IS DISTINCT FROM p_buyer) THEN
      RAISE EXCEPTION 'Bonus owner required' USING ERRCODE='42501';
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
    PERFORM tiyin_finance.post(p_business,draft.client_id,new_id,draft.order_code,'spend',
      -draft.bonus_spent,shop.cashback_expire_days,'Списано при оформлении заказа');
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

DO $verify$
BEGIN
 IF (SELECT count(*) FROM pg_temp.tiyin_rpc_guard g JOIN pg_proc p ON p.oid=g.id
     WHERE p.proowner='postgres'::regrole AND p.proacl IS NOT DISTINCT FROM g.acl
       AND p.prosecdef AND p.proconfig=ARRAY['search_path=""']
       AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=g.expected) <> 1
 THEN RAISE EXCEPTION 'Finance postcondition failed'; END IF;
END $verify$;
NOTIFY pgrst,'reload schema';
COMMIT;
