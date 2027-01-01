-- Apply after delivery_own_courier_pickup.sql. This migration touches only the own-courier path.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.delivery_pickup_points ADD COLUMN city text;

CREATE FUNCTION public.delivery_add_app_pickup(p_actor uuid,p_business uuid,p_point jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE point_id uuid; v_address text := btrim(p_point->>'address'); v_city text := btrim(p_point->>'city');
  v_lat double precision := (p_point->>'lat')::double precision;
  v_lng double precision := (p_point->>'lng')::double precision;
  v_phone text := btrim(p_point->>'phone'); v_note text := btrim(p_point->>'comment');
BEGIN
  PERFORM FROM public.businesses WHERE id=p_business AND owner_id=p_actor AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF jsonb_typeof(p_point) IS DISTINCT FROM 'object' OR p_point - ARRAY['address','city','lat','lng','phone','comment'] <> '{}'
    OR coalesce(length(v_address),0) NOT BETWEEN 1 AND 300 OR coalesce(length(v_city),0) NOT BETWEEN 1 AND 80
    OR v_address ~ '[<>[:cntrl:]]' OR v_city ~ '[<>[:cntrl:]]'
    OR coalesce(length(v_phone),0)>32 OR coalesce(v_phone,'') !~ '^[0-9+(). -]*$'
    OR coalesce(length(v_note),0)>500 OR v_note ~ '[<>[:cntrl:]]'
    OR (v_lat IS NULL) <> (v_lng IS NULL) OR v_lat NOT BETWEEN -90 AND 90 OR v_lng NOT BETWEEN -180 AND 180
  THEN RAISE invalid_parameter_value; END IF;
  -- Reuse an exact point. Changing an address never edits a point shared by another app.
  SELECT p.id INTO point_id FROM public.delivery_pickup_points p
    WHERE p.business_id=p_business AND (p.address,p.city,p.lat,p.lng,p.phone,p.comment)
      IS NOT DISTINCT FROM (v_address,v_city,v_lat,v_lng,coalesce(v_phone,''),coalesce(v_note,''))
    ORDER BY p.is_default DESC,p.id LIMIT 1;
  IF FOUND THEN RETURN point_id; END IF;
  INSERT INTO public.delivery_pickup_points(business_id,address,city,lat,lng,phone,comment)
    VALUES(p_business,v_address,v_city,v_lat,v_lng,coalesce(v_phone,''),coalesce(v_note,'')) RETURNING id INTO point_id;
  RETURN point_id;
END;
$$;

DO $patch$
DECLARE src text;
  anchor constant text := '   insert into tiyin_apps.services(business_id,app_id,service,enabled,settings)';
  addition constant text := $body$
   if group_name='delivery' and p_args ? 'pickupDetails' then
    v:=jsonb_set(v,'{pickupPoint}',to_jsonb(public.delivery_add_app_pickup(p_actor,b,p_args->'pickupDetails')),true);
   end if;
$body$;
BEGIN
  src:=pg_get_functiondef('public.tiyin_apps_management(uuid,text,uuid,jsonb)'::regprocedure);
  IF strpos(src,anchor)=0 OR strpos(src,'''pickupPoint''')=0 OR strpos(src,'delivery_add_app_pickup')<>0
  THEN RAISE EXCEPTION 'Installed APPS management pickup configuration differs'; END IF;
  EXECUTE replace(src,anchor,addition||anchor);
  src:=pg_get_functiondef('public.delivery_effective_config(uuid,uuid)'::regprocedure);
  IF strpos(src,'''city'',coalesce(nullif(b.city,'''')')=0 THEN RAISE EXCEPTION 'Installed pickup resolver differs'; END IF;
  EXECUTE replace(src,'''city'',coalesce(nullif(b.city,'''')','''city'',coalesce(nullif(p.city,''''),nullif(b.city,'''')');
END;
$patch$;

-- The background assigner must target the same partial unique index as manual assignment.
DO $outbox$
DECLARE src text; old_target constant text := 'ON CONFLICT (order_id) DO NOTHING';
  new_target constant text := 'ON CONFLICT (order_id) WHERE status NOT IN (''cancelled'',''failed'') DO NOTHING';
BEGIN
  src := pg_get_functiondef('public.save_outbox_courier_assignment(uuid,uuid,uuid,jsonb,jsonb)'::regprocedure);
  IF strpos(src, '''own_courier''')=0 OR (strpos(src,old_target)=0 AND strpos(src,new_target)=0)
  THEN RAISE EXCEPTION 'Installed courier outbox differs'; END IF;
  EXECUTE 'EXPLAIN INSERT INTO public.deliveries (business_id,order_id,status)
    VALUES(NULL,NULL,''request_sent'') ' || new_target;
  IF strpos(src,old_target)>0 THEN EXECUTE replace(src,old_target,new_target); END IF;
END;
$outbox$;

CREATE FUNCTION public.delivery_own_workspace(p_business uuid,p_app uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF p_app IS NOT NULL AND NOT EXISTS (
    SELECT FROM tiyin_apps.apps WHERE business_id=p_business AND id=p_app AND NOT legacy
  ) THEN RAISE no_data_found; END IF;
  WITH applications AS (
    SELECT a.id,a.name,coalesce(s.settings->'courier'='true'::jsonb,false) AS connected
      FROM tiyin_apps.apps a LEFT JOIN tiyin_apps.services s ON s.business_id=a.business_id
        AND s.app_id=a.id AND s.service='delivery'
      WHERE a.business_id=p_business AND NOT a.legacy
  ), scoped AS (
    SELECT o.id,o.business_id,o.order_code,o.client_name,o.client_phone,o.delivery_method,o.delivery_address,
      o.comment,o.total_price,o.payment_method,o.payment_status,o.status,o.items,o.created_at,
      coalesce(t.app_id,r.app_id) AS delivery_app,
      coalesce(t.source,r.channel,CASE WHEN o.source='invoice' THEN 'tiyin_pay' ELSE o.source END) AS delivery_source,
      t.pickup AS order_pickup
    FROM public.orders o
    LEFT JOIN public.order_delivery_terms t ON (t.business_id,t.order_id)=(o.business_id,o.id)
    LEFT JOIN tiyin_apps.order_origins r ON (r.business_id,r.order_id)=(o.business_id,o.id)
    WHERE o.business_id=p_business
      AND (p_app IS NULL OR coalesce(t.app_id,r.app_id)=p_app)
  ), pending AS (
    SELECT o.* FROM scoped o WHERE o.delivery_method='Доставка курьером' AND o.status IN ('new','in_progress')
      AND NOT EXISTS (SELECT FROM public.deliveries d WHERE d.order_id=o.id AND d.status NOT IN ('cancelled','failed'))
    ORDER BY o.created_at DESC,o.id LIMIT 100
  ), own AS (
    SELECT d.*,o.delivery_app,o.delivery_source,o.order_pickup
    FROM public.deliveries d JOIN scoped o ON o.id=d.order_id
    WHERE d.business_id=p_business AND d.provider='own_courier'
  ), needs_assignment AS (
    SELECT d.id FROM own d WHERE d.status IN ('queued','request_sent','courier_found','picked_up')
      AND NOT EXISTS (
        SELECT FROM public.business_couriers c WHERE c.business_id=p_business AND c.id=d.courier_id
          AND c.is_active AND c.courier_verified_at IS NOT NULL
      )
  ), recent AS (
    SELECT * FROM own WHERE status IN ('delivered','failed','cancelled') ORDER BY created_at DESC,id LIMIT 150
  ), listed AS (
    SELECT * FROM own WHERE status NOT IN ('delivered','failed','cancelled') UNION ALL SELECT * FROM recent
  ), source_orders AS (
    SELECT id FROM pending UNION SELECT order_id FROM listed
  )
  SELECT jsonb_build_object(
    'apps',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.name,a.id) FROM applications a),'[]'),
    'pending',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at DESC,p.id) FROM pending p),'[]'),
    'deliveries',coalesce((SELECT jsonb_agg(to_jsonb(d) ORDER BY d.created_at DESC,d.id) FROM listed d),'[]'),
    'orders',coalesce((SELECT jsonb_agg(to_jsonb(o)) FROM scoped o JOIN source_orders s USING(id)),'[]'),
    'overview',jsonb_build_object(
      'pending',(SELECT count(*) FROM scoped o WHERE o.delivery_method='Доставка курьером' AND o.status IN ('new','in_progress')
        AND NOT EXISTS (SELECT FROM public.deliveries d WHERE d.order_id=o.id AND d.status NOT IN ('cancelled','failed')))
        + (SELECT count(*) FROM needs_assignment),
      'active',(SELECT count(*) FROM own WHERE status IN ('queued','request_sent','courier_found','picked_up'))
        - (SELECT count(*) FROM needs_assignment),
      'delivered',(SELECT count(*) FROM own WHERE status='delivered'),
      'payroll',(SELECT coalesce(sum(courier_payout),0) FROM own WHERE status='delivered')
    )
  ) INTO result;
  RETURN result;
END;
$$;

CREATE FUNCTION public.delivery_own_payroll(p_business uuid,p_courier uuid,p_from timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
SELECT jsonb_build_object('count',count(*),'total',coalesce(sum(d.courier_payout),0))
FROM public.deliveries d
WHERE d.business_id=p_business AND d.provider='own_courier' AND d.status='delivered'
  AND (p_courier IS NULL OR d.courier_id=p_courier)
  AND (p_from IS NULL OR coalesce(d.delivered_at,d.created_at)>=p_from);
$$;
REVOKE ALL ON FUNCTION public.delivery_own_payroll(uuid,uuid,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delivery_own_payroll(uuid,uuid,timestamptz) TO service_role;

CREATE FUNCTION public.delivery_complete_own(p_business uuid,p_delivery uuid,p_courier uuid,p_time timestamptz)
RETURNS public.deliveries LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE completed public.deliveries;
BEGIN
  UPDATE public.deliveries d SET status='delivered',delivered_at=p_time,updated_at=p_time
  WHERE d.business_id=p_business AND d.id=p_delivery AND d.courier_id=p_courier
    AND d.provider='own_courier' AND d.status='picked_up'
    AND EXISTS (SELECT FROM public.orders o WHERE (o.business_id,o.id)=(d.business_id,d.order_id))
  RETURNING * INTO completed;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE public.business_couriers SET completed_count=coalesce(completed_count,0)+1,
    total_earned=coalesce(total_earned,0)+greatest(coalesce(completed.courier_payout,0),0)
  WHERE business_id=p_business AND id=p_courier AND is_active AND courier_verified_at IS NOT NULL;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  UPDATE public.orders SET status='done' WHERE business_id=p_business AND id=completed.order_id
    AND status NOT IN ('cancelled','done');
  RETURN completed;
END;
$$;

REVOKE ALL ON FUNCTION public.delivery_add_app_pickup(uuid,uuid,jsonb),
  public.delivery_own_workspace(uuid,uuid),public.delivery_complete_own(uuid,uuid,uuid,timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delivery_add_app_pickup(uuid,uuid,jsonb),
  public.delivery_own_workspace(uuid,uuid),public.delivery_complete_own(uuid,uuid,uuid,timestamptz) TO service_role;

COMMIT;
