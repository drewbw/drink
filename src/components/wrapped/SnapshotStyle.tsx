import { StyleSheet, View } from 'react-native';
import {
  colors, count, fit, fonts, grouped, LOGICAL_WIDTH, Photo, PosterRoot, T, titleOf,
  durationLabel, hourLabel, type WrappedStyleComponentProps,
} from './shared';

/**
 * "Snapshot": photo-led. The night's own pictures fill a white-bordered frame
 * (one hero, or an editorial three-up when there are enough), with a caption
 * strip underneath: date, title and three numbers. No accent colour; the
 * photos bring it. Without photos the frame is left honestly empty.
 */

const EDGE = 14;
const GAP = 4;
const FRAME_W = LOGICAL_WIDTH - EDGE * 2;

type Box = { x: number; y: number; w: number; h: number };

/** Photo tiles inside the frame, in logical units relative to the frame's top-left. */
function tiles(n: number, h: number, story: boolean): Box[] {
  if (n >= 3 && story) {
    const big = Math.round(h * 0.72);
    const small = h - big - GAP;
    const half = (FRAME_W - GAP) / 2;
    return [{ x: 0, y: 0, w: FRAME_W, h: big }, { x: 0, y: big + GAP, w: half, h: small }, { x: half + GAP, y: big + GAP, w: half, h: small }];
  }
  if (n >= 3) {
    const big = Math.round(FRAME_W * 0.64);
    const side = FRAME_W - big - GAP;
    const half = (h - GAP) / 2;
    return [{ x: 0, y: 0, w: big, h }, { x: big + GAP, y: 0, w: side, h: half }, { x: big + GAP, y: half + GAP, w: side, h: half }];
  }
  return n ? [{ x: 0, y: 0, w: FRAME_W, h }] : [];
}

export function SnapshotStyle({ width, format, receipt, media, posterRef, onLayout }: WrappedStyleComponentProps) {
  const u = width / LOGICAL_WIDTH;
  const s = (v: number) => v * u;
  const story = format === 'story';
  const photos = (media?.photoUrls ?? []).filter(Boolean).slice(0, 3);
  const frameH = story ? 432 : 290;
  const boxes = tiles(photos.length, frameH, story);
  const title = titleOf(receipt);
  const heading = fit(title, LOGICAL_WIDTH - 40, { max: story ? 30 : 23, min: 15, lines: 2, tracking: -0.02 });
  const total = count(receipt.total);
  // Drinks always lead; then the two best of what the night recorded. Never repeats the date above.
  const extras = [
    count(receipt.people) ? { value: grouped(count(receipt.people)), label: count(receipt.people) === 1 ? 'guest' : 'guests' } : null,
    count(receipt.photos) ? { value: grouped(count(receipt.photos)), label: count(receipt.photos) === 1 ? 'photo' : 'photos' } : null,
    durationLabel(receipt.durationMinutes) ? { value: durationLabel(receipt.durationMinutes)!.toLowerCase(), label: 'on the clock' } : null,
    hourLabel(receipt.peakHour) ? { value: hourLabel(receipt.peakHour)!.toLowerCase(), label: 'peak hour' } : null,
    receipt.time ? { value: receipt.time.toLowerCase().replace(' ', ''), label: 'doors' } : null,
  ].filter((n): n is { value: string; label: string } => !!n);
  const numbers = [{ value: grouped(total), label: total === 1 ? 'drink' : 'drinks' }, ...extras.slice(0, 2)];
  // Photos exist but their URLs are still on the way: keep the frame quiet rather than claim there are none.
  const awaitingPhotos = !photos.length && count(receipt.photos) > 0;
  const label = `Photo recap of ${title}, ${receipt.date}. ${numbers.map((n) => `${n.value} ${n.label}`).join(', ')}.`;
  const valueSize = story ? 30 : 22;

  return <PosterRoot width={width} format={format} background={colors.canvas} posterRef={posterRef} onLayout={onLayout} label={label}>
    <View style={[styles.frame, { left: s(EDGE), top: s(EDGE), width: s(FRAME_W), height: s(frameH) }]}>
      {boxes.length ? boxes.map((box, i) => <View key={i} style={[styles.tile, { left: s(box.x), top: s(box.y), width: s(box.w), height: s(box.h) }]}>
        <Photo uri={photos[i]} style={{ width: '100%', height: '100%' }} />
      </View>) : awaitingPhotos ? null : <View style={styles.empty}>
        <T style={[styles.emptyTitle, { fontSize: s(story ? 24 : 20), lineHeight: s(story ? 30 : 25), letterSpacing: s(-0.4) }]}>No photos.</T>
        <T style={[styles.emptyLine, { marginTop: s(4), fontSize: s(story ? 14 : 12), lineHeight: s(story ? 19 : 16) }]}>Probably for the best.</T>
      </View>}
    </View>

    <View style={{ position: 'absolute', left: s(20), right: s(20), top: s(EDGE + frameH + (story ? 26 : 16)), bottom: s(story ? 30 : 18) }}>
      <View style={styles.kicker}>
        <T numberOfLines={1} style={[styles.date, { fontSize: s(9.5), lineHeight: s(12), letterSpacing: s(1.3) }]}>{receipt.date}</T>
        <T style={[styles.brand, { fontSize: s(11), lineHeight: s(12), letterSpacing: s(-0.1) }]}>drink2</T>
      </View>
      <T numberOfLines={2} style={[styles.title, { marginTop: s(story ? 10 : 6), fontSize: s(heading.size), lineHeight: s(heading.size * 1.1), letterSpacing: s(heading.size * -0.02) }]}>{heading.lines.join('\n')}</T>
      <View style={[styles.numbers, { columnGap: s(story ? 30 : 22) }]}>
        {numbers.map((n) => <View key={n.label} style={styles.number}>
          <T numberOfLines={1} style={[styles.value, { fontSize: s(valueSize), lineHeight: s(valueSize * 1.05), letterSpacing: s(valueSize * -0.03) }]}>{n.value}</T>
          <T numberOfLines={1} style={[styles.unit, { marginTop: s(2), fontSize: s(story ? 11.5 : 10), lineHeight: s(story ? 14 : 12) }]}>{n.label}</T>
        </View>)}
      </View>
    </View>
  </PosterRoot>;
}

const styles = StyleSheet.create({
  frame: { position: 'absolute', overflow: 'hidden', backgroundColor: colors.surface },
  tile: { position: 'absolute', overflow: 'hidden', backgroundColor: colors.line },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: colors.ink, fontFamily: fonts.extraBold },
  emptyLine: { color: colors.muted, fontFamily: fonts.semibold },
  kicker: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  date: { color: colors.muted, fontFamily: fonts.semibold, flexShrink: 1 },
  brand: { color: colors.ink, fontFamily: fonts.extraBold },
  title: { color: colors.ink, fontFamily: fonts.extraBold },
  numbers: { flexDirection: 'row', marginTop: 'auto' },
  number: { flexShrink: 1, minWidth: 0 },
  value: { color: colors.ink, fontFamily: fonts.extraBold, fontVariant: ['tabular-nums'] },
  unit: { color: colors.muted, fontFamily: fonts.semibold },
});
