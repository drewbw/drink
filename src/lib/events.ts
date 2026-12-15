import { getSessionUser, supabase } from './supabase';
import { localTimeZone } from './eventClock';

export type EventType = 'wedding' | 'party' | 'festival' | 'break' | 'tea' | 'meal' | 'other' | 'crash_pad';
export type EventRole = 'bartender' | 'host' | 'guest';

export type EventPerson = {
  id: string;
  event_id: string;
  user_id: string | null;
  name: string;
  role: EventRole;
  created_at: string;
};

export type DrinkEvent = {
  id: string;
  owner_id: string;
  title: string;
  starts_at: string;
  status: 'upcoming' | 'live' | 'completed' | 'cancelled';
  event_type: EventType;
  join_code: string;
  created_at: string;
  ended_at: string | null;
  ended_by: string | null;
  guests_can_order_anything: boolean;
  visibility: 'public' | 'private';
  time_zone?: string;
};

export type DraftPerson = {
  id: string;
  name: string;
  role: EventRole;
  userId?: string;
  handle?: string;
};

export type EventDashboard = {
  event_id: string;
  viewer_role: EventRole;
  can_manage: boolean;
  total_drinks: number;
  guest_count: number;
  host_count: number;
  bartender_count: number;
  photo_count: number;
  top_bartender_name: string;
  top_bartender_drinks: number;
  duration_minutes: number;
};

export const EVENT_TYPES: Array<{ value: EventType; label: string; icon: string }> = [
  { value: 'party', label: 'Party', icon: 'sparkles-outline' },
  { value: 'wedding', label: 'Wedding', icon: 'heart-outline' },
  { value: 'meal', label: 'Meal', icon: 'restaurant-outline' },
  { value: 'other', label: 'Other', icon: 'ellipsis-horizontal-outline' },
  { value: 'crash_pad', label: 'Stayover', icon: 'bed-outline' },
];

/** Overnight guests. A Stayover sits alongside a party instead of competing for the one active event. */
export const CRASH_PAD = 'crash_pad' satisfies EventType;
export const isCrashPad = (event: { event_type?: string | null } | null | undefined) => event?.event_type === CRASH_PAD;

export const ROLE_LABELS: Record<EventRole, { singular: string; plural: string }> = {
  bartender: { singular: 'Bartender', plural: 'Bartenders' },
  host: { singular: 'Host', plural: 'Hosts' },
  guest: { singular: 'Guest', plural: 'Guests' },
};

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export async function createEvent(input: {
  title?: string;
  eventType?: EventType | null;
  startsAt?: string;
  people?: DraftPerson[];
  ownRole?: EventRole | null;
  visibility?: 'public' | 'private';
}) {
  const client = requireClient();
  const { data: userData, error: userError } = await getSessionUser();
  if (userError || !userData.user) throw userError ?? new Error('Authentication required.');
  const { data, error } = await client
    .rpc('create_event_atomic', {
      input_title: input.title?.trim() || 'Untitled event',
      input_event_type: input.eventType ?? 'other',
      input_starts_at: input.startsAt ?? new Date().toISOString(),
      input_visibility: input.visibility ?? 'public',
      input_own_role: input.ownRole ?? 'host',
      input_time_zone: localTimeZone(),
      input_people: (input.people ?? []).map((person) => ({
        user_id: person.userId ?? null,
        name: person.name.trim(),
        role: person.role,
      })),
    })
    .single();
  if (error) throw error;
  return data as DrinkEvent;
}

