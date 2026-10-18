# DRINK2 Outings

Outings share event creation, membership, invitations, event lists, camera/gallery storage and navigation. `EventDivisionGate` mounts the appropriate details and recap screen after checking the stored event type. Drink-order inserts are rejected for outings.

The four tabs provide RSVP, a meeting time and place, shared bring/shopping lists with claims and completion, member-only live positions with road-route arrival estimates, paginated realtime group chat, and a shared photo album with camera capture, uploads and downloads. Recaps count RSVPs, messages, photos and list completion.

## Conversation and attendance

- Overview shows every attendee directly. Tap your own row to change attendance; Coming has a light green background, Maybe is neutral, and Not coming has a light red background.
- Event and outing navigation share one component, including the 18px outer radius and 14px selected-tab radius.
- Chat uses a normal chronological list with no inversion or text transforms. The header and liquid navigation scroll with the conversation. A shadow-free translucent input has separate plus and opaque send buttons; the input and send button are both 44px high. Long drafts scroll inside the input. Keyboard avoidance wraps the whole screen on both platforms.
- A read receipt advances only after a message is at least 60% visible for 500ms in the focused, active app. Receipts identify current group members; fetching messages alone does not mark them read. The server enforces an authenticated, monotonic watermark.
- Long-press a message for six Tapback reactions, copy, read details, or authorized deletion. Long presses give haptic feedback. Each member has one reaction per message; explicit set/remove operations make retries safe. Reader avatars appear beneath messages with confirmed reads; claimed list items show the claimant's avatar.
- Sending immediately inserts an optimistic bubble with a native spring and coordinated scrolling, while focus and button presses use smaller springs. All motion respects reduced-motion settings. Confirmation preserves the list key, so a message is not remounted. Failed messages retain their action key, attachment and editable draft; tap the failure indicator to retry.
- The plus button chooses one image, converts it to JPEG, and uploads it to the existing private outing album. Photos support captions and a full-screen viewer. Album uploads and message keys are reused after a failed send, including tab switches. Deleting a message keeps its album photo; deleting the album photo leaves a placeholder in chat.
- Receipts and reactions have member-only RLS, no direct client writes, realtime updates, bounded metadata requests, and foreground polling after reconnects. Anonymous guest accounts must still be outing members to participate.

## Location and notifications

- Sharing requires an explicit consent dialog, Coming RSVP, system permission and server-side opt-in. Signing out, stopping, changing RSVP, replacing/removing membership, or finishing an outing revokes sharing. The database rejects delayed GPS writes after a stop.
- Background sharing lasts at most 12 hours. Android uses a visible foreground-service notification. Mobile operating systems control background execution; force-quitting, battery restrictions or revoked permissions can interrupt updates.
- Positions expire from member queries after three minutes. A scheduled job removes expired rows every five minutes. Routes refresh at most every two minutes and retain their original measurement timestamp, so cached arrival times do not drift forward.
- When `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` is configured, Google Maps JavaScript API displays the map with profile-photo overlays, meeting-point selection and Fit all. Enable **Maps JavaScript API** in that key's Google Cloud project and allow the WebView origin `https://drink2.co/*`. A key enabled only for Places does not activate the map. Without a configured key, the existing bundled Leaflet map remains available. FOSSGIS still provides driving, walking and cycling route estimates, excluding live traffic; the permission explanation identifies both providers. Missing routes remain unknown.
- `EXPO_PUBLIC_OUTINGS_ROUTING_URL` can override the route endpoint. An OSRM-compatible URL may contain `{profile}`, replaced with `car`, `foot` or `bike`. The public default is a shared service with usage limits and no availability guarantee; provide dedicated routing capacity for a large public rollout.
- Chat, plan-change and late alerts use the existing durable activity/push pipeline. Late alerts are deduplicated per meeting plan and revalidated before dispatch. The Important updates preference controls these alerts.

## Validation and release boundary

`npm run typecheck` and `npm run test:production` cover the client. Run `scripts/outings-database-regressions.sql` through an authorized SQL connection for transaction-scoped membership, consent, list, chat, ETA and recap checks; fixtures and push jobs roll back.

`scripts/outing-chat-database-regressions.sql` additionally verifies visible read boundaries, monotonic receipts, reaction replacement/removal, forged-write rejection, image ownership and outing scope, retry idempotency, deleted-photo placeholders, and ended-outing behavior. Client tests cover fixed composer geometry, chronological ordering, focus guards, saved drafts, photo retries across tab switches, and Tapbacks.

Android Metro export and native prebuild pass. Runtime version is 1.0.6 because this adds native Location, TaskManager, WebView and ImageManipulator modules. A new native build is required. Expo Go cannot verify background tracking or remote push. No new signed AAB, physical-device background test, or Google Play submission has been completed for Outings.
