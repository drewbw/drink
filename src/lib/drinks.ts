import { getSessionUser, supabase } from './supabase';

/** 'none' covers water, juice and every other order with no pour to measure. */
export type DrinkStrength = 'none' | 'light' | 'standard' | 'strong';
export type FulfilmentMode = 'pickup' | 'delivery' | null;

export type ManualServeDetails = {
  ice: 'none' | 'light' | 'regular' | 'extra';
  glass: 'auto' | 'rocks' | 'highball' | 'wine';
  ratio: string;
  strengthAdjusted?: boolean;
};

export type DrinkOrder = {
  name: string;
  alcohol: string | null;
  mixer: string | null;
  /** An optional second mixer ("Vodka, soda & lime"). Never the same as the first. */
  mixer2?: string | null;
  strength: DrinkStrength;
  notes?: string | null;
  /** Reuse on retry so a response lost on the network cannot duplicate the order. */
  clientOrderKey?: string;
  /** Who it is for. An event-member handle makes the order theirs. */
  forName?: string | null;
  /** Walk-ups go to the whole bar instead of one bartender. */
  unassigned?: boolean;
  /** Bartender-facing service notes for a manually queued drink. */
  serve?: ManualServeDetails;
  fulfilmentMode?: FulfilmentMode;
  roundId?: string;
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
  /** The optional second mixer; null on single-mixer and older orders. */
  mixer_2?: string | null;
  strength: DrinkStrength;
  notes: string | null;
  request_status: 'assigned' | 'completed' | 'cancelled';
  created_at: string;
  completed_at: string | null;
  /** Logged at the bar by a bartender rather than ordered by the person drinking it. */
  walk_up: boolean;
  logged_by: string | null;
  logged_by_name: string | null;
  fulfilment_mode?: FulfilmentMode;
  serve_ratio?: string | null;
  serving_volume_ml?: number;
};

export type ProfileDivision = {
  profile_id: string;
  serves: number;
  division_name: 'Rookie' | 'Apprentice' | 'Pro' | 'Champion' | 'Master' | 'Mythic' | 'Elite';
  next_division: string;
  next_at: number;
};

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

/** Every drink is recorded as one 250 ml serve (drink_requests.serving_volume_ml, also its column default). */
export const DEFAULT_SERVING_ML = 250;

export async function createDrinkRequest(eventId: string, order: DrinkOrder) {
  const client = requireClient();
  /**
   * Walk-ups are always marked in the note as well as the column. The column only exists once the
   * walk-up migration has run, and until then this prefix is the only thing stopping a bartender's
   * own dashboard from claiming the drink they just keyed in for somebody else.
   */
  const walkUp = order.forName?.trim() ? `Walk-up for ${order.forName.trim()}` : 'Walk-up at the bar';
  const serve = order.serve
    ? `Serve: ${order.serve.ice} ice | ${order.serve.glass} glass | ${order.serve.ratio}\nStrength: ${order.serve.strengthAdjusted ? 'custom' : 'house'}`
    : null;
  const note = [order.unassigned ? walkUp : null, serve, order.notes?.trim()].filter(Boolean).join('\n');
  const core = {
    target_event_id: eventId,
    target_preset_id: null,
    requested_name: order.name,
    requested_alcohol: order.alcohol ?? '',
    requested_mixer: order.mixer ?? '',
    requested_strength: order.strength,
    requested_notes: note,
  };
  const { data, error } = await client.rpc(order.roundId ? 'request_bartender_round_drink' : 'create_drink_request', {
    ...core,
    ...(order.roundId ? { target_round_id: order.roundId } : {}),
    requested_for: order.forName ?? '',
    requested_unassigned: order.unassigned ?? false,
    client_order_key: order.clientOrderKey ?? null,
    requested_fulfilment: order.fulfilmentMode ?? null,
    requested_ratio: order.serve?.ratio ?? null,
    requested_volume_ml: DEFAULT_SERVING_ML,
    // Only sent when there is one, so a single-mixer order is the exact payload older builds send.
    ...(order.mixer2?.trim() && order.mixer?.trim() ? { requested_mixer_2: order.mixer2.trim() } : {}),
  });
  if (error) throw error;
  const request = Array.isArray(data) ? data[0] : data;
  if (!request?.request_id) throw new Error('Drink request was not created.');
  // The database transaction queues the notification, even if the app closes immediately.
  return request as { request_id: string; assigned_bartender_id: string | null; assigned_bartender_name: string };
}

