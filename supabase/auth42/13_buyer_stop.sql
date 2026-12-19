-- Stop requests first. Preserve confirmed registrations and all business data.
begin;
revoke all on function public.tiyin_buyer44 from public,anon,authenticated,service_role;
update tiyin_auth.sessions set revoked_at=clock_timestamp()
 where preview43 and scope='storefront' and revoked_at is null;
commit;
