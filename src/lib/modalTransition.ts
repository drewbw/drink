import { createContext } from 'react';
import type { SharedValue } from 'react-native-reanimated';

/** Size transitions wait until the parent sheet has finished travelling. */
export const ModalTransitionContext = createContext(false);

// Enter durations drive the timing fallback (web, older clients, full-screen surfaces); native sheets land on SHEET_SPRING, popups on POPUP_SPRING.
export const MODAL_ENTER = { popup: 240, sheet: 360, screen: 360, scrim: 240 };
// Exits are quicker than entrances: once someone has decided to leave, get out of the way.
export const MODAL_EXIT = { popup: 180, sheet: 260, screen: 320, scrim: 200 };
export const MODAL_ENTER_CURVE = [.18, .82, .28, 1] as const;
export const SHEET_ENTER_CURVE = [.22, .8, .24, 1] as const;
/** Let the native window commit its first layout before starting the full-screen slide. */
export const SHEET_FIRST_FRAME_DELAY = 24;
export const POPUP_EXIT_CURVE = [.35, 0, .6, 1] as const;
export const SHEET_EXIT_CURVE = [.42, 0, .8, .55] as const;
export const POPUP_TRANSLATE = 10;
export const POPUP_SCALE = .94;
/** Reduced motion swaps travel for a quick cross-fade. */
export const REDUCED_FADE = 160;
/**
 * Every slide-up sheet (SmoothModal sheets, Join / Create event) moves on transforms only: one translateY driven by
 * one value, with the scrim derived linearly from that same value. Damping ratio ~1.0 (critically damped), so the
 * sheet glides in and settles with no overshoot: nothing to stretch, no gap under it, no velocity "wall" at rest.
 * Visibly settled in ~420 ms over a full screen of travel.
 */
export const SHEET_SPRING = { damping: 36, stiffness: 320, mass: 1 } as const;
/** A sheet dragged and let go without dismissing springs back on this, carrying the finger's speed (ratio ~1.0). */
export const SHEET_SNAP_BACK = { damping: 35, stiffness: 300, mass: 1, overshootClamping: true } as const;
/**
 * A dismissing release: one spring off the bottom carrying the finger's speed (ratio ~0.85, so it eases away rather
 * than snapping); clamped, so it ends the frame it is fully off screen. With the release speed capped at
 * SHEET_FLING_MAX_VELOCITY even a hard flick takes ~330 ms to clear the screen (a slow let-go ~350 ms).
 */
// Softer than before so even a flick glides away (~500 ms) rather than vanishing.
export const SHEET_FLING = { damping: 20, stiffness: 120, mass: 1, overshootClamping: true } as const;
/** The fastest release a fling carries, in sheet travels per second (~1.3 screen heights/s). */
export const SHEET_FLING_MAX_VELOCITY = 1.3;
/**
 * The modal sheets' landing: the rise itself never overshoots (no gap can open under a sheet whose shape the modal
 * does not know), so the liquid settle is a bottom-anchored swell instead. It eases up from rest over `rise` ms,
 * starting `delay` ms into the rise so it peaks as the sheet arrives, to 1 + `scale` (the sheet's top edge rises
 * ~1.8% of the sheet's height), then springs back (ratio ~0.68: no visible dip, no wobble). A snap-back after an
 * upward flick replays it, scaled by the flick.
 */
export const SHEET_SETTLE = { scale: .018, delay: 150, rise: 150, spring: { damping: 22, stiffness: 260, mass: 1 } } as const;
/** The grip pill while a sheet is dragged: up to 30% wider and 20% thinner, springing back with a hair of jelly on release. */
export const SHEET_GRIP = { stretch: .3, thin: .2, spring: { damping: 14, stiffness: 320, mass: .6 } } as const;
/**
 * Join / Create event (SheetPage) is a full-screen page with a skirt of its own colour below it, so it can rise on a
 * real overshoot: ratio ~0.79, ~1.7% past rest, settled in ~450 ms.
 */
export const SHEET_PAGE_SPRING = { damping: 24, stiffness: 230, mass: 1 } as const;
/**
 * A SheetPage arriving (Join / Create event): critically damped and clamped, the spring a card and the event page
 * arrive on. It is moving from its first frame, 90% up in ~150ms and at rest in ~250ms, exactly where it belongs:
 * no overshoot to settle back from.
 */
/** A sheet's open: one solid rise on the platform sheet curve (fast off the mark, a long soft landing), no spring, so
 *  it can never overshoot or settle at the top. The content rides with it (no trail on the way in). */
