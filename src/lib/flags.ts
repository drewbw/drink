import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/** Common choices first; the phone's own region is added if it isn't listed. */
export const COUNTRIES: Array<{ code: string; name: string }> = [
  { code: 'NZ', name: 'New Zealand' }, { code: 'AU', name: 'Australia' }, { code: 'GB', name: 'United Kingdom' }, { code: 'IE', name: 'Ireland' },
  { code: 'US', name: 'United States' }, { code: 'CA', name: 'Canada' }, { code: 'ZA', name: 'South Africa' }, { code: 'IN', name: 'India' },
  { code: 'PH', name: 'Philippines' }, { code: 'FJ', name: 'Fiji' }, { code: 'WS', name: 'Samoa' }, { code: 'TO', name: 'Tonga' },
  { code: 'CK', name: 'Cook Islands' }, { code: 'CN', name: 'China' }, { code: 'JP', name: 'Japan' }, { code: 'KR', name: 'South Korea' },
  { code: 'SG', name: 'Singapore' }, { code: 'MY', name: 'Malaysia' }, { code: 'TH', name: 'Thailand' }, { code: 'VN', name: 'Vietnam' },
  { code: 'ID', name: 'Indonesia' }, { code: 'FR', name: 'France' }, { code: 'DE', name: 'Germany' }, { code: 'IT', name: 'Italy' },
  { code: 'ES', name: 'Spain' }, { code: 'PT', name: 'Portugal' }, { code: 'NL', name: 'Netherlands' }, { code: 'CH', name: 'Switzerland' }, { code: 'SE', name: 'Sweden' },
  { code: 'NO', name: 'Norway' }, { code: 'DK', name: 'Denmark' }, { code: 'BR', name: 'Brazil' }, { code: 'MX', name: 'Mexico' },
  { code: 'AR', name: 'Argentina' }, { code: 'CL', name: 'Chile' },
];

const validCode = (code: string | null | undefined): code is string => Boolean(code && /^[A-Z]{2}$/.test(code));

/** Flat 4:3 flag for countries not bundled in assets/flags (same artwork set, so every flag matches). */
export const flagImageUrl = (code: string) => `https://cdn.jsdelivr.net/gh/lipis/flag-icons@7.2.3/flags/4x3/${code.toLowerCase()}.svg`;

/** The phone's region, e.g. "NZ" from "en-NZ". */
export function deviceCountry() {
  try {
    const region = Intl.DateTimeFormat().resolvedOptions().locale.split(/[-_]/).find((part, index) => index > 0 && /^[A-Za-z]{2}$/.test(part));
    return region ? region.toUpperCase() : 'NZ';
  } catch { return 'NZ'; }
}

// Flags change rarely: remember them for the session and look people up in batches.
const known = new Map<string, string | null>();
// Whether the person shows the Platinum badge (active subscribers who turned it on). Loaded with flags.
const platinum = new Map<string, boolean>();
const listeners = new Set<() => void>();
const waiting = new Map<string, Array<(code: string | null) => void>>();
let timer: ReturnType<typeof setTimeout> | null = null;
const attempts = new Map<string, number>();

function flush() {
  timer = null;
  const ids = [...waiting.keys()];
  const callbacks = new Map(waiting);
  waiting.clear();
  const settle = (id: string, code: string | null) => callbacks.get(id)?.forEach((done) => done(code));
  if (!supabase || !ids.length) { ids.forEach((id) => settle(id, null)); return; }
  void Promise.resolve(supabase.rpc('get_profile_badges_v2', { profile_ids: ids })).then(({ data, error }) => {
    if (error || !Array.isArray(data)) {
      // Never remember a failed lookup as "no flag"; try again shortly.
      if (__DEV__) console.warn('Flag lookup failed', error?.message);
      ids.forEach((id) => settle(id, null));
      // At most three retries per person, then give up quietly until the next app start.
      const retryable = ids.filter((id) => (attempts.get(id) ?? 0) < 3);
      retryable.forEach((id) => attempts.set(id, (attempts.get(id) ?? 0) + 1));
      if (retryable.length) setTimeout(() => retryable.forEach((id) => { if (!known.has(id)) void lookup(id).then((code) => { if (code) listeners.forEach((sync) => sync()); }); }), 8000);
      return;
    }
    const list = data as Array<{ id: string; country_code: string | null; platinum_badge?: boolean | null }>;
    const rows = new Map(list.map((row) => [row.id, validCode(row.country_code) ? row.country_code : null]));
    const badges = new Set(list.filter((row) => row.platinum_badge === true).map((row) => row.id));
    for (const id of ids) {
      const code = rows.get(id) ?? null;
      known.set(id, code);
      platinum.set(id, badges.has(id));
      settle(id, code);
    }
    listeners.forEach((sync) => sync());
  }, () => ids.forEach((id) => settle(id, null)));
}

function lookup(id: string) {
  return new Promise<string | null>((resolve) => {
    const list = waiting.get(id) ?? [];
    list.push(resolve);
    waiting.set(id, list);
    if (!timer) timer = setTimeout(flush, 30);
  });
}

/** The person's country code if they chose to show their flag, otherwise null. */
export function useProfileFlag(profileId: string | null | undefined) {
  const [code, setCode] = useState<string | null>(() => (profileId ? known.get(profileId) : null) ?? null);
  useEffect(() => {
    if (!profileId) { setCode(null); return; }
    const sync = () => { if (known.has(profileId)) setCode(known.get(profileId) ?? null); };
    listeners.add(sync);
    if (known.has(profileId)) sync();
    else {
      let active = true;
      void lookup(profileId).then((next) => { if (active) setCode(next); });
      return () => { active = false; listeners.delete(sync); };
    }
    return () => { listeners.delete(sync); };
  }, [profileId]);
  return code;
}

/** Whether this person shows the Platinum badge beside their name. */
export function usePlatinumBadge(profileId: string | null | undefined) {
  const [shown, setShown] = useState(() => (profileId ? platinum.get(profileId) : false) ?? false);
  useEffect(() => {
    if (!profileId) { setShown(false); return; }
    const sync = () => { if (platinum.has(profileId)) setShown(platinum.get(profileId) === true); };
    listeners.add(sync);
    if (platinum.has(profileId)) sync();
    else {
      let active = true;
      void lookup(profileId).then(() => { if (active) setShown(platinum.get(profileId) === true); });
      return () => { active = false; listeners.delete(sync); };
    }
    return () => { listeners.delete(sync); };
  }, [profileId]);
  return shown;
}

/** After saving your profile, every screen shows (or hides) your Platinum badge straight away. */
export function rememberMyPlatinumBadge(userId: string, show: boolean) {
  platinum.set(userId, show);
  listeners.forEach((sync) => sync());
}

/** Use flag details already loaded with a profile, so its page never waits on a second lookup. */
export function seedProfileFlag(userId: string, show: boolean | undefined, countryCode: string | null | undefined) {
  rememberMyFlag(userId, show === true, countryCode ?? null);
}

/** After saving your profile, every screen shows (or hides) your flag straight away. */
export function rememberMyFlag(userId: string, show: boolean, countryCode: string | null) {
  known.set(userId, show && validCode(countryCode) ? countryCode : null);
  listeners.forEach((sync) => sync());
}
