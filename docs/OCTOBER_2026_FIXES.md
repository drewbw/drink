# DRINK2 changes — 14–15 October 2026

The app source and database changes are implemented. The QR website is published at https://drink2.co. Firebase client configuration and EAS FCM V1 credentials are now configured, and Google accepted a validation-only message request. Native build **1.0.3/v34** is signed and bundle-validated, including the four clarified notification categories and Settings switches; device verification is still required. This report does not claim the reported crash or Android push has been verified on a real phone.

## Product flow

Open an invitation while signed in to join automatically with that account. With no account, enter a name and continue as a guest. Anonymous guests receive a dismissible account prompt; dismissing it defers the next reminder by 12 hours. Creating an account upgrades the same guest profile. Signing into an existing account uses a one-time, short-lived handoff to transfer guest membership and history. Server restrictions survive that transfer.

Tap another attendee to open their profile. Tap your own attendee profile to view your profile or change role. A guest requesting Host or Bartender needs approval. An anonymous user must create an account before joining the bar team. Existing hosts/bartenders may switch roles or become guests, subject to owner and last-manager protections.

A host/bartender can hold an attendee to kick them. The removed user receives “The host kicked you.” They may request re-entry. Managers receive Approve, Decline, Later, and Ban from event. Later snoozes until the next foreground. Declined users have a five-minute request cooldown. A ban prevents further re-entry requests for that account at that event. Moderation is enforced in the database, including legacy join paths; clearing browser/app storage and creating an unrelated anonymous identity cannot establish that it is the same person.

## Requested changes

| Request | Implemented behavior |
| --- | --- |
| Crash with many orders | Live queue uses keyset pagination and a virtualized FlatList. Realtime refreshes coalesce instead of starting a read per event. Profiles load in bounded batches; leaderboards use server aggregates. Animation nodes are reused and delivery timers cleaned up. The user report had no exact device/count/stack trace, so the original crash remains unconfirmed on-device. |
| Account prompts | QR web and app guests can dismiss with ×; 12-hour reminder cooldown. Existing account sign-in and guest upgrades retain membership/history. Private-browser storage falls back to in-memory handoff/cooldown where possible. |
| Lowercase logo | App top wordmarks and website use lowercase drink2. |
| Update popup | Launch/foreground checks; optional updates dismiss for 24 hours. Store minimum-build updates can be critical. User taps Update now to download/reload an OTA update or open the store. Requires the new native build; no unreleased store policy was announced. |
| Remember view / liquid slider / tiles default | Account-scoped persisted preference; default tiles; animated sliding thumb, tap/drag controls, accessibility labels. |
| Hosts in leaderboard | Whoever completed the order owns its delivery credit. Hosts count, and credit survives role changes or leaving the event. |
| Short undo | Visible undo lasts 900 ms. Database allows only the delivering user to undo within 8 seconds, allowing network latency. |
| Attendee profiles | Tap an attendee to open their profile; own-profile role menu is discreetly placed there. |
| Recent drinks and pins | Both guest order and bar-team new-order flows have up to eight recent recipes. Hold a base/mixer to pin/unpin; pins persist per account and override default sorting. Missing stock does not invent available ingredients. |
| Ingredient priorities | Bourbon, Scotch, Whiskey, Brandy, then Rum variants. Coke, Diet coke, Ginger ale, Lemonade lead mixers. |
| Better Booze cards | Warm surfaces, ingredient colors, clearer selected state, compact typography/bookmarks, bounded layout on smaller phones. Device appearance still needs review. |
| Auto join | Invitation resolves its true server role and automatically joins with the current session; unsigned guests use the name-only entry. URL role text cannot grant elevated access. |
| Kick / request / ban | Durable notices and approvals; startup/foreground/polling recovery; website checks removal while open and presents a dialog. Owners and the last manager are protected. |
| Broken notifications | Four push types: event invitations, your drink delivered, someone ordered a drink, event ended. Each has its own Settings switch, plus master/sound controls. Hosts and bartenders receive new-order alerts; the guest receives delivery; remaining attendees receive event-ended alerts. Taps open the invitation, Orders, or recap. Moderation stays in-app. Durable transport batches up to 100 messages/receipts, respects current opt-outs, retires invalid devices and retries transient failures. Firebase and EAS FCM V1 are configured. Physical-device delivery is still unverified. See [notification details](NOTIFICATIONS.md). |

