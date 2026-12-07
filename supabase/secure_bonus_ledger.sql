-- Owner-applied after secure_order_outbox.sql. Switch all writers together.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE SCHEMA tiyin_finance;
REVOKE ALL ON SCHEMA tiyin_finance FROM PUBLIC, anon, authenticated, service_role;

-- Stable per-business lock order: business lock, order/invoice, client.
CREATE FUNCTION tiyin_finance.lock_business(p_business uuid) RETURNS void
LANGUAGE sql SET search_path = '' AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('tiyin:bonus:' || p_business::text, 0));
$$;

CREATE FUNCTION tiyin_finance.balance(p_client public.clients, p_days integer) RETURNS integer
LANGUAGE sql SET search_path = '' AS $$
  SELECT CASE WHEN p_days > 0 AND p_client.bonus_expires_at < clock_timestamp() THEN 0
    ELSE greatest(0, coalesce(p_client.bonus_balance, 0)) END;
$$;

-- Private primitive. Callers lock the business before computing deltas.
CREATE FUNCTION tiyin_finance.post(
  p_business uuid, p_client uuid, p_order uuid, p_code text, p_kind text,
  p_delta integer, p_days integer, p_note text
) RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE c public.clients; next_balance integer;
BEGIN
  SELECT * INTO STRICT c FROM public.clients WHERE business_id=p_business AND id=p_client FOR UPDATE;
  IF p_order IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.orders WHERE id=p_order AND business_id=p_business
  ) THEN RAISE EXCEPTION 'Invalid bonus order'; END IF;
  next_balance := tiyin_finance.balance(c,p_days) + p_delta;
  IF next_balance < 0 THEN RAISE EXCEPTION 'Insufficient bonus balance'; END IF;
  UPDATE public.clients SET bonus_balance=next_balance WHERE business_id=p_business AND id=p_client;
  INSERT INTO public.cashback_transactions
    (business_id,client_id,order_id,order_code,type,amount,balance_after,note)
    VALUES (p_business,p_client,p_order,coalesce(p_code,''),p_kind,p_delta,next_balance,p_note);
  RETURN next_balance;
END;
$$;

CREATE FUNCTION tiyin_finance.guard_write() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user <> (
    SELECT pg_get_userbyid(p.proowner) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='tiyin_finance' AND p.proname='lock_business'
  ) THEN
    IF TG_TABLE_NAME <> 'clients' OR TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'Use transactional bonus functions' USING ERRCODE='42501'; END IF;
    IF TG_OP = 'INSERT' THEN
      IF coalesce(NEW.bonus_balance,0) <> 0 OR NEW.bonus_expires_at IS NOT NULL
      THEN RAISE EXCEPTION 'Use transactional bonus functions' USING ERRCODE='42501'; END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.bonus_balance IS DISTINCT FROM OLD.bonus_balance OR NEW.bonus_expires_at IS DISTINCT FROM OLD.bonus_expires_at
      THEN RAISE EXCEPTION 'Use transactional bonus functions' USING ERRCODE='42501'; END IF;
    ELSE
      IF coalesce(OLD.bonus_balance,0) <> 0 THEN
        RAISE EXCEPTION 'Use transactional bonus functions' USING ERRCODE='42501';
      END IF;
    END IF;
  END IF;
  IF TG_OP='TRUNCATE' THEN RETURN NULL; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_bonus_balance BEFORE INSERT OR UPDATE OF bonus_balance,bonus_expires_at OR DELETE
ON public.clients FOR EACH ROW EXECUTE FUNCTION tiyin_finance.guard_write();
CREATE TRIGGER guard_bonus_ledger BEFORE INSERT OR UPDATE OR DELETE
ON public.cashback_transactions FOR EACH ROW EXECUTE FUNCTION tiyin_finance.guard_write();
CREATE TRIGGER guard_bonus_balance_truncate BEFORE TRUNCATE ON public.clients
FOR EACH STATEMENT EXECUTE FUNCTION tiyin_finance.guard_write();
CREATE TRIGGER guard_bonus_ledger_truncate BEFORE TRUNCATE ON public.cashback_transactions
FOR EACH STATEMENT EXECUTE FUNCTION tiyin_finance.guard_write();


