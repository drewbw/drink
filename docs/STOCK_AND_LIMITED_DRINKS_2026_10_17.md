# DRINK2 1.0.4 / build 38

The app source includes all nine requested features plus the subsequent visual corrections: neutral controls and popups, with green accent treatments reserved for Wrapped, avatars and the explicitly requested Uber Eats action. The Uber Eats button uses #06C167 and the bundled vector wordmark. Profile pages no longer show or edit a signature drink. Existing stored favourite-drink values are preserved.

The interactive local review uses the actual React Native components with sample data. Its order actions, installed-app detection and external links are simulated. [Open the review](http://127.0.0.1:8110/review). [UI overview](screenshots/v38-ui-overview.png).

## Behavior

- Profile counts animate on focus, cancel on unmount, and respect reduced motion. The editor offers five bundled avatar templates and works without downloading avatar artwork.
- The Stock tab has a flat, shadow-free Auto quantity toggle. Manual dots and accessibility adjustments lock while automation is on; the database also rejects manual quantity changes. Expand Usage rate for the multiplier.
- Inventory decreases when a drink is marked served. Recipe dependencies include secondary bases, mixers and ice. Quantities are estimates using 700 mL spirits, 750 mL wine, 330 mL beer, 1 L mixers and 2 kg ice. The multiplier changes future measurements. Uncounted stock starts from the existing ten-unit meter estimate when tracking is enabled.
- Each deduction is recorded once. Duplicate completions do not deplete stock twice. Undo restores the actual deducted amount, including repeated undo/re-completion after partial depletion or a rate change. Quantities cannot become negative.
- An empty ingredient creates a durable host/bartender notice and queues phone alerts for eligible registered devices. Event owners retain both alerts even when their serving role changes to guest. Restocking removes stale empty notices. The restock action prefers an installed Uber Eats or DoorDash app, and falls back to the provider website. Both/neither installed allows a choice.
- Alcohol warnings use alcoholic orders marked served in a rolling 24 hours across events. At seven, the user gets a take-a-break warning; at nine, a don't-drive prompt and standard Uber ride link. Orders remain available. Neither counts nor warnings estimate blood alcohol or establish fitness to drive. Undo can suppress a stale popup or queued warning. Alerts are deduplicated per threshold for 24 hours.
- Nudges now use the existing order-nudges notification preference and phone push pipeline. The server limits reminders to once per minute and rechecks the order and bartender's access before sending.
- New guest requests and staff orders default to Delivery. The staff runner's next draft resets to Delivery. Pickup remains available.
- Welcome reads: “Good people. Great nights. Welcome in.”
- New order → Other opens the limited drink composer. The bar team chooses a name, ingredients and 1–500 spots. Each drop opens for one hour; at most three active drops are allowed. Every event account receives a durable notice, and eligible registered phones get push alerts. One atomic claim per account creates a regular delivery order. Retry keys prevent duplicate drops and claims; sold-out and expired drops cannot be claimed. Beer stays standalone, without mixer or ice.
- Home fits up to three priority alerts without a heading, using available space and text scale. Successful declines slide left; accepts slide right, followed by a smooth collapse. Failed responses remain available and duplicate taps are locked. Home shows an available-update banner from the published store release policy or compatible EAS Update check. Offline checks retry without locking the app. A store build must actually be available before its release-policy row is published.

## Verified

- TypeScript and 109 production regressions passed after the final app changes; Android Hermes export passed.
- Live rollback checks passed for stock deduction, rate changes, repeated undo, manual-write rejection, empty alerts/restocking, invalid ratios, nudge rate limits, drink thresholds, stale warning suppression, limited drink creation/claim retries, sold-out handling, standalone Beer and authenticated table-write restrictions.
- A separate rollback regression reproduced and fixed an owner whose stock push was skipped after changing their serving role. The owner now keeps both the in-app restock notice and phone dispatch; both SQL suites passed after the deployed fix.
- 32 simultaneous claim attempts for ten spots yielded ten unique claims and 22 sold-out responses, with no errors or overselling.
- A database load simulation with 200 guests and 400 orders made 800 completion calls and produced exactly 1,200 ingredient ledger entries and the expected inventory totals. Database execution took approximately 3.45 seconds. This measures database behavior, not phone frame rate or network latency.
- All QA events and users were removed or rolled back. No failed push jobs existed in the last 24 hours at the final diagnostic check.
- The EAS inspection archive matched 122 app source, asset and configuration files. It included the new delivery-app config plugin and excluded private credentials. Uncommitted app changes are intentionally included; the Git commit alone does not identify this release's full source. Source hashes are in `release/v38-source-hashes.json`.

## Remaining checks and limitations

No physical Android phone was connected. Push sound/banner receipt, camera/gallery behavior, installed provider launches, real store/OTA installation and touch performance need physical-device checks. Successful Expo/FCM receipts do not prove that an operating system displayed an alert. Notification permission, opt-outs and OS restrictions still apply.

Expo Doctor passed 19/21 checks. Its existing warnings concern 12 available Expo package patch updates and the static/dynamic config check, despite the app config explicitly importing and spreading app.json. The tested dependency lockfile was retained; the produced native manifest/resources are verified separately.

Supabase security advisors reported no ERROR entries. Anonymous-session policy warnings include the intended guest-account flow, and leaked-password protection remains disabled. Private tables with RLS and no client policies are intentionally inaccessible. Performance advisors reported 17 unused indexes. These are not a security certification. [Password protection guidance](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) and [anonymous access advisory](https://supabase.com/docs/guides/database/database-advisors?queryGroups=lint&lint=0012_auth_allow_anonymous_sign_ins).

The new store-release policy has not been announced because build 38 has not been submitted to or published on Google Play. Run `release/publish-v38-store-policy.sql` only after the release is available to its intended users. [Uber's documented deep-link behavior](https://developer.uber.com/docs/riders/ride-requests/tutorials/deep-links/introduction).

