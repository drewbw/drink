# Pour strength control

Validated 22 October 2026.

- Replaced the exponential ratio control with a linear percentage of base spirit in the mix. This is not ABV.
- Retained the former approximate pour range (11–86%). Light/House/Strong presets are 18/33/80%; both staff and guest Strong orders submit an 80:20 serving proportion.
- Drag previews stay inside the control; release commits once. Vertical gestures remain available to the sheet. Interrupted and multi-touch drags cancel.
- Added precise 1% buttons, presets, screen-reader adjustments, and browser keyboard support.
- Removed the center dot from the thumb.
- Serving metadata stores the exact base/mixer proportions; bartender tickets display percentages, including older ratio tickets. Beer and unmixed spirits do not expose this control.

Guest overview: the success celebration, being-made status, and request prompt are mutually exclusive. The request prompt returns once the celebration has finished and no pending order remains. Increased space between the being-made label, drink, progress line, action buttons, and the following section.

Verification: TypeScript passed; `npm run test:production` passed all 163 checks. Android Expo export passed. Rendered the strength control and the guest overview source with React Native Web; checked the status layout at 320px and 390px widths. Preview data is local and does not submit orders.

Screenshots: `drink-strength-80.png`, `guest-success-clean.png`, and `guest-being-made-spaced.png`.

The screenshot is a component preview. Physical-device gesture/haptic checks and a released Android build remain unverified.
