import type { LayoutChangeEvent, TextStyle, ViewInstance } from 'react-native';
import type { Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Path, Rect } from 'react-native-svg';
import { colors, fonts } from '../theme';

export type WrappedFormat = 'post' | 'story';

/** Everything the receipt prints. Counts that are 0 or missing are simply left off the tab. */
export type WrappedReceipt = {
  eventId: string;
  title: string;
  /** e.g. "SAT 22 NOV 2026" */
  date: string;
  /** e.g. "9:04 PM" */
  time: string;
  /** Short date for the ink stamp, e.g. "22 NOV 2026" */
  stampDate: string;
  host: string;
  server: string | null;
  total: number;
  topDrink: string | null;
  topDrinkCount: number;
  topSpirit: string | null;
  topDrinker: string | null;
  topDrinkerCount: number;
  /** Drinks the top bartender poured. */
  topBartenderCount?: number;
  /** Drinks made with the top spirit. */
  topSpiritCount?: number;
  people: number;
  photos: number;
  durationMinutes: number;
  peakHour: number | null;
  /** Drinks served during the peak hour. */
  peakHourCount?: number;
  zeroProof: number;
  avgWaitSeconds: number;
  /** Litres of drink poured in total; null or absent hides the stat. */
  litres?: number | null;
  /** True when `litres` comes from the default serving size rather than recorded volumes. */
  litresEstimated?: boolean;
};

/**
 * The receipt is laid out at a fixed 360 x 450 logical size (4:5) and scaled
 * uniformly, so preview and export are identical on every phone.
 * Post is the receipt edge to edge; Story sets the same receipt on a grey canvas.
 */
export const WRAPPED_FORMATS = {
  post: { ratio: 5 / 4, export: { width: 1080, height: 1350 } },
  story: { ratio: 16 / 9, export: { width: 1080, height: 1920 } },
} as const;

type Props = {
  width: number;
  format?: WrappedFormat;
  receipt: WrappedReceipt;
  posterRef?: Ref<ViewInstance>;
  onLayout?: (event: LayoutChangeEvent) => void;
};

const W = 360;
const H = 450;
const GUTTER = 24;
const INNER = W - GUTTER * 2;
const TOOTH = 8;
const DEPTH = 5;
const STORY_SCALE = 0.94;
const text = { allowFontScaling: false } as const;

// ---------------------------------------------------------------------------
// Data helpers
// ---------------------------------------------------------------------------

