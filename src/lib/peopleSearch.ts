import { supabase } from './supabase';
import { withTimeout } from './network';
import type { FriendSearchResult } from './friends';

/** Lower-case, strip accents and a leading @, collapse whitespace. */
export function normalise(value: string) {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase().replace(/^@+/, '').replace(/\s+/g, ' ').trim();
}

function levenshtein(a: string, b: string) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  // Optimal string alignment: a swapped pair of letters ("jhon") counts as one edit.
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = prev;
    prev = next;
  }
  return prev[b.length];
}

/** Is `query` within a small typo of `target` (whole word, or the start of it for longer queries)? */
function nearly(query: string, target: string) {
  if (!target) return false;
  const limit = query.length <= 5 ? 1 : 2;
  const whole = levenshtein(query, target);
  if (whole <= limit && 1 - whole / Math.max(query.length, target.length) >= (query.length <= 5 ? .75 : .8)) return true;
  // A typo inside a prefix ("jhon" for "johnny"): compare against the same-length start of the target.
  if (query.length >= 4 && target.length > query.length) {
    const head = levenshtein(query, target.slice(0, query.length));
    return head <= 1 && 1 - head / query.length >= .75;
  }
  return false;
}

/**
 * How closely a profile matches the search, 0 = not close enough to show. Higher is closer:
 * exact handle, exact name, handle prefix, name prefix, word-start in the name, then a small typo.
 */
export function closeness(rawQuery: string, profile: { display_name: string; handle: string }) {
  const query = normalise(rawQuery);
  if (query.length < 2) return 0;
  const handle = normalise(profile.handle);
  const name = normalise(profile.display_name);
  const compact = query.replace(/ /g, '');
  if (handle === compact) return 100;
  if (name === query) return 95;
  if (handle.startsWith(compact)) return 80 - Math.min(10, handle.length - compact.length);
  if (name.startsWith(query)) return 75 - Math.min(10, name.length - query.length);
  const words = name.split(' ');
  if (words.some((word) => word.startsWith(query))) return 60;
  if (query.includes(' ') && name.replace(/ /g, '').startsWith(compact)) return 58;
  if (query.length >= 3) {
    if (nearly(compact, handle)) return 40;
    if (nearly(query, name) || words.some((word) => nearly(query, word))) return 35;
  }
  return 0;
}

/**
 * People to suggest from the Messages search. Uses the search_profiles RPC, so its privacy rules
 * (blocked and hidden profiles) apply; drops placeholder accounts, yourself and anyone in `exclude`,
 * keeps only strong matches, closest first.
 */
export async function searchPeople(term: string, { me, exclude, limit = 8, signal }: { me?: string | null; exclude?: ReadonlySet<string>; limit?: number; signal?: AbortSignal } = {}) {
  const searchTerm = term.trim().replace(/^@+/, '').trim();
  if (normalise(searchTerm).length < 2 || !supabase) return [];
  const { data, error } = await withTimeout(signal ? supabase.rpc('search_profiles', { search_term: searchTerm }).abortSignal(signal)
    : supabase.rpc('search_profiles', { search_term: searchTerm }));
  if (error) throw error;
  return ((data ?? []) as FriendSearchResult[])
    .filter((profile) => profile.profile_id !== me && !exclude?.has(profile.profile_id) && !/^member_[0-9a-f]{8,13}$/i.test(profile.handle))
    .map((profile) => ({ profile, score: closeness(searchTerm, profile) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.profile.display_name.localeCompare(b.profile.display_name))
    .slice(0, limit)
    .map(({ profile }) => profile);
}