export const SHEET_PAGE_ARRIVE = { duration: 420, curve: [.32, .72, 0, 1] as const };
/** How far below the page its skirt reaches (comfortably more than the overshoot). */
export const SHEET_PAGE_SKIRT = 72;
/** SheetPage content trails the page by up to `max` px (soft-clamped) and settles on `spring` right behind it (critically damped: it closes the gap once and stops, no wobble). */
export const SHEET_CONTENT_TRAIL = { max: 9, spring: { damping: 41, stiffness: 420, mass: 1 } } as const;
/** Inside a modal sheet on the native driver (null elsewhere): the grip stretch, 0 at rest and toward 1 while pulled. */
export const SheetMotionContext = createContext<SharedValue<number> | null>(null);
/**
 * A sheet's close (button, backdrop, back): a ~1% bottom-anchored swell over `lift.duration` ms (the top edge rises a
 * few px, no gap) that relaxes over `relax` ms, while from `delay` ms the sheet glides down over `glide.duration` ms
 * on a soft ease-in-out, visible the whole way: ~470 ms in all, unmounted the frame it ends. The scrim is the same
 * value. Drag-dismiss uses SHEET_FLING with the finger's speed instead. (SheetPage's back uses the glide alone.)
 */
// Deliberately unhurried (the user wants closes slow and liquid): a softer, longer lift, then a ~680 ms glide whose
// gentle start and long smooth middle keep the sheet visibly sliding the whole way down (~800 ms in all).
export const SHEET_EXIT = { lift: { swell: .8, duration: 130 }, relax: 320, delay: 110, glide: { duration: 680, curve: [.45, 0, .25, 1] as const } } as const;
/** Drag-to-dismiss: claim only moves past the native scroll slop, so scroll views inside sheets win first. */
export const SHEET_DRAG_SLOP = 14;
export const SHEET_DISMISS_DISTANCE = 110;
/** Release velocity (points per millisecond) that dismisses even a short flick. */
export const SHEET_DISMISS_VELOCITY = .9;

/**
 * Centre pop-ups (alerts, confirms, small cards) on the native driver. Appear: scale POPUP_ENTER.scale -> 1 on
 * POPUP_SPRING (damping ratio 0.5: crosses 1 at ~120 ms, peaks ~1.6% past full size at ~180 ms, settled by ~400 ms;
 * the dip that follows is ~0.3% of size, so no wobble), with a POPUP_TRANSLATE upward drift that
 * settles with it. Opacity and the backdrop are the same progress clamped to 0..1, so both are in by ~120 ms.
 */
export const POPUP_SPRING = { damping: 20, stiffness: 400, mass: 1 } as const;
export const POPUP_ENTER = { scale: .9 } as const;
/** While the scale is past 1, width leads height by this fraction of the overshoot: a hair of liquid squash. */
export const POPUP_SQUASH = .25;
/**
 * Disappear (~200 ms, unmounted when the fade ends): a quick inhale to `inhale.scale`, then an accelerating shrink
 * to `shrink.scale` with a `drift` px fall. Opacity and backdrop (one value) start `fade.delay` ms in and reach 0
 * just before the shrink ends, so the fade leads the scale by a hair and nothing is left to flash.
 */
export const POPUP_EXIT = {
  inhale: { scale: 1.015, duration: 60 },
  shrink: { scale: .86, duration: 150, curve: [.5, 0, .9, .6] as const },
  drift: 7,
  fade: { delay: 40, duration: 160, curve: [.4, 0, .7, 1] as const },
} as const;
/**
 * A blocked dismiss (backdrop tap / back on a dialog that must be answered): a ~2% swell that eases out over `push` ms
 * (so it peaks at rest, no snap) and springs back (ratio ~0.6: a ~0.2% dip after, no wobble).
 */
export const POPUP_NUDGE = { scale: .02, push: 90, spring: { damping: 22, stiffness: 320, mass: 1 } } as const;
/** Content resizing inside an open pop-up: a soft, essentially overshoot-free spring (ratio ~0.84). */
export const POPUP_LAYOUT_SPRING = { damping: 26, stiffness: 240, mass: 1 } as const;
/** Dialog buttons: a soft squeeze to this scale while held. */
export const POPUP_PRESS = { scale: .97, spring: { damping: 22, stiffness: 420, mass: .7 } } as const;
/**
 * Present inside a pop-up on the native driver (null elsewhere, including sheets nested in one): `nudge` plays the
 * blocked-dismiss pulse.
 */
export const PopupMotionContext = createContext<{ nudge: () => void } | null>(null);
