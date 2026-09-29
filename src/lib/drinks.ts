import { getSessionUser, supabase } from './supabase';

/** 'none' covers water, juice and every other order with no pour to measure. */
export type DrinkStrength = 'none' | 'light' | 'standard' | 'strong';

export type ManualServeDetails = {
  ice: 'none' | 'light' | 'regular' | 'extra';
  glass: 'auto' | 'rocks' | 'highball' | 'wine';
  ratio: string;
};

export type DrinkOrder = {
  name: string;
  alcohol: string | null;
  mixer: string | null;
  strength: DrinkStrength;
  notes?: string | null;
  /** Who it is for. An event-member handle makes the order theirs. */
  forName?: string | null;
  /** Walk-ups go to the whole bar instead of one bartender. */
  unassigned?: boolean;
  /** Bartender-facing service notes for a manually queued drink. */
  serve?: ManualServeDetails;
};

export type DrinkRequest = {
  request_id: string;
  requester_id: string | null;
  requester_name: string;
  assigned_bartender_id: string | null;
  assigned_bartender_name: string;
  drink_name: string;
  alcohol: string | null;
  mixer: string | null;
  strength: DrinkStrength;
  notes: string | null;
  request_status: 'assigned' | 'completed' | 'cancelled';
  created_at: string;
  completed_at: string | null;
  /** Logged at the bar by a bartender rather than ordered by the person drinking it. */
  walk_up: boolean;
  logged_by: string | null;
  logged_by_name: string | null;
};

export type ProfileDivision = {
  profile_id: string;
  serves: number;
  division_name: 'Rookie' | 'Shaker' | 'Mixer' | 'Pour Pro' | 'Headliner' | 'Elite';
  next_division: string;
  next_at: number;
};

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export async function createDrinkRequest(eventId: string, order: DrinkOrder) {
  const client = requireClient();
  /**
   * Walk-ups are always marked in the note as well as the column. The column only exists once the
   * walk-up migration has run, and until then this prefix is the only thing stopping a bartender's
   * own dashboard from claiming the drink they just keyed in for somebody else.
   */
  const walkUp = order.forName?.trim() ? `Walk-up for ${order.forName.trim()}` : 'Walk-up at the bar';
  const serve = order.serve
    ? `Serve: ${order.serve.ice} ice | ${order.serve.glass} glass | ${order.serve.ratio}`
    : null;
  const note = order.unassigned ? [walkUp, serve].filter(Boolean).join('\n') : (order.notes ?? '');
  const core = {
    target_event_id: eventId,
    target_preset_id: null,
    requested_name: order.name,
    requested_alcohol: order.alcohol ?? '',
    requested_mixer: order.mixer ?? '',
    requested_strength: order.strength,
    requested_notes: note,
  };
  const { data, error } = await client.rpc('create_drink_request', {
    ...core,
    requested_for: order.forName ?? '',
    requested_unassigned: order.unassigned ?? false,
  });
  if (error) throw error;
  const request = Array.isArray(data) ? data[0] : data;
  if (!request?.request_id) throw new Error('Drink request was not created.');
  // The database transaction queues the notification, even if the app closes immediately.
  return request as { request_id: string; assigned_bartender_id: string | null; assigned_bartender_name: string };
}

/** Structured manual-order details stored in notes so older database functions remain compatible. */
export function manualServeDetails(notes: string | null) {
  const match = notes?.match(/(?:^|\n)Serve: ([^|\n]+)\| ([^|\n]+)\| ([^\n]+)/);
  if (!match) return null;
  return {
    ice: match[1].trim().replace(/ ice$/, ''),
    glass: match[2].trim().replace(/ glass$/, ''),
    ratio: match[3].trim(),
  };
}

/** Re-pings the assigned bartender. The edge function only lets the requester do this. */
export async function nudgeDrinkRequest(requestId: string) {
  const { error } = await requireClient().rpc('nudge_drink_request', { target_request_id: requestId });
  if (error) throw error;
}

