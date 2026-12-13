-- Run only after switching off TIYIN_APP_V1 on every instance.
-- Retain consent, settings and links. No tables or data are dropped.
begin;
revoke execute on function public.consumer_v1(uuid,text,uuid,uuid,text,text) from service_role;
notify pgrst,'reload schema';
commit;
