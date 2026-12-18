-- Owner only, maintenance window. Baseline secure_bonus_ledger.sql from e156861.
-- No table or data rewrites. Stop on any divergence. Re-run the read-only check after commit.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL search_path=pg_catalog;
-- Compare the exact stored UTF-8 bytes twice. Only the incoming DDL uses LF.
CREATE TEMP TABLE tiyin_rpc_guard (
 sig text PRIMARY KEY, baseline text NOT NULL, hardened text NOT NULL,
 original_oid oid UNIQUE, original_acl aclitem[]
) ON COMMIT DROP;
INSERT INTO pg_temp.tiyin_rpc_guard(sig,baseline,hardened) VALUES
 ('public.adjust_client_bonus(uuid,uuid,uuid,text,integer,text)','737d2f3d14db1885b88d37fdb575609cb59d6ef87f3d4f6b40d988964193b801','737d2f3d14db1885b88d37fdb575609cb59d6ef87f3d4f6b40d988964193b801'),
 ('public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid)','3390a68dd44fb156df0a80d50f9d5d859728b2af9f814e23b688b3e2910d2de4','22aef3e7ae38454b88ecefded6d8de4b61867a4c47c74e5638484da0a86095f2'),
 ('public.merge_bonus_clients(uuid,text)','c234d389b023ee979fe6469a03ee78ac2ce1231db1abfae7c0f4d4ae94c73eb6','34a62b5a58ae1f5af3e4325c08efa94529e63cc72f3f7cf9e645ccfdf8049df0'),
 ('public.prepare_invoice_bonus_order(uuid,uuid,uuid,boolean,jsonb)','6663622388173af5f76f0585deb5a2ec77ccf475e799b637707ef6a7632e05b8','ab091d46942d1dc1d30b816993ff149951d6dca8c3a967146ffb2f4c0c650a7e'),
 ('public.settle_order_bonus(uuid,uuid,text,uuid)','0cc0f26a8669604a40d1e9313f7561bae3bdf036ef8240b24d3bca4e9a020335','15ac178b6af9280c044f3183c32908a570fd06a482f7e87ef9cd4d6496373491');
DO $finance$
DECLARE
 f record;
 p pg_proc%ROWTYPE;
 stage text;
 expected text;
 actual text;
 issues text[];
 failures text;
 variants integer;
