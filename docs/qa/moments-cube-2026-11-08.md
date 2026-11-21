# Moments cube transition — 2026-11-08

The native feed now turns vertically around a shared cube axis. Every face cancels the list translation before perspective, then rotates and moves around the same half-page radius; adjacent top/bottom edges remain coincident throughout the turn. A restrained black overlay gives the receding face depth. Fully offscreen faces are hidden and settled faces return to the exact flat, unshaded frame.

The existing UI-thread gesture, 720 ms settle, 360 ms return, one-post swipe limit, refresh, resize and interruption behavior remain intact. No React state or JavaScript scroll listener runs per animation frame. Reduced motion disables the cube pose; screen readers, web and installations without the required native modules retain the original list fallback.

Verification: TypeScript passed; 37 Moments tests passed. New geometry checks sample the complete turn, verify a shared projected seam, forward/backward symmetry, flat endpoints, hidden distant faces, zero-height safety and reduced-motion identity. Existing gesture/paging tests cover cancellation, refresh, resize and no multi-post skipping. The ignored cube-geometry-preview.png previews equivalent CSS transform stages; it is not a native-device screenshot. No physical device was connected, so native appearance and frame-rate remain device QA items.

Android bundle verification returned HTTP 200 (15,109,927 bytes) and includes both MomentCubeFace and momentCubePose. Expo initially reported that matrix transforms cannot be mixed with other transform objects; the final implementation composes the full perspective/translation/rotation into one 4x4 matrix. Tests additionally project the actual native matrix and verify its seam matches the reference geometry for every sampled turn position.

## Smoothness revision
Native scrolling now tracks the committed page offset, rather than issuing a scroll command on every cube frame. The matrix receives the committed layout offset separately from the visual turn position. It compensates for that layout offset, keeping projection invariant when the list rebases after a completed landing. Interrupted/cancelled timing callbacks cannot commit the list. Reduced motion retains ordinary flat scrolling.

Release easing now matches the finger's directional velocity with a bounded initial slope and a zero-speed finish, preserving the existing 720/360 ms durations. Additional regressions cover pinned-versus-rebased projection, completion-only commits and velocity bounds. Native-only animated-style dependency arrays were removed to avoid Reanimated warnings; closure capture handles updates.

## Upward-swipe correction (supersedes the scrolling/matrix implementation above)
The native pager now renders a bounded window of up to five stable-keyed, absolutely positioned faces. It never scrolls/rebases a FlatList at landing. Cube faces use native translate/perspective/rotate primitives around a shared hinge; the custom 4x4 matrix and retired matrix-only tests were removed. This avoids both the native-offset handoff and Android matrix decomposition. Only the current face accepts taps; adjacent hidden faces cannot intercept controls.

Landing callbacks preserve active-post reporting, pagination, pull-to-refresh, resize, cancelled gestures, reduced motion and imperative page resets. New tests exercise an upward swipe through landing, an interrupted completion, one interactive face, five-post window bounds, final-page pagination, and shared hinge geometry in both directions. TypeScript and 38 applicable Moments regressions pass. Equivalent CSS stages were visually checked; Android bundle compilation returned HTTP 200. Physical-device visual confirmation still rests with the connected Expo preview user.

## Explicit face separation
Each cube face now has an axis-aligned clipping window, translated on the UI thread with an equal counter-translation around its contents. This restricts each face to its own side of the seam even if a native perspective projection would paint past it. The gap follows 6 × sin(pi × turn progress) device-independent pixels: zero at rest, 6 at the midpoint, and zero at the next rest. Clipping uses fixed-size surfaces and transforms, not animated layout heights. A shared derived pose keeps clipping, rotation and shading synchronized.

The complete-turn regression verifies no negative separation (overlap), a maximum 6-pixel gap and continuous opening/closing, in addition to both-direction geometry and existing navigation tests. TypeScript and all 38 Moments tests pass. Equivalent CSS preview stages were visually inspected, including the midpoint. Native-device appearance remains for confirmation in the Expo preview; no claim of flawless performance on every device.

The price-monitor card's chart gradient now uses 8% peak fill opacity, down from 23%. Other uses of MarketSparkline retain their existing appearance through an optional fillOpacity prop. All 25 price-market regressions pass.
