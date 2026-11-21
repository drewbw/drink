# Everyone and motion revision — 28 October 2026

Everyone is an explicit per-post audience for signed-in app users. Friends-only stays the default. Existing posts remain friends-only. Public-post delivery notifications go to accepted, unblocked friends only; the public feed creates no app-wide notification fanout. Public sharing preserves the user's previous friends-based widget circle.

Public viewers receive the same private-to-author receipts/reactions. Interaction records do not become deliveries, widget grants or unread badge entries. Existing block access remains available for older posts; posts published after a block are inaccessible to that blocked person. Expiry/deletion and author-only archive continue to apply.

UI changes: Home unread count capped visually at 99+, real-time refresh while Home is focused; four-icon sliding bottom dock and always-visible camera; removed top title/menu; separate rounded feed cards whose shells, media and controls scroll together; direct gallery entry in an empty feed; three emoji caption presets plus Custom, with old preset colors preserved; photo flight, check reveal, ring and six-particle send sequence, with reduced-motion fallback.

Validation:

- TypeScript passed; 12 Moments regressions and 163 production regressions passed.
- Android Metro bundle returned HTTP 200; Expo remains on port 8081. Browser preview checked Home badge, empty upload/camera actions, Everyone audience selection, two-post scrolling, and send confirmation. Loaded posts between pages no longer emit early read receipts; viewport resize preserves the current post.
- Deployed `moments_everyone` migration after transactional access/expiry/blocking tests.
- Real staged JPEG uploads, then publication inside a rolled-back SQL transaction: private/public publish, idempotent retry, friend-only notifications, widget-circle preservation, single daily credit, authenticated Everyone feed, actual Storage RLS, receipts/reactions, 2→1 unread badge count and private author activity passed (`EVERYONE_REAL_MEDIA_OK`). No public test post committed.
- Test Storage objects were removed through the Storage API; all three exact-marker anonymous QA identities/sessions were removed and local session material deleted.

The conversation preview demonstrates the layout and timing with sample media. Native Android animation performance and physical-camera feel remain unverified for this revision. No release binary was created.
