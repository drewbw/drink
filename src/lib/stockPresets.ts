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
/**
 * The house default every new event can start with ("Auto stock bar"): the bottles, soft drinks,
 * water and coffee basics most nights need, each starting full.
 */
const DEFAULT_LINES: Array<[BarKind, string, string]> = [
  ['alcohol', 'bourbon', 'Bourbon'], ['alcohol', 'scotch', 'Scotch'], ['alcohol', 'whiskey', 'Whiskey'], ['alcohol', 'brandy', 'Brandy'],
  ['alcohol', 'dark-rum', 'Dark rum'], ['alcohol', 'gin', 'Gin'], ['alcohol', 'aperol', 'Aperol'], ['alcohol', 'vodka', 'Vodka'],
  ['alcohol', 'beer', 'Beer'], ['alcohol', 'cider', 'Cider'], ['alcohol', 'red-wine', 'Red wine'], ['alcohol', 'white-wine', 'White wine'], ['alcohol', 'rose-wine', 'Rosé'],
  ['mixer', 'coke', 'Coke'], ['mixer', 'diet-coke', 'Diet coke'], ['mixer', 'lemonade', 'Lemonade'], ['mixer', 'ginger-beer', 'Ginger beer'],
  ['mixer', 'ginger-ale', 'Ginger ale'], ['mixer', 'apple-juice', 'Apple juice'],
  ['water', 'ice', 'Ice'], ['water', 'still-water', 'Still water'], ['water', 'sparkling-water', 'Sparkling water'], ['water', 'tonic-water', 'Tonic water'],
  ['coffee', 'espresso-beans', 'Espresso beans'], ['coffee', 'full-cream-milk', 'Full cream milk'], ['coffee', 'trim-milk', 'Trim milk'],
  ['coffee', 'chocolate', 'Drinking chocolate'], ['coffee', 'sugar', 'Sugar'],
];
export const DEFAULT_STOCK_PRESET: StockPreset = {
  id: 'drink2-default',
  name: 'DRINK2 default',
  // 10 is a full meter on the stock screen, so a new bar never starts out flagged as low.
  items: DEFAULT_LINES.map(([kind, item_key, name]) => ({ kind, item_key, name, detail: null, custom: false, quantity: 10 })),
};
export const isBuiltInPreset = (preset: StockPreset | null) => preset?.id === DEFAULT_STOCK_PRESET.id;

export async function applyStockPreset(eventId: string, items: PresetItem[]) {
  if (!supabase) throw new Error('Stock presets are unavailable.');
  const { error } = await withTimeout(supabase.rpc('apply_bar_stock_preset', { target_event_id: eventId, stock_items: items }));
  if (error) throw error;
}
