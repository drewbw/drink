import { EventWrappedCard, type WrappedReceipt } from '../EventWrappedCard';
import type { WrappedStyleComponentProps } from './shared';

/** The bar-tab receipt, adapted to the shared style registry. */
export function ReceiptStyle({ width, format, receipt, posterRef, onLayout }: WrappedStyleComponentProps) {
  return <EventWrappedCard
    width={width}
    format={format}
    receipt={receipt as WrappedReceipt}
    posterRef={posterRef as Parameters<typeof EventWrappedCard>[0]['posterRef']}
    onLayout={onLayout}
  />;
}
