# Galaxy S25 / Expo Go frame timing

The user confirmed Galaxy S25 running Expo Go. App config plugins cannot alter Expo Go's native window/display configuration. Its active display policy must be distinguished from DRINK2's JavaScript animation driver and from a rebuilt DRINK2 app.

The local preview can opt into a hidden transition probe using `EXPO_PUBLIC_MOTION_AUDIT=1`. This uses Reanimated's UI frame callback during shared popup motion and sends one batch of frame intervals to `/_drink2/motion-frames` on the local Expo host, port 8081. The callback stops when a transition settles. Closing/unmount flushes any remaining samples. It does not stream across the JS bridge each frame.

The receiver is registered only with that environment flag and writes `.codex-audit/s25-motion-frames.jsonl`. It accepts only opening/closing phases and bounded arrays of valid numeric intervals. It stores no account details, photo information, captions, device identifiers, or request headers. Client transport accepts local/private hosts only. Normal app exports and previews without the flag do not mount the probe or expose the receiver.

`summarizeMotionFrames` reports average callback FPS, median/p95/max intervals, and counts over the 120 Hz and 60 Hz frame budgets. These measurements describe UI callback cadence during the moving portion of the transition. They do not measure GPU presentation time or the latency before the native window's first moving frame, and are not proof of sustained 120 displayed FPS.

On the phone, fully reload the Expo project, then open and close the troublesome popup several times. Inspect the reports before changing the animation pace or assuming a refresh-rate cap. No S25 frame timings have been received at the time this diagnostic was prepared.

Verification: TypeScript and the existing 153 production regressions pass; four focused frame-probe regressions cover synthetic 120/60 Hz timing, one-batch reporting, idle stop, unmount flush, receiver validation, and the local-only destination.

