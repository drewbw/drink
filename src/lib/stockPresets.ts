import { CATALOGS, inStock, type BarItem, type BarKind } from './bar';
import { getSessionUser, supabase } from './supabase';
import { withTimeout } from './network';
export type PresetItem = { kind: BarKind; item_key: string; name: string; detail: string | null; custom: boolean; quantity: number };
export type StockPreset = { id: string; name: string; items: PresetItem[] };
export function presetFromStock(items: BarItem[]): PresetItem[] {
  return items.filter(inStock).map(({ kind, item_key, name, detail, custom, quantity }) => ({ kind, item_key, name, detail, custom, quantity: quantity ?? 1 }));
}
export function presetChoices(items: BarItem[]): PresetItem[] {
  const choices = new Map<string, PresetItem>();
  for (const [kind, entries] of Object.entries(CATALOGS)) for (const item of entries) choices.set(`${kind}:${item.key}`, { kind: kind as BarKind, item_key: item.key, name: item.name, detail: null, custom: false, quantity: 1 });
  for (const item of items) choices.set(`${item.kind}:${item.item_key}`, { kind: item.kind, item_key: item.item_key, name: item.name, detail: item.detail, custom: item.custom, quantity: item.quantity && item.quantity > 0 ? item.quantity : 1 });
  return [...choices.values()];
}
export async function getStockPresets(): Promise<StockPreset[]> {
  if (!supabase) throw new Error('Stock presets are unavailable.');
  const { data: session, error: sessionError } = await withTimeout(getSessionUser());
  if (sessionError || !session.user) throw sessionError ?? new Error('Please sign in again.');
  const { data, error } = await withTimeout(supabase.from('bar_stock_presets').select('id,name,items').eq('user_id', session.user.id).order('created_at'));
  if (error) throw error;
  return data ?? [];
}
export async function saveStockPreset(name: string, items: PresetItem[]): Promise<StockPreset> {
  if (!supabase) throw new Error('Stock presets are unavailable.');
  const { data, error } = await withTimeout(supabase.from('bar_stock_presets').insert({ name: name.trim(), items }).select('id,name,items').single());
  if (error) throw error;
  return data;
}
export async function deleteStockPreset(id: string) {
  if (!supabase) throw new Error('Stock presets are unavailable.');
  const { error } = await withTimeout(supabase.from('bar_stock_presets').delete().eq('id', id));
  if (error) throw error;
}
export async function applyStockPreset(eventId: string, items: PresetItem[]) {
  if (!supabase) throw new Error('Stock presets are unavailable.');
  const { error } = await withTimeout(supabase.rpc('apply_bar_stock_preset', { target_event_id: eventId, stock_items: items }));
  if (error) throw error;
}
