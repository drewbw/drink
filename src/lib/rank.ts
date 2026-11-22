import type { ProfileDivision } from './drinks';

/** Bartender rank ladder, lowest first. `at` is the serve count that unlocks the rank. Elite can also be awarded via profiles.is_elite. */
export const RANK_LADDER = [
  { name: 'Rookie', at: 0 },
  { name: 'Apprentice', at: 10 },
  { name: 'Pro', at: 25 },
  { name: 'Champion', at: 50 },
  { name: 'Master', at: 100 },
  { name: 'Mythic', at: 250 },
  { name: 'Elite', at: 1000 },
] as const;

export type RankName = (typeof RANK_LADDER)[number]['name'];

/** Serve threshold of a rank (0 for unknown names, e.g. legacy ones). */
export function rankThreshold(name: string): number {
  return RANK_LADDER.find((rank) => rank.name === name)?.at ?? 0;
}

/** Fallback for a failed rank RPC. The server remains the source of truth when available. */
export function divisionFromServes(profileId: string, serves: number, eliteStatus: boolean): ProfileDivision {
  const count = Math.max(0, Math.floor(Number.isFinite(serves) ? serves : 0));
  if (eliteStatus || count >= 1000) return { profile_id: profileId, serves: count, division_name: 'Elite', next_division: 'Elite', next_at: 1000 };
  let index = 0;
  while (index < RANK_LADDER.length - 2 && count >= RANK_LADDER[index + 1].at) index += 1;
  const next = RANK_LADDER[index + 1];
  return { profile_id: profileId, serves: count, division_name: RANK_LADDER[index].name, next_division: next.name, next_at: next.at };
}
