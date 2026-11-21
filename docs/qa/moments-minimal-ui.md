# Moments UI revision — 28 October 2026

- Home: full-width 68dp Moments button above event actions; the tiny header link is removed.
- Feed: heart, three quick emoji and picker stacked on the right of the media. Captions reserve space beside the rail. Author identity remains; timestamps and helper slogans are removed.
- Camera: icon controls, caption presets, audience and Send; no decorative hint or expiry footer. Success shows Sent and the streak count.
- Sheets: direct labels, less secondary copy, and larger essential text. Existing permission/error messages and destructive-action confirmations remain.

Validation: TypeScript passed; 10 Moments regressions and 163 production regressions passed. Metro served the Android development bundle with HTTP 200, and remains running on port 8081.

This revision has not been visually checked on Android. Automatic approval review rejected launching the isolated emulator with “blocked by policy”; no further reason was provided. Earlier native screenshots document the previous design, not this revision. No native release was created.

## Follow-up: bottom navigation and camera

- Removed all top feed tabs. Friends, Everyone, own posts and archive now use an icon-only bottom dock. The camera shortcut is always visible on the feed dock.
- Capture: dark chrome, inset rounded viewfinder, separated shutter/gallery/flip controls, a brief shutter flash and reduced-motion-aware photo reveal.
- Posting: caption stays on the image; preset chips sit underneath. Selected recipients and send arrow share a single bottom row. Progress, success and retry use the existing idempotent publishing flow.
- Closing an edited draft persists it before leaving, guards repeated close taps, and surfaces storage failure. Android back closes the audience sheet first, then saves the draft.
- The interactive conversation preview uses a sample still in place of a live camera. It is a layout and interaction demonstration, not Android device verification.
- Follow-up validation passed: typecheck, 10 Moments regressions (including bottom navigation camera visibility), 163 production regressions, and Android Metro bundle HTTP 200. Browser preview checked viewer → own posts → camera → capture → caption preset → audience → send confirmation.

## Follow-up: whole-card swipe and caption pills

- Each page owns its rounded shell. The photo, author, caption and reaction rail travel together; there is no image-only parallax or fixed rounded feed mask.
- Cards have 10dp horizontal gutters and 6dp vertical gutters. A native-driven scale settles the entire card into place without growing beyond its bounds. Existing page snapping remains; reduced motion disables the scale treatment.
- Feed and composer captions use 14sp semibold text and compact colored pills. Custom captions still wrap without truncation.
- Validation: typecheck and all 12 Moments regressions passed; Android Metro bundle returned HTTP 200. Browser preview checked the second card, shell transform/corner geometry, and compact composer caption. Physical Android animation performance remains unverified. Expo remains running; no release was created.

## Follow-up: centered custom captions and reaction flight

- Caption pills sit on the horizontal center of the photo, with equal space beside them for the reaction rail. New captures and uploads start with Custom selected and an empty caption; restored drafts preserve their saved captions. Custom is the first preset. The composer input is centered too.
- Removed feed and composer photo gradients. Bottom sheets no longer tint the entire screen; their white surface has a light edge shadow. Author text retains a local text shadow for legibility.
- A selected emoji or heart launches 18 matching emoji on a single native animation timeline, with staggered fan-out, upward travel and a fading exit. Removing a reaction does not celebrate. Failure cancels that reaction's burst; stale completion cannot clear a newer one. The overlay never captures touches, is hidden from accessibility, and stops on unmount/background. Reduced motion uses a short stationary emoji fade.
- Whole-card scrolling uses a 0.94 → 0.98 → 1 scale curve. A user drag that settles on a different post triggers one selection haptic; canceled drags and programmatic movement do not.
- Validation: TypeScript, 14 Moments regressions and Android Metro bundle HTTP 200 passed. The interactive preview was checked for undimmed media, centered caption, matching emoji/heart bursts, and blank custom caption entry. This browser demonstration does not establish physical Android frame rate or haptic feel. No release was created.
