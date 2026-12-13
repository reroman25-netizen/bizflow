-- Emergency only. Restores insecure legacy permissions. Isolate writes and login first.
begin;
set local lock_timeout = '5s';
lock table public.profiles in access exclusive mode;
revoke insert(id,email,full_name,role),update(full_name) on public.profiles from authenticated;
do $$
declare g record;
begin
 for g in select * from tiyin_profile_acl.previous loop
   if g.privilege_type not in ('INSERT','UPDATE','DELETE','TRUNCATE')
      or g.grantee not in (0,'anon'::regrole::oid,'authenticated'::regrole::oid)
   then raise exception 'Unexpected ACL snapshot'; end if;
   execute format('grant %s%s on public.profiles to %s%s',g.privilege_type,
     case when g.col is null then '' else format('(%I)',g.col) end,
     case when g.grantee=0 then 'PUBLIC' else quote_ident(pg_get_userbyid(g.grantee)) end,
     case when g.is_grantable then ' with grant option' else '' end);
 end loop;
end $$;
alter schema tiyin_profile_acl rename to tiyin_profile_acl_restored;
notify pgrst,'reload schema';
commit;
