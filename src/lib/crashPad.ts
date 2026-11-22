import AsyncStorage from '@react-native-async-storage/async-storage';
import { Clipboard } from 'react-native';
import type { Ionicons } from '@expo/vector-icons';

import { supabase } from './supabase';
import { CRASH_PAD, type DrinkEvent } from './events';
import { isKnownCrashPad, rememberCrashPad } from './crashPadIds';

export { isKnownCrashPad, rememberCrashPad };

/** Host-only, member-readable details for an overnight stay (public.event_stay_details). */
export type StayDetails = {
  event_id: string;
  wifi_name: string | null;
  wifi_password: string | null;
  address: string | null;
  check_in_at: string | null;
  check_out_at: string | null;
  sleeping_notes: string | null;
  essentials: string[];
  bring_notes: string | null;
  door_code: string | null;
  parking_notes: string | null;
  house_rules: string | null;
  emergency_name: string | null;
  emergency_phone: string | null;
  /** The host's own number, for guests to call or text (member-only, like everything here). */
  host_phone: string | null;
  updated_at?: string;
};

export type StayDraft = Omit<StayDetails, 'event_id' | 'updated_at'>;

export type CrashPadHost = { id: string; display_name: string; avatar_url: string | null };

export type ActiveCrashPad = { event: DrinkEvent; details: StayDetails | null; host: CrashPadHost | null };

export const CRASH_PAD_TAGLINE = 'For friends staying the night';

export const ESSENTIALS: Array<{ key: string; label: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { key: 'towels', label: 'Towels', icon: 'water-outline' },
  { key: 'toothbrush', label: 'Spare toothbrush', icon: 'brush-outline' },
  { key: 'shower', label: 'Shower stuff', icon: 'rainy-outline' },
  { key: 'blankets', label: 'Blankets + pillows', icon: 'bed-outline' },
  { key: 'charger', label: 'Phone charger', icon: 'battery-charging-outline' },
  { key: 'hairdryer', label: 'Hair dryer', icon: 'flash-outline' },
  { key: 'pjs', label: 'Something to sleep in', icon: 'shirt-outline' },
  { key: 'earplugs', label: 'Earplugs + eye mask', icon: 'moon-outline' },
  { key: 'water', label: 'Water by the bed', icon: 'beaker-outline' },
  { key: 'breakfast', label: 'Breakfast', icon: 'cafe-outline' },
  { key: 'painkillers', label: 'Painkillers', icon: 'medkit-outline' },
  { key: 'key', label: 'Spare key', icon: 'key-outline' },
];

/** Tonight's arrival defaults to "now"; checkout to 10 AM the next morning. */
export function defaultStayDraft(checkIn = new Date()): StayDraft {
  const out = new Date(checkIn);
  out.setDate(out.getDate() + 1);
  out.setHours(10, 0, 0, 0);
  return {
    wifi_name: '', wifi_password: '', address: '', check_in_at: checkIn.toISOString(), check_out_at: out.toISOString(),
    sleeping_notes: '', essentials: ['towels', 'blankets', 'charger'], bring_notes: '', door_code: '', parking_notes: '',
    house_rules: '', emergency_name: '', emergency_phone: '', host_phone: '',
  };
}

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

const COLUMNS = 'event_id,wifi_name,wifi_password,address,check_in_at,check_out_at,sleeping_notes,essentials,bring_notes,door_code,parking_notes,house_rules,emergency_name,emergency_phone,host_phone,updated_at';

export async function getStayDetails(eventId: string) {
  const { data, error } = await requireClient().from('event_stay_details').select(COLUMNS).eq('event_id', eventId).maybeSingle();
  if (error) throw error;
  return (data ?? null) as StayDetails | null;
}

const clean = (value: string | null | undefined) => { const next = value?.trim(); return next ? next : null; };

/** Only the host can write (RLS). Blank strings are stored as null so screens can hide empty rows. */
export async function saveStayDetails(eventId: string, draft: StayDraft) {
  const row = {
    event_id: eventId,
    wifi_name: clean(draft.wifi_name), wifi_password: clean(draft.wifi_password), address: clean(draft.address),
    check_in_at: draft.check_in_at, check_out_at: draft.check_out_at, sleeping_notes: clean(draft.sleeping_notes),
    essentials: [...new Set(draft.essentials)], bring_notes: clean(draft.bring_notes), door_code: clean(draft.door_code),
    parking_notes: clean(draft.parking_notes), house_rules: clean(draft.house_rules),
    emergency_name: clean(draft.emergency_name), emergency_phone: clean(draft.emergency_phone),
    host_phone: clean(draft.host_phone),
  };
  const { data, error } = await requireClient().from('event_stay_details').upsert(row, { onConflict: 'event_id' }).select(COLUMNS).single();
  if (error) throw error;
  void rememberHostPhone(row.host_phone);
  return data as StayDetails;
}

const hostPhoneKey = (userId: string) => `drink2-crashpad-host-phone:${userId}`;

/**
 * A sensible default for "Your number": the phone on the account if there is one, otherwise the
 * number this host used last time (remembered per device). Profiles don't store phone numbers.
 */
export async function defaultHostPhone() {
  try {
    const { data } = await requireClient().auth.getUser();
    const user = data.user;
    if (!user) return '';
    if (user.phone) return user.phone.startsWith('+') ? user.phone : `+${user.phone}`;
    return (await AsyncStorage.getItem(hostPhoneKey(user.id))) ?? '';
  } catch { return ''; }
}

