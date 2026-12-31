-- Add application identity fields to the existing profile RPC, without changing
-- its owner check, optimistic revision, service settings, or execution grants.
-- Published apps keep reading their existing design until a profile color is set.
-- Legacy business manifests keep reading their original business fields.
begin;
set local lock_timeout = '2s';

do $$
declare
  source text;
  writable_keys constant text := $keys$v-array['name','shop','description','phone','address','hours','telegram','instagram','whatsapp','logo']$keys$;
  readable_keys constant text := $keys$f.key in ('description','address','phone','hours','telegram','instagram','whatsapp','logo')$keys$;
  profile_update constant text := $update$app.settings:=app.settings||jsonb_build_object('shop',v->'shop','profile',v-'name'-'shop');$update$;
  profile_check constant text := $check$or jsonb_typeof(v->'shop') is distinct from 'boolean'$check$;
begin
  source := pg_get_functiondef(to_regprocedure('public.tiyin_apps_management(uuid,text,uuid,jsonb)'));
  if source is null then
    raise exception 'Existing TIYIN Apps management function is required';
  end if;
  if position($check$when v ? 'brandColor'$check$ in source) > 0 then
    return;
  end if;
  if position(writable_keys in source) = 0 or position(readable_keys in source) = 0
    or position(profile_check in source) = 0 or position(profile_update in source) = 0 then
    raise exception 'Unexpected TIYIN Apps management function; review its installed definition';
  end if;

  source := replace(source, writable_keys,
    $keys$v-array['name','shop','description','phone','address','hours','telegram','instagram','whatsapp','logo','pwaIcon','pwaShortName','brandColor']$keys$);
  source := replace(source, readable_keys,
    $keys$(f.key in ('description','address','phone','hours','telegram','instagram','whatsapp','logo')
   or (p_args->'identity' = 'true'::jsonb and f.key in ('pwaIcon','pwaShortName','brandColor')))$keys$);
  source := replace(source, profile_update,
    $update$if p_action='configure' and p_args->'identity' is distinct from 'true'::jsonb then
    v:=v||coalesce((select jsonb_object_agg(f.key,f.value)
      from jsonb_each(app.settings->'profile') f
      where f.key in ('pwaIcon','pwaShortName','brandColor')), '{}');
   end if;
   app.settings:=app.settings||jsonb_build_object('shop',v->'shop','profile',v-'name'-'shop');$update$);
  source := replace(source, profile_check,
    $check$or (case when v ? 'brandColor' then coalesce(v->>'brandColor','') !~ '^#[[:xdigit:]]{6}$' else false end)
   or (v ? 'pwaShortName' and coalesce(length(btrim(v->>'pwaShortName')),0) not between 1 and 12)
   or jsonb_typeof(v->'shop') is distinct from 'boolean'$check$);
  execute source;
end
$$;
commit;
