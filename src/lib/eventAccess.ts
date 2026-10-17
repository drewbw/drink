import { supabase } from './supabase';
import { withTimeout } from './network';
import type { EventRole } from './events';

function client() { if (!supabase) throw new Error('Supabase is not configured.'); return supabase; }
async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await withTimeout(client().rpc(name, args));
  if (error) throw error;
  return data as T;
}
export type EventAccess = { role: EventRole | null; restriction: 'kicked' | 'banned' | null; join_status: 'pending' | 'approved' | 'declined' | 'banned' | null; removed: boolean };
export function getMyEventAccess(eventId: string) { return rpc<EventAccess>('get_my_event_access', { target_event_id: eventId }); }
export function kickEventPerson(personId: string) { return rpc('kick_event_person', { target_person_id: personId }); }
export function requestEventReentry(eventId: string) { return rpc('request_event_reentry', { target_event_id: eventId }); }
export function requestRoleChange(eventId: string, role: EventRole) { return rpc<{ pending: boolean }>('request_event_role_change', { target_event_id: eventId, requested_role: role }); }
export type EventPrompt = { id: string; kind: 'notice' | 'join' | 'role'; event_id: string; event_title: string; name: string; message: string; requested_role: EventRole | null; created_at: string };
export function getEventPrompts() { return rpc<EventPrompt[]>('get_event_access_prompts'); }
export function acknowledgeEventNotice(id: string) { return rpc('acknowledge_event_notice', { notice_id: id }); }
export function respondEventRequest(id: string, kind: 'join' | 'role', decision: 'approve' | 'decline' | 'ban') {
  return rpc('respond_event_access_request', { target_request_id: id, request_kind: kind, decision });
}
