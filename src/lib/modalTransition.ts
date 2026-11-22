import { createContext } from 'react';

/** Size transitions wait until the parent sheet has finished travelling. */
export const ModalTransitionContext = createContext(false);

// Enter durations drive the timing fallback (web, older clients, full-screen surfaces); native sheets and popups land on LIQUID springs.
export const MODAL_ENTER = { popup: 240, sheet: 360, screen: 360, scrim: 240 };
// Exits are quicker than entrances: once someone has decided to leave, get out of the way.
export const MODAL_EXIT = { popup: 180, sheet: 300, screen: 320, scrim: 200 };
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
/** A sheet's spring overshoot becomes this much vertical stretch per unit, anchored at the bottom edge. */
export const SHEET_LANDING_STRETCH = .45;
/** Drag-to-dismiss: claim only moves past the native scroll slop, so scroll views inside sheets win first. */
export const SHEET_DRAG_SLOP = 14;
export const SHEET_DISMISS_DISTANCE = 110;
/** Release velocity (points per millisecond) that dismisses even a short flick. */
export const SHEET_DISMISS_VELOCITY = .9;