BEGIN
 FOREACH stage IN ARRAY ARRAY['before','after'] LOOP
  failures := '';
  IF (SELECT count(*) FROM pg_temp.tiyin_rpc_guard) <> 5 THEN
   RAISE EXCEPTION 'Finance %: expected five RPC specifications',stage;
  END IF;
  FOR f IN SELECT * FROM pg_temp.tiyin_rpc_guard ORDER BY sig LOOP
   issues := ARRAY[]::text[];
   SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure(f.sig);
   IF NOT FOUND THEN
    failures := failures || format('%s: missing signature (original OID %s); ',f.sig,f.original_oid);
    CONTINUE;
   END IF;
   SELECT count(*) INTO variants FROM pg_proc WHERE pronamespace=p.pronamespace AND proname=p.proname;
   IF variants<>1 THEN issues:=array_append(issues,format('variants=%s expected 1',variants)); END IF;
   IF p.proowner <> 'postgres'::regrole THEN issues:=array_append(issues,format('owner=%s expected postgres',p.proowner::regrole)); END IF;
   IF current_user NOT IN ('postgres','supabase_admin') OR NOT pg_has_role(current_user,p.proowner,'USAGE')
    THEN issues:=array_append(issues,format('unauthorized current_user=%s',current_user)); END IF;
   IF session_user NOT IN ('postgres','supabase_admin') OR NOT pg_has_role(session_user,p.proowner,'USAGE')
    THEN issues:=array_append(issues,format('unauthorized session_user=%s',session_user)); END IF;
   IF NOT has_schema_privilege(current_user,'public','CREATE') THEN issues:=array_append(issues,'missing CREATE on public'); END IF;
   IF NOT has_database_privilege(current_user,current_database(),'TEMP') THEN issues:=array_append(issues,'missing TEMP'); END IF;
   IF p.prolang IS DISTINCT FROM (SELECT oid FROM pg_language WHERE lanname='plpgsql')
    THEN issues:=array_append(issues,'language is not plpgsql'); END IF;
   IF NOT p.prosecdef THEN issues:=array_append(issues,'SECURITY DEFINER missing'); END IF;
   IF p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
    THEN issues:=array_append(issues,'proconfig differs from exact empty search_path'); END IF;
   IF NOT has_function_privilege('service_role',p.oid,'EXECUTE') THEN issues:=array_append(issues,'service_role missing EXECUTE'); END IF;
   IF has_function_privilege('anon',p.oid,'EXECUTE') THEN issues:=array_append(issues,'anon has EXECUTE'); END IF;
   IF has_function_privilege('authenticated',p.oid,'EXECUTE') THEN issues:=array_append(issues,'authenticated has EXECUTE'); END IF;
   IF EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      WHERE a.grantee NOT IN (p.proowner,'service_role'::regrole::oid))
    THEN issues:=array_append(issues,'unexpected ACL grantee'); END IF;
   IF stage='before' THEN
    UPDATE pg_temp.tiyin_rpc_guard SET original_oid=p.oid,original_acl=p.proacl WHERE sig=f.sig;
    expected:=f.baseline;
   ELSE
    IF p.oid IS DISTINCT FROM f.original_oid THEN issues:=array_append(issues,format('OID expected=%s actual=%s',f.original_oid,p.oid)); END IF;
    IF p.proacl IS DISTINCT FROM f.original_acl THEN issues:=array_append(issues,format('ACL expected=%s actual=%s',f.original_acl,p.proacl)); END IF;
    expected:=f.hardened;
   END IF;
   actual:=encode(sha256(convert_to(p.prosrc,'UTF8')),'hex');
   IF actual IS DISTINCT FROM expected THEN
    issues:=array_append(issues,format('prosrc SHA256 expected=%s actual=%s bytes=%s CR=%s',
      expected,actual,octet_length(convert_to(p.prosrc,'UTF8')),length(p.prosrc)-length(replace(p.prosrc,chr(13),''))));
   END IF;
   IF cardinality(issues)>0 THEN
    failures:=failures || format('%s: %s; ',f.sig,array_to_string(issues,', '));
   END IF;
  END LOOP;
  IF failures<>'' THEN
   RAISE EXCEPTION 'Finance release gate failed (%): %',stage,failures;
  END IF;
  IF stage='before' THEN
   -- Fixed statements only. Do not trim or normalize pg_proc.prosrc during verification.
   IF position(chr(13)||chr(10) in $probe$
$probe$)>0 THEN RAISE NOTICE 'Incoming finance SQL contains CRLF; writing LF bodies'; END IF;
   EXECUTE replace($ddl$CREATE OR REPLACE FUNCTION public.create_order_with_access(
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
$$;$ddl$, chr(13)||chr(10), chr(10));
   EXECUTE replace($ddl$CREATE OR REPLACE FUNCTION public.merge_bonus_clients(p_business uuid,p_phone text)
RETURNS public.clients LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE candidate public.clients; found_card public.clients;
BEGIN
  -- Compatibility lookup only. Never transfer orders, balances or links by phone.
  PERFORM tiyin_finance.lock_business(p_business);
  FOR candidate IN SELECT * FROM public.clients WHERE business_id=p_business
    AND tiyin_finance.phone_key(phone)=tiyin_finance.phone_key(p_phone)
    ORDER BY id LIMIT 2 FOR UPDATE
  LOOP
    IF found_card.id IS NOT NULL THEN
      RAISE EXCEPTION 'Ambiguous customer identity' USING ERRCODE='42501';
    END IF;
    found_card:=candidate;
  END LOOP;
  RETURN found_card;
END;
$$;$ddl$, chr(13)||chr(10), chr(10));
   EXECUTE replace($ddl$CREATE OR REPLACE FUNCTION public.prepare_invoice_bonus_order(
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
  IF o.id IS NOT NULL AND (o.source IS DISTINCT FROM 'invoice' OR o.order_code IS DISTINCT FROM i.code)
    THEN RAISE EXCEPTION 'Invoice order mismatch'; END IF;
  IF i.bonus_spent<0 THEN RAISE EXCEPTION 'Invalid invoice spend'; END IF;
  IF o.payment_status='paid' THEN RAISE EXCEPTION 'Счёт уже оплачен'; END IF;

  spent := greatest(0,coalesce(i.bonus_spent,0));
  -- Recognize a previously posted spend even if the legacy invoice update was interrupted.
  spent := greatest(spent, coalesce((SELECT -sum(t.amount) FROM public.cashback_transactions t
    WHERE t.business_id=p_business AND t.order_id=o.id AND t.type='spend'),0));
  IF o.cashback_refunded_at IS NOT NULL THEN RAISE EXCEPTION 'Бонусы по этому счёту уже возвращены'; END IF;
  -- Existing invoice/order binding wins over caller input, even on retries.
  IF i.client_id IS NOT NULL AND o.client_id IS NOT NULL AND i.client_id<>o.client_id THEN
    RAISE EXCEPTION 'Invoice client mismatch' USING ERRCODE='42501';
  END IF;
  SELECT * INTO c FROM public.clients WHERE business_id=p_business
    AND id=coalesce(o.client_id,i.client_id,CASE WHEN spent=0 THEN p_client END) FOR UPDATE;
  IF NOT FOUND AND (p_client IS NOT NULL OR spent>0) THEN RAISE EXCEPTION 'Клиент не найден'; END IF;

  enabled := b.cashback_enabled AND coalesce(i.cashback_enabled,b.invoice_cashback_enabled IS DISTINCT FROM false);
  IF spent>0 THEN
    -- Never debit again. Fail closed on a mismatched legacy ledger.
    IF EXISTS (SELECT FROM public.cashback_transactions t WHERE t.business_id=p_business
        AND t.order_id=o.id AND t.type='spend' AND t.client_id IS DISTINCT FROM c.id)
    THEN RAISE EXCEPTION 'Ledger client mismatch' USING ERRCODE='42501'; END IF;
    d.client_phone:=coalesce(o.client_phone,i.client_phone,d.client_phone);
  ELSIF enabled AND p_use_bonus THEN
    -- Server supplies verified_buyer from auth.getUser, never from the submitted body.
    IF c.id IS NULL OR p_client IS DISTINCT FROM c.id OR c.user_id IS NULL OR
       c.user_id IS DISTINCT FROM (p_order->>'verified_buyer')::uuid THEN
      RAISE EXCEPTION 'Bonus owner required' USING ERRCODE='42501';
    END IF;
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
$$;$ddl$, chr(13)||chr(10), chr(10));
   EXECUTE replace($ddl$CREATE OR REPLACE FUNCTION public.settle_order_bonus(p_business uuid,p_order uuid,p_action text,p_client uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.orders; b public.businesses; c public.clients; earned integer:=0; welcome integer:=0;
  refunded integer:=0; invoice boolean; empty_result jsonb:='{"awarded":0,"welcomeAwarded":0,"refunded":0}';
BEGIN
  IF p_action NOT IN ('award','refund') OR p_action IS NULL THEN RAISE EXCEPTION 'Invalid bonus action'; END IF;
  PERFORM tiyin_finance.lock_business(p_business);
  SELECT * INTO o FROM public.orders WHERE id=p_order AND business_id=p_business FOR UPDATE;
  IF NOT FOUND THEN RETURN empty_result; END IF;
  IF EXISTS (SELECT FROM public.cashback_transactions t WHERE t.business_id=p_business
      AND t.order_id=o.id AND t.type='spend' AND t.client_id IS DISTINCT FROM o.client_id)
  THEN RAISE EXCEPTION 'Order ledger mismatch' USING ERRCODE='42501'; END IF;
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
    -- Unassigned historical orders remain pending for verified reconciliation.
    IF o.client_id IS NULL THEN RETURN empty_result; END IF;
    IF p_client IS NOT NULL AND p_client<>o.client_id THEN
      RAISE EXCEPTION 'Order client mismatch' USING ERRCODE='42501';
    END IF;
    SELECT * INTO STRICT c FROM public.clients WHERE business_id=p_business AND id=o.client_id FOR UPDATE;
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
$$;$ddl$, chr(13)||chr(10), chr(10));
  END IF;
 END LOOP;
END $finance$;
NOTIFY pgrst,'reload schema';
COMMIT;
