-- Own-courier release. Requires the APPS management/runtime SQL; leaves legacy provider tables untouched.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.delivery_pickup_points (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_default boolean NOT NULL DEFAULT false,
  address text NOT NULL,
  lat double precision,
  lng double precision,
  phone text NOT NULL DEFAULT '',
  entrance text NOT NULL DEFAULT '',
  comment text NOT NULL DEFAULT '',
  revision integer NOT NULL DEFAULT 0,
  PRIMARY KEY (business_id,id)
);
CREATE UNIQUE INDEX delivery_pickup_default_per_business ON public.delivery_pickup_points (business_id) WHERE is_default;
ALTER TABLE public.delivery_pickup_points ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.delivery_pickup_points FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.delivery_pickup_points TO service_role;

INSERT INTO public.delivery_pickup_points (business_id,is_default,address,lat,lng,phone,entrance,comment)
SELECT id,true,coalesce(CASE WHEN nullif(btrim(delivery_pickup_address),'') IS NOT NULL THEN delivery_pickup_address END,address,''),
  delivery_pickup_lat,delivery_pickup_lng,coalesce(CASE WHEN nullif(btrim(delivery_pickup_phone),'') IS NOT NULL THEN delivery_pickup_phone END,phone,''),
  coalesce(delivery_pickup_entrance,''),coalesce(delivery_pickup_comment,'')
FROM public.businesses
WHERE nullif(btrim(delivery_pickup_address),'') IS NOT NULL OR nullif(btrim(address),'') IS NOT NULL
  OR delivery_pickup_lat IS NOT NULL OR delivery_pickup_lng IS NOT NULL
  OR nullif(delivery_pickup_phone,'') IS NOT NULL OR nullif(delivery_pickup_comment,'') IS NOT NULL
  OR nullif(delivery_pickup_entrance,'') IS NOT NULL;

CREATE FUNCTION public.delivery_save_pickup_point(
  p_actor uuid, p_business uuid, p_id uuid, p_revision integer, p_address text,
  p_lat double precision, p_lng double precision, p_phone text
) RETURNS public.delivery_pickup_points
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE point public.delivery_pickup_points;
BEGIN
  PERFORM FROM public.businesses WHERE id=p_business AND owner_id=p_actor AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF coalesce(length(btrim(p_address)),0) NOT BETWEEN 1 AND 300 OR p_address ~ '[<>[:cntrl:]]'
    OR p_phone IS NULL OR length(btrim(p_phone)) > 32 OR p_phone !~ '^[0-9+(). -]*$'
    OR (p_lat IS NULL) <> (p_lng IS NULL) OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180
  THEN RAISE invalid_parameter_value; END IF;
  IF p_id IS NULL THEN
    IF p_revision IS NOT NULL THEN RAISE invalid_parameter_value; END IF;
    INSERT INTO public.delivery_pickup_points(business_id,is_default,address,lat,lng,phone)
      VALUES (p_business,
        NOT EXISTS (SELECT FROM public.delivery_pickup_points WHERE business_id=p_business AND is_default),
        btrim(p_address),p_lat,p_lng,btrim(p_phone)) RETURNING * INTO point;
    RETURN point;
  END IF;

  SELECT * INTO point FROM public.delivery_pickup_points WHERE business_id=p_business AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE no_data_found; END IF;
  IF point.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Pickup point changed' USING ERRCODE='P4090'; END IF;
  UPDATE public.delivery_pickup_points SET address=btrim(p_address),lat=p_lat,lng=p_lng,
    phone=btrim(p_phone),revision=revision+1 WHERE business_id=p_business AND id=p_id RETURNING * INTO point;
  RETURN point;
END;
$$;

CREATE FUNCTION tiyin_apps.delivery_check_pickup_point() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.service='delivery' AND NEW.settings ? 'pickupPoint' THEN
    IF pg_catalog.jsonb_typeof(NEW.settings->'pickupPoint') IS DISTINCT FROM 'string'
      OR NOT EXISTS (
        SELECT FROM public.delivery_pickup_points p WHERE p.business_id=NEW.business_id
          AND p.id::text=lower(NEW.settings->>'pickupPoint') AND nullif(btrim(p.address),'') IS NOT NULL
      )
    THEN RAISE EXCEPTION 'Pickup point unavailable' USING ERRCODE='P4220'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER delivery_check_pickup_point BEFORE INSERT OR UPDATE OF settings,business_id,service
  ON tiyin_apps.services FOR EACH ROW EXECUTE FUNCTION tiyin_apps.delivery_check_pickup_point();

