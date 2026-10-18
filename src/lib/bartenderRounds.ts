import { supabase } from './supabase';
import { withTimeout } from './network';
export type BartenderRound = { id: string; event_id: string; max_drinks: number; ordered_drinks: number; expires_at: string; closed_at: string | null };
const COLUMNS = 'id,event_id,max_drinks,ordered_drinks,expires_at,closed_at';
export function roundIsOpen(round: BartenderRound | null, now = Date.now()) { return Boolean(round && !round.closed_at && round.ordered_drinks < round.max_drinks && Date.parse(round.expires_at) > now); }
export async function getBartenderRound(id: string): Promise<BartenderRound | null> {
  if (!supabase) throw new Error('Rounds are unavailable.');
  const { data, error } = await withTimeout(supabase.from('bartender_rounds').select(COLUMNS).eq('id', id).maybeSingle());
  if (error) throw error;
  return data;
}
export async function getActiveBartenderRound(eventId: string): Promise<BartenderRound | null> {
  if (!supabase) throw new Error('Rounds are unavailable.');
  const { data, error } = await withTimeout(supabase.from('bartender_rounds').select(COLUMNS).eq('event_id', eventId).is('closed_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(5));
  if (error) throw error;
  return (data ?? []).find((round) => roundIsOpen(round)) ?? null;
}
export async function startBartenderRound(eventId: string, maxDrinks: number, key: string) {
  if (!supabase) throw new Error('Rounds are unavailable.');
  const { data, error } = await withTimeout(supabase.rpc('start_bartender_round', { target_event_id: eventId, drink_limit: maxDrinks, action_key: key }));
  if (error) throw error;
  return data as string;
}
export async function closeBartenderRound(id: string) {
  if (!supabase) throw new Error('Rounds are unavailable.');
  const { error } = await withTimeout(supabase.rpc('close_bartender_round', { target_round_id: id }));
  if (error) throw error;
}
