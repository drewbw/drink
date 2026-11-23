import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import {
  canvas, clockHours, coreStats, count, dateLine, display, displaySize, grouped, hourText, INNER, lowerUnits, PAD, palette, Shapes, Wordmark,
} from './kit';
import { durationLabel, fit, fonts, inkSafe, LOGICAL_WIDTH, measure, name, PosterRoot, T, titleOf, type WrappedData, type WrappedStyleComponentProps } from './shared';

/**
 * "Peak Hour": when the night peaked. Red field, a deeper red disc bleeding off the
 * top-right corner, the peak hour in giant butter-yellow type, the drinks poured in
 * that hour, the night's four numbers (drinks, litres, alcohol, bartender) two by
 * two, and a full-bleed butter band with the night laid out hour by hour.
 */

const C = palette.peak;
/** The am/pm suffix, relative to the hour figures. */
const SUFFIX = 0.36;

type Timeline = { from: number; to: number; peak: number | null; span: [number, number] | null };

/** Hour window for the strip, from the real start time, duration and peak hour. Never more than 12 hours wide. */
function timeline(r: WrappedData): Timeline | null {
  const start = clockHours(r.time);
  const hours = count(r.durationMinutes) / 60;
  const peakHour = r.peakHour !== null && r.peakHour !== undefined && Number.isFinite(r.peakHour) ? ((Math.round(r.peakHour) % 24) + 24) % 24 : null;
  if (start === null) return peakHour === null ? null : { from: peakHour - 2, to: peakHour + 3, peak: peakHour, span: null };

  let from = Math.floor(start);
  let to = Math.max(from + 3, Math.ceil(start + hours));
  let peak: number | null = null;
  if (peakHour !== null) {
    // The peak hour is a clock hour; place it on the day that sits closest to the event.
    const distance = (h: number) => (h < from ? from - h : h + 1 > to ? h + 1 - to : 0);
    peak = [peakHour - 24, peakHour, peakHour + 24, peakHour + 48].reduce((best, h) => (distance(h) < distance(best) ? h : best));
    from = Math.min(from, peak);
    to = Math.max(to, peak + 1);
  }
  if (to - from > 12) {
    from = Math.max(from, (peak ?? from) - 5);
    to = Math.min(to, from + 12);
    if (peak !== null && peak + 1 > to) { to = peak + 1; from = to - 12; }
  }
  return { from, to, peak, span: hours > 0 ? [start, start + hours] : null };
}

/** Strip geometry: the track, the peak block and its ticks, then a line of hour labels, all inside `height`. */
function stripGeometry(story: boolean) {
  const track = story ? 24 : 19;
  const block = story ? 34 : 26;
  const tickSize = story ? 11.5 : 10.5;
  const labelTop = track + block / 2 + 11;
  return { track, block, tickSize, labelTop, height: Math.ceil(labelTop + tickSize * 1.36) };
}

