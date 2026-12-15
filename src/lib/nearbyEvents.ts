import * as Location from 'expo-location';

import { supabase } from './supabase';

/**
 * Events near me. A host switches on "Let people nearby join" for a public event and their phone's position is kept
 * on the server for it (never readable back). Anyone within 150 m can then see the event on Home and join it. The
 * server only ever hands back the event's name, type, host and code, never where it is.
 */
export type NearbyEvent = { event_id: string; title: string; event_type: string; status: string; starts_at: string; host_name: string; join_code: string };

type Fix = { lat: number; lng: number };

/** The phone's position, only if location is already allowed (never shows the system prompt). */
async function quietFix(): Promise<Fix | null> {
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted || !(await Location.hasServicesEnabledAsync())) return null;
    // A recent cached fix is plenty for "is this party in the same building": no wait for a fresh GPS lock.
    const cached = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000, requiredAccuracy: 200 });
    const position = cached ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: position.coords.latitude, lng: position.coords.longitude };
  } catch { return null; }
}

/** Asks for location if it can still ask; true once it can be read. */
export async function allowLocation() {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    return permission.granted && await Location.hasServicesEnabledAsync();
  } catch { return false; }
}

/** Public events within 150 m of the phone that you are not in yet. Empty when location isn't allowed. */
export async function getNearbyEvents(): Promise<NearbyEvent[]> {
  if (!supabase) return [];
  const fix = await quietFix();
  if (!fix) return [];
  const { data, error } = await supabase.rpc('get_nearby_events', { lat: fix.lat, lng: fix.lng });
  if (error) return [];
  return (data ?? []) as NearbyEvent[];
}

/** Whether the host has the event findable nearby. */
export async function getEventBeacon(eventId: string) {
  if (!supabase) return false;
  const { data, error } = await supabase.rpc('get_event_beacon', { target_event_id: eventId });
  if (error) throw error;
  return Boolean(data);
}

/**
 * Switches nearby joining on (from where the host's phone is now, asking for location if needed) or off.
 * Resolves to the new state; throws when it can't be switched on.
 */
export async function setEventBeacon(eventId: string, on: boolean) {
  if (!supabase) throw new Error('Not connected.');
  let fix: Fix | null = null;
  if (on) {
    fix = await quietFix();
    if (!fix && await allowLocation()) fix = await quietFix();
    if (!fix) throw new Error('Allow location for drink2 so people near you can find this event.');
  }
  const { data, error } = await supabase.rpc('set_event_beacon', { target_event_id: eventId, lat: fix?.lat ?? null, lng: fix?.lng ?? null });
  if (error) throw error;
  return Boolean(data);
}

/** Moves a switched-on event to where the host's phone is now (quietly; never prompts). */
export async function refreshEventBeacon(eventId: string) {
  if (!supabase) return;
  const fix = await quietFix();
  if (!fix) return;
  await supabase.rpc('set_event_beacon', { target_event_id: eventId, lat: fix.lat, lng: fix.lng });
}
