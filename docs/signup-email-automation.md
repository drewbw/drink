# DRINK2 signup email alerts

Configured on 18 October 2026 (Pacific/Auckland). Recipient: `wycherleydrew@gmail.com`.

## Current state

The server trigger, private outbox, authenticated Edge Function and one-minute retry job are installed. **Automatic delivery is disabled until the email provider and a verified sender are configured.** The authenticated worker health check reported `providerConfigured: false` and `senderConfigured: false`.

The database has 31 registered accounts and 9 anonymous guests. Registered-account alerts exclude anonymous guests. Converting an anonymous guest to a permanent account queues one alert. Profile edits, subsequent logins and restoring a previously registered account do not queue another signup alert. Soft/hard account deletion adjusts the current registered-user count. Hard deletion also removes its queued personal data.

The initial 31 registered accounts were recorded as already seen; installing the automation does not email historical signups. Each new alert stores the name, email, handle, New Zealand timestamp and count at registration. Count updates are serialized, and the outbox stores each account's signup once.

## Delivery and verification

Migration: `20261017210403_signup_email_outbox.sql`. Edge Function: `drink2-signup-email`, deployed version 2. Cron job: `drink2-signup-email-delivery`.

Signups persist the alert transactionally and wake the worker through `pg_net`. Network dispatch failures do not block signup. Cron retries the queue every minute when delivery is enabled. A worker lease prevents overlapping batches; provider calls are spaced, transient errors back off and `Retry-After` is respected. The original message body and idempotency key are retained for retries. Automatic retries stop 20 hours after the first attempt, within [Resend's 24-hour idempotency window](https://resend.com/docs/dashboard/emails/idempotency-keys). Failed jobs remain available for review. Sent/failed outbox records expire after 30 days; the account-ID deduplication registry remains.

All three tables are private with RLS and no application-role access. Worker RPCs are restricted to `service_role`. The HTTP worker uses a private 256-bit callback token stored in Vault and verified through a service-only RPC. `verify_jwt = false` is intentional: the callback token is not a Supabase JWT, and the handler performs its own authentication. Requests without that token or with an incorrect token returned HTTP 401. No mail API key is stored in app code, migrations, or Git.

Verification passed:

- 16 worker regressions and strict TypeScript checking for the worker handler.
- Live rollback SQL checks for registrations, guest upgrades, profile edits, account restoration/deletion, count snapshots, service-role restrictions, private callback authentication, leases, frozen retry bodies, backoff, test messages and expired retry windows.
- All 118 existing app production regressions.
- After database tests: actual and cached registered counts both 31; no test accounts or queued test messages remained.
- Security advisors report 36 existing warnings and one informational group. The informational group includes intentionally private, RLS-protected tables without client policies ([advisory](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy)). Existing warnings include [anonymous-session policies](https://supabase.com/docs/guides/database/database-advisors?queryGroups=lint&lint=0012_auth_allow_anonymous_sign_ins) and [password protection configuration](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

Run local checks with:

```powershell
node scripts/signup-email-regressions.cjs
npx --no-install tsc --ignoreConfig --noEmit --strict --skipLibCheck --target ES2022 --module NodeNext --moduleResolution NodeNext --lib 'ES2022,DOM' supabase/functions/drink2-signup-email/handler.ts
npm run test:production
```

Execute `scripts/signup-email-regressions.sql` through an administrator database connection; its fixtures roll back.

## Test email already sent

A clearly labelled preview test was sent through connected Gmail to `wycherleydrew@gmail.com`. Subject: `[TEST] DRINK2 — new signup alert`. Gmail message ID: `1a14bb00fc9bc03a`. The message is present in the recipient's inbox and shows the fictional `DRINK2 Test User` with the real count of 31. It explicitly states that no account was created and automatic server delivery is not yet enabled. This verifies the preview email, **not the Resend delivery path**.

## Finish configuration

1. Store a mail-sending [Resend API key](https://resend.com/api-keys) as `RESEND_API_KEY` in [Supabase Edge Function secrets](https://supabase.com/dashboard/project/aanlrvuwtmunkbmejoeg/functions/secrets). Do not put the key in chat, Git, app configuration or SQL logs.
2. Supply a sender address on a domain verified with that Resend account. Configure it while keeping automatic delivery disabled:

```sql
update private.drink2_signup_email_state
set mail_from = 'DRINK2 <signups@YOUR_VERIFIED_DOMAIN>', enabled = false
where singleton;

select private.dispatch_signup_email_worker('health');
```

Inspect the private health response (it contains configuration booleans, not API keys):

```sql
select status_code, content, error_msg
from net._http_response
where id = (select last_request_id from private.drink2_signup_email_state);
```

Send a test through the actual outbox/Resend path. It uses the existing registered-user count and creates no account:

```sql
select private.dispatch_signup_email_worker('test', private.queue_signup_test_email());

select id, status, provider_id, last_error, total_users
from private.drink2_signup_email_jobs
where kind = 'test'
order by occurred_at desc limit 1;
```

Confirm the real test email before enabling production delivery. A `sent` outbox state means the provider accepted it; inbox arrival must be checked separately. Enable only after a successful recent test for the configured sender:

```sql
update private.drink2_signup_email_state s set enabled = true
where singleton and mail_from is not null and exists (
  select 1 from private.drink2_signup_email_jobs j
  where j.kind='test' and j.status='sent' and j.provider_id is not null
    and j.payload->>'from'=s.mail_from and j.sent_at>now()-interval '1 day'
);
select private.dispatch_signup_email_worker();
```

No new Android release is required: the automation runs on the server and covers existing installed app versions.
