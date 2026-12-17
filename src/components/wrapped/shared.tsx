import type { ComponentType, ReactNode, Ref } from 'react';
import type { ImageStyle, LayoutChangeEvent, StyleProp, TextProps, TextStyle, ViewInstance } from 'react-native';
import { Image, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../../theme';
import { bigVolume, getVolumeUnit } from '../../lib/units';

// ---------------------------------------------------------------------------
// Data contract
// ---------------------------------------------------------------------------

export type WrappedFormat = 'post' | 'story';

/**
 * The recap numbers every style prints. Structurally identical to `WrappedReceipt`
 * from EventWrappedCard (index.ts asserts this), so the screen passes the same object.
 */
export type WrappedData = {
  eventId: string;
  title: string;
  /** e.g. "SAT 22 NOV 2026" */
  date: string;
  /** e.g. "9:04 PM" */
  time: string;
  /** e.g. "22 NOV 2026" */
  stampDate: string;
  host: string;
  /** Top bartender. */
  server: string | null;
  total: number;
  topDrink: string | null;
  topDrinkCount: number;
  topSpirit: string | null;
  topDrinker: string | null;
  topDrinkerCount: number;
  /** Drinks the top bartender poured. Optional so older callers still type-check. */
  topBartenderCount?: number;
  /** Drinks made with the top spirit. */
  topSpiritCount?: number;
  people: number;
  photos: number;
  durationMinutes: number;
  peakHour: number | null;
  /** Drinks served during the peak hour. Optional so older callers still type-check. */
  peakHourCount?: number;
  zeroProof: number;
  avgWaitSeconds: number;
  /** Litres of drink poured in total. Absent or null hides the stat. */
  litres?: number | null;
  /** True when `litres` comes from the default serving size rather than recorded volumes. */
  litresEstimated?: boolean;
};

/** Optional imagery. Every style looks finished without it. */
export type WrappedMedia = {
  /** Event photo URLs, best first. Snapshot and Film use up to 3. */
  photoUrls?: readonly string[];
  /** Avatar of the top bartender, shown beside their name on the Film card. */
  coverStarAvatarUrl?: string | null;
};

export type WrappedStyleProps = {
  /** Rendered width in points. Height follows the format: 4:5 post, 9:16 story. */
  width: number;
  receipt: WrappedData;
  media?: WrappedMedia;
  /** Attach to captureRef. The root is square cornered and opaque. */
  posterRef?: Ref<ViewInstance>;
  onLayout?: (event: LayoutChangeEvent) => void;
};

export type WrappedStyleComponentProps = WrappedStyleProps & { format: WrappedFormat };

/** One entry in the style registry. */
export type WrappedStyle = {
  id: string;
  name: string;
  Component: ComponentType<WrappedStyleComponentProps>;
};

/** Every style is laid out on a 360-wide logical canvas and scaled uniformly. */
export const LOGICAL_WIDTH = 360;
export const LOGICAL_HEIGHT: Record<WrappedFormat, number> = { post: 450, story: 640 };
export const WRAPPED_STYLE_FORMATS = {
  post: { ratio: 5 / 4, export: { width: 1080, height: 1350 } },
  story: { ratio: 16 / 9, export: { width: 1080, height: 1920 } },
} as const;

export function posterHeight(width: number, format: WrappedFormat) {
  return width * WRAPPED_STYLE_FORMATS[format].ratio;
}

// ---------------------------------------------------------------------------
// Palette: brand neutrals plus the accents each style may pick from
// ---------------------------------------------------------------------------

/** One confident accent per style, at most. */
export const accent = {
  /** Headline: a warm vermilion for the giant number. */
  vermilion: '#F0441C',
  /** Film: the amber-orange of film edge print. */
  amber: '#E8902A',
};

// ---------------------------------------------------------------------------
// Number + text helpers
// ---------------------------------------------------------------------------

export function hash(value: string) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function random(seed: number) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function count(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

export function grouped(value: number) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function clean(value: string | null | undefined) {
  const trimmed = (value ?? '').replace(/\s+/g, ' ').trim();
  return trimmed ? trimmed.toUpperCase() : null;
}

export function hourLabel(hour: number | null | undefined) {
  if (hour === null || hour === undefined || !Number.isFinite(hour)) return null;
  const h = ((Math.round(hour) % 24) + 24) % 24;
  return `${h % 12 || 12}${h < 12 ? 'AM' : 'PM'}`;
}

export function durationLabel(minutes: number) {
  const m = count(minutes);
  if (!m) return null;
  if (m < 60) return `${m}M`;
  const rest = m % 60;
  return rest ? `${Math.floor(m / 60)}H ${rest}M` : `${Math.floor(m / 60)}H`;
}

/** "4:12" game clock. */
export function clockLabel(minutes: number) {
  const m = count(minutes);
  if (!m) return null;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

export function waitLabel(seconds: number) {
  const s = count(seconds);
  if (!s) return null;
  return s < 60 ? `${s}S` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean).map((part) => Array.from(part));
  if (!parts.length) return 'D2';
  return (parts.length === 1 ? parts[0].slice(0, 2).join('') : parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function plural(value: number, one: string, many = `${one}S`) {
  return value === 1 ? one : many;
}

// ---------------------------------------------------------------------------
// Derived stats and deterministic copy
// ---------------------------------------------------------------------------

export type Vibe = 'sober' | 'civilised' | 'lively' | 'messy' | 'legendary';

export function derive(r: WrappedData) {
  const total = count(r.total);
  const people = count(r.people);
  const photos = count(r.photos);
  const zero = count(r.zeroProof);
  const wait = count(r.avgWaitSeconds);
  const topDrinkCount = count(r.topDrinkCount);
  const topDrinkerCount = count(r.topDrinkerCount);
  const perHead = people ? total / people : 0;
  const vibe: Vibe = total === 0 ? 'sober'
    : people ? (perHead < 1.5 ? 'civilised' : perHead < 3 ? 'lively' : perHead < 5 ? 'messy' : 'legendary')
      : (total < 10 ? 'civilised' : total < 30 ? 'lively' : total < 80 ? 'messy' : 'legendary');
  const hydration = total === 0 ? null : zero / total >= 0.25 ? 'EXEMPLARY' : zero / total >= 0.1 ? 'ACCEPTABLE' : 'QUESTIONABLE';
  const service = !wait ? null : wait <= 90 ? 'LIGHTNING' : wait < 600 ? 'STEADY' : 'WORTH THE WAIT';
  const title = r.title.replace(/\s+/g, ' ').trim() || 'Untitled night';
  return {
    title,
    titleUpper: title.toUpperCase(),
    host: clean(r.host) ?? 'THE HOST',
    server: clean(r.server),
    total,
    people,
    photos,
    zero,
    wait,
    perHead,
    vibe,
    hydration,
    service,
    topDrink: topDrinkCount ? clean(r.topDrink) : null,
    topDrinkCount,
    topSpirit: clean(r.topSpirit),
    topDrinker: topDrinkerCount ? clean(r.topDrinker) : null,
    topDrinkerCount,
    peak: hourLabel(r.peakHour),
    duration: durationLabel(r.durationMinutes),
    clock: clockLabel(r.durationMinutes),
    waitText: waitLabel(r.avgWaitSeconds),
    date: (r.date || '').toUpperCase(),
    time: (r.time || '').toUpperCase(),
    stampDate: (r.stampDate || r.date || '').toUpperCase(),
    issue: String(hash(r.eventId || title) % 1000).padStart(3, '0'),
    seed: r.eventId || title,
  };
}

export type Derived = ReturnType<typeof derive>;

/** One short verdict word per vibe, for stamps and badges. */
export const VIBE_WORD: Record<Vibe, string> = {
  sober: 'WHOLESOME',
  civilised: 'CIVILISED',
  lively: 'LIVELY',
  messy: 'GLORIOUS',
  legendary: 'LEGENDARY',
};

// ---------------------------------------------------------------------------
// Type fitting: Manrope advance widths in em, read from the ExtraBold font file. Bold and
// SemiBold are within 1% of them, so one table serves every weight the cards use.
// adjustsFontSizeToFit is kept on the Text as a final safety net.
// ---------------------------------------------------------------------------

/** ExtraBold advances for printable ASCII (" " to "~"), in hundredths of an em, rounded up. */
const ADVANCE = [
  20, 38, 50, 94, 65, 90, 68, 28, 47, 47, 48, 57, 32, 42, 32, 45, 68, 46, 61, 60, 62, 59, 63, 55, 63, 63, 36, 36,
  65, 75, 65, 57, 92, 69, 64, 75, 71, 59, 53, 75, 74, 30, 52, 67, 55, 86, 73, 76, 65, 76, 67, 68, 61, 73, 66, 99,
  68, 63, 68, 43, 45, 43, 69, 66, 56, 59, 63, 59, 63, 61, 39, 63, 64, 30, 31, 56, 30, 92, 64, 63, 63, 63, 42, 55,
  45, 64, 57, 82, 57, 57, 54, 46, 32, 46, 74,
];
/** Punctuation outside ASCII that the cards print. */
const SPECIAL: Record<string, number> = { '—': 0.78, '–': 0.54, '’': 0.3, '‘': 0.3, '·': 0.28, '…': 0.74 };

function advance(char: string): number {
  // Digits are measured as tabular figures, which is how every stat is set.
  if (char >= '0' && char <= '9') return 0.68;
  const code = char.codePointAt(0) ?? 0;
  if (code >= 32 && code <= 126) return ADVANCE[code - 32] / 100;
  if (SPECIAL[char]) return SPECIAL[char];
  // Emoji and other symbols come from a fallback font and run wide.
  if (code >= 0x2190) return 1.25;
  // Accented Latin letters are as wide as their base letter ("é" as "e"); anything else, generously.
  const base = char.normalize('NFD')[0];
  return base && base !== char ? advance(base) : base === 'ß' ? 0.65 : base === 'Æ' || base === 'æ' ? 0.95 : 0.78;
}

/** Estimated width of a single line at `size`, with `tracking` in points per glyph. */
export function measure(text: string, size: number, tracking = 0) {
  let em = 0;
  for (const char of text) em += advance(char);
  return em * size + tracking * Math.max(0, [...text].length - 1);
}

/**
 * Greedy word wrap. Returns the lines, or null when a single word cannot fit, unless
 * `breakWords`, which splits an over-long word across lines instead.
 */
export function wrap(text: string, width: number, size: number, tracking = 0, breakWords = false) {
  const words = text.split(' ').filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    if (measure(word, size, tracking) > width) {
      if (!breakWords) return null;
      if (line) lines.push(line);
      let rest = [...word];
      while (measure(rest.join(''), size, tracking) > width) {
        let n = 1;
        while (n < rest.length - 1 && measure(rest.slice(0, n + 1).join(''), size, tracking) <= width) n++;
        lines.push(rest.slice(0, n).join(''));
        rest = rest.slice(n);
      }
      line = rest.join('');
      continue;
    }
    const next = line ? `${line} ${word}` : word;
    if (measure(next, size, tracking) <= width) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Fitting aims a touch inside the width, so the width estimate's rounding never forces a wrap. */
const FIT_SLACK = 0.985;

/**
 * Largest size (step 0.5) at which `text` wraps into `lines` lines inside `width`, and,
 * when `height` is given, whose lines (`leading` x size each) also stay within it.
 * Rather than cut anything off, it then breaks over-long words and goes down to 70% of
 * `min`; only text that still cannot fit is ellipsised.
 */
export function fit(text: string, width: number, opts: { max: number; min: number; lines?: number; tracking?: number; height?: number; leading?: number }) {
  const lines = opts.lines ?? 2;
  const room = width * FIT_SLACK;
  const fits = (wrapped: string[] | null, size: number): wrapped is string[] =>
    !!wrapped && wrapped.length <= lines && (!opts.height || wrapped.length * size * (opts.leading ?? 1.15) <= opts.height);
  for (let size = opts.max; size >= opts.min; size -= 0.5) {
    const wrapped = wrap(text, room, size, (opts.tracking ?? 0) * size);
    if (fits(wrapped, size)) return { size, lines: wrapped };
  }
  const floor = Math.round(opts.min * 0.7 * 2) / 2;
  // Shrinking a word is always better than snapping it ("BOURBO" / "N"): go down to the floor whole first.
  for (let size = opts.min - 0.5; size >= floor; size -= 0.5) {
    const wrapped = wrap(text, room, size, (opts.tracking ?? 0) * size);
    if (fits(wrapped, size)) return { size, lines: wrapped };
  }
  for (let size = opts.min; size >= floor; size -= 0.5) {
    const wrapped = wrap(text, room, size, (opts.tracking ?? 0) * size, true);
    if (fits(wrapped, size)) return { size, lines: wrapped };
  }
  const tracking = (opts.tracking ?? 0) * floor;
  const wrapped = wrap(text, room, floor, tracking, true) ?? [text];
  return { size: floor, lines: clampLines(wrapped, lines, room, floor, tracking) };
}

/** Clamp to `max` lines, ellipsising the last one so it still fits. */
function clampLines(lines: string[], max: number, width: number, size: number, tracking: number) {
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  let last = `${kept[max - 1]} ${lines.slice(max).join(' ')}`;
  while (last.length > 1 && measure(`${last}…`, size, tracking) > width) last = last.slice(0, -1).trimEnd();
  kept[max - 1] = `${last}…`;
  return kept;
}

/** Largest single-line size for a number or short word inside `width` and `maxSize`. */
export function fitLine(text: string, width: number, maxSize: number, tracking = 0) {
  const em = measure(text, 1, 0);
  const glyphs = Math.max(0, [...text].length - 1);
  return Math.min(maxSize, width / (em + tracking * glyphs));
}

// ---------------------------------------------------------------------------
// Ink safety. Android clips a Text's glyphs to its own box, and React Native sets a
// custom lineHeight CSS-style: the leading (lineHeight minus Manrope's 1.066em ascent
// plus 0.3em descent) is split evenly above and below. A tight lineHeight therefore
// shaves the top of accents and the bottom of descenders and commas. inkSafe() pads
// the box by exactly the overshoot and cancels it with negative margins, so the
// layout stays where it was and every glyph is drawn.
// ---------------------------------------------------------------------------

const ASCENT = 1.066;
const DESCENT = 0.3;
// Punctuation that stays inside the ASCII glyph extents.
const SAFE_SYMBOLS = /[–—·‘’“”…]/g;

/** How far `text`'s glyphs reach above and below the baseline, in em (measured from Manrope ExtraBold). */
export function inkExtent(text: string) {
  const exotic = /[^\x00-\x7F]/.test(text.replace(SAFE_SYMBOLS, ''));
  const top = exotic ? 1.02 : /[()[\]{}$]/.test(text) ? 0.9 : 0.74;
  const bottom = exotic || /[gjpqy()[\]{}]/.test(text) ? 0.27 : /[,;@$_]/.test(text) ? 0.16 : 0.02;
  return { top, bottom };
}

/**
 * Padding (cancelled by negative margins) that keeps every glyph of `text` inside its
 * Text box at `size` and `lineHeight` (both in points). Extra margins are added on top.
 */
export function inkSafe(text: string, size: number, lineHeight: number, marginTop = 0, marginBottom = 0) {
  const half = (lineHeight / size - ASCENT - DESCENT) / 2;
  const ink = inkExtent(text);
  const paddingTop = Math.ceil(Math.max(0, ink.top - (ASCENT + half)) * size);
  const paddingBottom = Math.ceil(Math.max(0, ink.bottom - (DESCENT + half)) * size);
  return { paddingTop, paddingBottom, marginTop: marginTop - paddingTop, marginBottom: marginBottom - paddingBottom };
}

/**
 * The night's volume in the phone's units: "12.4 L" below 100 litres, "1,240 L" from there up; with oz chosen in
 * Settings, "419 oz" or "3.3 gal". Null when unknown.
 */
export function litresText(litres: number | null | undefined) {
  if (typeof litres !== 'number' || !Number.isFinite(litres) || litres < 0) return null;
  if (getVolumeUnit() === 'oz') { const big = bigVolume(litres); return `${big.value} ${big.unit}`; }
  if (litres === 0) return '0 L';
  const tenths = Math.round(litres * 10) / 10;
  return tenths < 100 ? `${tenths.toFixed(1)} L` : `${grouped(Math.round(litres))} L`;
}
/** The word under the volume figure: "litres", or "ounces"/"gallons" with oz chosen. */
export function volumeNoun(litres: number) { return getVolumeUnit() === 'oz' ? bigVolume(litres).noun : 'litres'; }

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** Text with brand defaults: no OS font scaling (the poster is an image), no Android padding. */
export function T({ style, ...props }: TextProps & { style?: StyleProp<TextStyle> }) {
  return <Text allowFontScaling={false} {...props} style={[base.text, style]} />;
}

export const font = fonts;

export function PosterRoot({ width, format, background, posterRef, onLayout, label, children }: {
  width: number;
  format: WrappedFormat;
  background: string;
  posterRef?: Ref<ViewInstance>;
  onLayout?: (event: LayoutChangeEvent) => void;
  label: string;
  children: ReactNode;
}) {
  return <View
    ref={posterRef}
    onLayout={onLayout}
    collapsable={false}
    accessible
    accessibilityRole="image"
    accessibilityLabel={label}
    style={[base.root, { width, height: posterHeight(width, format), backgroundColor: background }]}
  >
    {children}
  </View>;
}

/** Remote image with no Android fade-in, so a capture never grabs a half-faded frame. */
export function Photo({ uri, style, onSettled }: { uri: string; style: StyleProp<ImageStyle>; onSettled?: () => void }) {
  return <Image source={{ uri }} fadeDuration={0} resizeMode="cover" onLoadEnd={onSettled} style={style} accessibilityIgnoresInvertColors />;
}

/** Natural-case display name, trimmed; null when empty. */
export function name(value: string | null | undefined) {
  const trimmed = (value ?? '').replace(/\s+/g, ' ').trim();
  return trimmed || null;
}

export const base = StyleSheet.create({
  root: { overflow: 'hidden', borderRadius: 0 },
  text: { color: colors.ink, fontFamily: fonts.bold, includeFontPadding: false },
  abs: { position: 'absolute' },
  row: { flexDirection: 'row', alignItems: 'center' },
});

export { colors, fonts };

// ---------------------------------------------------------------------------
// Natural-case facts and the single line of copy the new styles share
// ---------------------------------------------------------------------------

export type Fact = { key: string; label: string; value: string };

/** Tidy lowercase units: "4h 12m", "11pm". */
function soft(value: string | null) {
  return value ? value.replace(/(\d)(H|M|AM|PM)\b/g, (_, d: string, unit: string) => `${d}${unit.toLowerCase()}`) : null;
}

/** Every printable fact, most interesting first. Missing or zero values are skipped. */
export function facts(r: WrappedData): Fact[] {
  const list: (Fact | null)[] = [
    count(r.topDrinkCount) && name(r.topDrink) ? { key: 'drink', label: 'Top drink', value: name(r.topDrink)! } : null,
    name(r.server) ? { key: 'bar', label: 'Behind the bar', value: name(r.server)! } : null,
    count(r.people) ? { key: 'guests', label: 'Guests', value: grouped(count(r.people)) } : null,
    count(r.topDrinkerCount) && name(r.topDrinker) ? { key: 'rounds', label: 'Most rounds', value: name(r.topDrinker)! } : null,
    name(r.topSpirit) ? { key: 'spirit', label: 'Spirit of choice', value: name(r.topSpirit)! } : null,
    hourLabel(r.peakHour) ? { key: 'peak', label: 'Peak hour', value: soft(hourLabel(r.peakHour))! } : null,
    durationLabel(r.durationMinutes) ? { key: 'time', label: 'Lasted', value: soft(durationLabel(r.durationMinutes))! } : null,
    count(r.photos) ? { key: 'photos', label: 'Photos', value: grouped(count(r.photos)) } : null,
    { key: 'host', label: 'Hosted by', value: name(r.host) ?? 'The host' },
    r.time ? { key: 'doors', label: 'Doors', value: r.time.toLowerCase().replace(' ', '') } : null,
  ];
  return list.filter((fact): fact is Fact => !!fact);
}

/** One dry line, picked from the numbers. Never more than one per card. */
export function quip(r: WrappedData) {
  const total = count(r.total);
  const people = count(r.people);
  if (!total) return 'Not a drop. Respect.';
  if (people > 1) {
    const each = total / people;
    const shown = each >= 10 ? Math.round(each).toString() : each.toFixed(1).replace(/\.0$/, '');
    return each < 1.2 ? 'A civilised affair. Mostly.' : `${shown} a head. Nobody’s counting.`;
  }
  return total >= 50 ? 'They’ll be talking about this one.' : 'Small night. Big energy.';
}

/** Event title in natural case, never empty. */
export function titleOf(r: WrappedData) {
  return r.title.replace(/\s+/g, ' ').trim() || 'Untitled night';
}
