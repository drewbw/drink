import { supabase } from './supabase';
import { withTimeout } from './network';

export type FriendProfile = {
  friendship_id: string;
  profile_id: string;
  display_name: string;
  handle: string;
  avatar_url: string | null;
  bio: string | null;
  rank: 'Rookie' | 'Apprentice' | 'Pro' | 'Champion' | 'Master' | 'Mythic' | 'Elite';
  friend_count: number;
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

export async function getVerifiedProfileIds(profiles: readonly { profile_id: string | null }[]) {
  const ids = [...new Set(profiles.flatMap(({ profile_id }) => profile_id ? [profile_id] : []))];
  const verified = new Set<string>();
  for (let start = 0; start < ids.length; start += 100) {
    const { data, error } = await withTimeout(requireClient().rpc('list_verified_profiles', {
      profile_ids: ids.slice(start, start + 100),
    }));
    if (error) throw error;
    for (const { profile_id } of (data ?? []) as { profile_id: string }[]) verified.add(profile_id);
  }
  return verified;
}

export async function getFriends() {
  const { data, error } = await requireClient().rpc('get_friend_profile_cards');
  if (error) throw error;
  return ((data ?? []) as Array<Omit<FriendProfile, 'friend_count'> & { friend_count: number | string }>).map((friend) => ({
    ...friend,
    friend_count: Number(friend.friend_count),
  }));
}

export async function getPendingFriendRequests() {
  const { data, error } = await requireClient().rpc('pending_friend_requests');
  if (error) throw error;
  return (data ?? []) as IncomingFriendRequest[];
}

export async function searchPotentialFriends(term: string) {
  const searchTerm = term.trim().replace(/^@+/, '').trim();
  if (!searchTerm) return [];
  const { data, error } = await requireClient().rpc('search_profiles', { search_term: searchTerm });
  if (error) throw error;
  const match = searchTerm.toLocaleLowerCase();
  return ((data ?? []) as FriendSearchResult[]).filter((profile) => !/^member_[0-9a-f]{8,13}$/i.test(profile.handle)
    && (profile.display_name.toLocaleLowerCase().includes(match) || profile.handle.toLocaleLowerCase().includes(match)));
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