export function newOrderKey() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`; }

/** Structured manual-order details stored in notes so older database functions remain compatible. */
export function manualServeDetails(notes: string | null) {
  const match = notes?.match(/(?:^|\n)Serve: ([^|\n]+)\| ([^|\n]+)\| ([^\n]+)/);
  if (!match) return null;
  return {
    ice: match[1].trim().replace(/ ice$/, ''),
    glass: match[2].trim().replace(/ glass$/, ''),
    ratio: match[3].trim(),
    strengthAdjusted: /(?:^|\n)Strength: custom(?:\n|$)/.test(notes ?? '') ||
      (!/(?:^|\n)Strength: house(?:\n|$)/.test(notes ?? '') && !['1:2', '33:67', '1:0', '0:1'].includes(match[3].trim())),
  };
}

/**
 * What the guest typed under "Special request". The same field also carries lines the app writes
 * itself (walk-up, serve, strength, coffee spec, voice marker); those are shown elsewhere on the ticket.
 */
export function orderNote(notes: string | null | undefined) {
  return (notes ?? '').split('\n').map((line) => line.trim())
    .filter((line, index) => line && !/^(?:Walk-up at the bar$|Walk-up for |Serve: |Strength: (?:custom|house)$|Coffee: |Ordered by voice$)/.test(line) && !(index === 0 && /^For /.test(line)))
    .join(' · ');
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
  let after: string | null = null;
  for (;;) {
    let query = client.rpc('get_event_drink_requests', { target_event_id: eventId })
      // The event screen only renders the live queue. Historical tickets belong in stats,
      // and downloading them on every realtime refresh eventually stalls busy events.
      .eq('request_status', 'assigned')
      .order('request_id', { ascending: true });
    if (after) query = query.gt('request_id', after);
    const { data, error } = await query.limit(pageSize);
    if (error) throw error;
    for (const row of (data ?? []) as DrinkRequest[]) {
      if (!seen.has(row.request_id)) {
        seen.add(row.request_id);
        requests.push(row);
      }
    }
    if (!data || data.length < pageSize) break;
    const nextCursor = data[data.length - 1].request_id as string;
    if (nextCursor === after) throw new Error('The live queue could not finish refreshing.');
    after = nextCursor;
  }
  return requests.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.request_id.localeCompare(b.request_id));
}

/** Keep one recent delivered ticket for the guest's arrival moment without loading event history. */
export async function getRecentCompletedDrinkRequest(eventId: string, userId: string, notificationRequestId?: string) {
  let query = requireClient().rpc('get_event_drink_requests', { target_event_id: eventId })
    .eq('requester_id', userId)
    .eq('request_status', 'completed');
  query = notificationRequestId ? query.eq('request_id', notificationRequestId) : query.gte('completed_at', new Date(Date.now() - 90_000).toISOString());
  const { data, error } = await query
    .order('completed_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  return ((data ?? [])[0] ?? null) as DrinkRequest | null;
}

/** Every uncollected pickup survives refresh/relaunch; delivery notices are transient. */
export async function getGuestDrinkUpdates(eventId: string, userId: string, notificationRequestId?: string) {
  const client = requireClient();
  const [{ data, error }, delivered] = await Promise.all([
    client.rpc('get_uncollected_pickups', { target_event_id: eventId }),
    getRecentCompletedDrinkRequest(eventId, userId, notificationRequestId),
  ]);
  if (error) throw error;
  const updates = (data ?? []) as DrinkRequest[];
  if (delivered && delivered.fulfilment_mode !== 'pickup') updates.push(delivered);
  return updates;
}

export async function markDrinkPickedUp(requestId: string) {
  const { error } = await requireClient().rpc('mark_drink_picked_up', { target_request_id: requestId });
  if (error) throw error;
}

export type SavedDrink = {
  id: string;
  name: string;
  alcohol: string | null;
  mixer: string | null;
  mixer_2?: string | null;
  strength: DrinkStrength;
};

/** Combos this person deliberately kept. Their own rows only — the old shared list stays hidden. */
export async function getSavedDrinks() {
  const client = requireClient();
  const { data: userData } = await getSessionUser();
  if (!userData.user) return [];
  const { data, error } = await client
    .from('drink_presets')
    .select('id,name,alcohol,mixer,mixer_2,strength')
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
      mixer_2: (order.mixer?.trim() && order.mixer2?.trim()) || null,
      strength: order.strength,
    }, { onConflict: 'owner_id,name' })
    .select('id,name,alcohol,mixer,mixer_2,strength')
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
export async function getMyRecentDrinks(limit = 8, eventId?: string) {
  if (eventId) {
    const { data, error } = await requireClient().rpc('get_recent_drink_orders', { target_event_id: eventId, result_limit: limit });
    if (error) throw error;
    return (data ?? []) as Array<Pick<DrinkRequest, 'drink_name' | 'alcohol' | 'mixer' | 'mixer_2' | 'strength'>>;
  }
  const client = requireClient();
  const { data: userData } = await getSessionUser();
  if (!userData.user) return [];
  const { data, error } = await client
    .from('drink_requests')
    .select('drink_name,alcohol,mixer,mixer_2,strength,created_at')
    .eq('requester_id', userData.user.id)
    .neq('status', 'cancelled')
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) throw error;

  const seen = new Set<string>();
  const usual: Array<Pick<DrinkRequest, 'drink_name' | 'alcohol' | 'mixer' | 'mixer_2' | 'strength'>> = [];
  for (const row of data ?? []) {
    const key = row.drink_name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    usual.push(row as Pick<DrinkRequest, 'drink_name' | 'alcohol' | 'mixer' | 'mixer_2' | 'strength'>);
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
