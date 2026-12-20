-- Stop new orders without deleting receipts, origins, ledger, or history.
begin;
set local lock_timeout='5s';
delete from tiyin_apps.purchase_gate;
commit;