function Strip({ s, line, story }: { s: number; line: Timeline; story: boolean }) {
  const { track, block, tickSize, labelTop, height } = stripGeometry(story);
  const n = line.to - line.from;
  const x = (h: number) => PAD + ((Math.min(line.to, Math.max(line.from, h)) - line.from) / n) * INNER;
  const every = Math.ceil(n / 6);
  const ticks = Array.from({ length: n + 1 }, (_, i) => line.from + i);
  return <View style={{ height: height * s }}>
    <Svg width={LOGICAL_WIDTH * s} height={height * s} viewBox={`0 0 ${LOGICAL_WIDTH} ${height}`}>
      <Line x1={PAD} x2={LOGICAL_WIDTH - PAD} y1={track} y2={track} stroke={C.ink} strokeWidth={1.5} />
      {line.span ? <Line x1={x(line.span[0])} x2={x(line.span[1])} y1={track} y2={track} stroke={C.field} strokeWidth={7} strokeLinecap="butt" /> : null}
      {line.peak !== null ? <Rect x={x(line.peak)} y={track - block / 2} width={x(line.peak + 1) - x(line.peak)} height={block} fill={C.field} /> : null}
      {ticks.map((h) => <Line key={h} x1={x(h)} x2={x(h)} y1={track + (block / 2) + 3} y2={track + (block / 2) + 8} stroke={C.ink} strokeWidth={1.5} />)}
      {line.span ? <Circle cx={x(line.span[0])} cy={track} r={5.5} fill={C.butter} stroke={C.field} strokeWidth={3} /> : null}
    </Svg>
    {ticks.filter((h, i) => i % every === 0 || h === line.to).map((h) => {
      const left = x(h) - 22;
      return <T key={h} numberOfLines={1} style={[styles.tick, { position: 'absolute', left: left * s, top: labelTop * s, width: 44 * s, fontSize: tickSize * s, lineHeight: tickSize * 1.36 * s }]}>{hourText(h)}</T>;
    })}
  </View>;
}