Sources: [Expo production preview mode](https://docs.expo.dev/workflow/development-mode/), [Expo Go's native-code boundary](https://docs.expo.dev/develop/development-builds/faq/), [Reanimated frame callback](https://docs.swmansion.com/react-native-reanimated/docs/advanced/useFrameCallback/).

## New order test follow-up

The user reported testing New order, but no frame reports arrived. This is not evidence of a measured FPS result. A second diagnostic revision adds an explicit `EXPO_PUBLIC_MOTION_AUDIT_HOST` override and a temporary `S25 check 2` popup badge. It displays the selected UI-thread/compatibility driver and Live/Offline connection state, and posts a bounded connection record to `.codex-audit/s25-motion-connections.jsonl`. This distinguishes missing bundle updates, connection failure, compatibility fallback and a silent sampler failure. The badge and endpoint remain opt-in preview diagnostics, not normal product UI.

## Expo connectivity recovery, 6 November 2026

The user reported an Expo Go connection timeout. The previous Metro process had stopped; there was no server at port 8081. Restarting online exposed a second failure: `/status` returned 200 while the Android manifest returned 500 (`unable to verify the first certificate`). A status-only check would therefore have falsely reported a usable preview.

The existing project UBT network CA was verified against the local CA file (matching SHA-256 fingerprints, expires April 2029), then supplied through `NODE_EXTRA_CA_CERTS`. TLS verification remains enabled. No firewall rules were changed. The advertised host is explicitly the current Wi-Fi IPv4 address, `192.168.1.217:8081`.

`npm run start:phone` now starts a detached, hidden Expo Go performance preview, selects the Wi-Fi IPv4 address, supplies the existing project CA if no custom CA is configured, and checks both `/status` and the Android manifest before reporting readiness. Logs go to `.expo/metro-phone.out.log` and `.expo/metro-phone.err.log`. `npm run start:phone:audit` explicitly enables the temporary frame diagnostics and additionally requires HTTP 405 from the POST-only frame endpoint before reporting readiness. The command refuses an occupied port without stopping its owner.

The actual launcher startup and occupied-port refusal were exercised. From this computer, the recovered server accepts loopback and LAN-address TCP connections. Its Android manifest returns 200, advertises the LAN address, and serves a complete HTTP 200 Hermes bundle. The user subsequently confirmed **App opens** on the S25.

The first launcher invocation did not forward the audit switch through npm/PowerShell. A bundle containing the badge text did not prove the conditional code was enabled: inspecting the transformed JavaScript showed `AuditStatus` and `FrameProbe` guarded by `false`. The explicit audit command fixes that ambiguity; its receiver was subsequently verified at HTTP 405. No device timings were captured. The user asked to continue implementation without further diagnostic questions.

## Popup and top-header follow-up

- The active sender now lives in the actual safe-area top control row, with Home at left and + at right. Equal-width avatar and options cells centre the name itself. The old per-card sender row has been removed. Archive access is available in Moment options; archive detail retains a separate Back to archive action. No bottom app navigation is rendered.
- New order prepares its cached stock while closed and waits for the entrance completion before fetching menu/recent updates. Its existing server-side ordering validation remains authoritative.
- Shared sheets temporarily cache their moving Android surface at native resolution and release that cache when settled. Surface size/disclosure transitions pause during parent entry/exit, then resume for normal height changes. There is no surface scale; entry/exit durations remain 400/260 ms.
- TypeScript passed; 154 production, 23 Moments and four frame-probe regressions passed. Tests cover cached-menu availability before entry completes, deferred refresh, late callbacks after closing, and transition state returning to idle.
- A mocked browser preview at 390 and 320 px confirmed top + opens the camera, options opens the archive, archive detail returns to the gallery, and serving details still opens/closes. At 320 px the sender text centre measured 159.99 px. Screenshot: `.codex-audit/moments-top-header-320.png`. Browser verification does not measure native frame presentation.
- A normal Android Hermes export passed with diagnostics disabled: `index-8132d133a298a1089c4052a7f8529246.hbc`. No physical S25 frame timing or sustained 120 displayed FPS result is claimed.

Implementation references: [React Native View hardware texture caching](https://reactnative.dev/docs/view#rendertohardwaretextureandroid), [Reanimated performance](https://docs.swmansion.com/react-native-reanimated/docs/guides/performance/).

## Stale-preview report and fresh address

The user subsequently reported that refreshing still showed none of the changes. The process on 8081 was confirmed to belong to the nested `drink/drink` checkout. Downloading its indexed Metro source map and comparing SHA-256 hashes showed that MomentsScreen, SmoothModal and ManualOrderSheet exactly matched the current local files. That establishes server source provenance, not which bundle the phone had loaded; a stale phone cache was not directly proven.

Stopped that server, cleared Metro's transformation cache with Expo's `--clear` option, and moved the phone preview to **exp://192.168.1.217:8083**. The launcher now defaults to 8083; `npm run start:phone:fresh` requests a clean cache and verifies the actual Android bundle/source map before reporting readiness. It still refuses an occupied port without stopping its owner. Motion diagnostics accept the new private preview port as well as the original 8081.

`scripts/verify-expo-preview.cjs` fetches the manifest, complete Android bundle and indexed source map. It requires exact source hashes from this checkout for MomentsScreen, MomentCameraScreen, ManualOrderSheet, SmoothModal, ModalMotionNative and MotionSurfaceNative. The fresh server passed all six checks. The 10,475,992-byte bundle SHA-256 was `eddc30441ff0c58421a64c1fb015ed015762dddbbb2627fca2e9e48a95590b3b`. Evidence: `.codex-audit/expo-fresh-source-proof.json`; new QR: `.codex-audit/expo-fresh-8083.png`.

TypeScript, script syntax checks and the four frame-probe regressions passed after the port change. The new preview retains production JavaScript mode for performance testing, so a full Expo Go reload/open is needed for updates. No native display-rate result is inferred from this verification. Awaiting the phone's confirmation that the new address shows the top-row sender and + with no bottom app navigation.

Reference: [Expo's Windows cache-clearing instructions](https://docs.expo.dev/troubleshooting/clear-cache-windows/).

## Phone still reports the old layout

The user reported that the new 8083 address still showed the old layout. The preceding cache/port change therefore did not establish that the phone had loaded current code. Do not report the phone issue as resolved from server hashes alone.

The launcher now defaults to live development JavaScript with Fast Refresh rather than `--no-dev --minify`. Production-JavaScript performance preview is explicit via `npm run start:phone:performance`. `npm run start:phone:check` starts live mode with a clean cache and an opt-in startup marker. This changes the bundle's `dev` parameter from false to true in addition to the server-side cache reset.

The recovery preview is served at the same `exp://192.168.1.217:8083`. Its first screen says **LIVE PREVIEW B**, followed by **Open DRINK2**. The marker is guarded by both `__DEV__` and an explicit preview environment variable, and is absent from normal app behaviour. It reports only the current revision, `opened`/`continued` phase and server receipt timestamp to a local/private host. No identities, account fields or media are stored. Normal previews do not expose that endpoint.

The verification now also compares `index.ts` and `App.tsx`; eight served files match the current checkout. Manifest `dev=true`, a complete HTTP 200 bundle, the compiled `LIVE-B-20261106` revision, and the POST-only receipt endpoint (GET 405) were verified. Evidence: `.codex-audit/live-preview-b-proof.json`. No synthetic test data is written to the actual device-receipt file.

TypeScript, 154 production regressions, and two isolated recovery checks passed. The recovery checks cover revision/schema restrictions, stripping identity fields, blocking app content until Continue, and sending the two minimal lifecycle receipts. A phone receipt/visible marker confirmation is still pending; absence of a receipt does not identify the phone's cache or current app by itself.
