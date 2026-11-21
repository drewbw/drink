import { supabase } from './supabase';
import { withTimeout } from './network';
import type { PartyPlayer, PartyRoom } from './partyEngine';

export type PartySnapshot = { user_id: string; title: string; event_open: boolean; can_manage?: boolean; server_now?: string; members: PartyPlayer[]; room: PartyRoom | null };
function client() { if (!supabase) throw Error('Connect to DRINK2 to play on separate phones.'); return supabase; }
function parse(data: unknown): PartySnapshot {
  const value = data as PartySnapshot;
  if (!value?.user_id || !Array.isArray(value.members) || (value.room && !Array.isArray(value.room.players))) throw Error('The game could not be loaded. Please try again.');
  return value;
}
export async function getPartySnapshot(eventId: string) {
  const { data, error } = await withTimeout(client().rpc('party_snapshot', { target_event_id: eventId }));
  if (error) throw error;
  return parse(data);
}
export async function partyAction(eventId: string, operation: string, payload: Record<string, unknown>) {
  const { data, error } = await withTimeout(client().rpc('party_action', { target_event_id: eventId, operation, payload }));
  if (error) throw error;
  return parse(data);
}
