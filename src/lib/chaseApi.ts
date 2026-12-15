import { supabase } from './supabase';
import { withTimeout } from './network';
import type { ChaseSnapshot } from './chase';

function client() { if (!supabase) throw Error('Connect to drink2 to play Cops & Robbers.'); return supabase; }
function parse(data: unknown): ChaseSnapshot {
  const value = data as ChaseSnapshot;
  if (!value?.user_id || (value.room && !Array.isArray(value.room.players))) throw Error('The chase could not be loaded. Please try again.');
  if (value.room && !Array.isArray(value.room.pings)) value.room.pings = [];
  return value;
}
export async function getChaseSnapshot(eventId: string) {
  const { data, error } = await withTimeout(client().rpc('chase_snapshot', { target_event_id: eventId }));
  if (error) throw error;
  return parse(data);
}
export async function chaseAction(eventId: string, operation: string, payload: Record<string, unknown> = {}) {
  const { data, error } = await withTimeout(client().rpc('chase_action', { target_event_id: eventId, operation, payload }));
  if (error) throw error;
  return parse(data);
}
