# Moments and bartender UI — 5 November 2026

Implemented in the nested Expo app. Existing unrelated working-tree changes were preserved. No release binary, OTA update, or store submission was created.

## Changes

- Moments uses viewport-height, edge-to-edge pages, with safe-area controls over the media and no gaps between settled posts. Home keeps its explicit reset action; archive detail keeps its own back action.
- Camera media fills the viewport. Captures are center-cropped to that viewport without stretching. Opening the Android keyboard does not change the photo canvas or the exported filter aspect ratio.
- The optional warm disposable-film treatment uses a color matrix, vignette, and deterministic grain. It is baked into the uploaded photo and thumbnail, with the original retained for preview and toggling. Retries reuse the processed photo rather than applying the filter twice. This is the warm-film direction approved in chat, not a claim of exact POV preset equivalence.
- Moments inputs use keyboard clearance and bounded scrolling. Audience selection has one vertical virtualized list with its inputs in the list header, so later friends remain reachable.
- Home has a compact Moments icon and a deliberate left-swipe entry.
- Shared modal motion animates the surface and backdrop separately, retains closing content, supports interrupted close/reopen, respects reduced motion, and defers follow-up actions until dismissal. Serving details expand and collapse while retaining their measured content.
- Bartender recent orders use drink artwork and ingredient cards. The grey mode divider is removed. The empty cocktail screen contains only its illustration, title, and Build a drink action; recent orders and auxiliary footer links are hidden there.
- Name suggestions include profile photos through the existing authenticated profile lookup. Glass labels read House, Short, Tall, and Wine while retaining compatible stored values. Strength has a percentage slider; default recipe strength no longer receives the black custom-strength badge.
- Alert card padding is reduced to 18 points. The bell audio was raised by 5.92 dB to a 0.94 peak, with zero clipped PCM samples; in-app bell gain is 0.85. Bell playback follows the notification-sound preference independently of interface sound effects. Native notification sounds use bundled assets and require a new app binary to incorporate the changed WAV.

## Verification

- TypeScript passed.
- Production regressions: 147 passed.
- Moments regressions: 22 passed, including full-height paging, safe camera cropping, filter export/retry, keyboard-invariant export height, and sheet input clearance.
- Android production JavaScript/Hermes export passed.
- Rendered browser checks used the real UI components with mocked data at 390 × 844 and 320 × 568: feed, Home entry, camera/filter, audience sheet, serving controls, recipient card, empty cocktails, and compact alert.
- Metro health endpoint returned `packager-status:running` on port 8081, using Expo Go and LAN mode.

## Native verification limit

The isolated Android emulator launched the updated app, but its HTTPS trust configuration prevented disposable-account sign-in. Automatic approval review rejected launching a local QA bridge as “blocked by policy” without a more specific reason. No certificate validation was disabled. Authenticated native keyboard, camera/filter export, perceived animation smoothness, physical-speaker loudness, and background push delivery are therefore not claimed as verified.

The two disposable QA identities, their private event, and their four Storage objects were removed. Stored session material was deleted locally, and the isolated emulator was stopped.
