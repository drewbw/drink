import { cachedRead } from './dataCache';
import { withTimeout } from './network';
import { supabase } from './supabase';
import type { HeatwaveLook } from '../components/heatwave/HeatwaveStage';

/**
 * drink2 recap: your year, told once a year. It opens on 16 December and is gone on the 26th (the phone's own
 * calendar), and covers the calendar year it opens in.
 */
export const OPENS_DAY = 16;
const EXPIRES_DAY = 26;

/** The year whose recap is showing right now, or null outside 16–25 December. */
export function recapSeason(now = new Date()): number | null {
  return now.getMonth() === 11 && now.getDate() >= OPENS_DAY && now.getDate() < EXPIRES_DAY ? now.getFullYear() : null;
}
/** Development builds can open the recap in any month, to work on it (Home's card stays hidden there). */
export function recapYear(now = new Date()): number | null {
  return recapSeason(now) ?? (__DEV__ ? now.getFullYear() : null);
}
export const RECAP_LAST_DAY = `${EXPIRES_DAY - 1} December`;

type Tally = { name: string; count: number };
type Person = { name: string; avatar_url: string | null; count: number };
export type YearRecap = {
  year: number;
  name: string | null;
  drinks: number;
  litres: number;
  zero_proof: number;
  variety: number;
  top_drinks: Tally[];
  top_spirit: Tally | null;
  top_mixer: Tally | null;
  peak_hour: { hour: number; count: number } | null;
  /** 0 is Sunday. */
  top_weekday: { day: number; count: number } | null;
  /** Drinks per month, January first. */
  months: number[];
  first_drink: { name: string; at: string } | null;
  events: number;
  hosted: number;
  biggest_night: { title: string; at: string; drinks: number } | null;
  pours: number;
  people_served: number;
  top_bartender: Person | null;
  top_buddy: Person | null;
  new_friends: number;
  moments: number;
  moment_reactions: number;
  moment_days: number;
  photos: number;
  /** Everyone who had a drink this year, and how many of them you out-ordered. */
  drinkers: number;
  ahead_of: number;
  /** Development only: the server could not be read, so this is made-up data for working on the design. */
  sample?: boolean;
};

const count = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : 0; };
const tally = (value: unknown): Tally | null => {
  const row = value as { name?: unknown; count?: unknown } | null;
  return row && typeof row.name === 'string' && row.name.trim() ? { name: row.name.trim(), count: count(row.count) } : null;
};
const person = (value: unknown): Person | null => {
  const row = value as { name?: unknown; avatar_url?: unknown; count?: unknown } | null;
  return row && typeof row.name === 'string' && row.name.trim() ? { name: row.name.trim(), avatar_url: typeof row.avatar_url === 'string' ? row.avatar_url : null, count: count(row.count) } : null;
};

function parse(raw: Record<string, unknown>, year: number): YearRecap {
  const hour = raw.peak_hour as { hour?: unknown; count?: unknown } | null;
  const weekday = raw.top_weekday as { day?: unknown; count?: unknown } | null;
  const first = raw.first_drink as { name?: unknown; at?: unknown } | null;
  const night = raw.biggest_night as { title?: unknown; at?: unknown; drinks?: unknown } | null;
  const months = Array.isArray(raw.months) ? raw.months.map(count) : [];
  return {
    year,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : null,
    drinks: count(raw.drinks), litres: count(raw.litres), zero_proof: count(raw.zero_proof), variety: count(raw.variety),
    top_drinks: (Array.isArray(raw.top_drinks) ? raw.top_drinks : []).map(tally).filter((row): row is Tally => !!row).slice(0, 5),
    top_spirit: tally(raw.top_spirit), top_mixer: tally(raw.top_mixer),
    peak_hour: hour && Number.isFinite(Number(hour.hour)) ? { hour: Number(hour.hour), count: count(hour.count) } : null,
    top_weekday: weekday && Number.isFinite(Number(weekday.day)) ? { day: Number(weekday.day), count: count(weekday.count) } : null,
    months: Array.from({ length: 12 }, (_, index) => months[index] ?? 0),
    first_drink: first && typeof first.name === 'string' && typeof first.at === 'string' ? { name: first.name, at: first.at } : null,
    events: count(raw.events), hosted: count(raw.hosted),
    biggest_night: night && typeof night.title === 'string' && typeof night.at === 'string' ? { title: night.title, at: night.at, drinks: count(night.drinks) } : null,
    pours: count(raw.pours), people_served: count(raw.people_served),
    top_bartender: person(raw.top_bartender), top_buddy: person(raw.top_buddy),
    new_friends: count(raw.new_friends), moments: count(raw.moments), moment_reactions: count(raw.moment_reactions), moment_days: count(raw.moment_days),
    photos: count(raw.photos), drinkers: count(raw.drinkers), ahead_of: count(raw.ahead_of),
  };
}

