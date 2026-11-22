import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  accent, colors, count, durationLabel, fit, fitLine, fonts, grouped, hash, hourLabel, LOGICAL_WIDTH, name, Photo, PosterRoot, T, titleOf,
  type WrappedData, type WrappedStyleComponentProps,
} from './shared';

/**
 * "Film": a contact print on bright white paper. Strips of 35mm film sit on a
 * precise grid with amber edge print and frame numbers; one frame carries a thin
 * amber crop bracket, the photographer's pick. The numbers are set beneath like
 * a gallery caption block. Post is the pure contact sheet; Story leads with the
 * pick enlarged as a full-frame print, the roll beneath it.
 *
 * Built light on purpose: each strip is a single SVG path (body, sprocket holes
 * and frame windows cut out with even-odd fill), so the whole poster is a few
 * dozen native views at most.
 */

const AMBER = accent.amber;
const FILM = '#11110F';
// Overexposed frames: near-white with the faintest density shift between them, like a real roll.
const BLANK = ['#F3F3F0', '#EFEFEB', '#F6F6F3', '#F1F1ED'];

// 35mm geometry in millimetres; `k` converts to logical points.
const MM = { width: 35, frame: 24, length: 36, pitch: 38, perfPitch: 4.75, perfAlong: 1.98, perfAcross: 2.3, perfEdge: 2.4, edgeText: 1.45 };
const M = 24;
const W = LOGICAL_WIDTH - M * 2;

type Fact = { key: string; label: string; value: string; avatar?: boolean };

function soft(value: string | null) {
  return value ? value.replace(/(\d)(H|M|AM|PM)\b/g, (_, d: string, unit: string) => `${d}${unit.toLowerCase()}`) : null;
}

/** The caption's fact list, most telling first; missing or zero values are skipped. */
function factsOf(r: WrappedData, limit: number): Fact[] {
  const list: (Fact | null)[] = [
    count(r.people) ? { key: 'guests', label: 'Guests', value: grouped(count(r.people)) } : null,
    hourLabel(r.peakHour) ? { key: 'peak', label: 'Peak hour', value: soft(hourLabel(r.peakHour))! } : null,
    name(r.server) ? { key: 'bar', label: 'Top bartender', value: name(r.server)!, avatar: true } : null,
    count(r.topDrinkCount) && name(r.topDrink) ? { key: 'drink', label: 'Top drink', value: name(r.topDrink)! } : null,
    durationLabel(r.durationMinutes) ? { key: 'time', label: 'Lasted', value: soft(durationLabel(r.durationMinutes))! } : null,
    r.time ? { key: 'doors', label: 'Doors', value: r.time.toLowerCase().replace(' ', '') } : null,
    { key: 'host', label: 'Hosted by', value: name(r.host) ?? 'The host' },
  ];
  return list.filter((fact): fact is Fact => !!fact).slice(0, limit);
}

/** Rounded rectangle as a closed sub-path. */
function rr(x: number, y: number, w: number, h: number, r: number) {
  const f = (n: number) => n.toFixed(2);
  return `M${f(x + r)} ${f(y)}H${f(x + w - r)}Q${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + r)}V${f(y + h - r)}Q${f(x + w)} ${f(y + h)} ${f(x + w - r)} ${f(y + h)}H${f(x + r)}Q${f(x)} ${f(y + h)} ${f(x)} ${f(y + h - r)}V${f(y + r)}Q${f(x)} ${f(y)} ${f(x + r)} ${f(y)}Z`;
}

type FrameContent = { uri?: string; tone: string };

/**
 * One strip of `frames` frames, `width` logical points long, at (x, y). Frame contents sit underneath;
 * the film itself is one even-odd path on top, so windows and sprocket holes are true cut-outs.
 */
