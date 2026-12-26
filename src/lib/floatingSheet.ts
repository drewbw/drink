import type { ViewStyle } from 'react-native';

/** Space between a sheet and the screen's edges: sheets float, never joined to the bottom. */
export const SHEET_EDGE = 12;

/** Fills the screen behind a sheet and holds it off the sides. */
export const FLOATING_HOST: ViewStyle = { flex: 1, justifyContent: 'flex-end', paddingHorizontal: SHEET_EDGE };

/** The sheet's shape: rounded all the way round, and no wider than it needs to be on a tablet. */
export const FLOATING_SHEET: ViewStyle = { width: '100%', maxWidth: 480, alignSelf: 'center', borderRadius: 34 };

/** The sheet's bottom margin: clear of the phone's home bar, or just above the keyboard. */
export const sheetGap = (bottomInset: number, keyboard = 0) => keyboard ? SHEET_EDGE : Math.max(bottomInset, SHEET_EDGE);
