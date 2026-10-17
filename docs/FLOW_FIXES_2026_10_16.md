# DRINK2 flow fixes and order redesign — 16 October 2026

The requested source and database changes are implemented. The invite website is published. **No new AAB was generated for this work; the requested Android bundle remains on hold.** Expo is running from the nested app checkout on port 8081.

Passing checks do not prove an app has zero bugs. This report separates repaired behaviour from the remaining verification and security gaps.

## Order screen redesign

- The guest screen has been rebuilt around an illustrated drink preview, horizontal bottle shelves, separate cocktail and recent-order tabs, and a fixed order button.
- Spirits have vector bottle artwork with different silhouettes, liquid colours, labels and glass reflections. Cocktail cards show rocks glasses, highballs, coupes, wine glasses and mugs, with appropriate colours and garnishes. The artwork runs without image downloads or continuous animation loops.
- Guest serving options are always reachable from the fixed footer. Pickup, delivery, ice, strength and notes live in a styled sheet; guests never need to scroll through the entire cocktail list to reach them.
- The staff form now uses an illustrated bottle grid and a two-step base/mixer flow. Cocktails use illustrated cards, searchable by name or ingredients. Recipient suggestions reuse existing attendees.
- Custom drinks default to ice and a rocks/whiskey glass. Cocktail recipes use automatic glass selection. Beer remains a standalone drink without a mixer, ice or dilution.

## Bugs found and addressed

| Area | Fault | Result after the change |
| --- | --- | --- |
| Invite identity | Browser links could steer an existing member into another anonymous identity. | The website offers explicit app/sign-in/guest choices. Existing native sessions are retained; account handoffs require sign-in when necessary. |
| Account joins | Reopening an invite could create another membership path. | Authenticated joins resolve to the existing member; repeated joins are checked against the database identity. |
| Guest upgrade | A browser guest claim could be overwritten by the native guest claim during sign-in. | Both claims are persisted and merged into the permanent account before joining. |
| Claim retries | A successfully consumed claim could fail on a safe retry. | The same account can safely retry a completed merge. |
| Claim replay | Another claim minted before a merge could be replayed into a different account. | Successful merges consume every claim for that guest and enforce the original destination account. |
| Old guest sessions | A merged anonymous session could rejoin and recreate its membership. | The database blocks that old identity from rejoining. |
| Staff recipients | Ordering for a known attendee could create a separate walk-up person. | Handles and unique exact names resolve to the existing attendee; staff can choose a matching person. Ambiguous names are not silently merged. |
| Guest repeat orders | Order navigation could leave duplicate event screens and stale order state. | Successful orders return to the existing event Orders screen. Multiple active requests are supported. |
| Submission retries | Fast taps or lost responses could duplicate an order. | A synchronous submission guard and stable retry key protect each request; a successful next order gets a fresh key. |
| Confirmation | Repeated taps could queue multiple confirmation prompts. | Only one prompt can be pending. A stale prompt cannot submit after the guest leaves the screen. |
| Staff response timing | A slow response could replace a newly reopened staff form or clear its retry key. | Responses are tied to the form generation and their own submission attempt. A completed parent refresh cannot turn an accepted ticket into a failed submission. |
| Recent orders | A recent selection could switch to cocktails or resolve by name to another recipe. | The selected recipe retains its own ingredients and strength, independently of the cocktail tab. |
| Recipe name collision | A catalog name could overwrite explicitly selected ingredients. | The server preserves explicit valid ingredients, even when the name matches another recipe. |
| Serving details | Non-walk-up notes could be dropped. | Guest and staff serving details and notes reach the request. |
| On the rocks | Ice could be recorded as a mixer, and a guest preview could say “neat” while containing ice. | Spirit-only requests have a null mixer and ratio `1:0`; ice is a serving option and the title matches it. |
| Pickup persistence | A short completed-ticket window could hide older or multiple ready pickups. | All uncollected pickups remain available until acknowledged. |
| Pickup acknowledgement | Guests had no durable collection action. | “I’ve picked it up” marks the requester’s own pickup as collected, safely on retries. |
| Delivered orders | Completed orders could remain on guest views, including staff-created orders for that guest. | Guest updates reconcile terminal orders, and known-recipient manual orders appear in their incoming requests. |
| Undo | Collected drinks could be reopened; the staff hold felt too slow. | Collected pickups cannot be reopened. The hold is 500 ms; the server grace period remains separate for network latency. |
| QR sharing | The event code was missing from QR panels. | Saved/draft event codes are visible and copyable alongside QR sharing. |
| Google profiles | Provider defaults could be missing or overwrite later edits. | Name and avatar import once; existing edits and deliberately removed images remain respected. Profile fields stay editable. |
| Avatars | Missing or broken photos could leave an unusable profile image. | The first Unicode character of the trimmed name appears, including after image-load failure. |
| Gallery | No practical individual/selected save and moderation flow. | Long hold selects a photo; guests can save one, a selection or all originals. Uploaders and authorised bar staff can delete eligible photos. |
| Linked gallery ownership | Merged guest photos could lose deletion rights because the storage owner stayed anonymous. | Storage deletion recognises the linked metadata owner. Other attendees’ photos remain protected. |
| Gallery retries | Repeated saves/deletes could race, expired URLs could break exports, and partial deletion could strand state. | Actions have synchronous guards, export refreshes URLs, and deletion retries/checks metadata with partial-error reporting. |
| Dialogs | App-owned alerts used system styling. | App alerts use a shared styled dialog queue. OS permissions and the Google account chooser remain OS/provider interfaces. |
| Important notifications | Updates, cancellations and access activity could be omitted from the previous four-category whitelist. | An important-activity preference covers these events; delivery rechecks recipients and current state. Event cancellation is deduplicated. |
| Closed events | Cancelled events could expose inappropriate active controls or history labels. | Cancelled events appear in past history and hide active actions. |

