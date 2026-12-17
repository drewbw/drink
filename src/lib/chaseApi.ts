import { supabase } from './supabase';
import { withTimeout } from './network';
import type { ChaseSnapshot } from './chase';

function client() { if (!supabase) throw Error('Connect to drink2 to play Cops & Robbers.'); return supabase; }
function parse(data: unknown): ChaseSnapshot {
  const value = data as ChaseSnapshot;
  if (!value?.user_id || (value.room && !Array.isArray(value.room.players))) throw Error('The chase could not be loaded. Please try again.');
  if (value.room && !Array.isArray(value.room.pings)) value.room.pings = [];
  // A server from before boundaries simply has none.
  if (value.room) { value.room.boundary ??= null; value.room.out_since ??= null; value.room.drawer ??= null; value.room.cop_pings ??= false; value.room.cop_ping_every ??= 300; value.room.zone ??= false; value.room.zone_speed ??= 'normal'; value.room.zone_style ??= 'stages'; value.room.robber_mates ??= false; value.room.zone_path ??= null; if (!Array.isArray(value.room.cop_fixes)) value.room.cop_fixes = []; if (!Array.isArray(value.room.mates)) value.room.mates = []; }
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

export type RadioClip = { id: number; from: string; audio: string; seconds: number };
export type RadioReply = { open: boolean; last: number | null; clips: RadioClip[] };
/** Sends `clip` (base64 audio) if there is one, and collects what the rest of your own side has said since `after`. */
export async function chaseRadio(eventId: string, roomId: string, after: number | null, clip?: string, seconds = 0): Promise<RadioReply> {
  const { data, error } = await withTimeout(client().rpc('chase_radio', { target_event_id: eventId, room: roomId, after_id: after, ...(clip ? { clip, clip_seconds: seconds } : {}) }));
  if (error) throw error;
  const reply = data as RadioReply;
  return { open: !!reply?.open, last: typeof reply?.last === 'number' ? reply.last : after, clips: Array.isArray(reply?.clips) ? reply.clips : [] };
}
