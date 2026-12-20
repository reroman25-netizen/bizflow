-- Quiesce new PWA traffic first. Preserve order attribution, grants, sessions of other products and ledger.
begin;
set local lock_timeout='5s';
delete from tiyin_apps.purchase_gate;
revoke usage on schema tiyin_runtime_api from tiyin_runtime;
update tiyin_auth.sessions set revoked_at=clock_timestamp()
 where scope='storefront' and preview43 and revoked_at is null;
commit;
