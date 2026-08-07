import { Clipboard } from 'react-native';
import * as Linking from 'expo-linking';

import { supabase, supabaseUrl } from './supabase';
import type { EventRole } from './events';

export type InviteRole = EventRole;

export type EventInvite = {
  id: string;
  event_id: string;
  token: string;
  role: InviteRole;
  created_at: string;
};

export type EventJoinPreview = {
  event_id: string;
  title: string;
  event_type: string;
  starts_at: string;
  event_status: 'upcoming' | 'live' | 'completed';
};

export type BartenderRequest = {
  request_id: string;
  event_id: string;
  event_title: string;
  host_name: string;
  created_at: string;
};

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export async function getEventInvites(eventId: string) {
  const { data, error } = await requireClient()
    .from('event_invites')
    .select('id,event_id,token,role,created_at')
    .eq('event_id', eventId);
  if (error) throw error;
  return (data ?? []) as EventInvite[];
}

export function createInviteUrl(token: string, role?: EventRole) {
  if (!supabaseUrl) throw new Error('Supabase is not configured.');
  const appRedirect = Linking.createURL(`invite/${token}`, role ? { queryParams: { role } } : undefined);
  const functionsBase = supabaseUrl.replace('.supabase.co', '.supabase.co/functions/v1');
  return `${functionsBase}/event-invite/${token}?redirect=${encodeURIComponent(appRedirect)}`;
}

/** Invite tokens never expire, so a copied link keeps working for the whole life of the event. */
export function copyInviteLink(url: string) {
  Clipboard.setString(url);
}

export function extractInviteRole(value: string): EventRole | null {
  let decoded = value;
  try { decoded = decodeURIComponent(value); } catch { /* Use the original scanner value. */ }
  const match = decoded.toLowerCase().match(/[?&]role=(host|bartender|guest)(?:&|$)/);
  return (match?.[1] as EventRole | undefined) ?? null;
}

export function extractInviteToken(value: string) {
  return value.trim().toLowerCase().match(/(?:^|[^a-f0-9])([a-f0-9]{32})(?:$|[^a-f0-9])/)?.[1] ?? null;
}

export async function joinEventByToken(token: string) {
  const { data, error } = await requireClient().rpc('join_event_by_token', { invite_token: token.toLowerCase() });
  if (error) throw error;
  const joined = Array.isArray(data) ? data[0] : data;
  if (!joined?.event_id) throw new Error('Invitation not found.');
  return joined as { event_id: string; title: string; event_type: string; starts_at: string; joined_role: InviteRole | 'bartender_request' };
}

export async function previewEventJoin(input: { token?: string; code?: string }) {
  const { data, error } = await requireClient().rpc('preview_event_join', {
    invite_token: input.token ?? null,
    invite_code: input.code ?? null,
  });
  if (error) throw error;
  const preview = Array.isArray(data) ? data[0] : data;
  if (!preview?.event_id) throw new Error('Event not found.');
  return preview as EventJoinPreview;
}

export async function joinEventWithRole(input: { token?: string; code?: string; role: EventRole }) {
  const { data, error } = await requireClient().rpc('join_event_with_role', {
    invite_token: input.token ?? null,
    invite_code: input.code ?? null,
    selected_role: input.role,
  });
  if (error) throw error;
  const joined = Array.isArray(data) ? data[0] : data;
  if (!joined?.event_id) throw new Error('Event not found.');
  return joined as { event_id: string; title: string; event_type: string; starts_at: string; joined_role: EventRole };
}

export async function requestBartender(eventId: string, handle: string) {
  const { data, error } = await requireClient().rpc('request_bartender', {
    target_event_id: eventId,
    target_handle: handle,
  });
  if (error) throw error;
  const request = Array.isArray(data) ? data[0] : data;
  return request as { request_id: string; invitee_name: string };
}

export async function getPendingBartenderRequests() {
  const { data, error } = await requireClient().rpc('pending_bartender_requests');
  if (error) throw error;
  return (data ?? []) as BartenderRequest[];
}

export async function respondToBartenderRequest(requestId: string, accept: boolean) {
  const { data, error } = await requireClient().rpc('respond_bartender_request', {
    target_request_id: requestId,
    accept_request: accept,
  });
  if (error) throw error;
  const response = Array.isArray(data) ? data[0] : data;
  return response as { event_id: string; accepted: boolean };
}
