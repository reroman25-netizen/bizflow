# OAuth integration fixture

For a disposable local installation only. No production keys, accounts, SMTP relay, DNS changes or remote database. Connect host ports only to 127.0.0.1. The example secrets embedded in the tests are public, synthetic fixtures. Do not use them in a deployed application.

| Service | Version | Port | Linux amd64 manifest used for extracted layers |
| --- | --- | --- | --- |
| GoTrue | v2.186.0 | 18999 | official Docker image |
| PostgreSQL | 15.8 | local socket | embedded PostgreSQL with logical WAL and wal2json 2.5 |
| PostgREST | v14.6 | 18998 | official Docker image |
| Kong | 3.9.1 | 18800 | sha256:a8fa6117fbbb6f0c59616ead2e5d86729e2179fde4edafb2d345adfa0111c9f1 |
| Storage API | v1.44.2 | 18500 | sha256:ca063b0848dd375ef7b72381bfaed670b48dd515f1fcf0924d15c35927a8325c |
| Realtime | v2.76.5 | 18400 | sha256:e1f30d9404bc9f3b78baa11f99eac6c814fca39f74c15119ee672372fc43a658 |

1. Use the isolated id186 database with anon, authenticated and service_role. Provide the auth, storage, extensions, realtime and _realtime schemas, pgcrypto and uuid-ossp. Let the pinned services run their own migrations there. Enable logical replication and the supabase_realtime publication. Use auth.uid() reading the sub of request.jwt.claims and grant schema usage to the test roles.
2. The GoTrue fixture uses the HS256 test string from ../gotrue186.mjs, admin role service_role, authenticated group and audience, issuer and external URL http://127.0.0.1:18999, site https://id.tiyin.invalid, OAuth server on, dynamic registration off, authorization path /auth/consent and autoconfirm for synthetic signups only. Name this service idauth on the internal network at port 9999. Run Kong DB-less with kong.yml, plugins cors and key-auth. Keep the admin listener off and avoid request logging. The test public key is just a Kong fixture. Only Auth traverses the gateway in this test.
3. Configure PostgREST with the same test JWT secret. The base test uses public.fixture(owner_id uuid default auth.uid(), label text) with RLS for authenticated, USING and WITH CHECK owner_id=auth.uid(), SELECT and INSERT only, and a foreign control row. Include it in the publication. Set the Storage connection search path to include storage, use the file backend, and seed the self-hosted Realtime tenant realtime-dev. Install fixture.sql once only on this disposable installation. The policy uses the owner's UUID as a synthetic company identifier. The test endpoints for Storage, PostgREST and Realtime are loopback only.
4. Run node tests/gotrue186.mjs --stack. For the expiry check start an additional identical Auth instance sharing the fixture, on 18996 with GOTRUE_JWT_EXP=10. Run node tests/gotrue186.mjs --stack --expiry. Only the short refresh goes directly to that instance. The delay accommodates validator clock tolerance. The WebSocket uses the Realtime host and x-api-key header with a synthetic token.
5. For the separate email check run mailbox.cjs on the private network as idmail. SMTP listens on 1025, expose its in-memory test inbox only on loopback 18126 to container port 1026. Start Auth on 18997 with autoconfirm off, secure email change enabled, idmail SMTP, and no external mail route. Run node tests/identity-stack/email.mjs. Stop the fixtures after testing. Never publish this inbox.

## Email OTP fixture

Use the same isolated database and API version. Install the proposed first-confirmation guard only in the disposable database. Test its rollback and reapply before running the password preservation test. Mount docs/identity/email-code.html read-only as /otp.html for mailbox.cjs, name the private container otpbox and expose its test inbox on loopback 18127. Keep the OTP template URL http://otpbox:1026/otp.html internal to the test network and exclude otpbox from HTTP proxying. Do not publish the inbox.

Run a second Auth on 18995 with autoconfirm off, Secure Email Change enabled, SMTP otpbox port 1025, max frequency 2s for the test only, confirmation and magic link pointing to that template, length 6 and TTL 300s. Run node tests/identity-stack/otp.mjs. For node tests/identity-stack/otp-expiry.mjs run an identical separate instance on 18994 with a three-second TTL. No tokens are printed.

Build the fixture with NEXT_PUBLIC_TIYIN_EMAIL_OTP=1 and the SSO fixture configuration. Run tests/sso-browser.cjs --otp and repeat without --otp for the password flow. The test uses Chromium with intercepted hosts and a simulated profile response, sending Auth requests only to the local fixture. tests/unified-id-browser.cjs checks the synthetic Google responses. The tests do not exercise production OAuth providers or iOS autofill.