-- Extend only the existing delivery key allowlists, including installed variants of the profile section.
DO $patch$
DECLARE src text;
  write_keys constant text := '''pickup'',''courier'',''yandex'',''mode'',''price'',''free'',''minimum'',''address''';
  read_keys constant text := '''pickup'',''courier'',''yandex'',''address'',''mode'',''price'',''minimum'',''free''';
BEGIN
  src := replace(pg_get_functiondef('public.tiyin_apps_management(uuid,text,uuid,jsonb)'::regprocedure),chr(13),'');
  IF strpos(src, 'group_name=''delivery''')=0 OR strpos(src, 'service=''delivery''')=0 OR
     (length(src)-length(replace(src,write_keys,'')))/length(write_keys)<>1 OR
     (length(src)-length(replace(src,read_keys,'')))/length(read_keys)<>1 OR strpos(src,'''pickupPoint''')<>0
  THEN RAISE EXCEPTION 'Installed APPS management delivery allowlists differ; review before applying'; END IF;
  EXECUTE replace(replace(src,write_keys,write_keys||',''pickupPoint'''),read_keys,read_keys||',''pickupPoint''');
END
$patch$;

CREATE TABLE public.order_delivery_terms (
  business_id uuid NOT NULL,
  order_id uuid NOT NULL,
  source text NOT NULL,
  app_id uuid,
  point_id uuid,
  pickup jsonb NOT NULL CHECK (jsonb_typeof(pickup)='object'),
  conditions jsonb NOT NULL CHECK (jsonb_typeof(conditions)='object'),
  method text NOT NULL,
  fee integer NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (business_id,order_id),
  FOREIGN KEY (business_id,order_id) REFERENCES public.orders(business_id,id) ON DELETE CASCADE,
  FOREIGN KEY (business_id,app_id) REFERENCES tiyin_apps.apps(business_id,id),
  FOREIGN KEY (business_id,point_id) REFERENCES public.delivery_pickup_points(business_id,id)
);
CREATE INDEX order_delivery_terms_app_idx ON public.order_delivery_terms (business_id,app_id);
CREATE INDEX order_delivery_terms_pickup_idx ON public.order_delivery_terms (business_id,point_id);
ALTER TABLE public.order_delivery_terms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_delivery_terms FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.order_delivery_terms TO service_role;

