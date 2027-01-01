-- Apply after delivery_own_workspace.sql and secure order outbox.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.delivery_add_app_pickup(p_actor uuid,p_business uuid,p_point jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE point_id uuid; v_address text := btrim(p_point->>'address'); v_city text := btrim(p_point->>'city');
  v_lat double precision := (p_point->>'lat')::double precision;
  v_lng double precision := (p_point->>'lng')::double precision;
  v_entrance text := btrim(p_point->>'entrance');
  v_phone text := btrim(p_point->>'phone'); v_note text := btrim(p_point->>'comment');
BEGIN
  PERFORM FROM public.businesses WHERE id=p_business AND owner_id=p_actor AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF jsonb_typeof(p_point) IS DISTINCT FROM 'object' OR p_point - ARRAY['address','city','lat','lng','phone','comment','entrance'] <> '{}'
    OR coalesce(length(v_address),0) NOT BETWEEN 1 AND 300 OR coalesce(length(v_city),0) NOT BETWEEN 1 AND 80
    OR v_address ~ '[<>[:cntrl:]]' OR v_city ~ '[<>[:cntrl:]]'
    OR coalesce(length(v_phone),0)>32 OR coalesce(v_phone,'') !~ '^[0-9+(). -]*$'
    OR coalesce(length(v_entrance),0)>180 OR v_entrance ~ '[<>[:cntrl:]]'
    OR coalesce(length(v_note),0)>500 OR v_note ~ '[<>[:cntrl:]]'
    OR (v_lat IS NULL) <> (v_lng IS NULL) OR v_lat NOT BETWEEN -90 AND 90 OR v_lng NOT BETWEEN -180 AND 180
  THEN RAISE invalid_parameter_value; END IF;
  -- Reuse an exact point. Changing an address never edits a point shared by another app.
  SELECT p.id INTO point_id FROM public.delivery_pickup_points p
    WHERE p.business_id=p_business AND (p.address,p.city,p.lat,p.lng,p.phone,p.comment,p.entrance)
      IS NOT DISTINCT FROM (v_address,v_city,v_lat,v_lng,coalesce(v_phone,''),coalesce(v_note,''),coalesce(v_entrance,''))
    ORDER BY p.is_default DESC,p.id LIMIT 1;
  IF FOUND THEN RETURN point_id; END IF;
  INSERT INTO public.delivery_pickup_points(business_id,address,city,lat,lng,phone,comment,entrance)
    VALUES(p_business,v_address,v_city,v_lat,v_lng,coalesce(v_phone,''),coalesce(v_note,''),coalesce(v_entrance,'')) RETURNING id INTO point_id;
  RETURN point_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.delivery_effective_config(p_business uuid,p_app uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
SELECT jsonb_build_object(
  'pointId',p.id,
  'pointRevision',p.revision,
  'pickup',jsonb_build_object(
    'address',coalesce(nullif(p.address,''),nullif(b.delivery_pickup_address,''),b.address,''),
    'city',coalesce(nullif(p.city,''),nullif(b.city,''),'Алматы'),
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
    'price',coalesce(CASE WHEN s.settings ? 'courierPrice'
      THEN nullif(s.settings->'courierPrice', 'null'::jsonb) ELSE s.settings->'price' END,to_jsonb(b.delivery_fixed_price),'0'),
    'minimum',coalesce(CASE WHEN s.settings ? 'courierMinimum'
      THEN nullif(s.settings->'courierMinimum', 'null'::jsonb) ELSE s.settings->'minimum' END,to_jsonb(b.delivery_min_order),'null'),
    'free',coalesce(CASE WHEN s.settings ? 'courierFree'
      THEN nullif(s.settings->'courierFree', 'null'::jsonb) ELSE s.settings->'free' END,to_jsonb(b.delivery_free_from),'null')))
FROM public.businesses b
LEFT JOIN tiyin_apps.services s ON s.business_id=b.id AND s.app_id=p_app AND s.service='delivery'
LEFT JOIN public.delivery_pickup_points p ON p.business_id=b.id AND (
  p.id::text=lower(s.settings->>'pickupPoint') OR (s.settings->>'pickupPoint' IS NULL AND p.is_default))
WHERE b.id=p_business;
$$;

GRANT EXECUTE ON FUNCTION public.delivery_effective_config(uuid,uuid) TO service_role;

-- Extend the installed delivery fields without replacing the APPS management function.
DO $patch$
DECLARE src text;
  write_keys constant text := $pattern$(group_name\s*=\s*'delivery'\s+and\s+v\s*-\s*array\s*\[\s*'pickup'\s*,\s*'courier'\s*,\s*'yandex'\s*,\s*'mode'\s*,\s*'price'\s*,\s*'free'\s*,\s*'minimum'\s*,\s*'address'\s*,\s*'pickupPoint')\s*\]$pattern$;
  read_keys constant text := $pattern$(service\s*=\s*'delivery'\s+and\s+f\.key\s+in\s*\(\s*'pickup'\s*,\s*'courier'\s*,\s*'yandex'\s*,\s*'address'\s*,\s*'mode'\s*,\s*'price'\s*,\s*'minimum'\s*,\s*'free'\s*,\s*'pickupPoint')\s*\)\s+and\s+jsonb_typeof\(f\.value\)\s+in\s*\(\s*'boolean'\s*,\s*'number'\s*,\s*'string'\s*\)$pattern$;
  cap_check constant text := $pattern$if\s+caps\s*->>\s*k\s+not\s+in\s*\(\s*'ready'\s*,\s*'test'\s*\)\s+then$pattern$;
BEGIN
  src := pg_get_functiondef('public.tiyin_apps_management(uuid,text,uuid,jsonb)'::regprocedure);
  IF (SELECT count(*) FROM regexp_matches(src,write_keys,'g'))<>1
    OR (SELECT count(*) FROM regexp_matches(src,read_keys,'g'))<>1
    OR (SELECT count(*) FROM regexp_matches(src,cap_check,'g'))<>1
    OR strpos(src,'''courierPrice''')<>0
  THEN RAISE EXCEPTION 'Installed APPS delivery configuration differs; review before applying'; END IF;
  src := regexp_replace(src,write_keys,$replacement$\1,'courierPrice','courierFree','courierMinimum']$replacement$);
  src := regexp_replace(src,read_keys,$replacement$\1,'courierPrice','courierFree','courierMinimum')
    and (jsonb_typeof(f.value) in ('boolean','number','string')
      or (f.key in ('courierPrice','courierFree','courierMinimum') and jsonb_typeof(f.value)='null'))$replacement$);

  -- An existing Yandex flag must survive an edit even if its provider is currently unavailable.
  src := regexp_replace(src,cap_check,$replacement$if caps->>k not in ('ready','test') and not (
    group_name='delivery' and k='yandex' and exists (
      select from tiyin_apps.services old
      where old.business_id=b and old.app_id=p_id and old.service='delivery'
        and old.settings->'yandex'='true'::jsonb
    )
  ) then$replacement$);
  EXECUTE src;
