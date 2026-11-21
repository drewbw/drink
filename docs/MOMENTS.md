# Moments

Android first. A signed Android release bundle was requested on 29 October 2026.
Google Play submission is not part of this request.

## Product contract

- Full-width Moments button in Home actions includes an unread delivery count. Independent of events. Three bottom destinations: Feed, Camera, Archive. Feed combines authorized private deliveries, public posts and the author's active posts. Each swipe moves at most one post, with a slower eased settle and no scroll haptics, zoom or rebound. Larger separation keeps neighboring posts fully outside the viewport when settled, including behind the header. Header controls have no background or blur. The rounded bottom dock floats above the photos on a transparent overlay, with no reserved footer strip; captions and reactions sit above it. Empty feeds offer upload alongside the camera. Capture and posting use a full-width viewfinder, three emoji caption presets plus Custom, a compact audience/send row, and a reduced-motion-aware photo/check/ripple send sequence.
- Everyone is an explicit per-post audience for signed-in app users; friends-only is the default. Everyone posts appear in the public feed, with new-post alerts sent to accepted unblocked friends only. Public viewer interactions remain private to the author and do not add delivery/unread/widget grants. Public sharing preserves the last friends-based widget circle.
- Native in-app still camera; a small gallery button accepts photos and videos. Video: 30 seconds and 25 MiB maximum. No audio-recording permission is added for still capture.
- Feed and archive-viewer cards are centered in the space between the header and dock, with a maximum height of 1.45 times their width and a smaller height when needed to fit the screen. The dock has no box shadow. Captions are centered colored pills. New media starts with an empty Custom caption; presets remain available. Capture flash, press feedback, preview, explicit recipients, honest upload progress, then a short success reveal. Reduced-motion users skip the flash and spatial animation.
- Any number of active posts; each expires for recipients 48 hours after the server publishes it. Archive is an author-only three-column gallery of all published posts, active and expired. Tiles open the full-size media with private activity; returning preserves the grid position. Delete anytime.
- Per-post accepted-friend audience, All friends, saved named circles, last audience remembered. Recipient identities are visible to the author only.
- Last posting audience is also the reader's widget circle. Widget: rounded square, latest eligible received post, author; videos use a still thumbnail and play indicator. Expired/deleted content becomes a neutral placeholder.
- Heart plus arbitrary emoji, three recently used emoji; one changeable reaction per reader. A new selection launches matching rising emoji; removal does not. No replies or chat. Seen receipts require a loaded, visible in-app post; widget rendering and archive thumbnails are never receipts. Author avatars/names open the existing Profile screen.
- Personal daily posting streak, server time, fixed user-selected timezone. One credit per local day when a post is shared with at least one friend. Extra posts do not increase credit. A restart is presented neutrally.
- New-post and reaction notifications, independent controls and per-friend mute/hide/block. Subtle overflow download/report controls.
- Audiences are snapshots. Unfriend/block prevents future deliveries. Already-shared posts remain accessible until expiry; block stops future interactions and notifications immediately. Hidden/muted/blocked authors do not appear on the widget.

## Engagement evidence and interpretation

Silverman and Barasch, Journal of Consumer Research 49(6), 1095–1117: https://doi.org/10.1093/jcr/ucac029 . Logged streaks can become a goal of their own, and broken logs can reduce subsequent motivation. This supports a small visible success counter and neutral restart copy; it does not establish that this app will retain users or produce a measurable dopamine response.

Ferguson et al., self-determination theory and social media: https://selfdeterminationtheory.org/wp-content/uploads/2024/05/2015_FergusonGutbergEtAl_SDTSocialMedia.pdf . Personal connection, agency and competence inform the design: explicit audiences, tangible capture/send feedback, personal reactions. No public popularity leaderboard or forced post-to-unlock gate.

## Engineering boundaries

Private storage and private database tables. Public RPCs expose only authorized projections; recipients cannot query each other's reactions, receipts or audiences. Publishing is atomic and idempotent. Media upload is staged before publishing; retries reuse the same post ID. Unpublished abandoned objects are eligible for cleanup through the Storage API, never raw deletion of storage metadata.

Android widgets have OS-controlled background timing. A periodic job refreshes independently of React Native; foreground events and native FCM delivery request immediate refresh. The FCM service subclasses and preserves Expo's existing notification/token handling rather than registering competing receivers. No claim of guaranteed instant refresh, deletion propagation to offline devices, or revocation of screenshots/downloads. See https://developer.android.com/develop/ui/compose/glance/glance-app-widget .

Native widget verification requires an installed native binary and a device/emulator.
Typechecking, JS export and signed-bundle validation alone do not prove device behavior.

## Verification commands

- `npm run typecheck`
- `npm run test:moments` — capture/retry, deduplication, receipts, reactions, Unicode emoji, notification routing and media limits.
- `npm run test:production` — existing app regressions.
- `node scripts/moments-live-smoke.mjs --prepare` — creates disposable test identities and exercises the real API and Storage. Sessions stay in `.codex-audit/`, which is ignored. Subsequent runs omit `--prepare`.
- `scripts/moments-database-regressions.sql` — run transactionally with the four QA identity settings, then roll back; tests streak gaps, fixed timezone, 47-post pagination, access snapshots and expiry.
- `node scripts/moments-realtime-smoke.mjs` — authorized and unauthorized private channel joins plus new/deleted post events.
- `node scripts/moments-widget-auth-smoke.mjs` — verifies the scoped widget capability is invalidated by logout.

The Android widget bridge accepts only this app's HTTPS endpoint, encrypts its capability with Android Keystore, checks the account again after downloads, limits thumbnail decoding, and stops background jobs when the final widget is removed. An expiry alarm clears cached content when Android permits it; an offline or suspended launcher can still display an older rendered snapshot. Downloaded copies cannot be recalled.

The 30-second video limit is measured from native video metadata before upload. The database checks the declared duration and actual uploaded byte size/MIME metadata; it does not transcode or inspect video frames server-side. A separate media-inspection pipeline would be required to enforce duration against a deliberately modified API client.


## High-resolution photo upload bounds (November 2026)

Camera selection prefers the largest supported frame at or below 8 MP. Photo preparation bounds the native decoder itself to 2048 × 2048 before decoding a sensor/gallery image, normalizes orientation, applies viewport cropping to decoded coordinates, and bounds film-render targets to the same edge. JPEG encoding tries 0.90, 0.78 and 0.64 only as needed, with a 6 MiB photo budget and 512 KiB preview budget. Native shared image/context handles and rejected temporary files are released. Full-resolution sensor photos are no longer retained as upload/render targets.

Each decode/encode/render stage has a deadline, including late-result cleanup. Capture, film rendering, file reads and storage writes also have finite deadlines. Persisted older photo drafts are optimized on restore/send without changing their post ID, audience or caption. Failed preparation keeps the saved draft. Upload checks actual file size before allocating a byte buffer, then checks actual byte length; a mismatch cannot bypass the cap. Progress advances through preparation, main upload and preview upload. Retry reuses the same post ID and skips uploads when the server already published the moment.

`npm run test:moments` includes 48/108 MP sizing simulations, bounded native decoder options, timeout cleanup, oversized-byte rejection, stalled reads, capture locking, film retry and lost publish-response recovery. `node scripts/market-moment-live-smoke.cjs` also verifies actual private Storage, publish, recipient feed and signed image download using disposable QA identities. A physical-device high-resolution gallery/camera test is still required to establish native memory and OS behavior; Node simulations and Android export do not establish that.
