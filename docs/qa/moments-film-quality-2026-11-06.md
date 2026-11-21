# Moments film, capture quality and motion

- Film toggle now uses the bundled Ionicons film-outline glyph. The grade adds stronger contrast and colour separation, cool shadows, warm midtones, a restrained lens vignette and visible fine grain. No blur. Gradient offsets use supported percentage syntax; the previous .64 offset produced native warnings.
- Camera controls are a separate absolute overlay, following CameraView's actual supported contract. Native camera children previously generated an Expo warning. Mock-rendered controls remain reachable; physical S25 overlay QA remains outstanding.
- Capture asks Expo for its largest enumerated still size and requests JPEG quality 1. Camera-size enumeration is bounded and falls back to native defaults on unsupported clients. Picker requests quality 1.
- Photo preparation preserves decoded/cropped source pixel dimensions, with no 1600 px cap and no upscaling. Thumbnails remain at most 600 px. JPEG quality starts at 1 and reduces only when needed for the existing 25 MB upload limit; dimensions stay unchanged. Unsupported oversize media fails clearly.
- Film publishing mounts a separate source-resolution photo-only canvas, waits for image/grain readiness and native drawing, then captures at its actual pixel dimensions. No fixed 1080 px export. Canvas is unmounted immediately after capture, with timeout/error cleanup. Drafts retain the original source; upload retries reuse the baked file rather than applying the grade twice.
- Downloads already save the published media object, which contains the baked filter. Regression coverage asserts the signed media path/download URL and saved file; it does not use the thumbnail or original source.
- Right swipes use native popTo(Home), or a backward Home replacement for a deep-link root. Unsafe history falls back to the explicit Home reset; the Home button still always resets. Home replacement uses pop animation direction.
- Profile counters use a 1250 ms eased UI-thread count on compatible native clients. Incoming stats continue from the current displayed value; a new profile focus explicitly replays. Reduced motion remains supported. The fallback follows the same continuation behavior.

## Verification

- TypeScript passed.
- Moments regressions: 26 passed, including resolution selection, source-sized export, keyboard framing, baked-file retry, published-media download, byte-limit compression, image-handle cleanup, native counter continuation and Home navigation.
- Production regressions: 156 passed. Counter fixture updated to emit actual numeric values for its animation listener.
- Android Hermes export: .codex-audit/film-quality-android-export (final bundle listed in metadata/export log).
- Running Metro source proof: .codex-audit/film-final-source-proof.json, 24 exact source hashes, dev=true, 192.168.1.217:8083.
- Browser camera comparison uses mocked capture/media, with the actual film component. Final screenshot: .codex-audit/disposable-strong-final.jpg. Mock icons are placeholders; the real film-outline glyph is present in the installed icon map.

## Device limits

No physical-device camera-resolution, saved-photo pixel comparison, transition-direction recording or sustained frame-rate measurement was obtained in this pass. Expo's available camera modes are not a guarantee of Samsung stock-camera 200 MP, RAW or computational processing. Native image capture is intentionally cropped to the full-screen viewfinder ratio. Local status/manifest/source proof verifies what Metro serves, not that the phone loaded or rendered every edit.


## Follow-up: brighter film and clipped profile counters

- Rebalanced the film matrix for stronger colour separation with brighter midtones and open shadows. Reduced vignette maximum opacity from 22% to 6%, moved its clear inner stop to 74%, and reduced grain opacity from 42% to 28%. There is no blur in the grade.
- Halved the broad dark camera overlays. The feed header/footer overlays are also lighter; its bottom gradient covers the lowest 30% rather than 45% of the image.
- Native counters now stretch to each stat cell, instead of inheriting the width of a different hidden Text renderer. Both measurement and display use tabular digits with zero negative letter spacing. Added vertical room and centered the input, with explicit font fitting for narrow cells/large counts and system font-scale handling. Layout updates do not restart the UI-thread count animation. The hidden measurement text stays on one line; the compatibility Text counter fits to available width.
- Regression coverage checks full-width sizing, a six-digit count in a 64-point cell, and adequate line height. Moments 26 passed; production 156 passed; TypeScript passed.
- Final browser film preview: .codex-audit/disposable-brighter-final.jpg (mock camera, actual filter). Native counter clipping still requires physical S25 confirmation; the test validates its layout/font-sizing contract rather than Android pixel output.
- Current Android export: .codex-audit/film-brighter-android-export. Current Metro proof: .codex-audit/film-brighter-source-proof.json (24 exact source checks). Expo remains on 192.168.1.217:8083 in live development mode.


## Follow-up: original stats font, zoom, unread count and louder bell

- Restored the original Profile stats typography by removing the tabular-number and zero-letter-spacing overrides. The existing Manrope font and -1.3 spacing pass through again; full-cell fitting and vertical clipping guards remain.
- Slightly strengthened the film colour matrix again, retaining the brighter shadows, 6% vignette and reduced grain from the previous pass. Mock-camera visual check: .codex-audit/disposable-final-zoom-pass.jpg.
- Added MomentCameraZoom: pinch, zoom in/out and reset controls. Normalized Expo zoom stays in [0,1], runs locally without rerendering the composer, stops during capture/initialization, and resets when camera facing remounts. CameraView still has no unsupported children and the highest-size capture pipeline remains intact. Controls do not promise an optical ratio or lens switch; available zoom depends on Expo/device camera support.
- The existing unread-summary-backed badge now sits beside the Home Moments ring. Existing private broadcast/focus/poll refresh remains; foreground return also refreshes. Zero hides the badge and counts cap at 99+. Mock screenshot: .codex-audit/home-unread-beside-ring.jpg.
- Bell player volume increased from .85 to 1. Bell waveform RMS increased from .20695 to .28884 with peak .94455, no clipped samples, same pitch/sample rate/duration. Notification opt-out still suppresses it. Metro's served bell.wav is byte-identical to the updated local asset. Native installed push sounds still need a new binary; Expo Go uses the in-app player.
- TypeScript passed. Moments 27 passed, including pinch/button bounds, capture lockout, camera reset, foreground badge refresh and original numeral typography. Production 156 passed, including notification sound opt-out independence.
- Android Hermes export: .codex-audit/zoom-film-android-export/_expo/static/js/android/index-9fd899b7463d4113fc8dcab584d98fb5.hbc.
- Metro proof: .codex-audit/zoom-source-proof.json, now checks 27 source files including camera zoom, unread entry and sound player. Server remains exp://192.168.1.217:8083.
- Mock preview verifies UI controls/state and appearance; it does not verify physical pinch responsiveness, optical quality, on-phone typography pixels or perceived speaker volume.


## Custom ingredients, film and upload fill follow-up

Deployed migration 20261106064137_bartender_custom_ingredients. The existing validate_drink2_order trigger now permits unlisted ingredients of 1-60 characters only for walk-up orders created by authorized bar managers. Listed stock keeps its existing availability/off-menu checks, and guest orders retain stock validation. Verified the deployed guard; no real order was submitted for end-to-end verification.

Film matrix has slightly stronger separation and lifted cool shadows; grain opacity is .34. Both native and compatibility upload fills now have borderRadius 99, inside the existing rounded/clipped track. TypeScript and 28 Moments regressions passed.

Zoom-out from an existing digital zoom to normal framing is implemented. Android Expo Go's current CameraView does not expose ultra-wide lens selection; 0.5x S25 capture remains unsupported here and requires a native camera integration/build. No false 0.5x control was added.
