# Moments, Home, bartender and sign polish

The user confirmed LIVE PREVIEW B appeared on the phone. Actual local preview receipts recorded both opening and continuing. The running preview then returned to normal live development mode on `exp://192.168.1.217:8083`, without the startup marker.

## Moments and Home

- The sender container uses native layout transitions for width changes. Its last visible sender remains displayed between page visibility thresholds, while media activation/seen receipts still require genuine visibility. Paging remains on the UI thread, at the established pace, with no paging sounds or haptics.
- Rightward horizontal swipes reset explicitly to Home; vertical paging and the separate archive back action remain available.
- Activity lists only people with `seen_at`; unseen recipients and reaction decorations are removed from that sheet.
- The + emoji action opens a searchable, seven-column virtualized catalogue of 3,963 fully qualified Unicode emoji and variants. Initial render/batch counts are rows, not individual emoji: 8 initial rows, 6 per batch. Overscan expands after sheet entry settles. New emoji glyph availability depends on the phone's fonts.
- Home entrances no longer fade content from transparent. Once revealed, the native entrance does not restart when motion preferences resolve. Welcome layout changes animate, and the avatar uses consistent corner geometry without the second circular black clipping mask or press scaling.
- The disposable grade uses restrained warm channel separation, gentle lifted blacks, saturation/contrast, a faint vignette and fine grain. No blur or unsupported SVG tone-curve filter is used. The browser filter explicitly uses sRGB to match Android's native ColorMatrix rather than SVG's default linear-light preview. Photo export still bakes the displayed grade once.

Emoji data and license: [Unicode emoji test data](https://www.unicode.org/Public/emoji/latest/emoji-test.txt), bundled under `assets/moments` with the Unicode license. Standalone modifier components are excluded; their complete emoji variants remain available.

## Bartender and event

- Delivered-card collapse uses Reanimated height/opacity on compatible native clients. The shrinking outer clip preserves the list/grid corner radius, detaches JS layout callbacks during motion and ignores stale completion callbacks after unmount. The compatibility path also keeps its rounded clip.
- Build a drink/Cocktails content crossfades over retained outgoing content, without exposing an empty white frame. Outgoing content is inaccessible/noninteractive, and incoming actions wait until the overlap ends. Parent size changes use native layout transitions.
- The large Other footer action is removed. Other base and Other mixer are inline options with bounded custom-name inputs, including an otherwise empty bar. Empty custom names cannot proceed; typed names reach the existing manual-order payload. Bartender rounds retain their separate footer action. No new database/RPC contract was introduced.
- The bartender podium always reserves three equal slots, so one bartender has exactly the same column width as three.
- Event entry uses the native bottom-up screen transition and a coordinated header entrance.

## Printable sign

The same PosterArt renders preview/export: current `assets/icon.png` logo, lowercase wordmark, event name, large borderless QR with generous white margins, one Scan to order line, and join code on white. Secondary instructions, date, borders and separators were removed. Export is 2480 px wide at A4 aspect, and waits for the bundled logo to load. Poster text ignores phone font scaling so the print composition remains fixed.

The mocked browser sign was visually inspected and its rendered QR decoded back to the exact test invite URL. Artifact: `.codex-audit/updated-sign-preview.jpg`. This establishes the rendered browser composition and QR, not a physical print or camera-roll export from the S25.

## Verification

- TypeScript passed.
- Production regressions: 156 passed, including native collapse lifetime/corners and custom ingredient submission/empty-name guards.
- Moments regressions: 23 passed, including the retained sender between pages and unchanged visibility-based receipt rules.
- Final Android Hermes production export passed: `index-fe1bfc6a987e1c9e473ba6f20dfda3c6.hbc`.
- Browser preview with mocked backend/media covered custom base + mixer through confirmation/submission, film off/on, emoji search/selection (New Zealand flag), and sign rendering/QR decoding.
- Final Expo source verification matched app entry and 19 screens/components against their served source-map hashes. Evidence: `.codex-audit/event-moments-final-source-proof.json`.

Physical S25 frame presentation, perceived 120 FPS, real-account custom ordering, filtered upload/download on-device and physical printing remain separate from these checks. No claim of perfect native frame rate is made.


## Event navigation opening follow-up

Removed the independent Entrance wrappers from the event header, title and section tabs. The existing native slide_from_bottom transition carries them with the screen, at its existing pace. In particular, the tab bar no longer translates/fades inside the rounded, clipped eventBody container, which caused a separate reveal. Tab-content transitions remain separate from opening navigation.

TypeScript passed. Metro's event-nav-slide-source-proof.json verifies all 27 current source hashes, including EventDetailsScreen and App. Native S25 appearance remains unverified in this pass. Expo is still running on port 8083.
