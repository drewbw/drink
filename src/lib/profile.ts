import { supabase } from './supabase';

export type Profile = {
  id: string;
  handle: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  created_at: string;
  updated_at: string;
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
  const { data, error } = await supabase.auth.signInAnonymously({ options: { data: { display_name: name } } });
  if (error) throw error;
  return data;
}

export async function isGuestAccount() {
  if (!supabase) return false;
  const { data } = await supabase.auth.getUser();
  return data.user?.is_anonymous === true;
}

export async function getMyProfile() {
  if (!supabase) return { profile: null, error: null };
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return { profile: null, error: userError };

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userData.user.id)
    .maybeSingle();

  return { profile: (data as Profile | null) ?? null, error };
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
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw userError ?? new Error('Authentication required.');

  const body = await (await fetch(uri)).arrayBuffer();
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
