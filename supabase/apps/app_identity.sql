-- Add application identity fields to the existing profile RPC, without changing
-- its owner check, optimistic revision, service settings, or execution grants.
-- Published apps keep reading their existing design until a profile color is set.
-- Legacy business manifests keep reading their original business fields.
begin;
set local lock_timeout = '2s';

do $$
declare
  source text;
  -- Match SQL tokens independently of the line breaks used by Supabase.
  writable_keys constant text := $keys$\mv\s*-\s*array\s*\[\s*'name'\s*,\s*'shop'\s*,\s*'description'\s*,\s*'phone'\s*,\s*'address'\s*,\s*'hours'\s*,\s*'telegram'\s*,\s*'instagram'\s*,\s*'whatsapp'\s*,\s*'logo'\s*\]$keys$;
  readable_keys constant text := $keys$\mf\.key\s+in\s*\(\s*'description'\s*,\s*'address'\s*,\s*'phone'\s*,\s*'hours'\s*,\s*'telegram'\s*,\s*'instagram'\s*,\s*'whatsapp'\s*,\s*'logo'\s*\)$keys$;
  profile_update constant text := $update$\mapp\.settings\s*:=\s*app\.settings\s*\|\|\s*jsonb_build_object\s*\(\s*'shop'\s*,\s*v\s*->\s*'shop'\s*,\s*'profile'\s*,\s*v\s*-\s*'name'\s*-\s*'shop'\s*\)\s*;$update$;
  profile_check constant text := $check$\mor\s+jsonb_typeof\s*\(\s*v\s*->\s*'shop'\s*\)\s+is\s+distinct\s+from\s+'boolean'$check$;
  marker record;
begin
  source := pg_get_functiondef(to_regprocedure('public.tiyin_apps_management(uuid,text,uuid,jsonb)'));
  if source is null then
    raise exception 'Existing TIYIN Apps management function is required';
  end if;
  if position($check$when v ? 'brandColor'$check$ in source) > 0 then
    return;
  end if;
  for marker in select * from (values
    ('writable profile keys', writable_keys),
    ('readable profile keys', readable_keys),
    ('profile assignment', profile_update),
    ('shop validation', profile_check)
  ) as anchors(label, pattern)
  loop
    if regexp_count(source, marker.pattern, 1, 'i') <> 1 then
      raise exception 'Unexpected TIYIN Apps management function: %', marker.label;
    end if;
  end loop;

  source := regexp_replace(source, writable_keys,
    $keys$v-array['name','shop','description','phone','address','hours','telegram','instagram','whatsapp','logo','pwaIcon','pwaShortName','brandColor']$keys$, 'i');
  source := regexp_replace(source, readable_keys,
    $keys$(\& or (p_args->'identity' = 'true'::jsonb and f.key in ('pwaIcon','pwaShortName','brandColor')))$keys$, 'i');
  source := regexp_replace(source, profile_update,
    $update$if p_action='configure' and p_args->'identity' is distinct from 'true'::jsonb then
    v:=v||coalesce((select jsonb_object_agg(f.key,f.value)
      from jsonb_each(app.settings->'profile') f
      where f.key in ('pwaIcon','pwaShortName','brandColor')), '{}');
   end if;
   \&$update$, 'i');
  source := regexp_replace(source, profile_check,
    $check$or (case when v ? 'brandColor' then coalesce(v->>'brandColor','') !~ '^#[[:xdigit:]]{6}$' else false end)
   or (v ? 'pwaShortName' and coalesce(length(btrim(v->>'pwaShortName')),0) not between 1 and 12)
   \&$check$, 'i');
  execute source;
end
$$;
commit;
