# Moments viewer reactions and seven-day expiry

## Delivered

- Activity keeps its seen-viewer list and places each viewer's current reaction beside their name. Viewers without a reaction remain listed. Unseen recipients remain hidden. Long names can truncate without displacing the reaction.
- Audience copy now says 7 days.
- Applied hosted migration moments_seven_day_visibility, version 20261106061459, to the app's configured Supabase project aanlrvuwtmunkbmejoeg. Local filename matches the recorded remote version.
- Changed only the publish expiry expression in private.moments_api from 48 hours to 7 days. Compared the deployed function before/after and confirmed exact equality after that one replacement, preserving authorization, operations, search path, idempotency and all other logic.
- Extended the three currently live posts to seven days after their original publication time. Verified active_count=3 and seven_day_active_count=3. Already expired archives, deleted posts and pending uploads were excluded from the backfill. Existing feed, access and widget queries enforce expires_at, so their window follows the server change.

## Validation

- TypeScript passed; Moments regressions 28 passed. Added seen-viewer/reaction pairing and hidden-unseen-recipient regression coverage.
- Actual hosted DB query confirmed the new publish expression and all current active expiry durations. No fake user posts were published for testing.
- Security advisors reviewed: private tables retain intentional deny-by-default RLS, and the broader project reports anonymous-access/password-protection notices. This migration adds no policies or grants and preserves the deployed API except for its TTL expression.
- Mock UI flow opened own Moments, then Activity; Olivia and Noah's reactions appeared beside their names, and Amelia remained visible without a reaction. Screenshot .codex-audit/moment-viewer-reactions.jpg. Mock data is not live activity data or native-device proof.
- Metro source proof .codex-audit/seven-day-source-proof.json checks 27 exact sources. Expo remains exp://192.168.1.217:8083.

The seven-day database change is live. Native S25 visual QA remains separate from the mock UI check.