Existing unrelated anonymous identities cannot safely be matched to a human solely by a display name. The claim-based upgrade repairs identities for which there is proof of ownership; it does not guess historical account ownership.

## Verification

- TypeScript check passed on the final native source.
- Production regression suite: **88 passed**. Includes existing session preservation, both guest claims, exact recent recipes, rapid submissions, stable retry keys, serving options, confirmation deduplication, stale staff responses, photo selection, ownership and styled dialogs.
- Android Hermes export passed on the final native source. This checks bundling; it is not an AAB, device installation or Play submission.
- Six transactional database suites passed: correct flows, photo/profile permissions, event access, notification routing/preferences, pickup/stats, and authenticated event-access RLS. The correct-flow suite was rerun after the final claim migration and the on-the-rocks fix.
- Database fixtures exercised 100 separate requests plus 100 retries, repeat invites, old/multiple pickups, requester isolation, merge retries, alternate-token replay, manual recipient attribution, event updates and cancellation. Fixtures rolled back; these tests did not send real notifications.
- Browser review used the actual React Native components rendered through React Native Web with fixture data. Checked guest and staff menus, cocktail search, selection, serving options, and 320 × 568 / 390 × 844 layouts. This is not physical-device QA.
- The website TypeScript/build and two rendered-page tests passed. Production invite choices were reviewed without creating a real account.
- Invite website: Sites version **13**, source commit `1e32a9afed713c5b47e706c7ca42618b01a1d354`, deployment `appgdep_6ad118b9a3c08191b8236d8201a6474d` succeeded. Public address: [drink2.co](https://drink2.co).
- Applied migration filenames match the server migration history, including `20261015181235_guest_claim_replay_consistency.sql`.
- Final live aggregate check: **0** rollback QA events left behind, **0** assigned orders in closed events, and **0** duplicate `(event_id, user_id)` memberships. This does not establish whether unrelated anonymous IDs represent the same person.

Rendered fixture previews: [guest request](screenshots/guest-drink-request-2026-10-16.png), [staff alcohol shelf](screenshots/staff-spirits-2026-10-16.png), [staff cocktails](screenshots/staff-cocktails-2026-10-16.png), [guest options on a compact phone](screenshots/guest-options-compact-2026-10-16.png).

## Remaining limits and findings

- No physical phone was attached. Installed-app link handling, real Google login, camera/gallery permissions and saving on a phone, and actual push arrival still need device verification. No claim is made that the reported native crash is physically reproduced or eliminated on every device.
- Dependency audit remains at **18 high findings, zero critical**, with transitive chains rooted in [braces GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) and [node-forge GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv). Both advisories listed no patched version when checked. Suggested automatic major SDK downgrades were not applied. This remains an unresolved security/toolchain issue, not a clean production-security certification.
- Supabase’s pre-existing leaked-password-protection warning remains. Anonymous-access advisor notices require guest-policy review rather than blindly disabling anonymous features. Private internal tables intentionally deny direct client access. Performance review reported no missing foreign-key indexes; unused-index notices remain informational.
- Separate storage and database deletion cannot form one network transaction. A partial failure is reported and retryable; it is not represented as a successful full deletion.
- The browser preview harness uses React Native Web; it logs a web-only `accessible` attribute warning for native decorative SVG props. Native TypeScript/Hermes checks pass, but browser fixture rendering cannot substitute for Android/iOS accessibility or keyboard testing.
- No app commit/push, new AAB, device install or Play submission was performed for this work. Pre-existing workspace changes were preserved.

## Latest UI and gallery follow-up

The later verification supersedes the earlier check count above: **99 production regressions passed**, TypeScript passed, and the Android Hermes export completed after the final restoration. This was a development export, not an AAB.

- Home now has one shared maximum of five priority alerts, with fewer rows when space is tight. Friend requests, actionable bartender invitations, unread direct event invites and important access notices qualify. Routine order/drink/event-update history is excluded, and duplicate bartender activity notices cannot take another slot. The page itself does not scroll; crowded fixture layouts at 390×844, 320×568 and 844×390 stayed within their viewport. Phone safe-area and font metrics still need physical-device review.
- The Gallery tab requires a **750 ms** hold to start selection and requests one medium haptic pulse when selection opens. Holding again does not reset an existing selection. Busy operations block new selection, and unsupported haptics do not interrupt the UI. Physical vibration was not tested.
- Restored Home's centered welcome area, 74 px Join/Create controls, 46 px button icons, and original large current-event card. An empty priority list reserves no height and shows no caught-up text. Priority alerts use only spare space, up to five total, without shrinking the main controls. Narrow screens fit the welcome text to their width.
- Restored the black 44 px camera control in the Gallery tab. Removed the dedicated gallery screen, navigation route and full-gallery link. All photo loading/selection/save/delete stays inside the tab; tapping a thumbnail opens a full-screen image preview and closing returns to the same tab. Regression coverage includes loading beyond 18 inline photos and saving one original from the enlarged preview.
- Coke now has a solid red can and lemonade a solid green can, including in the staff order picker. Browser fixture review confirmed both colours and the enlarged photo layout.
- Staff custom orders put the base and mixer lists side by side, with no search or redundant heading. Base → mixer → Add to bar works with an optional name, falling back to Walk-up. Existing named-recipient ordering remains available. Staff selections restore the original ink background, white label and white check circle. Guest tile styling is unchanged by that restoration.
- Waters appear directly after the common soft drinks, ahead of juices and other mixers. Still, sparkling, soda and tonic waters have explicit priority while durable user pins retain precedence. Fixture review verified the visible ordering and a Bourbon & soda water selection.
- Fixed the inline gallery's zero-height photo target, added retryable signed URL refresh, and switched camera upload to direct native file bytes with empty-file rejection. Selection/save/delete works in the Gallery tab. Live aggregate storage inspection found no missing or empty originals; these code and fixture checks do not certify real camera capture or OS library saving.
- Styled notices have a small wordmark and a proper X in the black close circle. QR sheets have more space before the role toggle, an icon-only copy control beside the event code, and a transparent backdrop.
- Found and corrected SVG gradient offsets such as the string `.22`, which the native SVG extractor rejected and converted to zero. A regression now runs the actual installed native gradient extractor against the bottle/cocktail artwork and verifies the offsets without warnings.
- Durable per-account activity is applied in migrations `20261016041423_durable_home_activity.sql` and `20261016042104_complete_activity_history.sql`. Transactional live checks covered recipient isolation, deduplication, read-only content, pickup/undo reconciliation and guest-account merge history. Existing notification, membership/concurrency, gallery/moderation SQL suites also passed and rolled back without sending real pushes or deleting real photos.

Current fixture previews: [restored Home](screenshots/home-restored-2026-10-16.png), [water priority and original selection styling](screenshots/staff-water-priority-classic-selection-2026-10-16.png), [large photo preview over the Gallery tab](screenshots/gallery-large-preview-2026-10-16.png), [inline gallery selection](screenshots/inline-gallery-selection-2026-10-16.png), [QR copy and transparent backdrop](screenshots/qr-copy-no-tint-2026-10-16.png). Earlier Home/staff screenshots show the preceding design.

Expo was restarted with a clear cache on **8081**. The AAB was held during UI iteration; it has now been built as **1.0.3, build 36**, with the final water ordering and original selection styling included. See the [release artifact and verification report](../release/DRINK2-v36-RELEASE.md). The physical-device, dependency and Supabase limitations listed above remain open; this is not a claim that the entire app has zero bugs.

## Development server details

Expo Metro is on **8081**, from `C:\Users\broad\OneDrive\Documents\drink\drink`. Status endpoint: [localhost:8081/status](http://localhost:8081/status). The server uses development-client mode; its LAN address is `192.168.1.217:8081`.

To review the source changes on an installed compatible development build, open the running Expo session. The older AAB in `release/` does not contain these new changes.