## Verification

- App TypeScript check passed.
- `PRODUCTION_REGRESSIONS_OK 56 passed` after the final app edits, including notification Settings, four independent saved opt-outs, safe tap routing, persistence across a fresh module/session, account isolation, a thousand coalesced refreshes, cursor continuity, Firebase package/configuration validation, and push registration after OTA metadata changes.
- Android Hermes export passed: 1502 modules, 4.7 MB JavaScript bundle. The final AAB also passed bundletool, jarsigner, signing-certificate continuity, package/version/permissions checks, Firebase sender/app/project resource checks, embedded Firebase configuration, and production update channel/runtime checks. All four notification labels are present in its embedded JavaScript. Eighty-one runtime source/asset/configuration files matched the inspected upload archive. No private credential file is present in the AAB. Device installation is still unverified.
- Live rolled-back event simulation: 401 participants, 600 orders, 400 completed pours, remaining orders cancelled at closure, late deliveries rejected.
- Live moderation regressions passed: idempotent order retries, delivery attribution, undo actor/deadline, role approval, kick notice, all join restrictions, approval/ban, and one-time guest history transfer. Delivery credit also survives role changes and departure.
- Actual authenticated-role RLS tests passed: outsider cannot read moderation data or write notices; guests read their own data; managers read requests; notices stay recipient-only.
- Push worker tests passed with fake tokens/HTTP responses and rollback: message/receipt batching, deduplication, sound preferences, invalid token retirement, opt-out. No real notification was sent by these tests.
- Four notification trigger tests passed after the clarification: direct and bartender invitations, self/QR suppression, acceptance without duplicate invitation, delivery recipient, full bar-team new-order alerts, master/category opt-outs, removed-member exclusion, event-ended deduplication and recap route. The batch worker, authenticated RLS and 401-person/600-order simulation were rerun successfully.
- QR site TypeScript/build passed, plus two rendered marketing/legal tests. Browser review verified the account dialog, sign-in/create-account switches, lowercase brand, × dismissal, and legal/home navigation. A live Vinext link-prefetch error was resolved by using standard links; the final browser session reported no errors. Real email/account completion and cross-device behavior were not exercised in the browser.
- Cleanup check: zero QA events and zero assigned orders in completed events. Registered device count remains zero.
- New moderation foreign-key indexes were added; performance advisor reported no missing foreign-key indexes afterward. Pre-existing unused-index and security advisor findings were not claimed as repaired.

## Delivery and remaining work

Website source commit: `e28e3d9e8a2f583ba08e24858c8fe06163e2c5d0`, saved Sites version 9, deployment `appgdep_6acfee412a348191a90b80cda3227e35` succeeded. The matching website sources are copied into `website/`. The app's pre-existing uncommitted changes were preserved; no app commit/push or Play submission was performed.

All nine new database migrations are recorded locally with their actual remote migration versions and have been applied to project `aanlrvuwtmunkbmejoeg`.

Final Android artifact: `release/DRINK2-1.0.3-v34-four-notifications.aab`, 82,476,911 bytes. EAS build `4a1871df-f2ff-4ffc-8258-28f66b6b35d8` finished successfully. SHA-256: `25ac4f34a27bc5cebda6b001811922a5f5d0809d723a1097fbfb564bfc4a4fb1`. Signing SHA-256 remains `C9:A1:16:23:32:AC:C5:CD:98:BA:22:C9:74:A9:B8:61:69:10:03:69:30:23:4D:CA:F6:A7:AB:94:E3:08:B7:EF`. v34 supersedes v33 and includes the clarified notification categories/settings as well as the earlier requested changes. Machine-readable verification is in `release/DRINK2-v34-verification.json`.

[Firebase credentials](FIREBASE_SETUP.md) are configured. Upload the verified AAB through Play internal testing, install 1.0.3/v34, and follow [the device checks](ANDROID_DEVICE_CHECKS.md). Only announce a store update after its build is available to users. There is no attached phone in this session, and the build has not been submitted to Play.

The dependency audit was reduced from 21 findings (including one critical) to 18 high / zero critical. Remaining advisories in Expo-related build tooling, including braces/node-forge chains, have not been erased by unsafe forced major-version changes. They need upstream fixes or a separately validated SDK/toolchain upgrade. This is not a blanket security or crash-free certification.
