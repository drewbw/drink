import { supabase } from './supabase';
import { withTimeout } from './network';
export type StockSettings = { auto_quantity: boolean; consumption_rate: number };
export const DEFAULT_STOCK_SETTINGS: StockSettings = { auto_quantity: false, consumption_rate: 1 };
export async function getStockSettings(eventId: string): Promise<StockSettings> {
  if (!supabase) throw new Error('Stock is unavailable.');
  const { data, error } = await withTimeout(supabase.from('event_stock_settings').select('auto_quantity,consumption_rate').eq('event_id', eventId).maybeSingle());
  if (error) throw error;
  return data ?? { ...DEFAULT_STOCK_SETTINGS };
}
export async function saveStockSettings(eventId: string, settings: StockSettings) {
  if (!supabase) throw new Error('Stock is unavailable.');
  const { error } = await withTimeout(supabase.rpc('set_stock_automation', { target_event_id: eventId, enabled: settings.auto_quantity, rate: settings.consumption_rate }));
  if (error) throw error;
}
