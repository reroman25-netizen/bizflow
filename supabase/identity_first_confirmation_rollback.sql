-- Owner only. Close new registrations and pending first confirmations first.
-- Previously discarded password hashes are intentionally not recoverable.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP TRIGGER tiyin_first_confirmation ON auth.users;
DROP FUNCTION tiyin_confirmation.discard_unverified_password();
DROP SCHEMA tiyin_confirmation;
COMMIT;
