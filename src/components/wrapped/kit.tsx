import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import Svg from 'react-native-svg';
import {
  count, fitLine, fonts, grouped, hourLabel, litresText, volumeNoun, LOGICAL_HEIGHT, LOGICAL_WIDTH, name, T,
  type WrappedData, type WrappedFormat,
} from './shared';

/**
 * Shared kit for the bold story-card presets (Big Number, Top 5, In Colour, Peak Hour):
 * full-bleed colour, heavy tight display type, big geometric shapes that bleed off the
 * edge on purpose. Text always sits inside PAD, so nothing that matters reaches the frame.
 */

/** Text gutter. Clear of the rounded preview frame's corner radius (about 5% of the width). */
export const PAD = 26;
export const INNER = LOGICAL_WIDTH - PAD * 2;

/** Display tracking, in em per glyph. Tight, but digits never touch. */
export const TIGHT = -0.05;

/** Palettes: one confident set per card. */
export const palette = {
  number: { field: '#2437F2', shape: '#FF4FA0', type: '#FFF3E6' },
  top: { field: '#D2F35A', ink: '#2A0B63', soft: '#5A3D93' },
  colour: { cream: '#FFEEDB', tangerine: '#FF6A1F', pink: '#FF9CC5', berry: '#9B1C3F', oxblood: '#3B0A16' },
  peak: { field: '#E2222B', deep: '#B5141D', butter: '#FFD447', cream: '#FFF1E2', ink: '#6E0A10' },
} as const;

/** Uniform scale from the 360-wide logical canvas, plus the canvas height. */
export function canvas(width: number, format: WrappedFormat) {
  const s = width / LOGICAL_WIDTH;
  return { s, H: LOGICAL_HEIGHT[format], story: format === 'story' };
}

/** Background geometry in logical units; scales with the card and is clipped by the square root. */
export function Shapes({ width, format, children }: { width: number; format: WrappedFormat; children: ReactNode }) {
  const H = LOGICAL_HEIGHT[format];
  return <Svg accessible={false} pointerEvents="none" width={width} height={width * (H / LOGICAL_WIDTH)} viewBox={`0 0 ${LOGICAL_WIDTH} ${H}`} style={StyleSheet.absoluteFill}>
    {children}
  </Svg>;
}

/** The lowercase brand mark. Always "drink2". */
export function Wordmark({ s, color, size = 15 }: { s: number; color: string; size?: number }) {
  return <T style={{ color, fontFamily: fonts.extraBold, fontSize: size * s, lineHeight: size * 1.25 * s, letterSpacing: -0.03 * size * s }}>drink2</T>;
}

/** Heavy display type: size, line height and tracking scaled together. */
export function display(size: number, s: number, lineHeight = 1.04, tracking = TIGHT) {
  return { fontFamily: fonts.extraBold, fontSize: size * s, lineHeight: size * lineHeight * s, letterSpacing: size * tracking * s };
}

/** Largest single-line display size for `text`, clamped to [min, max]. */
export function displaySize(text: string, width: number, max: number, min = 12, tracking = TIGHT) {
  return Math.max(min, Math.min(max, fitLine(text, width, max, tracking)));
}

/** "22 nov 2026": the date in the card's lowercase voice. */
export function dateLine(r: WrappedData) {
  return (r.stampDate || r.date || '').toLowerCase();
}

/** "11pm" */
export function hourText(hour: number | null | undefined) {
  return hourLabel(hour)?.toLowerCase() ?? null;
}

/** "4h 12m", "45s" */
export function lowerUnits(value: string | null) {
  return value ? value.toLowerCase() : null;
}

// ---------------------------------------------------------------------------
// Ranked: the night's number ones, ordered by the drinks behind each
// ---------------------------------------------------------------------------

export type RankedItem = { key: string; value: string; label: string; count: number };

/**
 * Every "top" the recap knows about, ranked by its drink count (highest first). The
 * counts are all drinks: poured of that drink, made with that spirit, had by that
 * person, poured by that bartender, served in that hour. Items without a count
 * keep their place after the counted ones.
 */
export function ranked(r: WrappedData): RankedItem[] {
  const list: (RankedItem | null)[] = [
    name(r.topDrink) && count(r.topDrinkCount) ? { key: 'drink', value: name(r.topDrink)!, label: 'drink of the night', count: count(r.topDrinkCount) } : null,
    name(r.server) ? { key: 'bar', value: name(r.server)!, label: 'top bartender', count: count(r.topBartenderCount) } : null,
    name(r.topDrinker) && count(r.topDrinkerCount) ? { key: 'rounds', value: name(r.topDrinker)!, label: 'most rounds', count: count(r.topDrinkerCount) } : null,
    name(r.topSpirit) ? { key: 'spirit', value: name(r.topSpirit)!, label: 'alcohol of the night', count: count(r.topSpiritCount) } : null,
    hourText(r.peakHour) ? { key: 'peak', value: hourText(r.peakHour)!, label: 'peak hour', count: count(r.peakHourCount) } : null,
  ];
  return list
    .filter((item): item is RankedItem => !!item)
    .map((item, order) => ({ item, order }))
    .sort((a, b) => b.item.count - a.item.count || a.order - b.order)
    .map(({ item }) => item);
}

// ---------------------------------------------------------------------------
// The four stats every card prints
// ---------------------------------------------------------------------------

export type CoreStat = { key: 'total' | 'litres' | 'spirit' | 'bar'; value: string; label: string; numeric: boolean };

/**
 * Drinks poured, litres of drink, alcohol of the night and top bartender, in that order.
 * Litres is left out when the recap does not know it; a missing name prints as a dash.
 */
export function coreStats(r: WrappedData): CoreStat[] {
  const total = count(r.total);
  const litres = litresText(r.litres);
  const list: (CoreStat | null)[] = [
    { key: 'total', value: grouped(total), label: total === 1 ? 'drink poured' : 'drinks poured', numeric: true },
    litres ? { key: 'litres', value: litres, label: `${volumeNoun(r.litres ?? 0)} of drink`, numeric: true } : null,
    { key: 'spirit', value: name(r.topSpirit) ?? '—', label: 'alcohol of the night', numeric: false },
    { key: 'bar', value: name(r.server) ?? '—', label: 'top bartender', numeric: false },
  ];
  return list.filter((stat): stat is CoreStat => !!stat);
}

// ---------------------------------------------------------------------------
// Clock: "9:04 PM" to fractional hours
// ---------------------------------------------------------------------------

export function clockHours(time: string | null | undefined) {
  const match = /^(\d{1,2}):(\d{2})\s*([AP])\.?M\.?$/i.exec((time ?? '').trim());
  if (!match) return null;
  let hour = Number(match[1]) % 12;
  if (match[3].toUpperCase() === 'P') hour += 12;
  return hour + Number(match[2]) / 60;
}

export { count, grouped, name };
