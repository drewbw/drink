import type { WrappedReceipt } from '../EventWrappedCard';
import { ClassicStyle } from './ClassicStyle';
import { FilmStyle } from './FilmStyle';
import { HeadlineStyle } from './HeadlineStyle';
import { ReceiptStyle } from './ReceiptStyle';
import type { WrappedData, WrappedStyle } from './shared';
import { SnapshotStyle } from './SnapshotStyle';

export type { WrappedData, WrappedFormat, WrappedMedia, WrappedStyle, WrappedStyleComponentProps, WrappedStyleProps } from './shared';
export { LOGICAL_HEIGHT, LOGICAL_WIDTH, posterHeight, WRAPPED_STYLE_FORMATS } from './shared';
export { WrappedStylePicker } from './WrappedStylePicker';

// Compile-time guard: the receipt the screen already builds must satisfy every style.
// If EventWrappedCard's WrappedReceipt changes shape, this line fails tsc.
const receiptFitsStyles = (receipt: WrappedReceipt): WrappedData => receipt;
void receiptFitsStyles;

/** Five distinct looks: the original card, the bar tab, a type-led poster, a photo-led print and the night laid out on a light table. */
export const WRAPPED_STYLES: WrappedStyle[] = [
  // The original 1.1.0 card stays first, so it is the default.
  { id: 'classic', name: 'Classic', Component: ClassicStyle },
  { id: 'receipt', name: 'Receipt', Component: ReceiptStyle },
  { id: 'headline', name: 'Headline', Component: HeadlineStyle },
  { id: 'snapshot', name: 'Snapshot', Component: SnapshotStyle },
  { id: 'film', name: 'Film', Component: FilmStyle },
];

export function getWrappedStyle(id: string | null | undefined) {
  return WRAPPED_STYLES.find((style) => style.id === id) ?? WRAPPED_STYLES[0];
}
