# Moments upload, header and high-refresh follow-up

## Implemented

- Removed the bottom navigation component and its reserved screen space. A top + opens the camera; Home resets to the Home screen explicitly. The 6 November follow-up moves the sender and three-dot menu into the actual top control row, with archive access in Moment options and a separate archive-detail back action.
- Upload progress eases between reported milestones using a left-anchored scale transform, with a Reanimated native implementation. Progress is not fabricated while waiting for network results. The existing publishing and retry contract is unchanged.
- Gallery intents wait for the native screen transition, with a bounded fallback. Local draft restoration runs independently of remote people/settings requests. A restored draft no longer prevents the picker from opening; cancellation keeps it. A missing account now produces an error instead of silently dropping a selected image. Sharing metadata failures offer a retry without placing an alert over the system picker.
- Shared popup animation uses Reanimated on compatible native clients, with hardware acceleration enabled on Android modal windows. General Entrance animations also use Reanimated. The approved timings remain 400 ms in, 260 ms out, with an independent 280 ms backdrop fade. There is no surface scale. The 6 November follow-up temporarily enables Android hardware texture caching only during motion and pauses child size transitions while the parent travels. Interrupted and already-queued close callbacks cannot dismiss a reopened popup.
- The installed Android React Native frame driver uses a 60 Hz frame table (`TimingAnimation.js` and `FrameBasedAnimationDriver.kt`); the new native popup path does not use that driver. This removes a specific cadence limit, but does not itself establish a measured device frame rate.
- iPhone configuration explicitly enables `CADisableMinimumFrameDurationOnPhone`. The Android config plugin requests up to 120 Hz using supported modes at the current resolution, and requests a matching view frame rate on API 35+. Android and iOS native configuration changes require a rebuilt app; Expo Go owns its native configuration. OS power/thermal policy and display capability remain authoritative.
- The film look has cleaner contrast, less yellow bias, and a much lighter vignette. One bundled 256 × 256 grain texture replaces 520 SVG circles. Export readiness waits for both the graded image and grain; stale image events are ignored. The visible filtered photo is still baked into the published image once, preserving safe retries.

## Verification

- TypeScript passed.
- Production regressions: **153 passed**.
- Moments regressions: **23 passed**.
- Android Hermes production export passed: `index-fa92cf03c6445e9bbfcc13ad98126699.hbc`.
- Expo config introspection confirmed the iOS high-refresh flag and Android hardware acceleration. The Android activity injection is idempotent, and its generated refresh-request methods compiled against Android SDK 36.
- Rendered browser checks at 390 × 844 and 320 × 568 covered: top + to camera, gallery selection to composer, animated upload progress to successful feed return, film off/on, archive navigation, and absence of the bottom nav. At 320 px, the sender group centre measured 159.99 px against the 160 px viewport centre.
- Browser QA uses mocked media and publishing. Portrait filter comparison used a temporary local copy of Julio Lopez's [Unsplash photo](https://unsplash.com/photos/two-women-taking-a-selfie-in-a-park-LiXw6v7jHdE); this photo is not bundled with the app.
- No physical Android device is connected. There is no measured sustained 120 FPS result, no new installed release binary, and no live-account upload smoke test from this follow-up. These are separate from the passing source, render, configuration and compilation checks.

The app's Expo server remains in LAN mode on port 8081, with development mode disabled and minification enabled. A full Expo reload is required to load the replacement animation driver.

References: [Reanimated performance and 120 FPS](https://docs.swmansion.com/react-native-reanimated/docs/guides/performance/), [Android frame-rate preferences](https://developer.android.com/media/optimize/performance/frame-rate).
