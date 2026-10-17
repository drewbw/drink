import { LiquidSegmentedControl } from './LiquidSegmentedControl';
import type { OrdersView } from '../lib/orderMemory';

const OPTIONS = [
  { value: 'grid', label: 'Tiles view', icon: 'grid-outline', iconOnly: true },
  { value: 'list', label: 'Single view', icon: 'list-outline', iconOnly: true },
] as const;
export function OrdersViewSlider({ view, onChange, disabled }: { view: OrdersView; onChange: (view: OrdersView) => void; disabled?: boolean }) {
  return <LiquidSegmentedControl accessibilityLabel="Orders view" options={OPTIONS} value={view} onChange={onChange} disabled={disabled} style={{ width: 88 }} />;
}