-- Rate settings have a single source: the existing app service over the existing business defaults.
CREATE FUNCTION public.delivery_effective_config(p_business uuid,p_app uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
SELECT jsonb_build_object(
  'pointId',p.id,
  'pointRevision',p.revision,
  'pickup',jsonb_build_object(
    'address',coalesce(nullif(p.address,''),nullif(b.delivery_pickup_address,''),b.address,''),
    'city',coalesce(nullif(b.city,''),'Алматы'),
    'lat',CASE WHEN p.id IS NULL THEN b.delivery_pickup_lat ELSE p.lat END,
    'lng',CASE WHEN p.id IS NULL THEN b.delivery_pickup_lng ELSE p.lng END,
    'phone',coalesce(p.phone,nullif(b.delivery_pickup_phone,''),b.phone,''),
    'entrance',coalesce(p.entrance,b.delivery_pickup_entrance,''),
    'comment',coalesce(p.comment,b.delivery_pickup_comment,''),'name',coalesce(b.name,'')),
  'customerPickup',coalesce(
    CASE WHEN nullif(s.settings->>'pickupPoint','') IS NULL THEN nullif(s.settings->>'address','') END,
    nullif(p.address,''),nullif(b.delivery_pickup_address,''),b.address,''),
  'conditions',jsonb_build_object(
    'mode',coalesce(s.settings->>'mode',b.delivery_pricing_mode,'fixed'),
    'price',coalesce(s.settings->'price',to_jsonb(b.delivery_fixed_price),'0'),
    'minimum',coalesce(s.settings->'minimum',to_jsonb(b.delivery_min_order),'null'),
    'free',coalesce(s.settings->'free',to_jsonb(b.delivery_free_from),'null')))
FROM public.businesses b
LEFT JOIN tiyin_apps.services s ON s.business_id=b.id AND s.app_id=p_app AND s.service='delivery'
LEFT JOIN public.delivery_pickup_points p ON p.business_id=b.id AND (
  p.id::text=lower(s.settings->>'pickupPoint') OR (s.settings->>'pickupPoint' IS NULL AND p.is_default))
WHERE b.id=p_business;
$$;

CREATE FUNCTION tiyin_runtime_api.delivery_checkout_config(p_business uuid,p_app uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE cfg jsonb;
BEGIN
  PERFORM FROM public.businesses WHERE id=p_business AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  PERFORM FROM tiyin_apps.apps WHERE business_id=p_business AND id=p_app AND NOT legacy FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  cfg := public.delivery_effective_config(p_business,p_app);
  PERFORM FROM public.delivery_pickup_points WHERE business_id=p_business AND id=(cfg->>'pointId')::uuid FOR SHARE;
  -- Read again under the row locks, so the quote and order capture use the same point revision.
  cfg := public.delivery_effective_config(p_business,p_app);
  RETURN jsonb_build_object('pointId',cfg->'pointId','pointRevision',cfg->'pointRevision',
    'customerPickup',cfg->'customerPickup');
END;
$$;

CREATE FUNCTION public.delivery_capture_terms(p_business uuid,p_order uuid,p_app uuid,p_source text,p_replace boolean)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE o public.orders; cfg jsonb;
BEGIN
  SELECT * INTO STRICT o FROM public.orders WHERE business_id=p_business AND id=p_order;
  IF coalesce(o.delivery_method,'') NOT IN ('Доставка курьером','Самовывоз') THEN RETURN; END IF;
  cfg := public.delivery_effective_config(p_business,p_app);
  INSERT INTO public.order_delivery_terms AS t (business_id,order_id,source,app_id,point_id,pickup,conditions,method,fee)
  VALUES (p_business,p_order,p_source,p_app,(cfg->>'pointId')::uuid,
    jsonb_build_object('customerAddress',cfg->>'customerPickup') || (cfg->'pickup'),cfg->'conditions',
    coalesce(o.delivery_method,''),coalesce(o.delivery_fee,0))
  ON CONFLICT (business_id,order_id) DO UPDATE SET source=excluded.source,app_id=excluded.app_id,
    point_id=excluded.point_id,pickup=excluded.pickup,conditions=excluded.conditions,
    method=excluded.method,fee=excluded.fee,captured_at=clock_timestamp()
  WHERE p_replace AND t.app_id IS NULL;
END;
$$;

CREATE FUNCTION public.delivery_capture_order() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.source IS DISTINCT FROM 'invoice' OR OLD.payment_status='paid' OR
       (NEW.delivery_method,NEW.delivery_address,NEW.delivery_fee) IS NOT DISTINCT FROM
       (OLD.delivery_method,OLD.delivery_address,OLD.delivery_fee)
    THEN RETURN NEW; END IF;
    IF EXISTS (SELECT FROM public.deliveries WHERE business_id=NEW.business_id AND order_id=NEW.id
      AND provider='own_courier' AND status NOT IN ('cancelled','failed'))
    THEN RETURN NEW; END IF;
  END IF;
  PERFORM public.delivery_capture_terms(NEW.business_id,NEW.id,NULL,
    CASE WHEN NEW.source='invoice' THEN 'tiyin_pay' ELSE coalesce(nullif(NEW.source,''),'manual') END,
    TG_OP='UPDATE');
  RETURN NEW;
END;
$$;
CREATE TRIGGER delivery_capture_order AFTER INSERT OR UPDATE OF delivery_method,delivery_address,delivery_fee ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.delivery_capture_order();

CREATE FUNCTION tiyin_apps.delivery_capture_origin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.delivery_capture_terms(NEW.business_id,NEW.order_id,NEW.app_id,NEW.channel,true);
  RETURN NEW;
END;
$$;
CREATE TRIGGER delivery_capture_origin AFTER INSERT ON tiyin_apps.order_origins
  FOR EACH ROW EXECUTE FUNCTION tiyin_apps.delivery_capture_origin();

REVOKE ALL ON FUNCTION tiyin_apps.delivery_check_pickup_point(),
  public.delivery_effective_config(uuid,uuid),public.delivery_capture_terms(uuid,uuid,uuid,text,boolean),
  public.delivery_capture_order(),tiyin_apps.delivery_capture_origin()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.delivery_save_pickup_point(uuid,uuid,uuid,integer,text,double precision,double precision,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delivery_save_pickup_point(uuid,uuid,uuid,integer,text,double precision,double precision,text)
  TO service_role;
REVOKE ALL ON FUNCTION tiyin_runtime_api.delivery_checkout_config(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION tiyin_runtime_api.delivery_checkout_config(uuid,uuid) TO tiyin_runtime;

COMMIT;