export async function getMyEvents() {
  const client = requireClient();
  const pageSize = 400;
  const events: DrinkEvent[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from('events').select('*')
      .neq('event_type', 'outings').neq('status', 'cancelled')
      .order('starts_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    events.push(...((data ?? []) as DrinkEvent[]));
    if (!data || data.length < pageSize) break;
  }
  return events;
}

/** Per-bartender standings must count pours after the first API page too. */
export async function getEventDrinkServers(eventId: string) {
  const client = requireClient();
  const pageSize = 400;
  const servers: string[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from('event_drinks').select('served_by')
      .eq('event_id', eventId)
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    servers.push(...(data ?? []).flatMap((drink) => drink.served_by ? [drink.served_by] : []));
    if (!data || data.length < pageSize) break;
  }
  return servers;
}

/** Aggregate on the server; a busy event should not download one row per historical pour. */
export async function getEventServerCounts(eventId: string): Promise<Array<{ served_by: string; serves: number }>> {
  const { data, error } = await requireClient().rpc('get_event_server_counts', { target_event_id: eventId });
  if (error) throw error;
  return (data ?? []).map((row: { served_by: string; serves: number | string }) => ({ served_by: row.served_by, serves: Number(row.serves) }));
}

/** Events the viewer can still walk back into: live first, then the soonest upcoming. Stayovers have their own Home entry. */
export async function getActiveEvents() {
  const client = requireClient();
  const now = new Date().toISOString();
  const [live, future, started] = await Promise.all([
    client.from('events').select('*').neq('event_type', 'outings').neq('event_type', CRASH_PAD).eq('status', 'live').order('starts_at', { ascending: false }).limit(1),
    client.from('events').select('*').neq('event_type', 'outings').neq('event_type', CRASH_PAD).eq('status', 'upcoming').gte('starts_at', now).order('starts_at', { ascending: true }).limit(1),
    client.from('events').select('*').neq('event_type', 'outings').neq('event_type', CRASH_PAD).eq('status', 'upcoming').lt('starts_at', now).order('starts_at', { ascending: false }).limit(1),
  ]);
  if (live.error) throw live.error;
  if (future.error) throw future.error;
  if (started.error) throw started.error;
  const next = [...(future.data ?? []), ...(started.data ?? [])].sort((a, b) =>
    Math.abs(Date.now() - new Date(a.starts_at).getTime()) - Math.abs(Date.now() - new Date(b.starts_at).getTime()))[0];
  return [...(live.data ?? []), ...(next ? [next] : [])] as DrinkEvent[];
}

export async function getEvent(eventId: string) {
  const client = requireClient();
  const pageSize = 400;
  const [{ data: event, error: eventError }, { data: people, error: peopleError }, { data: userData }] =
    await Promise.all([
      client.from('events').select('*').neq('event_type', 'outings').eq('id', eventId).single(),
      client.from('event_people').select('id,event_id,user_id,name,role,created_at')
        .eq('event_id', eventId).order('created_at').order('id').range(0, pageSize - 1),
      getSessionUser(),
    ]);

  if (eventError) throw eventError;
  if (peopleError) throw peopleError;
  const roster = [...(people ?? [])] as EventPerson[];
  for (let offset = pageSize; roster.length === offset; offset += pageSize) {
    const { data: page, error } = await client.from('event_people')
      .select('id,event_id,user_id,name,role,created_at')
      .eq('event_id', eventId).order('created_at').order('id')
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    roster.push(...((page ?? []) as EventPerson[]));
    if (!page || page.length < pageSize) break;
  }
  return {
    event: event as DrinkEvent,
    people: roster,
    currentUserId: userData.user?.id ?? null,
  };
}

export async function getGuestFullMenu(eventId: string) {
  const { data, error } = await requireClient()
    .from('events')
    .select('guests_can_order_anything')
    .eq('id', eventId)
    .single();
  if (error) throw error;
  return data.guests_can_order_anything === true;
}

export async function setEventVisibility(eventId: string, visibility: 'public' | 'private') {
  const { data, error } = await requireClient()
    .from('events')
    .update({ visibility })
    .eq('id', eventId)
    .select('id,visibility')
    .single();
  if (error) throw error;
  return data.visibility as 'public' | 'private';
}

export async function setGuestFullMenu(eventId: string, enabled: boolean) {
  const { data, error } = await requireClient().rpc('set_guest_full_menu', {
    target_event_id: eventId,
    enabled,
  });
  if (error) throw error;
  return data === true;
}

export async function addEventPerson(eventId: string, name: string, role: EventRole) {
  const client = requireClient();
  const { data: userData, error: userError } = await getSessionUser();
  if (userError || !userData.user) throw userError ?? new Error('Authentication required.');

  const { data, error } = await client
    .from('event_people')
    .insert({ event_id: eventId, user_id: null, name: name.trim(), role, added_by: userData.user.id })
    .select('id,event_id,user_id,name,role,created_at')
    .single();
  if (error) throw error;
  return data as EventPerson;
}

export async function addRegisteredEventPerson(eventId: string, person: { profileId: string; displayName: string }, role: EventRole) {
  const client = requireClient();
  const { data: userData, error: userError } = await getSessionUser();
  if (userError || !userData.user) throw userError ?? new Error('Authentication required.');
  const { data, error } = await client
    .from('event_people')
    .upsert(
      { event_id: eventId, user_id: person.profileId, name: person.displayName, role, added_by: userData.user.id },
      { onConflict: 'event_id,user_id' },
    )
    .select('id,event_id,user_id,name,role,created_at')
    .single();
  if (error) throw error;
  return data as EventPerson;
}

export async function getEventDashboard(eventId: string) {
  const { data, error } = await requireClient().rpc('get_event_dashboard', { target_event_id: eventId });
  if (error) throw error;
  const dashboard = Array.isArray(data) ? data[0] : data;
  if (!dashboard) throw new Error('Event dashboard unavailable.');
  return {
    ...dashboard,
    total_drinks: Number(dashboard.total_drinks),
    guest_count: Number(dashboard.guest_count),
    host_count: Number(dashboard.host_count),
    bartender_count: Number(dashboard.bartender_count),
    photo_count: Number(dashboard.photo_count),
    top_bartender_drinks: Number(dashboard.top_bartender_drinks),
    duration_minutes: Number(dashboard.duration_minutes),
  } as EventDashboard;
}

export type EventWrapped = {
  total_drinks: number;
  people: number;
  photo_count: number;
  duration_minutes: number;
  top_drink: string | null;
  top_drink_count: number;
  top_spirit: string | null;
  top_spirit_count: number;
  top_drinker: string | null;
  top_drinker_count: number;
  top_bartender: string | null;
  top_bartender_count: number;
  avg_wait_seconds: number;
  peak_hour: number | null;
  peak_hour_count: number;
  zero_proof: number;
  last_call: string | null;
  /**
   * Sum of drink_requests.serving_volume_ml over the same served drinks as total_drinks.
   * Null until the database returns the column (older function versions do not).
   */
  total_volume_ml: number | null;
};

/** A failed recap must be retryable, never silently rendered as made-up zero statistics. */
export async function getEventWrapped(eventId: string) {
  const { data, error } = await requireClient().rpc('get_event_wrapped', { target_event_id: eventId });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('Event recap unavailable.');
  const count = (value: unknown) => Number(value ?? 0);
  return {
    ...row,
    total_drinks: count(row.total_drinks),
    people: count(row.people),
    photo_count: count(row.photo_count),
    duration_minutes: count(row.duration_minutes),
    top_drink_count: count(row.top_drink_count),
    top_spirit_count: count(row.top_spirit_count),
    top_drinker_count: count(row.top_drinker_count),
    top_bartender_count: count(row.top_bartender_count),
    avg_wait_seconds: count(row.avg_wait_seconds),
    peak_hour_count: count(row.peak_hour_count),
    zero_proof: count(row.zero_proof),
    total_volume_ml: row.total_volume_ml == null || !Number.isFinite(Number(row.total_volume_ml)) ? null : Number(row.total_volume_ml),
  } as EventWrapped;
}

export async function recordDrinkServed(eventId: string) {
  const { data, error } = await requireClient().rpc('record_drink_served', { target_event_id: eventId });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as { drink_id: string; total_drinks: number };
}

export async function endEvent(eventId: string) {
  const { data, error } = await requireClient().rpc('end_event', { target_event_id: eventId });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as { event_id: string; event_status: 'completed'; ended_at: string };
}

/**
 * Steps the viewer out of an event. An owner walking out hands the event to another host or
 * bartender; they are only refused when nobody else is left to run it.
 */
export async function leaveEvent(eventId: string) {
  const { data, error } = await requireClient().rpc('leave_event', { target_event_id: eventId });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as { event_id: string; left_role: EventRole; handed_to: string | null };
}

/**
 * Wipes an event and everything hanging off it. Row-level security limits this to the owner, so a
 * guest clearing their history leaves the event instead â€” same outcome for them, nothing lost for
 * anyone else.
 */
export async function deleteEvent(eventId: string) {
  const { error } = await requireClient().from('events').delete().eq('id', eventId);
  if (error) throw error;
}

export async function getCurrentUserId() {
  const { data } = await getSessionUser();
  return data.user?.id ?? null;
}

export async function removeEventPerson(personId: string) {
  const client = requireClient();
  const { error } = await client.from('event_people').delete().eq('id', personId);
  if (error) throw error;
}

export async function joinEventByCode(code: string) {
  const client = requireClient();
  const { data, error } = await client.rpc('join_event_by_code', { invite_code: code.trim().toUpperCase() });
  if (error) throw error;
  const joined = Array.isArray(data) ? data[0] : data;
  if (!joined?.event_id) throw new Error('Event not found.');
  return joined as Pick<DrinkEvent, 'title' | 'event_type' | 'starts_at' | 'join_code'> & { event_id: string };
}

/** New events have 5-character codes (e.g. K7QM4); older ones keep 8. */
export function extractJoinCode(value: string) {
  const trimmed = value.trim();
  const direct = trimmed.toUpperCase();
  if (/^[A-Z0-9]{5}$|^[A-Z0-9]{8}$/.test(direct)) return direct;
  const queryMatch = direct.match(/[?&]CODE=([A-Z0-9]{5}|[A-Z0-9]{8})(?:$|[^A-Z0-9])/);
  if (queryMatch) return queryMatch[1];
  // In pasted text, a code is written in capitals, so ordinary words ("event", "party") are never taken for one.
  const codeMatch = trimmed.match(/(?:^|[^A-Za-z0-9])([A-Z0-9]{5}|[A-Z0-9]{8})(?:$|[^A-Za-z0-9])/);
  return codeMatch?.[1] ?? null;
}
