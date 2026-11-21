# Moments: three destinations — 29 October 2026

- Feed, Camera, Archive form one compact bottom dock. A native spring slides the selected surface; the capsule resizes smoothly with the window. Camera remains the central action.
- The unified feed includes the author's active posts, received private posts, and authorized public posts, ordered with stable timestamp/ID pagination. Existing per-post privacy, expiry, hidden/block rules and author-only receipt counts are preserved. Legacy modes remain supported for installed clients and widget links.
- Tapping an author's avatar/name opens the existing Profile screen, passing no target ID for the current author. Returning from a profile preserves the feed position. Sending pops to the existing Moments screen and refreshes Feed rather than stacking another screen.
- Archive uses a virtualized three-column gallery of every published author post, including active and expired posts. Thumbnails never mount a video player or emit receipts. A tile springs into a full-size viewer. Both the back arrow and Android Back return to the gallery; its scroll offset is retained. Private activity, save and delete remain available through the viewer.
- Cards scroll as one shell with a native-driven 0.92 → 0.975 → 1 scale curve and a small vertical settling offset. The existing one-page snap and one haptic per completed page change remain. Gallery tiles have a short staggered entrance. Reduced motion bypasses spatial transitions.

Validation:

- TypeScript passed; all 16 Moments regressions and 163 production regressions passed.
- Supabase migration `moments_unified_feed_gallery` deployed. `MOMENTS_FEED_GALLERY_OK` verified own/private/public access, expired and deleted exclusions, author-only full archive, private Storage access, equal-timestamp pagination, hidden authors and unread isolation inside a rolled-back transaction. Existing Everyone/access/blocking regressions also passed. No fixture identities or posts were committed.
- Security advisor returned no ERROR findings; existing anonymous-access and leaked-password warnings remain unrelated to this change.
- Android Metro bundle returned HTTP 200. Expo remains running on port 8081. No native release was built.
- Interactive browser demonstration checked three destinations, gallery geometry and full-size opening. Sample imagery is illustrative. Native Android frame rate, haptic feel and physical camera behavior remain unverified for this revision.

## Stronger deck motion — 29 October

- Whole cards now recede to 0.84 scale with up to nine degrees of perspective tilt. A nine-point curve holds the center steady, then opens a more visible gap between the outgoing and incoming shells. The media, author, caption and controls remain one card; photos remain undimmed.
- Beginning a drag compresses the deck slightly. Releasing returns the card smoothly; a completed page change adds a short scale/vertical spring rebound and one haptic. Repeated or programmatic momentum events cannot restart the landing. One native controller drives gesture and landing springs; native scroll interpolation drives the card transforms without per-frame React updates.
- Native springs stop when focus is lost, a sheet opens, the app backgrounds, or the feed mode changes. Reduced motion disables the tilt, compression and rebound. Existing receipt visibility and reaction behavior remain intact.
- TypeScript, 17 Moments regressions and Android Metro HTTP 200 passed. Browser inspection checked the transform matrices, retained rounded shells, and horizontal bounds after a swipe. Physical Android frame rate and haptic feel remain unverified. No release was created.

## Fluid scrolling correction — 29 October

This supersedes the deck motion above. The tilt and spring landing added visual discontinuities, including a forced scale/position change after native scrolling had already settled.

- Removed the gesture/landing spring controller, perspective tilt, extra vertical offsets and post-snap value resets. Native scrolling is now the only clock. Android uses normal deceleration (0.985) instead of fast deceleration (0.9), with existing one-page snapping and one landing haptic.
- The entire rounded card follows the scroll. A shallow 0.985–1 cosine scale with 33 interpolation samples has no slope at the center or far endpoints. Reduced motion uses plain native paging.
- Memoized the native scroll binding, card motion graph, reaction choices and card renderer. Crossing a visibility boundary no longer rerenders untouched offscreen photos or rebuilds their animation graphs.
- Preloads only the next two stills in memory; videos preload their thumbnail rather than the stream. Requests deduplicate and warming failures stay silent/retryable. Feed photos and archive thumbnails use RAM caching, without disk persistence. Access/expiry filtering, author-only archive and loaded-visible receipt rules are unchanged.
- TypeScript, 18 Moments checks and Android Metro HTTP 200 passed. New regressions verify no transform writes or springs on settling, unchanged offscreen image renders, and bounded/deduplicated still prefetching. The updated browser demonstration shows 2D transforms and no page landing animation. Physical Android frame rate has not been measured. No release was created.

## White header glass and silent scrolling — 29 October

This supersedes the scroll haptic and shallow cosine scale described above.

