import { StyleSheet, View } from 'react-native';
import { Circle, Path } from 'react-native-svg';
import { canvas, coreStats, count, dateLine, display, displaySize, grouped, INNER, PAD, palette, Shapes, Wordmark } from './kit';
import { fit, fonts, inkSafe, PosterRoot, T, titleOf, type WrappedStyleComponentProps } from './shared';

/**
 * "Big Number": the night's total as the hero. Electric blue field, a hot pink disc
 * bleeding off the top-right corner, the total in giant tight cream figures, and a
 * pink stat band at the foot: litres, alcohol of the night and top bartender, one
 * per row, with the event name underneath.
 */

const C = palette.number;

export function BigNumberStyle({ width, format, receipt, posterRef, onLayout }: WrappedStyleComponentProps) {
  const { s, H, story } = canvas(width, format);
  const total = count(receipt.total);
  const totalText = grouped(total);
  const title = titleOf(receipt);
  const stats = coreStats(receipt).filter((stat) => stat.key !== 'total');

  // Stat band, measured up front so the hero can take whatever height is left.
  const labelSize = story ? 12 : 10.5;
  const labelLine = labelSize * 1.38;
  const rowPad = story ? 9 : 5.5;
  const rule = 1.5;
  const rows = stats.map((stat, i) => {
    const value = fit(stat.value, INNER, { max: story ? 26 : 20, min: 12, lines: 2, tracking: -0.02 });
    const line = value.size * 1.16;
    return { stat, value, line, height: labelLine + value.lines.length * line + rowPad * 2 + (i ? rule : 0) };
  });
  const heading = fit(title, INNER, { max: story ? 15 : 12.5, min: 10, lines: 2, tracking: -0.01 });
  const headingLine = heading.size * 1.32;
  const bandTop = story ? 14 : 8;
  const bandBottom = story ? 22 : 14;
  const titleGap = story ? 10 : 6;
  const band = bandTop + rows.reduce((sum, row) => sum + row.height, 0) + titleGap + heading.lines.length * headingLine + bandBottom;

  // Blue field: header, kicker, hero, unit. The hero gets the height that remains.
  const top = story ? 30 : 24;
  const bottom = story ? 16 : 10;
  const kickerSize = story ? 20 : 17;
  const kickerLine = kickerSize * 1.36;
  const unitSize = story ? 50 : 38;
  const unitLine = unitSize * 1.08;
  const unitLift = story ? 8 : 6;
  const room = H - band - top - 19 - (story ? 18 : 8) - kickerLine - (unitLine - unitLift) - bottom;
  const hero = Math.max(40, Math.min(displaySize(totalText, INNER + 6, story ? 250 : 176, 56), room / 0.98));
  const sun = story ? 40 : 30;
  const label = `${title}, ${dateLine(receipt)}. The bar poured ${totalText} ${total === 1 ? 'drink' : 'drinks'}. ${stats.map((stat) => `${stat.label}: ${stat.value}`).join('. ')}.`;

  return <PosterRoot width={width} format={format} background={C.field} posterRef={posterRef} onLayout={onLayout} label={label}>
    <Shapes width={width} format={format}>
      <Circle cx={story ? 318 : 322} cy={story ? 60 : 52} r={story ? 150 : 124} fill={C.shape} />
      {/* A cream half-disc sitting on the band: the one deliberate overlap. */}
      <Path d={`M${300 - sun} ${H - band} A${sun} ${sun} 0 0 1 ${300 + sun} ${H - band} Z`} fill={C.type} />
    </Shapes>

    <View style={{ height: (H - band) * s, paddingHorizontal: PAD * s, paddingTop: top * s, paddingBottom: bottom * s }}>
      <View style={[styles.header, { columnGap: 12 * s }]}>
        <Wordmark s={s} color={C.type} />
        <T numberOfLines={1} style={[styles.date, { fontSize: 11 * s, lineHeight: 19 * s, letterSpacing: 0.2 * s }]}>{dateLine(receipt)}</T>
      </View>
      <View style={styles.fill} />
      <T style={[styles.kicker, { fontSize: kickerSize * s, lineHeight: kickerLine * s, letterSpacing: -0.2 * s }]}>the bar poured</T>
      <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.hero, display(hero, s, 1.0), inkSafe(totalText, hero * s, hero * s, -hero * 0.02 * s), { marginLeft: -hero * 0.045 * s, paddingRight: hero * 0.05 * s }]}>{totalText}</T>
      <T style={[styles.unit, display(unitSize, s, 1.08, -0.04), { marginTop: -unitLift * s }]}>{total === 1 ? 'drink.' : 'drinks.'}</T>
    </View>

    <View style={[styles.band, { height: band * s, paddingHorizontal: PAD * s, paddingTop: bandTop * s, paddingBottom: bandBottom * s }]}>
      {rows.map(({ stat, value, line }, i) => <View key={stat.key} style={[styles.row, { paddingVertical: rowPad * s, borderTopWidth: i ? rule * s : 0 }]}>
        <T numberOfLines={1} style={[styles.label, { fontSize: labelSize * s, lineHeight: labelLine * s }]}>{stat.label}</T>
        <T numberOfLines={value.lines.length} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.value, stat.numeric && styles.figures, display(value.size, s, 1.16, -0.02), inkSafe(stat.value, value.size * s, line * s)]}>{value.lines.join('\n')}</T>
      </View>)}
      <View style={styles.fill} />
      <T numberOfLines={heading.lines.length} style={[styles.title, { fontSize: heading.size * s, lineHeight: headingLine * s, letterSpacing: -0.01 * heading.size * s }, inkSafe(title, heading.size * s, headingLine * s)]}>{heading.lines.join('\n')}</T>
    </View>
  </PosterRoot>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  date: { color: C.field, fontFamily: fonts.bold, flexShrink: 1, textAlign: 'right' },
  fill: { flex: 1 },
  kicker: { color: C.type, fontFamily: fonts.bold },
  hero: { color: C.type, fontVariant: ['tabular-nums'] },
  unit: { color: C.shape },
  band: { backgroundColor: C.shape },
  row: { borderTopColor: C.field },
  label: { color: C.field, fontFamily: fonts.semibold },
  value: { color: C.field },
  figures: { fontVariant: ['tabular-nums'] },
  title: { color: C.field, fontFamily: fonts.bold },
});
