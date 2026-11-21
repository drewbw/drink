# Outings removal and Moments Home — 29 October 2026

Outings is retired. Creation, join copy, screens, lists, chat, recap, maps,
background tasks and resume routing were removed from the Android app.
The location, task-manager, Leaflet and WebView packages are removed.
Location permissions remain explicitly blocked in native configuration.

The three existing Outings event records and related data remain stored.
The retirement migration hides them from app queries, rejects new Outings,
blocks old join tokens/codes and revokes the Outings APIs/table access.
Realtime subscriptions and queued notifications are stopped. Normal event
creation and invitations remain available.

Moments has a Home icon in Feed, Archive and archive detail. It resets to
Home, including when the page was opened from a widget/notification.
Archive detail retains a separate close button back to the gallery.

Validation:

- TypeScript passed.
- Production regressions: 143 passed. The removed feature's 20 old tests
  were retired with its source; the remaining app suite passed.
- Moments regressions: 20 passed, including Home navigation from the widget flow.
- Android Hermes export passed.
- `scripts/outings-removal-database-regressions.sql` passed both in a
  rollback-only migration dry run and after production migration deployment.
  Tests prove new Outings are rejected, old joins fail, private APIs are
  unavailable, and a normal Party can still be created and resolved.
- Security advisor: zero ERROR findings after migration.
- Moments public/private feed and gallery database regressions also passed
  after the retirement migration, inside a rolled-back transaction.

Release completed: 1.1.0 / Android build 44, package `com.drink2.mobile`, SDK 58.
EAS build: `016f1eb5-60f2-4626-98dc-b9a701447437`.
Artifact: `release/DRINK2-1.1.0-v44-moments-no-outings.aab` (108,058,677 bytes).
SHA-256: `19541ccd89a4c0f0148b85e08150aa34ca46117413f43b32ba19d0629e9117bc`.

`release/DRINK2-v44-verification.json` records bundletool validation,
all 1,866 content entries signed, certificate continuity with v43,
location/media permission checks, native widget and animation components,
embedded Outings-code removal, Firebase resources, production channel,
and 188 unchanged source/archive hashes. SDK 58's `file:fingerprint` resource
correctly resolves to its fingerprint asset, matching EAS build metadata.

Device install, widget rendering, notification delivery, and Google Play
submission require separate verification; they are not implied by bundle checks.

The package audit reports eight advisories through Expo build tooling,
including the Zod dependency of `@expo/cli`. Its suggested automatic fix
downgrades Expo to SDK 51; that was not applied to this SDK 58 release.
