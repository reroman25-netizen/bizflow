-- Only after stopping the new release and blocking the legacy courier API and webhook.
-- This removes the new auth state. Telegram IDs stay for reconciliation and must
-- not be treated as verified by a previous release. Re-enroll after reapplying.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '5min';
DROP FUNCTION public.claim_courier_invite(text,text,text);
DROP FUNCTION public.confirm_courier_invite(uuid,uuid,text);
ALTER TABLE public.business_couriers
  DROP CONSTRAINT courier_invite_pair,
  DROP CONSTRAINT courier_pending_pair,
  DROP CONSTRAINT courier_verified_binding,
  DROP COLUMN courier_invite_hash,
  DROP COLUMN courier_invite_expires_at,
  DROP COLUMN courier_pending_telegram_id,
  DROP COLUMN courier_confirmation_hash,
  DROP COLUMN courier_verified_at,
  DROP COLUMN courier_auth_version;
NOTIFY pgrst, 'reload schema';
COMMIT;
