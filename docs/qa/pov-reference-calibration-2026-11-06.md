# Reference-calibrated Moments film grade

The supplied POV-stamped 1000236054 image is the target; the unstamped 1000236051 image is the input. These have different framing, viewpoint and resolution, so they are not an exact pixel-aligned original/export pair. The new grade is calibrated to their overlapping content, not advertised as an identical reproduction of the proprietary POV implementation.

## Measurement

SIFT found 734 candidate matches, with 669 homography inliers. Warped the input in memory, eroded the overlap boundary and excluded the bottom watermark area. Compared low-pass RGB samples with edge rejection. Fit a brightness-balanced, robust affine colour transform with identity regularization, using alternating spatial blocks for training and evaluation. Fitting code and report are in ignored .codex-audit/fit-pov-reference.py and pov-pair-fit.json; reference photos remain outside product assets.

On held-out aligned, low-pass, masked pixels, matrix-only mean absolute RGB error is 4.969 levels out of 255; the previous grade scores 13.756. This measures colour accuracy on this one pair. It does not measure native rendering, grain, watermark reproduction, exact geometric agreement or performance on unseen skin tones/night scenes.

## Implementation

Replaced the repeatedly guessed warm/saturated colour matrix with the measured transform. Fine grain opacity .12 and lens falloff .02 provide restrained texture. No POV branding/date stamp was added. The same MomentFilmPhoto component is used for preview and source-resolution upload baking, preserving filtered downloads through the existing published-media flow.

Actual component browser review uses sRGB, matching Android's matrix colour space. Three-panel screenshot: .codex-audit/pov-calibrated-comparison.jpg, original / DRINK2 calibrated / POV target. Framing is intentionally unchanged in the displayed source images.

TypeScript and Moments regressions passed. Metro source verification is .codex-audit/pov-reference-source-proof.json. Physical S25 rendering and identical results across other scenes have not been verified.
