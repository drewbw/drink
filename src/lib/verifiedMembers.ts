import { useEffect, useState } from 'react';
import { isVerifiedMember } from '../components/VerifiedBadge';
import { getProfileStats } from './profile';

// Verified status changes rarely; remember it for the session so paging stays instant.
const known = new Map<string, boolean>();
const pending = new Map<string, Promise<boolean>>();

function lookup(profileId: string) {
  let request = pending.get(profileId);
  if (!request) {
    request = getProfileStats(profileId)
      .then((stats) => { const verified = isVerifiedMember(stats.events, stats.friends); known.set(profileId, verified); return verified; })
      .catch(() => false)
      .finally(() => { pending.delete(profileId); });
    pending.set(profileId, request);
  }
  return request;
}

/** Whether a member has earned the blue tick (false until known). */
export function useVerifiedMember(profileId: string | null | undefined) {
  const [verified, setVerified] = useState(() => (profileId ? known.get(profileId) : false) ?? false);
  useEffect(() => {
    if (!profileId) { setVerified(false); return; }
    const cached = known.get(profileId);
    if (cached !== undefined) { setVerified(cached); return; }
    setVerified(false);
    let active = true;
    void lookup(profileId).then((value) => { if (active) setVerified(value); });
    return () => { active = false; };
  }, [profileId]);
  return verified;
}