export async function rememberHostPhone(phone: string | null | undefined) {
  const value = phone?.trim();
  if (!value) return;
  try {
    const { data } = await requireClient().auth.getUser();
    if (data.user) await AsyncStorage.setItem(hostPhoneKey(data.user.id), value);
  } catch { /* A convenience only. */ }
}

/** Digits and a leading + for tel:/sms: links. */
export const dialable = (phone: string) => phone.replace(/[^\d+]/g, '');

export async function getProfileCard(profileId: string) {
  const { data, error } = await requireClient().from('profiles').select('id,display_name,avatar_url').eq('id', profileId).maybeSingle();
  if (error) throw error;
  return (data ?? null) as CrashPadHost | null;
}

/** A Stayover stays on Home until it's ended, or half a day after checkout. */
export function crashPadIsCurrent(event: DrinkEvent, details: StayDetails | null) {
  if (event.status === 'completed' || event.status === 'cancelled') return false;
  if (!details?.check_out_at) return true;
  return new Date(details.check_out_at).getTime() + 12 * 3_600_000 > Date.now();
}

/** RLS limits this to Stayovers the viewer hosts or belongs to. */
export async function getActiveCrashPads(): Promise<ActiveCrashPad[]> {
  const client = requireClient();
  const { data, error } = await client.from('events').select('*').eq('event_type', CRASH_PAD)
    .in('status', ['upcoming', 'live']).order('starts_at', { ascending: false }).limit(5);
  if (error) throw error;
  const events = (data ?? []) as DrinkEvent[];
  events.forEach((event) => rememberCrashPad(event.id));
  if (!events.length) return [];
  const ids = events.map((event) => event.id);
  const owners = [...new Set(events.map((event) => event.owner_id))];
  const [details, hosts] = await Promise.all([
    client.from('event_stay_details').select(COLUMNS).in('event_id', ids),
    client.from('profiles').select('id,display_name,avatar_url').in('id', owners),
  ]);
  if (details.error) throw details.error;
  if (hosts.error) throw hosts.error;
  return events
    .map((event) => ({
      event,
      details: ((details.data ?? []) as StayDetails[]).find((row) => row.event_id === event.id) ?? null,
      host: ((hosts.data ?? []) as CrashPadHost[]).find((row) => row.id === event.owner_id) ?? null,
    }))
    .filter((pad) => crashPadIsCurrent(pad.event, pad.details));
}

export function copyText(value: string) {
  Clipboard.setString(value);
}

/** Standard Wi-Fi QR payload phones understand (WIFI:T:WPA;S:<ssid>;P:<password>;;). */
export function wifiQrValue(name: string, password: string | null) {
  const escape = (value: string) => value.replace(/([\\;,:"])/g, '\\$1');
  return password ? `WIFI:T:WPA;S:${escape(name)};P:${escape(password)};;` : `WIFI:T:nopass;S:${escape(name)};;`;
}

const TIME = new Intl.DateTimeFormat('en-NZ', { hour: 'numeric', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' });

/** "10:00 am tomorrow", "6:30 pm today", or "10:00 am Sat 23 Nov". */
export function stayTime(iso: string | null | undefined) {
  if (!iso) return null;
  const date = new Date(iso);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(date); day.setHours(0, 0, 0, 0);
  const offset = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  const when = offset === 0 ? 'today' : offset === 1 ? 'tomorrow' : offset === -1 ? 'yesterday' : DAY.format(date);
  return `${TIME.format(date)} ${when}`;
}

// Announcements ---------------------------------------------------------------------------------------

export type LatestAnnouncement = { id: string; event_id: string; author_id: string; body: string; created_at: string };

const seenKey = (eventId: string, userId: string) => `drink2-crashpad-seen:${userId}:${eventId}`;

/** When this person last looked at a Stayover's announcements (per device). */
export async function getAnnouncementsSeen(eventId: string, userId: string) {
  try { return await AsyncStorage.getItem(seenKey(eventId, userId)); } catch { return null; }
}

export async function markAnnouncementsSeen(eventId: string, userId: string, newest: string) {
  try {
    const before = await AsyncStorage.getItem(seenKey(eventId, userId));
    if (!before || new Date(newest) > new Date(before)) await AsyncStorage.setItem(seenKey(eventId, userId), newest);
  } catch { /* Unread dots are a convenience; never block on storage. */ }
}

/** The newest announcement per Stayover (RLS keeps this to pads the viewer belongs to). */
export async function getLatestAnnouncements(eventIds: string[]) {
  if (!eventIds.length) return {} as Record<string, LatestAnnouncement>;
  // One newest row per Stayover: a shared limit let a busy feed crowd another Stayover's latest out.
  const client = requireClient();
  const results = await Promise.all(eventIds.map((eventId) => client.from('event_posts').select('id,event_id,author_id,body,created_at')
    .eq('event_id', eventId).order('created_at', { ascending: false }).limit(1)));
  const latest: Record<string, LatestAnnouncement> = {};
  for (const { data, error } of results) {
    if (error) throw error;
    const row = ((data ?? []) as LatestAnnouncement[])[0];
    if (row) latest[row.event_id] = row;
  }
  return latest;
}

/** "9:12 am", "Yesterday", or "Sat 23 Nov" for a feed row. */
export function postTime(iso: string) {
  const date = new Date(iso);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(date); day.setHours(0, 0, 0, 0);
  const offset = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  if (offset === 0) return TIME.format(date);
  if (offset === 1) return `Yesterday ${TIME.format(date)}`;
  return DAY.format(date);
}
