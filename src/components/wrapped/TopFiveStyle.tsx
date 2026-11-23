import { StyleSheet, View } from 'react-native';
import { Circle } from 'react-native-svg';
import { canvas, coreStats, dateLine, display, displaySize, grouped, INNER, PAD, palette, ranked, Shapes, Wordmark } from './kit';
import { fit, fonts, inkSafe, measure, PosterRoot, T, titleOf, type WrappedStyleComponentProps } from './shared';

/**
 * "Top 5": the night's number ones, ranked by the drinks behind each, as a big
 * numbered list. Acid lime field, deep purple type, a purple disc bleeding off the
 * top-right corner, a scoreboard of drinks poured and litres above the list, and the
 * number one row set as a full-bleed purple band.
 */

const C = palette.top;

export function TopFiveStyle({ width, format, receipt, posterRef, onLayout }: WrappedStyleComponentProps) {
  const { s, story } = canvas(width, format);
  const items = ranked(receipt).slice(0, 5);
  const title = titleOf(receipt);
  const row = story ? 58 : 42;
  const rankW = story ? 48 : 36;
  const rankSize = story ? 50 : 36;
  const valueMax = story ? 25 : 19;
  const valueMin = story ? 13 : 11.5;
  const countMax = story ? 30 : 22;
  const gap = story ? 14 : 10;
  const labelSize = story ? 13 : 11;
  const labelLine = labelSize * 1.34;
  const headSize = story ? 46 : 28;
  const sub = fit(`ranked by drinks · ${title}`, INNER, { max: story ? 13.5 : 12, min: 10, lines: 2 });
  const subLine = sub.size * 1.34;
  // Scoreboard: drinks poured and litres side by side, figures fitted to their half.
  const board = coreStats(receipt).filter((stat) => stat.key === 'total' || stat.key === 'litres');
  const cellGap = story ? 18 : 14;
  const cellW = (INNER - cellGap * (board.length - 1)) / board.length;
  const boardMax = story ? 40 : 28;
  const boardLabel = story ? 13 : 11;
  const label = `Top of the night, ${title}, ${dateLine(receipt)}. ${board.map((stat) => `${stat.value} ${stat.label}`).join(', ')}. ${items.map((item, i) => `${i + 1}. ${item.label}: ${item.value}${item.count ? `, ${item.count} ${item.count === 1 ? 'drink' : 'drinks'}` : ''}`).join('. ')}.`;

  return <PosterRoot width={width} format={format} background={C.field} posterRef={posterRef} onLayout={onLayout} label={label}>
    <Shapes width={width} format={format}>
      <Circle cx={story ? 330 : 334} cy={story ? 26 : 22} r={story ? 124 : 96} fill={C.ink} />
    </Shapes>

    <View style={{ flex: 1, paddingHorizontal: PAD * s, paddingTop: (story ? 32 : 24) * s, paddingBottom: (story ? 28 : 16) * s }}>
      <View style={[styles.header, { columnGap: 12 * s }]}>
        <Wordmark s={s} color={C.ink} />
        <T numberOfLines={1} style={[styles.date, { fontSize: 11 * s, lineHeight: 19 * s, letterSpacing: 0.2 * s }]}>{dateLine(receipt)}</T>
      </View>
      <T style={[styles.ink, display(headSize, s, 1.06, -0.045), inkSafe('top of the night', headSize * s, headSize * 1.06 * s, (story ? 22 : 12) * s)]}>{'top of\nthe night'}</T>
      <T numberOfLines={sub.lines.length} style={[styles.sub, { fontSize: sub.size * s, lineHeight: subLine * s }, inkSafe(sub.lines.join(' '), sub.size * s, subLine * s, (story ? 8 : 5) * s)]}>{sub.lines.join('\n')}</T>

      <View style={[styles.board, { columnGap: cellGap * s, marginTop: (story ? 16 : 10) * s }]}>
        {board.map((stat, i) => {
          const size = displaySize(stat.value, cellW - (i ? cellGap + 2 : 0), boardMax, 16, -0.04);
          return <View key={stat.key} style={[styles.cell, i > 0 && [styles.cellRule, { borderLeftWidth: 1.5 * s, paddingLeft: cellGap * s }]]}>
            <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[styles.ink, styles.figures, display(size, s, 1.1, -0.04), inkSafe(stat.value, size * s, size * 1.1 * s), { paddingRight: size * 0.04 * s }]}>{stat.value}</T>
            <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.sub, { fontSize: boardLabel * s, lineHeight: boardLabel * 1.36 * s }]}>{stat.label}</T>
          </View>;
        })}
      </View>

      <View style={[styles.list, { paddingTop: (story ? 16 : 10) * s }]}>
        {items.length ? items.map((item, i) => {
          const first = i === 0;
          const tint = first ? C.field : C.ink;
          const countText = item.count ? grouped(item.count) : '';
          const countSize = countText ? displaySize(countText, 80, countMax, 14) : 0;
          const countW = countText ? measure(countText, countSize, countSize * -0.03) + gap : 0;
          const valueW = INNER - rankW - gap - countW;
          // One big line, or two smaller ones; either way the value and its label sit inside the row.
          const value = fit(item.value, valueW, { max: valueMax, min: valueMin, lines: 2, tracking: -0.02, height: row - labelLine - 2, leading: 1.15 });
          const valueLine = value.size * 1.15;
          return <View key={item.key} style={[styles.row, {
            height: row * s,
            columnGap: gap * s,
            borderTopWidth: !first && i > 1 ? 1.5 * s : 0,
          }, first && [styles.firstRow, { marginHorizontal: -PAD * s, paddingHorizontal: PAD * s }]]}>
            <T numberOfLines={1} style={[display(rankSize, s, 1.1, -0.04), styles.figures, { width: rankW * s, color: tint }]}>{i + 1}</T>
            <View style={styles.copy}>
              <T numberOfLines={value.lines.length} adjustsFontSizeToFit minimumFontScale={0.75} style={[display(value.size, s, 1.15, -0.02), inkSafe(item.value, value.size * s, valueLine * s), { color: tint }]}>{value.lines.join('\n')}</T>
              <T numberOfLines={1} style={[styles.label, { color: first ? C.field : C.soft, fontSize: labelSize * s, lineHeight: labelLine * s }]}>{item.label}</T>
            </View>
            {countText ? <T numberOfLines={1} style={[display(countSize, s, 1.15, -0.03), styles.figures, { color: tint }]}>{countText}</T> : null}
          </View>;
        }) : <T style={[styles.sub, { fontSize: (story ? 15 : 13) * s, lineHeight: (story ? 21 : 18) * s }]}>the board fills up as the night does.</T>}
      </View>
    </View>
  </PosterRoot>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  date: { color: C.field, fontFamily: fonts.bold, flexShrink: 1, textAlign: 'right' },
  ink: { color: C.ink },
  sub: { color: C.soft, fontFamily: fonts.semibold },
  board: { flexDirection: 'row' },
  cell: { flex: 1, minWidth: 0 },
  cellRule: { borderLeftColor: C.ink },
  list: { flex: 1, justifyContent: 'flex-end' },
  row: { flexDirection: 'row', alignItems: 'center', borderTopColor: C.ink },
  firstRow: { backgroundColor: C.ink },
  copy: { flex: 1, minWidth: 0, justifyContent: 'center' },
  label: { fontFamily: fonts.semibold },
  figures: { fontVariant: ['tabular-nums'] },
});
