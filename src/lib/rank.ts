import type { ProfileDivision } from './drinks';

/** Fallback for a failed rank RPC. The server remains the source of truth when available. */
export function divisionFromServes(profileId: string, serves: number, eliteStatus: boolean): ProfileDivision {
  const count = Math.max(0, Math.floor(Number.isFinite(serves) ? serves : 0));
  if (eliteStatus || count >= 250) return { profile_id: profileId, serves: count, division_name: 'Elite', next_division: 'Elite', next_at: 250 };
  if (count >= 100) return { profile_id: profileId, serves: count, division_name: 'Headliner', next_division: 'Elite', next_at: 250 };
  if (count >= 50) return { profile_id: profileId, serves: count, division_name: 'Pour Pro', next_division: 'Headliner', next_at: 100 };
  if (count >= 25) return { profile_id: profileId, serves: count, division_name: 'Mixer', next_division: 'Pour Pro', next_at: 50 };
  if (count >= 10) return { profile_id: profileId, serves: count, division_name: 'Shaker', next_division: 'Mixer', next_at: 25 };
  return { profile_id: profileId, serves: count, division_name: 'Rookie', next_division: 'Shaker', next_at: 10 };
}