export function PeakHourStyle({ width, format, receipt, posterRef, onLayout }: WrappedStyleComponentProps) {
  const { s, H, story } = canvas(width, format);
  const total = count(receipt.total);
  const peak = hourText(receipt.peakHour);
  const peakCount = peak ? count(receipt.peakHourCount) : 0;
  const duration = lowerUnits(durationLabel(receipt.durationMinutes));
  const doors = receipt.time ? receipt.time.toLowerCase().replace(/\s+/g, '') : null;
  const hero = peak ?? duration ?? doors ?? '—';
  const kicker = peak ? 'the night peaked at' : duration ? 'on the clock for' : 'doors opened at';
  // "11pm" is set as a giant "11" with a smaller "pm" beside it, so the number carries the card.
  const split = /^(\d{1,2})(am|pm)$/.exec(hero);
  const digits = split ? split[1] : hero;
  const suffix = split ? split[2] : '';
  const share = peakCount && total && peakCount <= total ? Math.round((peakCount / total) * 100) : 0;
  const line = timeline(receipt);
  const title = titleOf(receipt);
  const host = name(receipt.host);
  const stats = coreStats(receipt);

  // Every block around the hero is measured first; the hero takes the height that is left.
  const top = story ? 32 : 24;
  const bottom = story ? 28 : 18;
  const lead = story ? 28 : 12;
  const kickerSize = story ? 20 : 17;
  const kickerLine = kickerSize * 1.36;
  const statSize = story ? 46 : 34;
  const statLabelSize = story ? 16 : 14;
  const statLabelLine = statLabelSize * 1.3;
  const peakH = peakCount ? Math.max(statSize * 1.1, statLabelLine * (share ? 2 : 1)) : 0;
  // The four stats, two to a row.
  const colGap = story ? 16 : 12;
  const rowGap = story ? 14 : 8;
  const cellW = (INNER - colGap) / 2;
  const cellLabel = story ? 12 : 10.5;
  const cellLabelLine = cellLabel * 1.38;
  const cells = stats.map((stat) => {
    // The grid's height is free (the hero gives way), so in Story a long name may take a
    // third line rather than shrink further. Post keeps two: its hero needs the room.
    const value = fit(stat.value, cellW, { max: story ? 26 : 19, min: story ? 13 : 11, lines: stat.numeric ? 1 : story ? 3 : 2, tracking: -0.02 });
    return { stat, value, line: value.size * 1.15 };
  });
  const gridRows = Array.from({ length: Math.ceil(cells.length / 2) }, (_, i) => cells.slice(i * 2, i * 2 + 2));
  const rowHeight = (row: typeof cells) => Math.max(...row.map((cell) => cell.value.lines.length * cell.line)) + cellLabelLine;
  const gridTop = story ? 18 : 10;
  const gridH = gridTop + gridRows.reduce((sum, row) => sum + rowHeight(row), 0) + rowGap * (gridRows.length - 1);
  const bandTextSize = story ? 13 : 11.5;
  const bandTextLine = bandTextSize * 1.36;
  const bandH = line ? (story ? 16 : 10) + bandTextLine + stripGeometry(story).height + (story ? 8 : 4) : 0;
  const heading = fit(title, INNER, { max: story ? 18 : 15, min: 11, lines: 1, tracking: -0.02 });
  const headingLine = heading.size * 1.24;
  const hostSize = host ? fit(`hosted by ${host}`, INNER, { max: story ? 12 : 11, min: 8, lines: 1 }).size : 0;
  const hostLine = hostSize * 1.36;
  const footH = (story ? 16 : 10) + headingLine + (host ? 2 + hostLine : 0);
  // A few points of slack so the flexible gap above the band never quite closes.
  const room = H - top - 19 - lead - kickerLine - peakH - gridH - bandH - footH - bottom - (story ? 10 : 4);
  const heroMax = story ? 190 : 140;
  const suffixRoom = suffix ? measure(suffix, heroMax * SUFFIX) + 6 : 0;
  // The hero line is 1.12em tall and pulled up 0.04em; the peak stat below it is pulled up another 0.04em.
  const heroSize = Math.max(44, Math.min(displaySize(digits, INNER + 4 - suffixRoom, heroMax, 56), room / (1.08 - (peakCount ? 0.04 : 0))));
  const suffixSize = heroSize * SUFFIX;
  const statLabel = `${peakCount === 1 ? 'drink in that one hour' : 'drinks in that one hour'}${share ? `\n${share}% of the whole night` : ''}`;
  const label = `${title}, ${dateLine(receipt)}. ${kicker} ${hero}.${peakCount ? ` ${peakCount} ${peakCount === 1 ? 'drink' : 'drinks'} in that one hour.` : ''}${share ? ` ${share}% of the night's drinks.` : ''} ${stats.map((stat) => `${stat.label}: ${stat.value}`).join('. ')}.`;

  return <PosterRoot width={width} format={format} background={C.field} posterRef={posterRef} onLayout={onLayout} label={label}>
    <Shapes width={width} format={format}>
      <Circle cx={story ? 300 : 306} cy={story ? 150 : 104} r={story ? 176 : 130} fill={C.deep} />
    </Shapes>

    <View style={{ flex: 1, paddingTop: top * s, paddingBottom: bottom * s }}>
      <View style={[styles.header, { paddingHorizontal: PAD * s, columnGap: 12 * s }]}>
        <Wordmark s={s} color={C.cream} />
        <T numberOfLines={1} style={[styles.small, { flexShrink: 1, textAlign: 'right', fontSize: 11 * s, lineHeight: 19 * s, letterSpacing: 0.2 * s }]}>{dateLine(receipt)}</T>
      </View>

      <View style={{ paddingHorizontal: PAD * s, marginTop: lead * s }}>
        <T style={[styles.kicker, { fontSize: kickerSize * s, lineHeight: kickerLine * s, letterSpacing: -0.2 * s }]}>{kicker}</T>
        <View style={[styles.heroRow, { columnGap: 6 * s, marginLeft: -heroSize * 0.04 * s, marginTop: -heroSize * 0.04 * s }]}>
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.hero, split && styles.figures, styles.shrink, display(heroSize, s, 1.12), inkSafe(digits, heroSize * s, heroSize * 1.12 * s), { paddingRight: heroSize * 0.05 * s, marginRight: -heroSize * 0.05 * s }]}>{digits}</T>
          {/* Bottoms align in the row; lift the suffix so both sit on one baseline (0.177em of line box below it). */}
          {suffix ? <T numberOfLines={1} style={[styles.hero, display(suffixSize, s, 1.12, -0.03), inkSafe(suffix, suffixSize * s, suffixSize * 1.12 * s, 0, 0.177 * (heroSize - suffixSize) * s)]}>{suffix}</T> : null}
        </View>
        {peakCount ? <View style={[styles.stat, { columnGap: 8 * s, marginTop: -heroSize * 0.04 * s }]}>
          <T numberOfLines={1} style={[styles.statNumber, display(statSize, s, 1.1, -0.04), inkSafe(grouped(peakCount), statSize * s, statSize * 1.1 * s)]}>{grouped(peakCount)}</T>
          <T numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.statLabel, { fontSize: statLabelSize * s, lineHeight: statLabelLine * s }, inkSafe(statLabel, statLabelSize * s, statLabelLine * s)]}>{statLabel}</T>
        </View> : null}

        {/* The night in four numbers: drinks, litres, alcohol of the night, top bartender. */}
        <View style={{ marginTop: gridTop * s, rowGap: rowGap * s }}>
          {gridRows.map((row, r) => <View key={r} style={[styles.gridRow, { columnGap: colGap * s }]}>
            {row.map(({ stat, value, line: valueLine }) => <View key={stat.key} style={{ width: cellW * s }}>
              <T numberOfLines={value.lines.length} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.cellValue, stat.numeric && styles.figures, display(value.size, s, 1.15, -0.02), inkSafe(stat.value, value.size * s, valueLine * s)]}>{value.lines.join('\n')}</T>
              <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.cellLabel, { fontSize: cellLabel * s, lineHeight: cellLabelLine * s }]}>{stat.label}</T>
            </View>)}
          </View>)}
        </View>
      </View>

      <View style={styles.fill} />

      {line ? <View style={[styles.band, { paddingTop: (story ? 16 : 10) * s, paddingBottom: (story ? 8 : 4) * s }]}>
        <View style={[styles.header, { paddingHorizontal: PAD * s, columnGap: 12 * s }]}>
          <T numberOfLines={1} style={[styles.bandText, { flexShrink: 1, fontSize: bandTextSize * s, lineHeight: bandTextLine * s }]}>{doors ? `doors ${doors}` : 'hour by hour'}</T>
          {duration ? <T numberOfLines={1} style={[styles.bandText, { fontSize: bandTextSize * s, lineHeight: bandTextLine * s }]}>{duration} on the clock</T> : null}
        </View>
        <Strip s={s} line={line} story={story} />
      </View> : null}

      <View style={{ paddingHorizontal: PAD * s, marginTop: (story ? 16 : 10) * s }}>
        <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.title, display(heading.size, s, 1.24, -0.02), inkSafe(title, heading.size * s, headingLine * s)]}>{heading.lines[0]}</T>
        {host ? <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.small, { marginTop: 2 * s, fontSize: hostSize * s, lineHeight: hostLine * s }]}>hosted by {host}</T> : null}
      </View>
    </View>
  </PosterRoot>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  small: { color: C.cream, fontFamily: fonts.semibold },
  kicker: { color: C.cream, fontFamily: fonts.bold },
  hero: { color: C.butter },
  heroRow: { flexDirection: 'row', alignItems: 'flex-end' },
  figures: { fontVariant: ['tabular-nums'] },
  shrink: { flexShrink: 1 },
  title: { color: C.cream },
  stat: { flexDirection: 'row', alignItems: 'center' },
  statNumber: { color: C.butter, fontVariant: ['tabular-nums'] },
  statLabel: { color: C.cream, fontFamily: fonts.bold, flexShrink: 1 },
  gridRow: { flexDirection: 'row', alignItems: 'flex-start' },
  cellValue: { color: C.cream },
  cellLabel: { color: C.butter, fontFamily: fonts.bold },
  fill: { flex: 1 },
  band: { backgroundColor: C.butter },
  bandText: { color: C.ink, fontFamily: fonts.bold },
  tick: { color: C.ink, fontFamily: fonts.bold, textAlign: 'center' },
});
