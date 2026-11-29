import { withTimeout } from './network';
import { supabase } from './supabase';

export type LeaderboardBartender = {
  rank: number;
  profileId: string;
  displayName: string;
  handle: string;
  avatarUrl: string | null;
  serves: number;
  isElite: boolean;
};

export type MyBartenderRank = { rank: number | null; serves: number };

type LeaderboardRow = {
  rank: number | string;
  profile_id: string;
  display_name: string | null;
  handle: string | null;
  avatar_url: string | null;
  serves: number | string;
  is_elite: boolean | null;
};

type MyRankRow = { rank: number | string | null; serves: number | string | null };

/** Top 30 bartenders across every profile, ranked by drinks served all time. Platinum only: the server returns no rows to anyone else. */
export async function getBartenderLeaderboard(): Promise<LeaderboardBartender[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await withTimeout(supabase.rpc('get_bartender_leaderboard'));
  if (error) throw error;
  return ((data ?? []) as LeaderboardRow[]).map((row) => ({
    rank: Number(row.rank),
    profileId: row.profile_id,
    displayName: row.display_name?.trim() || 'Bartender',
    handle: row.handle ?? '',
    avatarUrl: row.avatar_url,
    serves: Number(row.serves),
    isElite: Boolean(row.is_elite),
  }));
}

/** The signed-in user's global position. rank is null until they have served a drink. */
export async function getMyBartenderRank(): Promise<MyBartenderRank | null> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await withTimeout(supabase.rpc('get_my_bartender_rank'));
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as MyRankRow | null | undefined;
  if (!row) return null;
  return { rank: row.rank == null ? null : Number(row.rank), serves: Number(row.serves ?? 0) };
}