- Removed all scroll haptics, the remaining card scaling, and the interval momentum clamp. A native FlatList handles movement and velocity-based page alignment with normal deceleration. There is no per-frame JavaScript scroll callback or competing card transform. The rounded shell, media and controls move together. The render window retains nearby cards; the existing bounded in-memory still prefetch remains.
- The header now overlays the feed and archive. Expo Blur uses an explicit native target behind the header, with a light tint and restrained intensity. A short white gradient softens its lower edge. Android 31+ uses the GPU path; older Android and binaries without ExpoBlur retain a translucent white fallback rather than CPU blur or a missing-module crash. No blur or dark wash covers the photo body.
- Header clearance is added once before the feed, not to every page. Page height excludes the safe-area header so the original compact card spacing is retained during swipes. Native cell measurements and viewport resize offsets account for this geometry. Refresh progress appears below the header. Archive grid content passes under the same header and retains its saved scroll position.
- TypeScript and all 19 Moments checks passed. Android Metro returned HTTP 200 after adding the SDK-aligned Expo Blur dependency. Checks cover silent scrolling, velocity-based momentum, header/page geometry, absence of scroll animation writes, native target wiring and missing-module fallback. Physical Android frame rate and blur appearance have not been measured on a device. No release was created.

- Browser inspection verified native-like scroll snapping without card transforms, a consistent 12 px gap, header blur and fade, a three-column gallery, and unchanged camera sizing. This is an illustrative interaction preview, not native Android performance evidence.

## Slower one-post paging — 29 October

The free-fling behavior above allowed posts to be skipped and is superseded by this correction.

- SDK 58's Gesture Handler, Reanimated and Worklets drive the feed's scroll position on the UI thread. Drag displacement and release targets are both bounded to the gesture's origin and its immediate neighbors. High velocity cannot multiply the page distance. The release uses a 720 ms cubic Bezier settle; a canceled or short drag returns in 360 ms. Native fling is disabled so it cannot compete with that timing. Whole shells retain their original spacing and no scroll haptics are added.
- Native list virtualization, bounded memory prefetch, receipts and reactions remain. Pulling down at the first post still refreshes; viewport changes reconcile the position, background/modal state stops movement, and reduced motion settles immediately. Screen readers and older binaries without the new native modules retain standard accessible paging with interval momentum disabled. The slower custom timing requires the SDK 58 native modules, which Expo Go includes; old release binaries use the fallback.
- White header feathering now extends 40 px below the header, with ten alpha stops over a 64 px eased tail. Opacity approaches zero gradually rather than falling abruptly over the last 18 px. Native blur remains restricted to the header itself.
- TypeScript, 21 Moments regressions and 163 production regressions passed. New coverage exercises extreme distances/velocities, both bounds, cancellation, short gestures, fixed slow timing, pull-to-refresh, viewport changes and reduced motion. Metro's cache was rebuilt after installing the SDK-aligned dependencies. The Android bundle returned HTTP 200, and the pager contains seven compiled worklet functions; the first pre-restart bundle was rejected as verification because its functions were not transformed for the UI runtime.
- No native release was created. These checks establish source behavior and compilation, not measured Android frame rate or on-device gesture feel. The earlier browser preview predates this timing change.

## Header-only blur and full-width camera — 29 October

- Removed the white gradient and its 40 px extension. Native blur stays confined to the header bounds; older binaries retain only a header-sized translucent fallback. The feed's one-post 720 ms paging remains unchanged.
- Live capture and captured/uploaded media previews now span the screen width without horizontal gutters, rounded clipping, or a scale entrance that temporarily reintroduced side gaps. Camera controls, centered captions and send flow retain their behavior.


## Isolated posts and larger gaps — 29 October

- Feed separators now clear the entire safe-area header plus 32 px. The page step is the photo page height plus that separator, so the preceding post is fully above the viewport and the next post is fully below it when settled. Photo dimensions remain unchanged. Separators appear only between posts, allowing the final post to align exactly.
- Native controller and accessible fallback use the same increased page step. Cell offsets and viewport resize restoration use it too. Existing one-post gesture limits, 720 ms settling, silent scrolling, header-only blur and full-width camera remain.


## Transparent header and navigation — 29 October

- Removed the header blur, its native capture target, its fallback fill, and the unused Expo Blur dependency. The header is now only the controls over a transparent view.
- Removed the bottom dock capsule, selected-tab surface, and camera button fill. Feed, Camera and Archive appear as bare icons; selected states, accessible hit areas, press feedback and smooth width resizing remain.
- This supersedes the earlier header blur and dock background descriptions. Feed spacing, one-post limits, 720 ms settle and full-width camera remain unchanged.


## Floating navigation capsule — 29 October

- Restored the rounded dock, sliding selected surface and central camera button. The dock is now absolutely positioned with safe-area spacing and a transparent outer wrapper. Touches outside the capsule pass through to the feed.
- Removed the in-flow footer and bottom safe-area wrapper from Moments. Feed media fills the available screen behind the capsule, eliminating the white footer strip. Captions and reaction controls retain clearance above the dock; archive rows have trailing scroll clearance so the last tiles remain reachable. The header remains transparent.


## Centered portrait cards — 29 October

- Feed and archive viewer media are centered in the available space above the floating dock, with a target height of 1.45 times the card width. Smaller windows cap the height to preserve header/dock clearance. The update follows the shorter-card request and the subsequent request to make those centered cards taller.
- Removed all dock shadow/elevation styles. Caption and reaction controls remain inside the centered media; the full-width camera, single-post gesture limits and larger inter-post gaps remain intact.
- TypeScript, 20 Moments checks and Android Metro HTTP 200 passed. Native visual appearance remains unverified on a physical device.

