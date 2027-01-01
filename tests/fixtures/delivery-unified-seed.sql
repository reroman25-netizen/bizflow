INSERT INTO public.businesses (id,owner_id,name,slug,city,address,delivery_pickup_address,delivery_pickup_lat,delivery_pickup_lng,delivery_api_enabled)
VALUES ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Titan · тест','titan-test','Алматы','Абая, 44','Алматы, Абая, 44',43.238,76.889,true),
       ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','Другой бизнес · тест','other-test','Алматы','Сатпаева, 4','Алматы, Сатпаева, 4',43.240,76.920,false);
INSERT INTO tiyin_apps.apps(id,business_id,name)
VALUES ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Titan Oil'),
       ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Titan Parts'),
       ('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','Отдельная витрина');
INSERT INTO public.delivery_pickup_points(business_id,id,is_default,address,city,lat,lng,phone,comment)
VALUES ('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',true,'Алматы, Абая, 44','Алматы',43.238,76.889,'+77000000001','Забор у входа'),
       ('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000002',false,'Алматы, Толе би, 90','Алматы',43.252,76.936,'+77000000002','Со стороны склада'),
       ('10000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000003',true,'Алматы, Сатпаева, 4','Алматы',43.240,76.920,'+77000000003','Отдельная точка');
INSERT INTO tiyin_apps.services(business_id,app_id,service,enabled,settings)
VALUES ('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','delivery',true,'{"pickup":true,"courier":true,"yandex":false,"mode":"fixed","price":500,"free":8000,"minimum":2000,"pickupPoint":"40000000-0000-4000-8000-000000000001"}'),
       ('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002','delivery',true,'{"pickup":true,"courier":true,"yandex":false,"mode":"fixed","price":1000,"free":12000,"minimum":4000,"pickupPoint":"40000000-0000-4000-8000-000000000002"}');
INSERT INTO public.business_couriers(id,business_id,name,phone,courier_verified_at,last_lat,last_lng)
VALUES ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Алихан · тест','+77000000010',now(),43.244,76.918),
       ('50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Айнур · тест','+77000000011',now(),43.243,76.902);
INSERT INTO public.orders(id,business_id,source,delivery_method,delivery_address,delivery_fee,order_code,client_name,total_price,payment_status,status)
SELECT ('60000000-0000-4000-8000-00000000000'||i)::uuid,
       '10000000-0000-4000-8000-000000000001','web',
       CASE WHEN i=5 THEN 'Яндекс Доставка' ELSE 'Доставка курьером' END,
       'Алматы, тестовый адрес '||i,CASE WHEN i=2 THEN 1000 ELSE 500 END,
       'T-'||(100+i),'Тестовый покупатель '||i,10000,'paid',
       CASE WHEN i=4 THEN 'done' WHEN i=3 THEN 'in_progress' ELSE 'new' END
FROM generate_series(1,5) i;
INSERT INTO tiyin_apps.order_origins(business_id,order_id,app_id,channel)
SELECT '10000000-0000-4000-8000-000000000001',('60000000-0000-4000-8000-00000000000'||i)::uuid,
       CASE WHEN i=2 OR i=4 THEN '30000000-0000-4000-8000-000000000002'::uuid ELSE '30000000-0000-4000-8000-000000000001'::uuid END,'pwa'
FROM generate_series(1,5) i;
INSERT INTO public.deliveries(business_id,order_id,provider,status,courier_id,courier_name,courier_payout,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,delivered_at)
VALUES ('10000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000003','own_courier','picked_up','50000000-0000-4000-8000-000000000001','Алихан · тест',800,'Алматы, Абая, 44',43.238,76.889,'Тестовый адрес 3',43.250,76.927,null),
       ('10000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000004','own_courier','delivered','50000000-0000-4000-8000-000000000002','Айнур · тест',1000,'Алматы, Толе би, 90',43.252,76.936,'Тестовый адрес 4',43.244,76.918,now()),
       ('10000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000005','yandex','queued',null,null,0,'Точка Яндекса',43.241,76.910,'Тестовый адрес 5',43.244,76.918,null);

-- Synthetic TIYIN PAY delivery and earlier orders for the live dispatcher overview.
INSERT INTO public.orders(id,business_id,source,delivery_method,delivery_address,delivery_fee,order_code,client_name,total_price,payment_status,status,created_at)
VALUES ('60000000-0000-4000-8000-000000000045','10000000-0000-4000-8000-000000000001','invoice',
  'Доставка курьером','ул. Гаухар Ана, 36',850,'T-145','Тестовый покупатель',12000,'paid','done',now()-interval '15 minutes')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.deliveries(id,business_id,order_id,provider,status,courier_id,courier_name,courier_payout,pickup_address,dropoff_address,delivered_at)
VALUES ('61000000-0000-4000-8000-000000000045','10000000-0000-4000-8000-000000000001',
  '60000000-0000-4000-8000-000000000045','own_courier','delivered','50000000-0000-4000-8000-000000000002','Айнур · тест',
  850,'Алматы, Абая, 44','ул. Гаухар Ана, 36',now()-interval '5 minutes')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.orders(id,business_id,source,delivery_method,delivery_address,delivery_fee,order_code,client_name,total_price,payment_status,status,created_at)
SELECT ('60000000-0000-4000-8000-0000000000'||i)::uuid,
       '10000000-0000-4000-8000-000000000001','web','Доставка курьером','Тестовый адрес',500,
       'T-'||(100+i),'Тестовый покупатель',10000,'paid','done',
       ((date_trunc('day',now() AT TIME ZONE 'Asia/Almaty') - (i % 5) * interval '1 day') AT TIME ZONE 'Asia/Almaty')
          + (i % 10) * interval '1 hour'
FROM generate_series(50,74) i
ON CONFLICT (id) DO NOTHING;
