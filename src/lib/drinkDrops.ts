import { supabase } from './supabase';
import { withTimeout } from './network';
import type { DrinkStrength } from './drinks';
export type DrinkDrop = { id: string; event_id: string; name: string; description: string; alcohol: string | null; mixer: string | null; strength: DrinkStrength; ice: boolean; total_spots: number; claimed_spots: number; expires_at: string };
export async function createDrinkDrop(eventId: string, input: { name: string; description: string; alcohol: string | null; mixer: string | null; spots: number; key: string }) {
  if (!supabase) throw new Error('Limited drinks are unavailable.');
  const { data, error } = await withTimeout(supabase.rpc('create_drink_drop', { target_event_id: eventId, drink_name: input.name, drink_description: input.description, base: input.alcohol, mix: input.mixer, drink_strength: input.alcohol ? 'standard' : 'none', with_ice: input.alcohol?.toLowerCase() !== 'beer', spots: input.spots, action_key: input.key }));
  if (error) throw error;
  return data as string;
}
export async function getDrinkDrop(id: string): Promise<DrinkDrop | null> {
  if (!supabase) throw new Error('Limited drinks are unavailable.');
  const { data, error } = await withTimeout(supabase.from('event_drink_drops').select('id,event_id,name,description,alcohol,mixer,strength,ice,total_spots,claimed_spots,expires_at').eq('id', id).maybeSingle());
  if (error) throw error;
  return data;
}
export async function claimDrinkDrop(id: string) {
  if (!supabase) throw new Error('Limited drinks are unavailable.');
  const { data, error } = await withTimeout(supabase.rpc('claim_drink_drop', { target_drop_id: id }));
  if (error) throw error;
  return data as string;
}
