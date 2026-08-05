import { supabase } from './supabase';

export type FriendProfile = {
  friendship_id: string;
  profile_id: string;
  display_name: string;
  handle: string;
  avatar_url: string | null;
};

export type FriendSearchResult = {
  profile_id: string;
  display_name: string;
  handle: string;
  avatar_url: string | null;
  friendship_id: string | null;
  friendship_status: 'pending' | 'accepted' | 'declined' | null;
  requested_by: string | null;
};

export type IncomingFriendRequest = FriendProfile & { created_at: string };

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export async function getFriends() {
  const { data, error } = await requireClient().rpc('get_friends');
  if (error) throw error;
  return (data ?? []) as FriendProfile[];
}

export async function getPendingFriendRequests() {
  const { data, error } = await requireClient().rpc('pending_friend_requests');
  if (error) throw error;
  return (data ?? []) as IncomingFriendRequest[];
}

export async function searchPotentialFriends(term: string) {
  const { data, error } = await requireClient().rpc('search_profiles', { search_term: term.trim() });
  if (error) throw error;
  return (data ?? []) as FriendSearchResult[];
}

export async function sendFriendRequest(profileId: string) {
  const { data, error } = await requireClient().rpc('send_friend_request', { target_user_id: profileId });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as { friendship_id: string; friendship_status: string };
}

export async function respondFriendRequest(friendshipId: string, accept: boolean) {
  const { data, error } = await requireClient().rpc('respond_friend_request', {
    target_friendship_id: friendshipId,
    accept_request: accept,
  });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as { friendship_id: string; friendship_status: string };
}
