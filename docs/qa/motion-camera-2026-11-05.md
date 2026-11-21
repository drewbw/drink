# Camera controls and animation follow-up — 5 November 2026

## Changes

- Fixed camera overlay positioning: React Native 0.88 removed `StyleSheet.absoluteFillObject`; both the viewfinder and controls now use `StyleSheet.absoluteFill`. Live controls are native CameraView children, above its preview, with an explicit stacking layer. Draft controls remain outside the fixed-size photo canvas for keyboard avoidance.
- Shared modal surfaces translate without scaling, surface fading, or raster-cache flags. The backdrop fades independently. Entry uses a 400 ms eased slide with less abrupt initial acceleration; close retains its 260 ms slide and mounted content until dismissal.
- Native Reanimated layout transitions animate sheet height and position changes, serving details, and recipient search expansion. Web and older clients retain the existing fallback. The queue button also transitions as serving details change height.
- Other and New bartender round are equal-width 58-point buttons in one row. At 390 px they are each 170 px wide; at 320 px they are each 135 px wide, with the longer label wrapping cleanly.
- Bottle and glass fills use native transforms rather than per-frame JS height updates. Native counters update their text on the UI thread. Decorative loops pause while covered by a modal, off the focused screen, in the background, or under reduced motion. Foreground and accessibility subscriptions are shared.
- Corrected native View ref types and unsupported SVG properties against the installed dependencies. Film-image failures are handled by an invisible image loader; SVG load completion still gates photo export.

## Verification

- TypeScript: passed.
- Production regressions: 150 passed, including shared ambient activity, native disclosure targets, modal interruption/presence, and button layout.
- Moments regressions: 22 passed, including camera controls nested inside the native preview and keyboard-invariant export framing.
- Android production Hermes export: passed, bundle `index-c6aa9b3475759390b875a2294b93b114.hbc`.
- Rendered browser checks at 390 × 844 and 320 × 568: all six live camera controls visible; capture opens caption/audience/send controls; equal-width bartender buttons fit both widths. This harness mocks camera media and backend data.
- An isolated Android harness confirmed that the native UI-thread path loads. Its System UI stalled repeatedly, and its cached bundle/graphics state did not provide trustworthy final camera or frame-timing evidence. Automatic approval review rejected directly launching the native QA activity as “blocked by policy” without a more specific reason. No phone FPS, native camera capture, or native keyboard result is claimed.
- The real app's Expo Go server runs on port 8081 in LAN mode with development mode disabled and minification enabled. Both loopback and LAN status endpoints returned HTTP 200 and `packager-status:running`. This is a local preview, not a release binary or OTA publication.

The isolated harness has no production backend connection or account credentials. Its Metro and emulator are stopped after checking; the real app's Expo server remains running.