export async function getEventDrinkRequests(eventId: string) {
  const client = requireClient();
  const pageSize = 400;
  const requests: DrinkRequest[] = [];
  const seen = new Set<string>();
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.rpc('get_event_drink_requests', { target_event_id: eventId })
      // The event screen only renders the live queue. Historical tickets belong in stats,
      // and downloading them on every realtime refresh eventually stalls busy events.
      .eq('request_status', 'assigned')
      .order('request_id', { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    for (const row of (data ?? []) as DrinkRequest[]) {
      if (!seen.has(row.request_id)) {
        seen.add(row.request_id);
        requests.push(row);
      }
    }
    if (!data || data.length < pageSize) break;
  }
  return requests.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.request_id.localeCompare(b.request_id));
}

/** Keep one recent delivered ticket for the guest's arrival moment without loading event history. */
export async function getRecentCompletedDrinkRequest(eventId: string, userId: string) {
  const { data, error } = await requireClient().rpc('get_event_drink_requests', { target_event_id: eventId })
    .eq('requester_id', userId)
    .eq('request_status', 'completed')
    .gte('completed_at', new Date(Date.now() - 90_000).toISOString())
    .order('completed_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  return ((data ?? [])[0] ?? null) as DrinkRequest | null;
}

export type SavedDrink = {
  id: string;
  name: string;
  alcohol: string | null;
  mixer: string | null;
  strength: DrinkStrength;
};

/** Combos this person deliberately kept. Their own rows only — the old shared list stays hidden. */
export async function getSavedDrinks() {
  const client = requireClient();
  const { data: userData } = await getSessionUser();
  if (!userData.user) return [];
  const { data, error } = await client
    .from('drink_presets')
    .select('id,name,alcohol,mixer,strength')
    .eq('owner_id', userData.user.id)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as SavedDrink[];
}

export async function saveDrink(order: DrinkOrder) {
  const client = requireClient();
  const { data: userData, error: userError } = await getSessionUser();
  if (userError || !userData.user) throw userError ?? new Error('Authentication required.');
  const { data, error } = await client
    .from('drink_presets')
    .upsert({
      owner_id: userData.user.id,
      name: order.name.trim().slice(0, 60),
      alcohol: order.alcohol?.trim() || null,
      mixer: order.mixer?.trim() || null,
      strength: order.strength,
    }, { onConflict: 'owner_id,name' })
    .select('id,name,alcohol,mixer,strength')
    .single();
  if (error) throw error;
  return data as SavedDrink;
}

export async function forgetSavedDrink(savedId: string) {
  const { error } = await requireClient().from('drink_presets').delete().eq('id', savedId);
  if (error) throw error;
}

/**
 * The last few things this person actually ordered, anywhere. Row-level security already limits the
 * table to their own requests, so this is a plain read — and it powers the one-tap reorder.
 */
export async function getMyRecentDrinks(limit = 4) {
  const client = requireClient();
  const { data: userData } = await getSessionUser();
  if (!userData.user) return [];
  const { data, error } = await client
    .from('drink_requests')
    .select('drink_name,alcohol,mixer,strength,created_at')
    .eq('requester_id', userData.user.id)
    .neq('status', 'cancelled')
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) throw error;

  const seen = new Set<string>();
  const usual: Array<Pick<DrinkRequest, 'drink_name' | 'alcohol' | 'mixer' | 'strength'>> = [];
  for (const row of data ?? []) {
    const key = row.drink_name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    usual.push(row as Pick<DrinkRequest, 'drink_name' | 'alcohol' | 'mixer' | 'strength'>);
    if (usual.length === limit) break;
  }
  return usual;
}

export async function completeDrinkRequest(requestId: string) {
  const { data, error } = await requireClient().rpc('complete_drink_request', { target_request_id: requestId });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
}

/** Undoes a completion, for the tap that landed on the wrong ticket. */
export async function reopenDrinkRequest(requestId: string) {
  const { data, error } = await requireClient().rpc('reopen_drink_request', { target_request_id: requestId });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
}

export async function cancelDrinkRequest(requestId: string) {
  const { data, error } = await requireClient().rpc('cancel_drink_request', { target_request_id: requestId });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
}

export async function getProfileDivision(profileId: string) {
  const { data, error } = await requireClient().rpc('get_profile_division', { target_profile_id: profileId });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('Division unavailable.');
  return { ...row, serves: Number(row.serves), next_at: Number(row.next_at) } as ProfileDivision;
}