const SAMPLE: Omit<YearRecap, 'year'> = {
  name: 'Alex', drinks: 214, litres: 53.5, zero_proof: 31, variety: 28,
  top_drinks: [{ name: 'Scotch & coke', count: 47 }, { name: 'Espresso martini', count: 33 }, { name: 'Gin & tonic', count: 29 }, { name: 'Margarita', count: 18 }, { name: 'Bourbon, on the rocks', count: 12 }],
  top_spirit: { name: 'Scotch', count: 61 }, top_mixer: { name: 'Coke', count: 58 },
  peak_hour: { hour: 23, count: 41 }, top_weekday: { day: 6, count: 88 },
  months: [9, 12, 14, 8, 11, 16, 13, 19, 22, 38, 27, 25],
  first_drink: { name: 'Gin & tonic', at: '2026-01-01T00:14:00+13:00' },
  events: 24, hosted: 9, biggest_night: { title: 'Labour Weekend at the bach', at: '2026-10-24T19:00:00+13:00', drinks: 23 },
  pours: 318, people_served: 74,
  top_bartender: { name: 'Mia', avatar_url: null, count: 52 }, top_buddy: { name: 'Josh', avatar_url: null, count: 14 },
  new_friends: 28, moments: 59, moment_reactions: 122, moment_days: 38, photos: 23, drinkers: 128, ahead_of: 124, sample: true,
};

async function readYearRecap(year: number): Promise<YearRecap> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
  const { data, error } = await withTimeout(supabase.rpc('get_year_recap', { target_year: year, tz: zone }));
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('Recap unavailable.');
  return parse(data as Record<string, unknown>, year);
}

/** One read for the whole story. Kept for ten minutes, so the Home card can fetch it ahead of the tap. */
export async function getYearRecap(year: number): Promise<YearRecap> {
  try { return await cachedRead(`recap:${year}`, () => readYearRecap(year), 600_000); }
  catch (error) {
    if (__DEV__) return { ...SAMPLE, year };
    throw error;
  }
}

/** Nothing on the books: the story is cut down to a hello and a nudge. */
export const quietYear = (recap: YearRecap) => recap.drinks === 0 && recap.pours === 0 && recap.events === 0;

/** "Top 4%" of everyone who ordered this year, or null when it would not be a compliment. */
export function recapStanding(recap: YearRecap): number | null {
  if (recap.drinks === 0 || recap.drinkers < 20) return null;
  const percent = Math.max(1, Math.ceil(((recap.drinkers - recap.ahead_of) / recap.drinkers) * 100));
  return percent <= 50 ? percent : null;
}

export type RecapPersona = { title: string; line: string };
/** Who the year says you are. The first rule that fits wins, most distinctive first. */
export function recapPersona(recap: YearRecap): RecapPersona {
  const { drinks, pours, hosted, events, zero_proof, variety, peak_hour, top_drinks } = recap;
  const hour = peak_hour?.hour;
  if (pours >= 20 && pours > drinks * 2) return { title: 'The Bartender', line: 'You poured more than you drank. Everyone noticed.' };
  if (hosted >= 5 && hosted * 2 >= events) return { title: 'The Host', line: 'Your place, your rules, your events.' };
  if (drinks >= 5 && zero_proof / drinks >= .6) return { title: 'The Clear Head', line: 'Mostly zero proof, fully present.' };
  if (drinks >= 5 && hour != null && (hour >= 23 || hour < 5)) return { title: 'The Night Owl', line: 'Your best orders happened after everyone else went home.' };
  if (drinks >= 8 && variety >= 8 && variety / drinks >= .55) return { title: 'The Explorer', line: 'Rarely the same drink twice.' };
  if (drinks >= 8 && top_drinks[0] && top_drinks[0].count / drinks >= .4) return { title: 'The Loyalist', line: 'One order. No notes.' };
  if (drinks >= 5 && hour != null && hour >= 16 && hour < 20) return { title: 'The Golden Hour', line: 'First round as the sun goes down. Every time.' };
  if (drinks >= 5 && hour != null && hour >= 5 && hour < 16) return { title: 'The Day Tripper', line: 'Why wait for the evening.' };
  if (events >= 10) return { title: 'The Regular', line: 'If it was happening, you were there.' };
  return { title: 'The Guest of Honour', line: 'You showed up for the ones that mattered.' };
}

export const hourLabel = (hour: number) => `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'AM' : 'PM'}`;
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * The recap's look, after Spotify Wrapped: a charcoal page, soft grainy Heatwave glows framed at its edges, and
 * wide heavy type in one tint per chapter. Heatwave runs stock; a scene only places it and sets its props.
 */
export const RECAP_INK = '#1E1E22';
const EMBER = '#231C1D';
export const RECAP_TINTS = { lavender: '#A9A5F4', lime: '#D9F37E', cyan: '#63D5DA', salmon: '#F2907F', white: '#FFFFFF' } as const;
export const RECAP_FONTS = { display: 'Unbounded_800ExtraBold', displayBold: 'Unbounded_700Bold' } as const;

