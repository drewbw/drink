export const ORDER_TICKET_GAP = 10;
export const ORDER_UNDO_DURATION = 1200;
export const ORDER_COLLAPSE_DURATION = 380;
export const ORDER_COLLAPSE_CURVE = [.4, 0, .35, 1] as const;
export const ORDER_DETAIL_FADE_STOPS = [0, .52, 1];
export const ORDER_DETAIL_FADE_VALUES = [1, 1, .2];
/** The collapse after "Delivered": a soft spring that never overshoots, so the row closes with no bounce or jump. */
export const ORDER_COLLAPSE_SPRING = { damping: 26, stiffness: 190, mass: 1, overshootClamping: true };
