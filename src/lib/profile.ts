import { getSessionUser, supabase } from './supabase';
import { withTimeout } from './network';
import { AVATAR_EDGE, shrinkPhoto } from './photoShrink';

export type Profile = {
  id: string;
  handle: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  location: string | null;
  favourite_drink: string | null;
  is_elite: boolean;
  /** Elite members only; the server forces it false for anyone without Elite. */
  show_elite_badge?: boolean;
  profile_visibility: ProfileVisibility;
  message_access?: MessageAccess;
  allow_friend_requests: boolean;
  friend_request_alerts: boolean;
  created_at: string;
  updated_at: string;
};

export type MessageAccess = 'on' | 'friends' | 'off';
export type ProfileVisibility = 'everyone' | 'friends' | 'private';

export type PublicProfileEvent = { event_id: string | null; title: string; starts_at: string | null; visibility: 'public' | 'private' };
export async function getProfileEvents(profileId: string): Promise<PublicProfileEvent[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await withTimeout(supabase.rpc('profile_events', { target_profile_id: profileId }));
  if (error) throw error;
  return data ?? [];
}

export type ProfileActivityKind = 'events' | 'drinks' | 'pours' | 'friends';
export type PublicProfileActivity = {
  activity_kind: ProfileActivityKind;
  item_id: string | null;
  title: string;
  subtitle: string;
  occurred_at: string | null;
  profile_id: string | null;
  handle: string | null;
  avatar_url: string | null;
};

export const PROFILE_ACTIVITY_PAGE_SIZE = 50;
export async function getProfileActivity(profileId: string, activityType: ProfileActivityKind, offset = 0): Promise<PublicProfileActivity[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await withTimeout(supabase.rpc('get_public_profile_activity', {
    target_profile_id: profileId,
    activity_type: activityType,
  }).range(offset, offset + PROFILE_ACTIVITY_PAGE_SIZE - 1));
  if (error) throw error;
  return (data ?? []) as PublicProfileActivity[];
}

export type ProfileSettings = {
  profile_visibility: ProfileVisibility;
  message_access?: MessageAccess;
  allow_friend_requests: boolean;
  friend_request_alerts: boolean;
};

export type ProfileEvent = {
  id: string;
  title: string;
  starts_at: string;
  status: 'upcoming' | 'live' | 'completed' | 'cancelled';
};

export function normalizeHandle(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20);
}

export function isValidHandle(value: string) {
  return /^[a-z0-9_]{3,20}$/.test(value);
}

/**
 * A guest scanning the door QR gets an account from a name and nothing else. The session is real,
 * so every policy and RPC in the app keeps working; they can attach an email later if they want.
 */
export async function signInAsGuest(displayName: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const name = displayName.trim().slice(0, 50);
  if (!name) throw new Error('A name is required.');
  // A restored or newly signed-in member must never be replaced by an anonymous account.
  const existing = await getSessionUser();
  if (existing.error) throw existing.error;
  if (existing.data.user) return { user: existing.data.user, session: (await supabase.auth.getSession()).data.session };
  const { data, error } = await supabase.auth.signInAnonymously({ options: { data: { display_name: name } } });
  if (error) throw error;
  return data;
}

export async function isGuestAccount() {
  if (!supabase) return false;
  const { data } = await getSessionUser();
  return data.user?.is_anonymous === true;
}

export async function getMyProfile() {
  if (!supabase) return { profile: null, error: null };
  // The app has already authenticated this persisted mobile session. Reading it locally avoids a
  // second Auth network request before the profile query, while RLS still validates the JWT on the
  // database request itself.
  const { data, error } = await getSessionUser();
  if (error || !data.user) return { profile: null, error };
  return getProfile(data.user.id);
}

const profileRequests = new Map<string, Promise<{ profile: Profile | null; error: unknown }>>();
export async function getProfile(profileId: string) {
  if (!supabase) return { profile: null, error: null };
  const existing = profileRequests.get(profileId);
  if (existing) return existing;
  const request = withTimeout(supabase.from('profiles').select('*').eq('id', profileId).maybeSingle())
    .then(({ data, error }) => ({ profile: (data as Profile | null) ?? null, error }))
    .finally(() => { if (profileRequests.get(profileId) === request) profileRequests.delete(profileId); });
  profileRequests.set(profileId, request);
  return request;
}

export async function getProfileStats(profileId: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await withTimeout(supabase.rpc('get_public_profile_stats', { target_profile_id: profileId }));
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('Profile statistics unavailable.');
  return {
    events: Number(row.events), completed: Number(row.completed), friends: Number(row.friends),
    drinks: Number(row.drinks), pours: Number(row.pours),
  };
}

export async function updateProfileSettings(settings: ProfileSettings) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data: userData, error: userError } = await getSessionUser();
  if (userError || !userData.user) throw userError ?? new Error('Authentication required.');

  const { data, error } = await supabase
    .from('profiles')
    .update({ ...settings, updated_at: new Date().toISOString() })
    .eq('id', userData.user.id)
    .select()
    .single();
  if (error) throw error;
  return data as Profile;
}

export async function isHandleAvailable(handle: string, currentUserId?: string) {
  if (!supabase) return true;
  let query = supabase.from('profiles').select('id').eq('handle', normalizeHandle(handle)).limit(1);
  if (currentUserId) query = query.neq('id', currentUserId);
  const { data, error } = await query;
  if (error) throw error;
  return data.length === 0;
}

export async function uploadProfilePhoto(uri: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data: userData, error: userError } = await getSessionUser();
  if (userError || !userData.user) throw userError ?? new Error('Authentication required.');

  const body = await (await fetch(await shrinkPhoto(uri, AVATAR_EDGE))).arrayBuffer();
  const path = `${userData.user.id}/avatar.jpg`;
  const { error: uploadError } = await supabase.storage.from('avatars').upload(path, body, {
    contentType: 'image/jpeg',
    upsert: true,
  });
  if (uploadError) throw uploadError;

  const { data: publicUrl } = supabase.storage.from('avatars').getPublicUrl(path);
  const avatarUrl = `${publicUrl.publicUrl}?v=${Date.now()}`;
  const { data, error } = await supabase
    .from('profiles')
    .update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() })
    .eq('id', userData.user.id)
    .select('*')
    .single();
  if (error) throw error;
  return data as Profile;
}
