import AsyncStorage from '@react-native-async-storage/async-storage';
import { getMoments, type Moment } from './moments';

/**
 * "On this night": your own moments from this same night a month, a few months or years ago. A night runs
 * 6am to 6am, so a 1am post still belongs to the evening before. Each anniversary is one feed request (the
 * library feed, paged from the end of that night), and anniversaries with nothing in them are remembered for the
 * night so later visits only ask about the ones that had something.
 */
export type MomentMemory = { post: Moment; ago: string; when: string };

const NIGHT_START_HOUR = 6;
/** Months back, then years back (as months). */
const ANNIVERSARIES = [1, 2, 3, 6, 12, 24, 36];
const LAST_ID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

/** The 6am that tonight began at, local time. */
export function nightStart(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), NIGHT_START_HOUR);
  if (now.getTime() < start.getTime()) start.setDate(start.getDate() - 1);
  return start;
}
export const nightKey = (now = new Date()) => { const d = nightStart(now); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

/** The same night `months` back; a 31st with no 31st that month is skipped rather than moved. */
function nightAgo(tonight: Date, months: number) {
  const then = new Date(tonight.getFullYear(), tonight.getMonth() - months, tonight.getDate(), NIGHT_START_HOUR);
  return then.getDate() === tonight.getDate() ? then : null;
}

const agoText = (months: number) => months % 12 === 0
  ? `${months / 12} ${months === 12 ? 'year' : 'years'} ago tonight`
  : `${months} ${months === 1 ? 'month' : 'months'} ago tonight`;

const emptyKey = (owner: string, key: string) => `drink2.momentMemories.empty.${owner}.${key}`;
const dismissKey = (owner: string, key: string) => `drink2.momentMemories.dismissed.${owner}.${key}`;

export async function getMomentMemories(owner: string, now = new Date()): Promise<MomentMemory[]> {
  const tonight = nightStart(now);
  const key = nightKey(now);
  const empty = new Set<number>(JSON.parse(await AsyncStorage.getItem(emptyKey(owner, key)).catch(() => null) ?? '[]') as number[]);
  const found: MomentMemory[] = [];
  let checked = false;
  // One at a time: a handful of small requests, newest anniversary first.
  for (const months of ANNIVERSARIES) {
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
  }
  if (checked) await AsyncStorage.setItem(emptyKey(owner, key), JSON.stringify([...empty])).catch(() => undefined);
  return found;
}

/** Closing the cards hides them until tomorrow night. */
export const memoriesDismissed = async (owner: string) => Boolean(await AsyncStorage.getItem(dismissKey(owner, nightKey())).catch(() => null));
export const dismissMemories = (owner: string) => AsyncStorage.setItem(dismissKey(owner, nightKey()), '1').catch(() => undefined);