function Strip({ s, x, y, width, frames, first, marked, contents }: {
  s: (v: number) => number;
  x: number;
  y: number;
  width: number;
  frames: number;
  /** Edge number of the first frame. */
  first: number;
  /** Index of the frame carrying the crop bracket, or -1. */
  marked: number;
  contents: FrameContent[];
}) {
  const lengthMm = frames * MM.pitch;
  const k = width / lengthMm;
  const h = MM.width * k;
  const fw = MM.length * k;
  const fh = MM.frame * k;
  const fy = ((MM.width - MM.frame) / 2) * k;
  const fx = (i: number) => ((MM.pitch - MM.length) / 2 + i * MM.pitch) * k;

  // Body, then sprocket holes on both edges, then frame windows.
  let d = `M0 0H${width.toFixed(2)}V${h.toFixed(2)}H0Z`;
  const holes = Math.floor(lengthMm / MM.perfPitch);
  const start = (lengthMm - (holes - 1) * MM.perfPitch - MM.perfAlong) / 2;
  const pw = MM.perfAlong * k;
  const ph = MM.perfAcross * k;
  for (let i = 0; i < holes; i++) {
    const hx = (start + i * MM.perfPitch) * k;
    d += rr(hx, MM.perfEdge * k, pw, ph, 0.45 * k);
    d += rr(hx, h - (MM.perfEdge + MM.perfAcross) * k, pw, ph, 0.45 * k);
  }
  for (let i = 0; i < frames; i++) d += rr(fx(i), fy, fw, fh, 0.7 * k);

  // Crop bracket: four thin amber corners just outside the picked frame.
  let bracket = '';
  if (marked >= 0 && marked < frames) {
    const o = 1.3 * k;
    const l = Math.min(fw, fh) * 0.16;
    const bx = fx(marked) - o;
    const by = fy - o;
    const bw = fw + o * 2;
    const bh = fh + o * 2;
    bracket = `M${bx} ${by + l}V${by}H${bx + l}M${bx + bw - l} ${by}H${bx + bw}V${by + l}M${bx + bw} ${by + bh - l}V${by + bh}H${bx + bw - l}M${bx + l} ${by + bh}H${bx}V${by + bh - l}`;
  }

  const text = MM.edgeText * k;
  const band = MM.perfEdge * k;
  const edge = { fontSize: s(text), lineHeight: s(text * 1.15), letterSpacing: s(text * 0.08) };
  const edgeInset = s((band - text * 1.15) / 2);

  return <View style={[base.abs, { left: s(x), top: s(y), width: s(width), height: s(h) }]}>
    {contents.slice(0, frames).map((content, i) => <View key={i} style={[base.abs, { left: s(fx(i)), top: s(fy), width: s(fw), height: s(fh), backgroundColor: content.tone }]}>
      {content.uri ? <Photo uri={content.uri} style={styles.fill} /> : null}
    </View>)}
    <Svg style={StyleSheet.absoluteFill} width={s(width)} height={s(h)} viewBox={`0 0 ${width} ${h}`}>
      <Path d={d} fill={FILM} fillRule="evenodd" />
      {bracket ? <Path d={bracket} fill="none" stroke={AMBER} strokeWidth={Math.max(0.9, 0.5 * k)} strokeLinecap="square" /> : null}
    </Svg>
    {/* Edge print: stock code along the top rebate, frame numbers along the bottom. */}
    <T numberOfLines={1} style={[styles.edge, edge, { left: s(fx(0) + 1.5 * k), top: edgeInset }]}>drink2 400</T>
    <T numberOfLines={1} style={[styles.edge, edge, { left: s(fx(frames - 1) + fw * 0.55), top: edgeInset }]}>{`D2 ${String(first).padStart(2, '0')}·${frames}`}</T>
    {Array.from({ length: frames }, (_, i) => <T key={i} numberOfLines={1} style={[styles.edge, edge, { left: s(fx(i) + fw * 0.08), bottom: edgeInset }]}>
      {`${first + i}      ▸${first + i}A`}
    </T>)}
  </View>;
}

/** A label/value row in the caption block, divided by hairlines. */
function FactRow({ s, fact, height, avatarUrl, size, first }: { s: (v: number) => number; fact: Fact; height: number; avatarUrl?: string | null; size: number; first: boolean }) {
  // The first row sits on the caption's ink rule, so it needs no hairline of its own.
  return <View style={[styles.factRow, { height: s(height), borderTopWidth: first ? 0 : Math.max(StyleSheet.hairlineWidth, s(0.5)) }]}>
    <T numberOfLines={1} style={[styles.factLabel, { fontSize: s(6.4), lineHeight: s(8), letterSpacing: s(0.9), marginRight: s(10) }]}>{fact.label.toUpperCase()}</T>
    <View style={styles.factValueWrap}>
      {fact.avatar && avatarUrl ? <View style={[styles.avatar, { width: s(size * 1.25), height: s(size * 1.25), borderRadius: s(size), marginRight: s(5) }]}>
        <Photo uri={avatarUrl} style={styles.fill} />
      </View> : null}
      <T numberOfLines={1} style={[styles.factValue, { fontSize: s(size), lineHeight: s(size * 1.25), letterSpacing: s(size * -0.01) }]}>{fact.value}</T>
    </View>
  </View>;
}