// Heatwave's own palette with its pale crowns swapped for saturated ones, and the rainbows the later chapters glow
// in. Nothing ends near white: a pale crown burns to a white haze wherever the arcs meet the edge of the screen.
const CLASSIC = ['#4a3a9c', '#6b5ce0', '#8eb2ea', '#6e8c3c', '#a6c94a'];
const PRISM = ['#2E8B3A', '#E8584B', '#7B6CF6', '#3FC8CF', '#6FE0E3'];
const RAINBOW = ['#5A2A1E', '#E8584B', '#F2B24C', '#3FCB6B', '#2F7BFF', '#4C9BFF'];
const DUSK = ['#2A1E6E', '#5B3BF0', '#8F7BFF', '#6E8C3C', '#D9F37E'];
const NEON = ['#3A1E3A', '#E8584B', '#3FCB6B', '#7B6CF6', '#4C9BFF'];
// No fill or haze: the gaps between arcs stay dark instead of washing into a pale glow.
const CLEAN = { fill: 0, haze: 0 } as const;
const SOFT = { ...CLEAN, grain: .25, sharpness: .4, fade: 1 } as const;

export const RECAP_SCENES = {
  /** Two fans of the classic heat, opening up and down from the middle, where the words sit. */
  mirror: { backgroundColor: RECAP_INK, waves: [
    { ...CLEAN, colors: CLASSIC, source: 'bottom', frame: { left: -.1, top: -.06, width: 1.2, height: .44 }, sharpness: .9, spacing: 1.25, spread: .9, fade: .3, grain: .25 },
    { ...CLEAN, colors: CLASSIC, source: 'top', frame: { left: -.1, top: .62, width: 1.2, height: .44 }, sharpness: .9, spacing: 1.25, spread: .9, fade: .3, grain: .25 },
  ] },
  /** Long glowing loops in opposite corners. */
  prism: { backgroundColor: RECAP_INK, waves: [
    { ...SOFT, colors: PRISM, source: 'center', spread: 6, stretch: 2.4, tilt: -28, spacing: 2, frame: { left: -.94, top: -.38, width: 1.88, height: .75 } },
    { ...SOFT, colors: PRISM, source: 'center', spread: 6, stretch: 2.4, tilt: -28, spacing: 2, frame: { left: .01, top: .65, width: 1.88, height: .75 } },
  ] },
  /** A rainbow arching over the top, another rising in the corner, on a warmer black. */
  rainbow: { backgroundColor: EMBER, waves: [
    { ...SOFT, colors: RAINBOW, source: 'center', spread: 6, stretch: 1.6, tilt: 12, spacing: 2.15, frame: { left: -.4, top: -.51, width: 2, height: .94 } },
    { ...SOFT, colors: RAINBOW, source: 'center', spread: 6, stretch: 1.6, tilt: -20, spacing: 2.15, frame: { left: .06, top: .69, width: 1.88, height: .88 } },
  ] },
  /** A violet fan from the side, a faint glow in the far corner. */
  dusk: { backgroundColor: RECAP_INK, waves: [
    { ...SOFT, colors: DUSK, source: 'right', spacing: 1.75, frame: { left: -.04, top: .48, width: 1.38, height: .69 } },
    { ...SOFT, colors: DUSK, source: 'top', spacing: 2, heat: .7, frame: { left: -.4, top: -.2, width: 1, height: .5 } },
  ] },
  /** Wide neon bands across the top and the bottom. */
  neon: { backgroundColor: EMBER, waves: [
    { ...SOFT, colors: NEON, source: 'center', spread: 6, stretch: 3, spacing: 2, frame: { left: -.5, top: -.55, width: 2, height: .9 } },
    { ...SOFT, colors: NEON, source: 'center', spread: 6, stretch: 3, spacing: 2, frame: { left: -.5, top: .7, width: 2, height: .9 } },
  ] },
  /** The share story's heat: Heatwave's own colours swirling across the top half (the story is drawn from it). */
  swirl: { backgroundColor: '#1C1C1E', waves: [
    { source: 'center', spread: 6, stretch: 1.7, tilt: -16, spacing: 1.15, sharpness: .75, grain: .45, intro: false, frame: { left: -.35, top: -.06, width: 1.7, height: .8 } },
  ] },
  /** Home's card: one fan of the classic heat (assets/recap/card-heat.png is a frame of exactly this). */
  card: { backgroundColor: RECAP_INK, waves: [
    { ...CLEAN, colors: CLASSIC, source: 'left', spacing: 1.1, sharpness: 1.1, heat: 1.05, grain: .25, fade: .4, frame: { left: .3, top: -.2, width: .9, height: 1.4 } },
  ] },
} satisfies Record<string, HeatwaveLook>;
export type RecapScene = keyof typeof RECAP_SCENES;

/** The counter's cheer as it climbs, and the tint it climbs through (Wrapped's Nice → Stupendous). */
export const RECAP_CHEERS = [
  { at: 0, word: 'Nice', tint: RECAP_TINTS.cyan },
  { at: .3, word: 'Good job', tint: RECAP_TINTS.cyan },
  { at: .55, word: 'Bravo', tint: RECAP_TINTS.lavender },
  { at: .8, word: 'Stupendous', tint: RECAP_TINTS.lime },
] as const;
