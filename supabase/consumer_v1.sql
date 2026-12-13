begin;
create schema tiyin_app;
revoke all on schema tiyin_app from public,anon,authenticated;
grant usage on schema tiyin_app to service_role;
create table tiyin_app.settings (
 actor uuid primary key references auth.users on delete cascade,
 rev bigint not null, prefs jsonb not null check (octet_length(prefs::text)<=24576)
);
create table tiyin_app.catalog (
 shop uuid primary key references public.businesses(id) on delete cascade,
 proprietor uuid not null, published boolean not null, changed timestamptz not null default now()
);
create table tiyin_app.claims (
 actor uuid references auth.users on delete cascade,
 shop uuid references public.businesses(id) on delete cascade,
 proprietor uuid not null, digest text not null unique, expires timestamptz not null,
 primary key(actor,shop)
);
create table tiyin_app.links (
 client uuid primary key references public.clients(id) on delete cascade,
 shop uuid references public.businesses(id) on delete cascade,
 actor uuid references auth.users on delete cascade, proprietor uuid not null,
 linked timestamptz not null default now(), unique(actor,shop)
);
alter table tiyin_app.settings enable row level security;
alter table tiyin_app.catalog enable row level security;
alter table tiyin_app.claims enable row level security;
alter table tiyin_app.links enable row level security;
revoke all on all tables in schema tiyin_app from public,anon,authenticated;
grant select,insert,update,delete on all tables in schema tiyin_app to service_role;

create function public.consumer_v1(uid uuid, op text, shop_id uuid default null,
 customer uuid default null, hash_code text default null, payload text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare who uuid; version bigint; body jsonb; proprietor_id uuid;
begin
 if op='read' then
  return jsonb_build_object(
   'listed',coalesce((select jsonb_agg(b.id) from tiyin_app.catalog p join public.businesses b
     on b.id=p.shop and b.owner_id=p.proprietor where p.published and b.is_active),'[]'),
   'chats',coalesce((select jsonb_agg(jsonb_build_object('business_id',t.business_id,
       'snippet',r.snippet,'updated_at',r.updated_at,'unread',r.unread) order by r.updated_at desc)
     from (select business_id,id from public.connect_threads
       where uid is not null and scope='customer' and subject='user:'||uid::text
       order by updated_at desc limit 50) t
     cross join lateral public.connect_list_threads(t.business_id,'customer','user:'||uid::text,null) r
     where r.id=t.id and r.scope='customer'),'[]'),
   'settings',(select to_jsonb(s)-'actor' from tiyin_app.settings s where actor=uid),
   'links',coalesce((select jsonb_agg(jsonb_build_object('business_id',l.shop,'bonus_balance',c.bonus_balance,'bonus_expires_at',c.bonus_expires_at))
     from tiyin_app.links l join public.clients c on c.id=l.client and c.business_id=l.shop and c.user_id is null
     join public.businesses b on b.id=l.shop and b.owner_id=l.proprietor and b.is_active
     where l.actor=uid),'[]'));
 end if;
 if uid is null then return null; end if;
 if op='save' then
  body:=payload::jsonb;
  version:=(body->>'rev')::bigint;
  if version=0 then
   insert into tiyin_app.settings values(uid,1,body->'prefs') on conflict do nothing;
  else
   update tiyin_app.settings set prefs=body->'prefs',rev=rev+1 where actor=uid and rev=version;
  end if;
  if found then return jsonb_build_object('rev',version+1); end if;
  return null;
 end if;
 if op='unlink' then
  delete from tiyin_app.claims where actor=uid and shop=shop_id;
  delete from tiyin_app.links where actor=uid and shop=shop_id;
  return jsonb_build_object('ok',true);
 end if;
 select owner_id into proprietor_id from public.businesses where id=shop_id and is_active for share;
 if proprietor_id is null then return null; end if;
 if op='issue' then
  perform 1 from tiyin_app.catalog where shop=shop_id and proprietor=proprietor_id and published for share;
  if not found
    or exists(select from public.clients where business_id=shop_id and user_id=uid)
    then return null; end if;
  insert into tiyin_app.claims values(uid,shop_id,proprietor_id,hash_code,now()+interval '5 minutes')
    on conflict(actor,shop) do update set proprietor=excluded.proprietor,digest=excluded.digest,expires=excluded.expires;
  return jsonb_build_object('ok',true);
 end if;
 if proprietor_id<>uid then return null; end if;
 if op='publish' then
  insert into tiyin_app.catalog values(shop_id,uid,payload::boolean,now())
    on conflict(shop) do update set proprietor=uid,published=excluded.published,changed=now();
  if not payload::boolean then delete from tiyin_app.claims where shop=shop_id; end if;
 end if;
 if op in ('status','publish') then
  return jsonb_build_object('published',exists(select from tiyin_app.catalog where shop=shop_id and proprietor=uid and published),
  'linked',exists(select from tiyin_app.links where shop=shop_id and client=customer));
 end if;
 if op='remove' then
  delete from tiyin_app.links where shop=shop_id and client=customer;
  return jsonb_build_object('linked',false);
 end if;
 if op='confirm' then
  perform 1 from tiyin_app.catalog where shop=shop_id and proprietor=uid and published for share;
  if not found then return null; end if;
  perform 1 from public.clients where business_id=shop_id and id=customer and user_id is null for update;
  if not found then return null; end if;
  delete from tiyin_app.claims where shop=shop_id and proprietor=uid and digest=hash_code and expires>clock_timestamp() returning actor into who;
  if who is null or exists(select from public.clients where business_id=shop_id and user_id=who) then return null; end if;
  insert into tiyin_app.links(client,shop,actor,proprietor) values(customer,shop_id,who,uid) on conflict do nothing;
  if found then return jsonb_build_object('linked',true); end if;
 end if;
 return null;
end $$;
revoke all on function public.consumer_v1(uuid,text,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.consumer_v1(uuid,text,uuid,uuid,text,text) to service_role;
notify pgrst,'reload schema';
commit;