export function FilmStyle({ width, format, receipt, media, posterRef, onLayout }: WrappedStyleComponentProps) {
  const u = width / LOGICAL_WIDTH;
  const s = (v: number) => v * u;
  const story = format === 'story';
  const title = titleOf(receipt);
  const total = count(receipt.total);
  const seed = hash(receipt.eventId || title);
  const roll = String(seed % 1000).padStart(3, '0');
  const first = 8 + (seed % 17);
  const photos = (media?.photoUrls ?? []).filter(Boolean).slice(0, 3);
  // Photos exist but are still loading: leave frames quiet rather than declare them unexposed.
  const awaiting = !photos.length && count(receipt.photos) > 0;
  const facts = factsOf(receipt, story ? 4 : 3);
  const totalText = grouped(total);
  const unit = total === 1 ? 'Drink poured' : 'Drinks poured';
  const label = `Contact sheet recap of ${title}, ${receipt.date}. ${totalText} ${unit.toLowerCase()}${facts.map((f) => `, ${f.label.toLowerCase()} ${f.value}`).join('')}.`;

  // The best photo is the pick: it sits in the bracketed frame, the others beside it, the rest of the roll blank.
  const frameCount = story ? 4 : 6;
  const markedIndex = 1;
  const order = [markedIndex, 0, 2];
  const contents: FrameContent[] = Array.from({ length: frameCount }, (_, i) => ({ tone: BLANK[(seed + i) % BLANK.length] }));
  photos.forEach((uri, i) => { contents[order[i]] = { ...contents[order[i]], uri }; });

  // Caption geometry (logical).
  const captionTop = story ? 350 : 246;
  const statsTop = story ? 456 : 324;
  const footerY = story ? 612 : 424;
  const heading = fit(title, W, { max: story ? 30 : 22, min: 14, lines: 2, tracking: -0.025 });
  const numberCol = story ? 150 : 128;
  const factsLeft = numberCol + (story ? 18 : 22);
  const heroMax = story ? 96 : 60;
  const heroSize = Math.min(heroMax, fitLine(totalText, numberCol, heroMax, -0.04));
  const rowH = story ? 28 : 24;
  const valueSize = story ? 11 : 10.5;
  const hair = Math.max(StyleSheet.hairlineWidth, s(0.5));

  // Story hero: the pick enlarged as a full-frame print with a thin black rebate.
  const heroTop = 24;
  const rebate = 5;
  const heroW = W;
  const heroH = Math.round(((heroW - rebate * 2) * 2) / 3) + rebate * 2;
  const heroEdge = { fontSize: s(4.2), lineHeight: s(5), letterSpacing: s(0.4) };

  const strips = story
    ? [{ y: heroTop + heroH + 18, frames: 4, first, marked: markedIndex, contents }]
    : [
      { y: 24, frames: 3, first, marked: markedIndex, contents: contents.slice(0, 3) },
      { y: 24 + (W / (3 * MM.pitch)) * MM.width + 8, frames: 3, first: first + 3, marked: -1, contents: contents.slice(3) },
    ];

  return <PosterRoot width={width} format={format} background={colors.canvas} posterRef={posterRef} onLayout={onLayout} label={label}>
    {story ? <View style={[base.abs, { left: s(M), top: s(heroTop), width: s(heroW), height: s(heroH), backgroundColor: FILM }]}>
      <View style={[base.abs, { left: s(rebate), top: s(rebate), right: s(rebate), bottom: s(rebate), backgroundColor: BLANK[seed % BLANK.length] }]}>
        {photos[0] ? <Photo uri={photos[0]} style={styles.fill} /> : awaiting ? null : <View style={styles.center}>
          <T style={[styles.unexposed, { fontSize: s(6.5), lineHeight: s(8), letterSpacing: s(1.6) }]}>{`FRAME ${first + markedIndex}A`}</T>
        </View>}
      </View>
      <T numberOfLines={1} style={[styles.edge, heroEdge, { left: s(rebate + 2), top: 0 }]}>drink2 400</T>
      <T numberOfLines={1} style={[styles.edge, heroEdge, { right: s(rebate + 2), bottom: 0 }]}>{`▸${first + markedIndex}A`}</T>
    </View> : null}

    {strips.map((strip, i) => <Strip key={i} s={s} x={M} y={strip.y} width={W} frames={strip.frames} first={strip.first} marked={strip.marked} contents={strip.contents} />)}

    {/* Caption block: date, title, then the hero number beside a ruled list of facts. */}
    <View style={[base.abs, { left: s(M), width: s(W), top: s(captionTop) }]}>
      <View style={styles.kicker}>
        <T numberOfLines={1} style={[styles.kickerText, { fontSize: s(7), lineHeight: s(9), letterSpacing: s(1.2) }]}>{`${receipt.date}${receipt.time ? `  ·  ${receipt.time}` : ''}`}</T>
        <T numberOfLines={1} style={[styles.kickerText, { fontSize: s(7), lineHeight: s(9), letterSpacing: s(1.2), marginLeft: s(12) }]}>{`ROLL ${roll}`}</T>
      </View>
      <T numberOfLines={2} style={[styles.title, { marginTop: s(story ? 10 : 8), fontSize: s(heading.size), lineHeight: s(heading.size * 1.12), letterSpacing: s(heading.size * -0.025) }]}>{heading.lines.join('\n')}</T>
    </View>

    <View style={[base.abs, { left: s(M), width: s(W), top: s(statsTop), borderTopWidth: hair, borderTopColor: colors.ink }]}>
      <View style={[styles.statsRow, { paddingTop: s(story ? 14 : 12) }]}>
        <View style={{ width: s(numberCol) }}>
          <T numberOfLines={1} style={[styles.hero, { fontSize: s(heroSize), lineHeight: s(heroSize * 1.02), letterSpacing: s(heroSize * -0.04) }]}>{totalText}</T>
          <T numberOfLines={1} style={[styles.factLabel, { marginTop: s(story ? 8 : 6), fontSize: s(6.4), lineHeight: s(8), letterSpacing: s(0.9) }]}>{unit.toUpperCase()}</T>
        </View>
        <View style={{ position: 'absolute', left: s(factsLeft), right: 0, top: 0 }}>
          {facts.map((fact, i) => <FactRow key={fact.key} first={i === 0} s={s} fact={fact} height={rowH} avatarUrl={media?.coverStarAvatarUrl} size={valueSize} />)}
        </View>
      </View>
    </View>

    <View style={[base.abs, styles.footer, { left: s(M), width: s(W), top: s(footerY) }]}>
      <T style={[styles.brand, { fontSize: s(10), lineHeight: s(12), letterSpacing: s(-0.1) }]}>drink2</T>
      <View style={base.row}>
        <View style={[styles.dot, { width: s(4), height: s(4), borderRadius: s(2), marginRight: s(5) }]} />
        <T numberOfLines={1} style={[styles.kickerText, { fontSize: s(6.4), lineHeight: s(8), letterSpacing: s(1.2) }]}>{`CONTACT PRINT  ·  ${frameCount} OF 36`}</T>
      </View>
    </View>
  </PosterRoot>;
}

const base = StyleSheet.create({
  abs: { position: 'absolute' },
  row: { flexDirection: 'row', alignItems: 'center' },
});

const styles = StyleSheet.create({
  fill: { width: '100%', height: '100%' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  edge: { position: 'absolute', color: AMBER, fontFamily: fonts.bold },
  unexposed: { color: '#A9AAA4', fontFamily: fonts.semibold },
  kicker: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kickerText: { color: colors.muted, fontFamily: fonts.semibold, flexShrink: 1 },
  title: { color: colors.ink, fontFamily: fonts.extraBold },
  statsRow: { flexDirection: 'row' },
  hero: { color: colors.ink, fontFamily: fonts.extraBold, fontVariant: ['tabular-nums'] },
  factRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopColor: colors.line },
  factLabel: { color: colors.muted, fontFamily: fonts.semibold, flexShrink: 0 },
  factValueWrap: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0, justifyContent: 'flex-end' },
  factValue: { color: colors.ink, fontFamily: fonts.bold, flexShrink: 1, textAlign: 'right' },
  avatar: { overflow: 'hidden', backgroundColor: colors.line },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { color: colors.ink, fontFamily: fonts.extraBold },
  dot: { backgroundColor: AMBER },
});
