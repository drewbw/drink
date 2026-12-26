import AsyncStorage from '@react-native-async-storage/async-storage';
import { getMoments, type Moment } from './moments';

/**
 * "On this day": your own moments from this same day a few months or years ago (two months at the nearest; one month back felt too recent) (midnight to midnight,
 * local time). Each anniversary is one feed request (the library feed, paged from the end of that day), and
 * anniversaries with nothing in them are remembered for the day so later visits only ask about the ones that had
 * something. Each day shows just one anniversary, picked at random (the same pick all day), so someone on a posting
 * streak isn't shown the same anniversary every single day.
 */
export type MomentMemory = { post: Moment; ago: string; when: string };

const NIGHT_START_HOUR = 0;
/** Months back, then years back (as months). */
const ANNIVERSARIES = [2, 3, 6, 12, 24, 36];
const LAST_ID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

/** The midnight today began at, local time. */
export function nightStart(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), NIGHT_START_HOUR);
  if (now.getTime() < start.getTime()) start.setDate(start.getDate() - 1);
  return start;
}
export const nightKey = (now = new Date()) => { const d = nightStart(now); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

/** The same day `months` back; a 31st with no 31st that month is skipped rather than moved. */
function nightAgo(tonight: Date, months: number) {
  const then = new Date(tonight.getFullYear(), tonight.getMonth() - months, tonight.getDate(), NIGHT_START_HOUR);
  return then.getDate() === tonight.getDate() ? then : null;
}

const agoText = (months: number) => months % 12 === 0
  ? `${months / 12} ${months === 12 ? 'year' : 'years'} ago today`
  : `${months} ${months === 1 ? 'month' : 'months'} ago today`;

const emptyKey = (owner: string, key: string) => `drink2.momentMemories.empty.${owner}.${key}`;
const dismissKey = (owner: string, key: string) => `drink2.momentMemories.dismissed.${owner}.${key}`;

/** A shuffle that stays the same for one owner on one day. */
function dayShuffle<T>(items: T[], seedText: string) {
  let seed = 2166136261;
  for (let i = 0; i < seedText.length; i++) seed = Math.imul(seed ^ seedText.charCodeAt(i), 16777619);
  const next = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822507) ^ Math.imul(seed ^ (seed >>> 13), 3266489909); return ((seed >>> 0) % 1_000_000) / 1_000_000; };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export async function getMomentMemories(owner: string, now = new Date()): Promise<MomentMemory[]> {
  const tonight = nightStart(now);
  const key = nightKey(now);
  const empty = new Set<number>(JSON.parse(await AsyncStorage.getItem(emptyKey(owner, key)).catch(() => null) ?? '[]') as number[]);
  const found: MomentMemory[] = [];
  let checked = false;
  // One at a time, in today's random order, stopping at the first anniversary that has something.
  for (const months of dayShuffle(ANNIVERSARIES, `${owner}.${key}`)) {
    if (empty.has(months)) continue;
    const start = nightAgo(tonight, months);
    if (!start) { empty.add(months); continue; }
    const end = new Date(start.getTime() + 24 * 3600_000);
    const { posts } = await getMoments('library', { published_at: end.toISOString(), id: LAST_ID });
    checked = true;
    const night = posts.filter((post) => Date.parse(post.published_at) >= start.getTime()).reverse();
    if (!night.length) { empty.add(months); continue; }
    const when = start.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    night.forEach((post) => found.push({ post, ago: agoText(months), when }));
    break;
  }
  if (checked) await AsyncStorage.setItem(emptyKey(owner, key), JSON.stringify([...empty])).catch(() => undefined);
  return found;
}

/** Closing the card hides it until tomorrow. */
export const memoriesDismissed = async (owner: string) => Boolean(await AsyncStorage.getItem(dismissKey(owner, nightKey())).catch(() => null));
export const dismissMemories = (owner: string) => AsyncStorage.setItem(dismissKey(owner, nightKey()), '1').catch(() => undefined);
