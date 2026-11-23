import { StyleSheet, View } from 'react-native';
import { Circle, Path } from 'react-native-svg';
import { canvas, coreStats, dateLine, display, INNER, PAD, palette, Shapes, Wordmark } from './kit';
import { fit, fonts, inkSafe, PosterRoot, T, titleOf, type WrappedStyleComponentProps } from './shared';

/**
 * "In Colour": your night in colour. A cream header, then full-bleed stacked bands
 * in tangerine, pink, berry and oxblood, one stat per band at display size: drinks
 * poured, litres, alcohol of the night, top bartender. The tangerine band rises into
 * the header as a half-disc; a pink disc bleeds off the bottom corner.
 */

const C = palette.colour;
type Tone = { field: string; value: string; label: string };
const TANGERINE: Tone = { field: C.tangerine, value: C.oxblood, label: C.oxblood };
const PINK: Tone = { field: C.pink, value: C.oxblood, label: C.oxblood };
const BERRY: Tone = { field: C.berry, value: C.cream, label: C.pink };
const OXBLOOD: Tone = { field: C.oxblood, value: C.pink, label: C.cream };

export function InColourStyle({ width, format, receipt, posterRef, onLayout }: WrappedStyleComponentProps) {
  const { s, H, story } = canvas(width, format);
  const header = story ? 214 : 154;
  const stats = coreStats(receipt);
  const tones = stats.length >= 4 ? [TANGERINE, PINK, BERRY, OXBLOOD] : [TANGERINE, PINK, OXBLOOD];
  const bandH = (H - header) / stats.length;
  const rise = story ? 92 : 70;
  const corner = story ? 84 : 64;
  const labelSize = story ? 14 : 12;
  const labelLine = labelSize * 1.34;
  const inset = story ? 10 : 6;
  const title = titleOf(receipt);
  // The title stops short of the half-disc; a long one shrinks, then takes a second line.
  const titleW = 318 - rise - PAD - 10;
  const headSize = story ? 42 : 32;
  const headTop = story ? 24 : 10;
  const subGap = story ? 10 : 4;
  // Whatever the header has left under the heading.
  const subRoom = header - (story ? 32 : 24) - 19 - headTop - 2 * headSize * 1.06 - subGap - 2;
  const sub = fit(title, titleW, { max: story ? 14 : 12, min: story ? 10 : 9.5, lines: 2, height: subRoom, leading: 1.34 });
  const subLine = sub.size * 1.34;
  const label = `Your night in colour. ${title}, ${dateLine(receipt)}. ${stats.map((stat) => `${stat.label}: ${stat.value}`).join('. ')}.`;

  return <PosterRoot width={width} format={format} background={C.cream} posterRef={posterRef} onLayout={onLayout} label={label}>
    <View style={[styles.header, { height: header * s, paddingHorizontal: PAD * s, paddingTop: (story ? 32 : 24) * s }]}>
      <View style={[styles.top, { columnGap: 12 * s }]}>
        <Wordmark s={s} color={C.oxblood} />
        <T numberOfLines={1} style={[styles.date, { fontSize: 11 * s, lineHeight: 19 * s, letterSpacing: 0.2 * s }]}>{dateLine(receipt)}</T>
      </View>
      <T style={[styles.ink, display(headSize, s, 1.06, -0.045), inkSafe('your night in colour', headSize * s, headSize * 1.06 * s, headTop * s)]}>{'your night\nin colour'}</T>
      <T numberOfLines={sub.lines.length} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.title, { maxWidth: titleW * s, fontSize: sub.size * s, lineHeight: subLine * s }, inkSafe(title, sub.size * s, subLine * s, subGap * s)]}>{sub.lines.join('\n')}</T>
    </View>

    {stats.map((stat, i) => {
      const tone = tones[i];
      const last = i === stats.length - 1;
      // The last band shares its bottom-right corner with the disc, so its copy stops short of it.
      const room = last ? INNER - corner * 0.7 : INNER;
      const tracking = stat.numeric ? -0.05 : -0.03;
      const max = Math.min(story ? 76 : 58, bandH * 0.56);
      // Figures stay on one line; names may take two, as long as the band still holds them and the label.
      const value = fit(stat.value, room, { max, min: story ? 17 : 14, lines: stat.numeric ? 1 : 2, tracking, height: bandH - labelLine - inset * 2, leading: 1.12 });
      const line = value.size * 1.12;
      return <View key={stat.key} style={[styles.band, { height: bandH * s, backgroundColor: tone.field, paddingHorizontal: PAD * s }]}>
        <T numberOfLines={value.lines.length} adjustsFontSizeToFit minimumFontScale={0.7} style={[display(value.size, s, 1.12, tracking), stat.numeric && styles.figures, inkSafe(stat.value, value.size * s, line * s), { maxWidth: room * s, color: tone.value, marginLeft: -value.size * 0.03 * s, paddingRight: value.size * -tracking * s }]}>{value.lines.join('\n')}</T>
        <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.label, { maxWidth: room * s, color: tone.label, fontSize: labelSize * s, lineHeight: labelLine * s }]}>{stat.label}</T>
      </View>;
    })}

    <Shapes width={width} format={format}>
      <Path d={`M${318 - rise} ${header} A${rise} ${rise} 0 0 1 ${318 + rise} ${header} Z`} fill={C.tangerine} />
      <Circle cx={360} cy={H} r={corner} fill={C.pink} />
    </Shapes>
  </PosterRoot>;
}

const styles = StyleSheet.create({
  header: { backgroundColor: C.cream },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  date: { color: C.oxblood, fontFamily: fonts.bold, flexShrink: 1, textAlign: 'right' },
  ink: { color: C.oxblood },
  title: { color: C.oxblood, fontFamily: fonts.semibold },
  band: { justifyContent: 'center' },
  label: { fontFamily: fonts.bold },
  figures: { fontVariant: ['tabular-nums'] },
});
