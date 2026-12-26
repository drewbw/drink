import * as Location from 'expo-location';

import { supabase } from './supabase';

/**
 * Events near me. A host switches on "Let people nearby join" for a public event and their phone's position is kept
 * on the server for it (never readable back). Anyone within 150 m can then see the event on Home and join it. The
 * server only ever hands back the event's name, type, host and code, never where it is.
 */
export type NearbyEvent = { event_id: string; title: string; event_type: string; status: string; starts_at: string; host_name: string; join_code: string };

type Fix = { lat: number; lng: number };

/** Gives up on a slow GPS lock instead of leaving the screen waiting forever. */
function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([work.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

/**
 * The phone's position, only if location is already allowed (never shows the system prompt).
 * `fresh` is for the moments that decide a match (a host placing the event, someone tapping "Find events near you"):
 * it takes a new accurate reading, because a stale or coarse cached one can be further out than the 150 m radius.
 */
async function quietFix(fresh = false): Promise<Fix | null> {
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted || !(await Location.hasServicesEnabledAsync())) return null;
    const cached = () => Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000, requiredAccuracy: 100 }).catch(() => null);
    let position = fresh ? await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), 10_000) : await cached();
    position ??= fresh ? await cached() : await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 8_000);
    // Last resort: whatever the phone last knew, so a slow lock still gives an answer.
    position ??= await Location.getLastKnownPositionAsync({ maxAge: 15 * 60_000 }).catch(() => null);
    return position ? { lat: position.coords.latitude, lng: position.coords.longitude } : null;
  } catch { return null; }
}

/** Asks for location if it can still ask; true once it can be read. */
export async function allowLocation() {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    return permission.granted && await Location.hasServicesEnabledAsync();
  } catch { return false; }
}

/**
 * Public events within 150 m of the phone that you are not in yet. Empty when location isn't allowed.
 * `asked` is a lookup the person tapped for: it reads a fresh position and throws when the lookup itself fails,
 * so the screen can say so instead of "nothing nearby".
 */
export async function getNearbyEvents(asked = false): Promise<NearbyEvent[]> {
  if (!supabase) return [];
  const fix = await quietFix(asked);
  if (!fix) { if (asked) throw new Error('Couldn’t get your location. Step outside or check your signal, then try again.'); return []; }
  const { data, error } = await supabase.rpc('get_nearby_events', { lat: fix.lat, lng: fix.lng });
  if (error) { if (asked) throw error; return []; }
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
    if (!(await allowLocation())) throw new Error('Allow location for drink2 so people near you can find this event.');
    fix = await quietFix(true);
    if (!fix) throw new Error('Couldn’t get your location. Step outside or check your signal, then try again.');
  }
  const { data, error } = await supabase.rpc('set_event_beacon', { target_event_id: eventId, lat: fix?.lat ?? null, lng: fix?.lng ?? null });
  if (error) throw error;
  return Boolean(data);
}

/** Moves a switched-on event to where the host's phone is now (quietly; never prompts). */
export async function refreshEventBeacon(eventId: string) {
  if (!supabase) return;
  const fix = await quietFix(true);
  if (!fix) return;
  await supabase.rpc('set_event_beacon', { target_event_id: eventId, lat: fix.lat, lng: fix.lng });
}

/**
 * Keeps a switched-on event findable. The server drops a position that hasn't been refreshed for 12 hours, so the
 * host's phone renews it whenever they have the event open. Does nothing if nearby joining is off.
 */
export async function keepEventBeacon(eventId: string) {
  try { if (await getEventBeacon(eventId)) await refreshEventBeacon(eventId); } catch { /* next time */ }
}
