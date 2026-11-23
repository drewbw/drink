import type { WrappedReceipt } from '../EventWrappedCard';
import { BigNumberStyle } from './BigNumberStyle';
import { ClassicStyle } from './ClassicStyle';
import { InColourStyle } from './InColourStyle';
import { PeakHourStyle } from './PeakHourStyle';
import type { WrappedData, WrappedStyle } from './shared';
import { TopFiveStyle } from './TopFiveStyle';

export type { WrappedData, WrappedFormat, WrappedMedia, WrappedStyle, WrappedStyleComponentProps, WrappedStyleProps } from './shared';
export { LOGICAL_HEIGHT, LOGICAL_WIDTH, posterHeight, WRAPPED_STYLE_FORMATS } from './shared';
export { WrappedStylePicker } from './WrappedStylePicker';

// Compile-time guard: the receipt the screen already builds must satisfy every style.
// If EventWrappedCard's WrappedReceipt changes shape, this line fails tsc.
const receiptFitsStyles = (receipt: WrappedReceipt): WrappedData => receipt;
void receiptFitsStyles;

/**
 * Five looks: the original card, then four bold story cards, each its own composition:
 * the total as a giant hero, the night's number ones as a ranked list, the stats as
 * stacked colour bands, and the peak hour on an hour-by-hour strip.
 */
export const WRAPPED_STYLES: WrappedStyle[] = [
  // The original 1.1.0 card stays first, so it is the default.
  { id: 'classic', name: 'Classic', Component: ClassicStyle },
  { id: 'big-number', name: 'Big Number', Component: BigNumberStyle },
  { id: 'top-five', name: 'Top 5', Component: TopFiveStyle },
  { id: 'in-colour', name: 'In Colour', Component: InColourStyle },
  { id: 'peak-hour', name: 'Peak Hour', Component: PeakHourStyle },
];

export function getWrappedStyle(id: string | null | undefined) {
  return WRAPPED_STYLES.find((style) => style.id === id) ?? WRAPPED_STYLES[0];
}
