import { supabase } from './supabase';

export type EventType = 'wedding' | 'party' | 'festival' | 'break' | 'tea' | 'meal' | 'other';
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
  { value: 'wedding', label: 'Wedding', icon: 'heart-outline' },
  { value: 'break', label: 'Lunch', icon: 'fast-food-outline' },
  { value: 'tea', label: 'Dinner', icon: 'moon-outline' },
  { value: 'meal', label: 'Meal', icon: 'restaurant-outline' },
  { value: 'other', label: 'Other', icon: 'ellipsis-horizontal-outline' },
];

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
}) {
  const client = requireClient();
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) throw userError ?? new Error('Authentication required.');

  const { data, error } = await client
    .from('events')
    .insert({
      owner_id: userData.user.id,
      title: input.title?.trim() || 'Untitled event',
      event_type: input.eventType ?? 'other',
      starts_at: input.startsAt ?? new Date().toISOString(),
      status: 'upcoming',
    })
    .select('*')
    .single();
  if (error) throw error;

  const event = data as DrinkEvent;
  const { data: profile } = await client.from('profiles').select('display_name').eq('id', userData.user.id).single();
  const roster = [
    {
      event_id: event.id,
      user_id: userData.user.id,
      name: profile?.display_name ?? userData.user.email?.split('@')[0] ?? 'Host',
      role: input.ownRole ?? 'host',
      added_by: userData.user.id,
    },
    ...(input.people ?? []).map((person) => ({
      event_id: event.id,
      user_id: person.userId ?? null,
      name: person.name.trim(),
      role: person.role,
      added_by: userData.user.id,
    })),
  ];
  if (roster.length > 0) {
    const { error: peopleError } = await client.from('event_people').insert(
      roster,
    );
    if (peopleError) {
      await client.from('events').delete().eq('id', event.id);
      throw peopleError;
    }
  }

  return event;
}

export async function getMyEvents() {
  const { data, error } = await requireClient()
    .from('events')
    .select('*')
    .neq('status', 'cancelled')
    .order('starts_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as DrinkEvent[];
}

/** Events the viewer can still walk back into: live first, then the soonest upcoming. */
export async function getActiveEvents() {
  const { data, error } = await requireClient()
    .from('events')
    .select('*')
    .in('status', ['live', 'upcoming'])
    .order('starts_at', { ascending: false })
    .limit(8);
  if (error) throw error;
  const events = (data ?? []) as DrinkEvent[];
  return events.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'live' ? -1 : 1;
    return Math.abs(Date.now() - new Date(a.starts_at).getTime()) - Math.abs(Date.now() - new Date(b.starts_at).getTime());
  });
}

export async function getEvent(eventId: string) {
  const client = requireClient();
  const [{ data: event, error: eventError }, { data: people, error: peopleError }, { data: userData }] =
    await Promise.all([
      client.from('events').select('*').eq('id', eventId).single(),
      client.from('event_people').select('id,event_id,user_id,name,role,created_at').eq('event_id', eventId).order('created_at'),
      client.auth.getUser(),
    ]);

  if (eventError) throw eventError;
  if (peopleError) throw peopleError;
  return {
    event: event as DrinkEvent,
    people: (people ?? []) as EventPerson[],
    currentUserId: userData.user?.id ?? null,
  };
}

export async function addEventPerson(eventId: string, name: string, role: EventRole) {
  const client = requireClient();
  const { data: userData, error: userError } = await client.auth.getUser();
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
  const { data: userData, error: userError } = await client.auth.getUser();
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
};

/** Null when the project has not run the recap migration; the screen falls back to the dashboard. */
export async function getEventWrapped(eventId: string) {
  const { data, error } = await requireClient().rpc('get_event_wrapped', { target_event_id: eventId });
  if (error) return null;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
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
 * guest clearing their history leaves the event instead — same outcome for them, nothing lost for
 * anyone else.
 */
export async function deleteEvent(eventId: string) {
  const { error } = await requireClient().from('events').delete().eq('id', eventId);
  if (error) throw error;
}

export async function getCurrentUserId() {
  const { data } = await requireClient().auth.getUser();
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

export function extractJoinCode(value: string) {
  const direct = value.trim().toUpperCase();
  const queryMatch = direct.match(/[?&]CODE=([A-Z0-9]{8})/);
  if (queryMatch) return queryMatch[1];
  const codeMatch = direct.match(/(?:^|[^A-Z0-9])([A-Z0-9]{8})(?:$|[^A-Z0-9])/);
  return codeMatch?.[1] ?? (direct.length === 8 ? direct : null);
}
