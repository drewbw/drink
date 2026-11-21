# Moments recovery and POV reference update — 2026-11-08

## Changes
- Film readiness now accepts the native image load event, including cached Android/Fresco images. SVG's cache-hit renderer does not dispatch its own onLoad event. Readiness fires once per photo/filter key and ignores old callbacks.
- Filter export renders at the visible frame position, under the camera controls, instead of outside the Android viewport. Export pixel dimensions remain capped at 2048 and keep the original phone framing when the keyboard is open.
- Three attempts with 800 ms / 2 second backoff for temporary failures; permission/validation failures stop immediately. The same post ID is reused, already-published uploads are reconciled, and visible progress never moves backwards.
- Drafts copy photos, thumbnails and optional originals to app document storage before posting; saving and clearing are serialized. Successful posts remain successful if clearing local metadata fails. Media is retained through the send celebration and removed afterward.
- Deployed migration repairs byte metadata for an owned, unpublished draft when a retry changes compression/filtering, and renews an expired draft. Published and foreign posts remain unchanged.
- Send now uses a paper-airplane outline.

## Reference calibration
The new comparison contains different outdoor scenes, so it cannot establish exact pixel parity. Only shared visor/dashboard features were registered: 42 homography inliers across two regions. The prior colour mix regularizes a new contrast/black-point fit; an explicit cool black floor retains the reference's teal shadows. The overcast sky is an approximate tonal anchor, not a claimed geometrically matched patch.

On 14 held-out shared-surface samples, mean absolute RGB error falls from 37.25 to 24.96 levels/255 including the black-floor stage (matrix-only 22.13). This is sparse, scene-specific evidence, not a claim of an identical proprietary POV filter. Grain and lens falloff retain their existing restrained settings. Preview and filtered export use the same component. Fitting evidence: ignored .codex-audit/fit-pov-shared-surfaces.py and pov-shared-surface-fit.json.

## Verification
- TypeScript passed.
- Moments regressions: 36 passed, including native cached-image readiness, finite retry exhaustion, permission rejection, document persistence after cache deletion, ordered clear, lost publish responses, partial thumbnail-upload recovery and monotonic progress.
- Production regressions: 156 passed before the final black-floor-only visual refinement; rerun recorded in the accompanying audit logs.
- Live rollback-only database simulations: pending byte changes, invalid-byte rejection, foreign-account rejection, expired-draft renewal and published immutability passed. No test post was committed.
- No Android device was connected. Physical-device rendering/upload and delivery in a new installed release remain unverified. Offline uploads still need connectivity and a retry after the bounded automatic attempts; there is no claim of unlimited background delivery.