CREATE TABLE tiyin_finance.manual_requests (
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  request_id uuid NOT NULL, client_id uuid NOT NULL, mode text NOT NULL, amount integer NOT NULL,
  note text NOT NULL, balance_after integer NOT NULL,
  PRIMARY KEY (business_id,request_id)
);

CREATE FUNCTION public.adjust_client_bonus(p_business uuid,p_client uuid,p_request uuid,p_mode text,p_amount integer,p_note text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE prior tiyin_finance.manual_requests; c public.clients; delta integer; result integer;
BEGIN
  IF p_mode IS NULL OR p_mode NOT IN ('add','deduct') OR coalesce(p_amount,0)<1 OR p_request IS NULL THEN
    RAISE EXCEPTION 'Укажите корректную сумму бонусов и ключ операции';
  END IF;
  PERFORM tiyin_finance.lock_business(p_business);
  SELECT * INTO prior FROM tiyin_finance.manual_requests WHERE business_id=p_business AND request_id=p_request;
  IF FOUND THEN
    IF (prior.client_id,prior.mode,prior.amount,prior.note) IS DISTINCT FROM (p_client,p_mode,p_amount,p_note)
    THEN RAISE EXCEPTION 'Ключ операции уже использован'; END IF;
    RETURN prior.balance_after;
  END IF;
  SELECT * INTO c FROM public.clients WHERE business_id=p_business AND id=p_client FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Клиент не найден'; END IF;
  IF p_mode='deduct' AND tiyin_finance.balance(c,NULL)=0 THEN RAISE EXCEPTION 'У клиента сейчас 0 ₸ бонусов'; END IF;
  delta := CASE WHEN p_mode='add' THEN p_amount ELSE -least(p_amount,tiyin_finance.balance(c,NULL)) END;
  result := tiyin_finance.post(p_business,p_client,NULL,'','manual_' || p_mode,delta,NULL,p_note);
  INSERT INTO tiyin_finance.manual_requests VALUES(p_business,p_request,p_client,p_mode,p_amount,p_note,result);
  RETURN result;
END;
$$;

CREATE FUNCTION public.settle_order_bonus(p_business uuid,p_order uuid,p_action text,p_client uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.orders; b public.businesses; c public.clients; earned integer:=0; welcome integer:=0;
  refunded integer:=0; invoice boolean; empty_result jsonb:='{"awarded":0,"welcomeAwarded":0,"refunded":0}';
BEGIN
  IF p_action NOT IN ('award','refund') OR p_action IS NULL THEN RAISE EXCEPTION 'Invalid bonus action'; END IF;
  PERFORM tiyin_finance.lock_business(p_business);
  SELECT * INTO o FROM public.orders WHERE id=p_order AND business_id=p_business FOR UPDATE;
  IF NOT FOUND THEN RETURN empty_result; END IF;
  IF p_action='refund' THEN
    IF o.payment_status='paid' OR o.status IS DISTINCT FROM 'cancelled' OR o.cashback_refunded_at IS NOT NULL
      OR o.client_id IS NULL OR coalesce(o.bonus_spent,0)<=0 THEN RETURN empty_result; END IF;
    IF EXISTS(SELECT 1 FROM public.cashback_transactions WHERE business_id=p_business AND order_id=p_order AND type='refund')
    THEN RETURN empty_result; END IF;
    PERFORM tiyin_finance.post(p_business,o.client_id,o.id,o.order_code,'refund',o.bonus_spent,NULL,
      'Возврат бонусов при отмене ' || coalesce(o.order_code,'заказа'));
    UPDATE public.orders SET cashback_refunded_at=now() WHERE id=o.id AND business_id=p_business;
    RETURN jsonb_build_object('refunded',o.bonus_spent);
  END IF;

  IF o.payment_status IS DISTINCT FROM 'paid' OR o.cashback_awarded_at IS NOT NULL THEN RETURN empty_result; END IF;
  IF EXISTS(SELECT 1 FROM public.cashback_transactions WHERE business_id=p_business AND order_id=p_order AND type IN ('earn','welcome'))
  THEN RETURN empty_result; END IF;
  SELECT * INTO STRICT b FROM public.businesses WHERE id=p_business;
  invoice := upper(o.order_code) LIKE 'INV-%';
  IF b.cashback_enabled AND (NOT invoice OR b.invoice_cashback_enabled IS DISTINCT FROM false) THEN
    SELECT * INTO c FROM public.clients WHERE business_id=p_business AND id IN (p_client,o.client_id)
      ORDER BY (id IS DISTINCT FROM p_client),id LIMIT 1 FOR UPDATE;
    IF FOUND THEN
      earned := CASE WHEN o.bonus_earned>0 THEN o.bonus_earned ELSE floor(greatest(0,coalesce(o.total_price,0))::numeric
        * least(100,greatest(0,coalesce(b.cashback_percent,5)))/100) END;
      IF earned>0 THEN
        PERFORM tiyin_finance.post(p_business,c.id,o.id,o.order_code,'earn',earned,b.cashback_expire_days,'Кэшбэк '||trim_scale(least(100,greatest(0,coalesce(b.cashback_percent,5))))||'% за заказ '||o.order_code);
      END IF;
      IF b.cashback_welcome_bonus>0 AND NOT EXISTS (
        SELECT 1 FROM public.cashback_transactions WHERE business_id=p_business AND client_id=c.id AND type='welcome'
      ) THEN
        welcome := b.cashback_welcome_bonus;
        PERFORM tiyin_finance.post(p_business,c.id,o.id,o.order_code,'welcome',welcome,
          CASE WHEN earned=0 THEN b.cashback_expire_days END,'Приветственный бонус за 1-й оплаченный заказ '||o.order_code);
      END IF;
      UPDATE public.clients SET
        bonus_balance=CASE WHEN earned+welcome=0 THEN tiyin_finance.balance(c,b.cashback_expire_days) ELSE bonus_balance END,
        bonus_expires_at=CASE WHEN b.cashback_expire_days>0 THEN clock_timestamp()+make_interval(secs=>b.cashback_expire_days*86400.0) END
        WHERE business_id=p_business AND id=c.id;
      UPDATE public.orders SET client_id=c.id, bonus_earned=earned+welcome WHERE business_id=p_business AND id=o.id;
      IF invoice THEN UPDATE public.business_invoices SET bonus_earned=earned+welcome WHERE business_id=p_business AND code=o.order_code; END IF;
    END IF;
  END IF;
  UPDATE public.orders SET cashback_awarded_at=now() WHERE business_id=p_business AND id=o.id;
  RETURN jsonb_build_object('awarded',earned,'welcomeAwarded',welcome);
END;
$$;

CREATE FUNCTION public.prepare_invoice_bonus_order(
  p_business uuid,p_invoice uuid,p_client uuid,p_use_bonus boolean,p_order jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE i public.business_invoices; b public.businesses; d public.orders; o public.orders;
  c public.clients; subtotal integer; spent integer; earned integer; enabled boolean;
BEGIN
  PERFORM tiyin_finance.lock_business(p_business);
  SELECT * INTO STRICT i FROM public.business_invoices WHERE id=p_invoice AND business_id=p_business FOR UPDATE;
  IF i.payment_status='paid' THEN RAISE EXCEPTION 'Счёт уже оплачен'; END IF;
  SELECT * INTO STRICT b FROM public.businesses WHERE id=p_business;
  d := jsonb_populate_record(NULL::public.orders,p_order);
  subtotal := greatest(0,coalesce(i.amount,0)+coalesce(d.delivery_fee,0));
  SELECT * INTO o FROM public.orders WHERE business_id=p_business
    AND ((i.order_id IS NOT NULL AND id=i.order_id)
      OR (i.order_id IS NULL AND order_code=i.code AND source='invoice'))
    ORDER BY created_at,id LIMIT 1 FOR UPDATE;
  IF i.order_id IS NOT NULL AND o.id IS NULL THEN RAISE EXCEPTION 'Invalid invoice order'; END IF;
  IF o.payment_status='paid' THEN RAISE EXCEPTION 'Счёт уже оплачен'; END IF;

  spent := greatest(0,coalesce(i.bonus_spent,0));
  -- Recognize a previously posted spend even if the legacy invoice update was interrupted.
  spent := greatest(spent, coalesce((SELECT -sum(t.amount) FROM public.cashback_transactions t
    WHERE t.business_id=p_business AND t.order_id=o.id AND t.type='spend'),0));
  IF o.cashback_refunded_at IS NOT NULL THEN RAISE EXCEPTION 'Бонусы по этому счёту уже возвращены'; END IF;
  SELECT * INTO c FROM public.clients WHERE business_id=p_business
    AND id=CASE WHEN spent>0 THEN coalesce(o.client_id,i.client_id) ELSE p_client END FOR UPDATE;
  IF NOT FOUND AND (p_client IS NOT NULL OR spent>0) THEN RAISE EXCEPTION 'Клиент не найден'; END IF;

  enabled := b.cashback_enabled AND coalesce(i.cashback_enabled,b.invoice_cashback_enabled IS DISTINCT FROM false);
  IF spent=0 AND enabled AND p_use_bonus AND c.id IS NOT NULL THEN
    spent := least(tiyin_finance.balance(c,b.cashback_expire_days),subtotal,
      floor(subtotal::numeric*least(100,greatest(0,coalesce(b.cashback_max_redeem_percent,50)))/100));
  END IF;
  d.total_price := greatest(0,subtotal-spent);
  earned := CASE WHEN enabled THEN floor(d.total_price::numeric*least(100,greatest(0,coalesce(b.cashback_percent,5)))/100) ELSE 0 END;

  IF o.id IS NULL THEN
    INSERT INTO public.orders (business_id,order_code,client_id,client_name,client_phone,comment,items,total_price,
      bonus_spent,bonus_earned,status,source,payment_method,payment_provider,payment_status,delivery_method,delivery_fee,delivery_address)
    VALUES (p_business,i.code,c.id,d.client_name,d.client_phone,d.comment,
      jsonb_build_array(jsonb_build_object('name',i.title,'price',i.amount,'quantity',1)),d.total_price,
      spent,earned,'new','invoice',d.payment_method,d.payment_provider,'unpaid',d.delivery_method,d.delivery_fee,d.delivery_address)
    RETURNING * INTO o;
  ELSE
    UPDATE public.orders SET client_id=c.id,client_name=d.client_name,client_phone=d.client_phone,comment=d.comment,
      total_price=d.total_price,bonus_spent=spent,bonus_earned=earned,payment_method=d.payment_method,payment_provider=d.payment_provider,
      delivery_method=d.delivery_method,delivery_fee=d.delivery_fee,delivery_address=d.delivery_address
    WHERE business_id=p_business AND id=o.id;
  END IF;

  IF spent>0 AND coalesce(i.bonus_spent,0)=0 AND NOT EXISTS (
    SELECT 1 FROM public.cashback_transactions WHERE business_id=p_business AND order_id=o.id AND type='spend'
  ) THEN
    PERFORM tiyin_finance.post(p_business,c.id,o.id,i.code,'spend',-spent,b.cashback_expire_days,'Списано при оплате '||i.code);
  END IF;
  IF i.client_id IS NULL AND c.id IS NOT NULL AND d.client_phone NOT IN ('','Не указан') THEN
    UPDATE public.clients SET orders_count=coalesce(orders_count,0)+1,total_spent=coalesce(total_spent,0)+d.total_price,
      last_order_at=now() WHERE id=c.id AND business_id=p_business;
  END IF;
  UPDATE public.business_invoices SET order_id=o.id,client_id=c.id,client_phone=d.client_phone,
    payment_provider=d.payment_provider,delivery_method=d.delivery_method,delivery_fee=d.delivery_fee,
    delivery_address=d.delivery_address,bonus_spent=spent,bonus_earned=earned WHERE business_id=p_business AND id=i.id;
  RETURN jsonb_build_object('orderId',o.id,'totalPrice',d.total_price,'bonusSpent',spent,'bonusEarned',earned);
END;
$$;

CREATE FUNCTION tiyin_finance.phone_key(p_phone text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN digits ~ '^[78]7[0-9]{9}$' THEN right(digits,10)
    WHEN digits ~ '^7[0-9]{9}$' THEN digits ELSE pg_catalog.btrim(p_phone) END
  FROM (SELECT regexp_replace(p_phone,'[^0-9]','','g') AS digits) AS cleaned;
$$;

CREATE FUNCTION public.merge_bonus_clients(p_business uuid,p_phone text)
RETURNS public.clients LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE primary_client public.clients; candidate public.clients; total_bonus bigint:=0;
  total_orders bigint:=0; summed_spent bigint:=0; best_name text;
BEGIN
  PERFORM tiyin_finance.lock_business(p_business);
  FOR candidate IN SELECT * FROM public.clients WHERE business_id=p_business
    AND tiyin_finance.phone_key(phone)=tiyin_finance.phone_key(p_phone)
    ORDER BY bonus_balance DESC NULLS LAST,(name IS NULL OR name='' OR name LIKE 'Клиент%'),id FOR UPDATE
  LOOP
    IF primary_client.id IS NULL THEN
      primary_client:=candidate;
      best_name:=coalesce(nullif(candidate.name,''),'Клиент');
    ELSE
      IF candidate.name<>'' AND candidate.name NOT LIKE 'Клиент%' AND best_name LIKE 'Клиент%' THEN best_name:=candidate.name; END IF;
      UPDATE public.cashback_transactions SET client_id=primary_client.id WHERE business_id=p_business AND client_id=candidate.id;
      UPDATE public.orders SET client_id=primary_client.id WHERE business_id=p_business AND client_id=candidate.id;
      UPDATE public.business_invoices SET client_id=primary_client.id WHERE business_id=p_business AND client_id=candidate.id;
      DELETE FROM public.clients WHERE business_id=p_business AND id=candidate.id;
    END IF;
    total_bonus:=total_bonus+greatest(0,coalesce(candidate.bonus_balance,0));
    total_orders:=total_orders+coalesce(candidate.orders_count,0);
    summed_spent:=summed_spent+coalesce(candidate.total_spent,0);
  END LOOP;
  IF primary_client.id IS NOT NULL THEN
    -- Existing ledger entries follow the client; consolidation does not mint a new movement.
    UPDATE public.clients SET phone=p_phone,name=best_name,orders_count=total_orders,total_spent=summed_spent,
      bonus_balance=total_bonus WHERE business_id=p_business AND id=primary_client.id
      RETURNING * INTO primary_client;
  END IF;
  RETURN primary_client;
END;
$$;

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
      balance := tiyin_finance.balance(client,shop.cashback_expire_days);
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


ALTER FUNCTION public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid) OWNER TO CURRENT_USER;
REVOKE ALL ON FUNCTION public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid),
  public.adjust_client_bonus(uuid,uuid,uuid,text,integer,text),
  public.settle_order_bonus(uuid,uuid,text,uuid),
  public.prepare_invoice_bonus_order(uuid,uuid,uuid,boolean,jsonb),
  public.merge_bonus_clients(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid),
  public.adjust_client_bonus(uuid,uuid,uuid,text,integer,text),
  public.settle_order_bonus(uuid,uuid,text,uuid),
  public.prepare_invoice_bonus_order(uuid,uuid,uuid,boolean,jsonb),
  public.merge_bonus_clients(uuid,text) TO service_role;
DO $$
DECLARE app_role name; target regprocedure;
BEGIN
  FOR target IN SELECT oid::regprocedure FROM pg_proc WHERE pronamespace='public'::regnamespace
    AND proname IN ('create_order_with_access','adjust_client_bonus','settle_order_bonus',
      'prepare_invoice_bonus_order','merge_bonus_clients')
  LOOP
    FOREACH app_role IN ARRAY ARRAY['anon','authenticated']::name[] LOOP
      IF has_function_privilege(app_role,target,'EXECUTE') THEN
        RAISE EXCEPTION 'Unexpected inherited finance privileges for %', app_role;
      END IF;
    END LOOP;
  END LOOP;
END;
$$;
COMMIT;
