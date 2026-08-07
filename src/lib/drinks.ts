import { supabase } from './supabase';

export type DrinkStrength = 'light' | 'standard' | 'strong';

export type DrinkPreset = {
  id: string;
  owner_id: string | null;
  name: string;
  alcohol: string | null;
  mixer: string | null;
  strength: DrinkStrength;
  created_at: string;
};

export type DrinkRequest = {
  request_id: string;
  requester_id: string;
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

export async function getDrinkPresets() {
  const { data, error } = await requireClient().from('drink_presets').select('*').order('name');
  if (error) throw error;
  return (data ?? []) as DrinkPreset[];
}

export async function saveDrinkPreset(input: Omit<DrinkPreset, 'id' | 'owner_id' | 'created_at'>) {
  const client = requireClient();
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) throw userError ?? new Error('Authentication required.');
  const { data, error } = await client.from('drink_presets').upsert({
    owner_id: userData.user.id,
    name: input.name.trim(),
    alcohol: input.alcohol?.trim() || null,
    mixer: input.mixer?.trim() || null,
    strength: input.strength,
  }, { onConflict: 'owner_id,name' }).select('*').single();
  if (error) throw error;
  return data as DrinkPreset;
}

export async function createDrinkRequest(eventId: string, preset: Pick<DrinkPreset, 'id' | 'name' | 'alcohol' | 'mixer' | 'strength'> & { notes?: string }) {
  const client = requireClient();
  const { data, error } = await client.rpc('create_drink_request', {
    target_event_id: eventId,
    target_preset_id: preset.id || null,
    requested_name: preset.name,
    requested_alcohol: preset.alcohol ?? '',
    requested_mixer: preset.mixer ?? '',
    requested_strength: preset.strength,
    requested_notes: preset.notes ?? '',
  });
  if (error) throw error;
  const request = Array.isArray(data) ? data[0] : data;
  if (!request?.request_id) throw new Error('Drink request was not created.');
  // Fire and forget: a bartender push failing must never break the guest's order.
  void Promise.resolve(client.functions.invoke('notify-drink-request', { body: { request_id: request.request_id } })).catch(() => undefined);
  return request as { request_id: string; assigned_bartender_id: string | null; assigned_bartender_name: string };
}

/** Re-pings the assigned bartender. The edge function only lets the requester do this. */
export async function nudgeDrinkRequest(requestId: string) {
  const { error } = await requireClient().functions.invoke('notify-drink-request', { body: { request_id: requestId, nudge: true } });
  if (error) throw error;
}

export async function getEventDrinkRequests(eventId: string) {
  const { data, error } = await requireClient().rpc('get_event_drink_requests', { target_event_id: eventId });
  if (error) throw error;
  return (data ?? []) as DrinkRequest[];
}

export async function completeDrinkRequest(requestId: string) {
  const { data, error } = await requireClient().rpc('complete_drink_request', { target_request_id: requestId });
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