END
$patch$;

UPDATE public.businesses SET courier_dispatch_mode='manual' WHERE courier_dispatch_mode='auto';
ALTER TABLE public.businesses ADD CONSTRAINT businesses_manual_own_courier
  CHECK (courier_dispatch_mode IS DISTINCT FROM 'auto');

-- A previous app instance may still enqueue from a request started before the switch.
-- Keep checkout successful and record that the automatic task was retired.
CREATE FUNCTION public.retire_automatic_own_assignment() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  NEW.state := 'failed';
  NEW.claim_token := NULL;
  NEW.lease_until := NULL;
  NEW.last_result := 'manual_assignment_required';
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;
CREATE TRIGGER retire_automatic_own_assignment BEFORE INSERT ON public.tiyin_outbox
  FOR EACH ROW WHEN (NEW.kind='assign_courier') EXECUTE FUNCTION public.retire_automatic_own_assignment();
REVOKE ALL ON FUNCTION public.retire_automatic_own_assignment() FROM PUBLIC, anon, authenticated;

-- Lock queued jobs against the existing transactional assignment RPC. Finished deliveries and their notifications stay as they are.
UPDATE public.tiyin_outbox SET state='failed', claim_token=NULL, lease_until=NULL,
  last_result='manual_assignment_required', updated_at=clock_timestamp()
WHERE kind='assign_courier' AND state IN ('pending','running');

NOTIFY pgrst, 'reload schema';
COMMIT;
