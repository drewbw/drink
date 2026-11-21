# Outings retired

Outings was removed from the app on 29 October 2026.
Creation, screens, chat, recap, location tracking and map dependencies were removed.
The server rejects new Outings, hides historical records from the app, blocks
old invitations, revokes the feature APIs and stops its realtime/notification delivery.

Historical event and message data is retained. The old migrations remain as
database history; they are superseded by `20261029090111_remove_outings.sql`.
See `docs/qa/outings-removal-release.md` for validation and release boundaries.