function hash(value: string) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Small deterministic PRNG so the barcode and stamp wear are stable per event. */
function random(seed: number) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function count(value: number) {
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

function formatDuration(minutes: number) {
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))}M`;
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return rest ? `${hours}H ${rest}M` : `${hours}H`;
}

function formatHour(hour: number | null) {
  if (hour === null || hour === undefined || !Number.isFinite(hour)) return null;
  const h = ((Math.round(hour) % 24) + 24) % 24;
  return `${h % 12 || 12}${h < 12 ? 'AM' : 'PM'}`;
}

function clean(value: string | null | undefined) {
  const trimmed = (value ?? '').trim();
  return trimmed ? trimmed.toUpperCase() : null;
}

type ReceiptLine = { label: string; value: string };

/** Up to two facts, then one dry closing line. Restraint: the joke lands once. */
function finePrint(r: WrappedReceipt, total: number) {
  const lines: string[] = [];
  const spirit = clean(r.topSpirit);
  const regular = count(r.topDrinkerCount) > 0 ? clean(r.topDrinker) : null;
  if (spirit) lines.push(`ALCO OF THE NIGHT: ${spirit}`);
  if (regular) lines.push(`REGULAR OF THE NIGHT: ${regular}`);
  return [...lines, total > 0 ? 'TAB SETTLED BY: NOBODY' : 'TAB: SUSPICIOUSLY EMPTY'];
}

function buildReceipt(r: WrappedReceipt) {
  const total = count(r.total);
  const drink = clean(r.topDrink);
  const drinkCount = count(r.topDrinkCount);
  const stats: ReceiptLine[] = [
    { label: 'GUESTS', value: count(r.people) ? count(r.people).toLocaleString() : '' },
    { label: 'PHOTOS', value: count(r.photos) ? count(r.photos).toLocaleString() : '' },
    { label: 'DURATION', value: formatDuration(r.durationMinutes) ?? '' },
    { label: 'PEAK HOUR', value: formatHour(r.peakHour) ?? '' },
  ].filter((item) => item.value);

  const items: ReceiptLine[] = [];
  if (drink && drinkCount > 0) {
    items.push({ label: `${drinkCount.toLocaleString()} × ${drink}`, value: drinkCount.toLocaleString() });
    const rest = total - drinkCount;
    if (rest > 0) items.push({ label: `${rest.toLocaleString()} × ASSORTED ROUNDS`, value: rest.toLocaleString() });
  }

  return {
    total,
    title: r.title.trim() || 'UNTITLED NIGHT',
    host: clean(r.host) ?? 'HOST',
    server: clean(r.server),
    number: `NO. ${String(hash(r.eventId) % 10000).padStart(4, '0')}`,
    items,
    stats,
    fine: finePrint(r, total),
  };
}

// ---------------------------------------------------------------------------
// Type: Manrope is 1.066 ascent / 0.3 descent per em. To align mixed sizes on a
// shared baseline with flex-end rows, we need each line box's baseline height.
// ---------------------------------------------------------------------------

function baseline(size: number, lineHeight: number) {
  return (lineHeight - 1.366 * size) / 2 + 0.3 * size;
}

function titleSize(title: string) {
  const length = title.length;
  return length <= 14 ? 20 : length <= 24 ? 17 : 15;
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/** Paper outline with zig-zag tear top and bottom, in 360 x 450 logical units. */
const PAPER_PATH = (() => {
  const teeth = W / TOOTH;
  let d = `M0 ${DEPTH}`;
  for (let k = 0; k < teeth; k++) d += ` L${k * TOOTH + TOOTH / 2} 0 L${(k + 1) * TOOTH} ${DEPTH}`;
  d += ` L${W} ${H - DEPTH}`;
  for (let k = teeth - 1; k >= 0; k--) d += ` L${k * TOOTH + TOOTH / 2} ${H} L${k * TOOTH} ${H - DEPTH}`;
  return `${d} Z`;
})();

function DashedRule({ u }: { u: number }) {
  return <Svg width={INNER * u} height={2 * u} style={{ marginVertical: 10 * u }}>
    <Line x1={0} x2={INNER * u} y1={u} y2={u} stroke={colors.ink} strokeWidth={1.2 * u} strokeDasharray={[4 * u, 3 * u]} />
  </Svg>;
}

/** Dot leader whose dots sit on the row's text baseline. */
function Leader({ u, lineHeight, base }: { u: number; lineHeight: number; base: number }) {
  const y = (lineHeight - base - 0.9) * u;
  return <View style={{ flex: 1, minWidth: 10 * u, height: lineHeight * u, marginHorizontal: 5 * u }}>
    <Svg width="100%" height={lineHeight * u}>
      <Line x1={u} x2="100%" y1={y} y2={y} stroke={colors.ink} strokeOpacity={0.5} strokeWidth={1.3 * u} strokeLinecap="round" strokeDasharray={[0.01, 3.4 * u]} />
    </Svg>
  </View>;
}

function LeaderRow({ u, line, size, lineHeight, labelStyle, valueStyle }: { u: number; line: ReceiptLine; size: number; lineHeight: number; labelStyle: TextStyle; valueStyle: TextStyle }) {
  const type = { fontSize: size * u, lineHeight: lineHeight * u };
  return <View style={[styles.row, { height: lineHeight * u }]}>
    <Text {...text} numberOfLines={1} style={[labelStyle, type, styles.shrink, { letterSpacing: 0.8 * u }]}>{line.label}</Text>
    <Leader u={u} lineHeight={lineHeight} base={baseline(size, lineHeight)} />
    <Text {...text} numberOfLines={1} style={[valueStyle, type, { letterSpacing: 0.4 * u }]}>{line.value}</Text>
  </View>;
}

function Barcode({ u, seed }: { u: number; seed: string }) {
  const width = 160;
  const next = random(hash(seed));
  const bars: { x: number; w: number }[] = [];
  const guard = [1, 1, 1, 1];
  let x = 0;
  const push = (units: number[], startWithBar: boolean) => {
    units.forEach((w, i) => {
      if ((i % 2 === 0) === startWithBar) bars.push({ x, w });
      x += w;
    });
  };
  push(guard, true);
  while (x < 92) push([1 + Math.floor(next() * 3), 1 + Math.floor(next() * 3)], true);
  push(guard, true);
  const k = width / x;
  return <Svg width={width * u} height={28 * u}>
    {bars.map((bar, i) => <Rect key={i} x={bar.x * k * u} y={0} width={bar.w * k * u * 0.92} height={28 * u} fill={colors.ink} />)}
  </Svg>;
}

/** Soft paper shadow: the paper outline stroked in widening, faint layers. */
function PaperShadow({ u }: { u: number }) {
  const pad = 24;
  return <Svg pointerEvents="none" width={(W + pad * 2) * u} height={(H + pad * 2) * u} viewBox={`${-pad} ${-pad} ${W + pad * 2} ${H + pad * 2}`} style={{ position: 'absolute', left: -pad * u, top: -pad * u }}>
    {Array.from({ length: 9 }, (_, i) => <Path key={i} d={PAPER_PATH} transform={`translate(0 ${2 + i * 0.7})`} fill={colors.ink} fillOpacity={0.012} stroke={colors.ink} strokeOpacity={0.016} strokeWidth={(i + 1) * 2.2} strokeLinejoin="round" />)}
    <Path d={PAPER_PATH} transform="translate(0 0.8)" fill={colors.ink} fillOpacity={0.08} stroke={colors.ink} strokeOpacity={0.05} strokeWidth={1.2} strokeLinejoin="round" />
  </Svg>;
}

// ---------------------------------------------------------------------------
// Receipt
// ---------------------------------------------------------------------------

function Receipt({ u, receipt }: { u: number; receipt: WrappedReceipt }) {
  const r = buildReceipt(receipt);
  const tSize = titleSize(r.title);
  const tLine = Math.round(tSize * 1.15 * 10) / 10;
  const totalText = r.total.toLocaleString();
  const heroSize = Math.min(42, (INNER - 160) / (Math.max(2, totalText.length) * 0.66));
  const heroLine = 44;
  const labelSize = 15;
  const labelLine = 20;
  const heroBase = baseline(heroSize, heroLine);
  const labelLift = heroBase - baseline(labelSize, labelLine);
  const itemised = r.items.length > 0;
  const statWidth = (INNER - 16) / 2;
  const meta = { fontSize: 10 * u, lineHeight: 14.5 * u, letterSpacing: 0.9 * u };

  return <View style={{ width: W * u, height: H * u }}>
    <Svg width={W * u} height={H * u} viewBox={`0 0 ${W} ${H}`} style={StyleSheet.absoluteFill}>
      <Path d={PAPER_PATH} fill={colors.canvas} stroke={colors.line} strokeWidth={0.6} strokeLinejoin="round" />
    </Svg>

    <View style={[styles.column, { paddingHorizontal: GUTTER * u, paddingTop: (DEPTH + 16) * u, paddingBottom: (DEPTH + 14) * u }]}>
      {/* Header */}
      <Text {...text} style={[styles.wordmark, { fontSize: 24 * u, lineHeight: 26 * u, letterSpacing: 5 * u, paddingLeft: 5 * u }]}>drink2</Text>
      <Text {...text} numberOfLines={1} style={[styles.kicker, { marginTop: 2 * u, fontSize: 9.5 * u, lineHeight: 12 * u, letterSpacing: 2.4 * u, paddingLeft: 2.4 * u }]}>BAR TAB  ·  {r.number}</Text>
      <Text {...text} numberOfLines={2} ellipsizeMode="tail" adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.title, { marginTop: 10 * u, maxHeight: tLine * 2 * u, fontSize: tSize * u, lineHeight: tLine * u, letterSpacing: 0.4 * u }]}>{r.title.toUpperCase()}</Text>

      <View style={[styles.row, { marginTop: 10 * u }]}>
        <Text {...text} numberOfLines={1} style={[styles.meta, meta, styles.shrink]}>{receipt.date.toUpperCase()}</Text>
        <Text {...text} numberOfLines={1} style={[styles.meta, meta, { marginLeft: 12 * u }]}>{receipt.time.toUpperCase()}</Text>
      </View>
      <View style={[styles.row, { columnGap: 12 * u }]}>
        <Text {...text} numberOfLines={1} style={[styles.meta, meta, styles.shrink]}><Text style={styles.metaLabel}>HOST: </Text>{r.host}</Text>
        {r.server ? <Text {...text} numberOfLines={1} style={[styles.meta, meta, styles.shrink, { textAlign: 'right' }]}><Text style={styles.metaLabel}>SERVER: </Text>{r.server}</Text> : null}
      </View>

      <DashedRule u={u} />

      {/* Items */}
      {itemised ? <>
        {r.items.map((item) => <LeaderRow key={item.label} u={u} line={item} size={11.5} lineHeight={18} labelStyle={styles.item} valueStyle={styles.itemValue} />)}
        {r.stats.length ? <View style={[styles.statGrid, { marginTop: 6 * u, columnGap: 16 * u }]}>
          {r.stats.map((stat) => <View key={stat.label} style={{ width: statWidth * u }}>
            <LeaderRow u={u} line={stat} size={10} lineHeight={15.5} labelStyle={styles.statLabel} valueStyle={styles.statValue} />
          </View>)}
        </View> : null}
      </> : r.stats.length ? r.stats.map((stat) => <LeaderRow key={stat.label} u={u} line={stat} size={11.5} lineHeight={18} labelStyle={styles.item} valueStyle={styles.itemValue} />)
        : <LeaderRow u={u} line={{ label: 'NOTHING ORDERED', value: '0' }} size={11.5} lineHeight={18} labelStyle={styles.item} valueStyle={styles.itemValue} />}

      <DashedRule u={u} />

      {/* Total */}
      <View style={[styles.row, { alignItems: 'flex-end', height: heroLine * u }]}>
        <Text {...text} numberOfLines={1} style={[styles.totalLabel, { marginBottom: labelLift * u, fontSize: labelSize * u, lineHeight: labelLine * u, letterSpacing: 1.6 * u }]}>TOTAL DRINKS</Text>
        <Leader u={u} lineHeight={heroLine} base={heroBase} />
        <Text {...text} numberOfLines={1} style={[styles.total, { fontSize: heroSize * u, lineHeight: heroLine * u, letterSpacing: -0.5 * u }]}>{totalText}</Text>
      </View>

      {/* Fine print */}
      <View style={{ marginTop: 12 * u }}>
        {r.fine.map((line) => <Text {...text} key={line} numberOfLines={1} style={[styles.fine, { fontSize: 10 * u, lineHeight: 15 * u, letterSpacing: 0.9 * u }]}>{line}</Text>)}
      </View>

      <View style={styles.spacer} />

      {/* Footer */}
      <View style={styles.center}><Barcode u={u} seed={receipt.eventId} /></View>
      <Text {...text} style={[styles.thanks, { marginTop: 7 * u, fontSize: 9 * u, lineHeight: 11 * u, letterSpacing: 2.4 * u, paddingLeft: 2.4 * u }]}>THANK YOU FOR DRINKING</Text>
      <Text {...text} style={[styles.url, { marginTop: 1 * u, fontSize: 9 * u, lineHeight: 11 * u, letterSpacing: 1 * u, paddingLeft: 1 * u }]}>drink2.co</Text>
    </View>
  </View>;
}

function describe(receipt: WrappedReceipt) {
  const r = buildReceipt(receipt);
  return [
    `Bar tab for ${r.title}, ${receipt.date} ${receipt.time}.`,
    `Host ${r.host}.${r.server ? ` Server ${r.server}.` : ''}`,
    ...[...r.items, ...r.stats].map((line) => `${line.label}: ${line.value}.`),
    `Total drinks: ${r.total}.`,
    ...r.fine.map((line) => `${line}.`),
  ].join(' ');
}

/**
 * The night's bar tab, printed as a till receipt. The root view is square
 * cornered and opaque so the captured PNG has no transparency.
 */
export function EventWrappedCard({ width, format = 'post', receipt, posterRef, onLayout }: Props) {
  const height = width * WRAPPED_FORMATS[format].ratio;
  const common = { ref: posterRef, onLayout, collapsable: false, accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: describe(receipt) };

  if (format === 'post') {
    return <View {...common} style={[styles.poster, { width, height }]}>
      <Receipt u={width / W} receipt={receipt} />
    </View>;
  }

  // Story: 360 x 640 logical canvas with the receipt at 94%, slightly tilted, on a soft shadow.
  const s = width / W;
  const u = s * STORY_SCALE;
  const receiptWidth = W * u;
  const receiptHeight = H * u;
  const top = (height - receiptHeight) / 2 - 6 * s;
  return <View {...common} style={[styles.poster, { width, height }]}>
    <View style={{ position: 'absolute', left: (width - receiptWidth) / 2, top, width: receiptWidth, height: receiptHeight, transform: [{ rotate: '-2deg' }] }}>
      <PaperShadow u={u} />
      <Receipt u={u} receipt={receipt} />
    </View>
  </View>;
}

const ink = { color: colors.ink, includeFontPadding: false } as const;

const styles = StyleSheet.create({
  poster: { backgroundColor: colors.surface, overflow: 'hidden', borderRadius: 0 },
  column: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  shrink: { flexShrink: 1, minWidth: 0 },
  spacer: { flex: 1, minHeight: 8 },
  center: { alignItems: 'center' },
  wordmark: { ...ink, fontFamily: fonts.extraBold, textAlign: 'center' },
  kicker: { ...ink, fontFamily: fonts.bold, textAlign: 'center' },
  title: { ...ink, fontFamily: fonts.extraBold, textAlign: 'center' },
  meta: { ...ink, fontFamily: fonts.semibold, fontVariant: ['tabular-nums'] },
  metaLabel: { color: colors.muted },
  item: { ...ink, fontFamily: fonts.bold, fontVariant: ['tabular-nums'] },
  itemValue: { ...ink, fontFamily: fonts.extraBold, fontVariant: ['tabular-nums'] },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  statLabel: { ...ink, color: colors.muted, fontFamily: fonts.semibold },
  statValue: { ...ink, fontFamily: fonts.bold, fontVariant: ['tabular-nums'] },
  totalLabel: { ...ink, fontFamily: fonts.extraBold },
  total: { ...ink, fontFamily: fonts.extraBold, fontVariant: ['tabular-nums'] },
  fine: { ...ink, fontFamily: fonts.semibold },
  thanks: { ...ink, fontFamily: fonts.bold, textAlign: 'center' },
  url: { ...ink, color: colors.muted, fontFamily: fonts.semibold, textAlign: 'center' },
});
