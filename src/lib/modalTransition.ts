import { createContext } from 'react';

/** Size transitions wait until the parent sheet has finished travelling. */
export const ModalTransitionContext = createContext(false);

export const MODAL_ENTER = { popup: 260, sheet: 380, screen: 380, scrim: 250 };
export const MODAL_EXIT = { popup: 220, sheet: 360, screen: 360, scrim: 220 };
export const MODAL_ENTER_CURVE = [.18, .82, .28, 1] as const;
export const SHEET_ENTER_CURVE = [.24, .72, .26, 1] as const;
/** Let the native window commit its first layout before starting the full-screen slide. */
export const SHEET_FIRST_FRAME_DELAY = 24;
export const POPUP_EXIT_CURVE = [.35, 0, .6, 1] as const;
export const SHEET_EXIT_CURVE = [.42, 0, .8, .55] as const;
export const POPUP_TRANSLATE = 10;
export const POPUP_SCALE = .955;
