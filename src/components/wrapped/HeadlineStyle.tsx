import { StyleSheet, View } from 'react-native';
import {
  accent, colors, count, facts, fit, fonts, grouped, LOGICAL_WIDTH, PosterRoot, quip, T, titleOf,
  type WrappedStyleComponentProps,
} from './shared';

/**
 * "Headline": typographic and loud, in the spirit of an annual-recap card. The
 * night's total is set as large as the canvas allows in one vermilion accent;
 * everything else is quiet ink on warm paper, in a strict two-column grid.
 */

const PAPER = colors.surface;
const HOT = accent.vermilion;
const PAD = 24;
const INNER = LOGICAL_WIDTH - PAD * 2;
const TRACK = -0.055;

/** Manrope ExtraBold tabular figures measure 0.62em, a comma 0.32em (measured). */
function heroSize(text: string, width: number, max: number) {
  let em = 0;
  for (const char of text) em += /[0-9]/.test(char) ? 0.625 : 0.33;
  return Math.min(max, width / (em + TRACK * text.length));
}

export function HeadlineStyle({ width, format, receipt, posterRef, onLayout }: WrappedStyleComponentProps) {
  const u = width / LOGICAL_WIDTH;
  const s = (v: number) => v * u;
  const story = format === 'story';
  const total = count(receipt.total);
  const totalText = grouped(total);
  const title = titleOf(receipt);
  const heading = fit(title, INNER, { max: story ? 32 : 27, min: 17, lines: 2, tracking: -0.02 });
  const hero = heroSize(totalText, INNER - 4, story ? 250 : 184);
  const cells = facts(receipt).slice(0, story ? 6 : 4);
  const line = quip(receipt);
  const label = `${title}, ${receipt.date}. ${totalText} drinks poured. ${cells.map((c) => `${c.label}: ${c.value}`).join('. ')}. ${line}`;

  return <PosterRoot width={width} format={format} background={PAPER} posterRef={posterRef} onLayout={onLayout} label={label}>
    <View style={{ flex: 1, paddingHorizontal: s(PAD), paddingTop: s(story ? 34 : 24), paddingBottom: s(story ? 30 : 22) }}>
      <View style={[styles.top, { columnGap: s(12) }]}>
        <T style={[styles.brand, { fontSize: s(13), lineHeight: s(16), letterSpacing: s(-0.2) }]}>drink2 wrapped</T>
        <T numberOfLines={1} style={[styles.date, { fontSize: s(9.5), lineHeight: s(16), letterSpacing: s(1.2) }]}>{receipt.stampDate || receipt.date}</T>
      </View>

      <T numberOfLines={2} style={[styles.title, { marginTop: s(story ? 26 : 16), fontSize: s(heading.size), lineHeight: s(heading.size * 1.08), letterSpacing: s(heading.size * -0.02) }]}>{heading.lines.join('\n')}</T>

      <View style={[styles.heroWrap, { justifyContent: story ? 'center' : 'flex-end', paddingTop: s(story ? 0 : 10), paddingBottom: s(story ? 8 : 16) }]}>
        <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[styles.hero, { fontSize: s(hero), lineHeight: s(hero * 0.98), letterSpacing: s(hero * TRACK), marginLeft: s(-hero * 0.04) }]}>{totalText}</T>
        <T style={[styles.unit, { marginTop: s(story ? 6 : 2),  fontSize: s(story ? 24 : 20), lineHeight: s(story ? 28 : 24), letterSpacing: s(-0.4) }]}>{total === 1 ? 'drink poured' : 'drinks poured'}</T>
        <T numberOfLines={1} style={[styles.quip, { marginTop: s(4), fontSize: s(story ? 13.5 : 12), lineHeight: s(story ? 18 : 16) }]}>{line}</T>
      </View>

      <View style={[styles.grid, { borderTopWidth: s(1.5), paddingTop: s(story ? 16 : 12), columnGap: s(16), rowGap: s(story ? 16 : 11) }]}>
        {cells.map((cell) => <View key={cell.key} style={{ width: s((INNER - 16) / 2) }}>
          <T numberOfLines={1} style={[styles.cellLabel, { fontSize: s(9.5), lineHeight: s(12), letterSpacing: s(1.1) }]}>{cell.label.toUpperCase()}</T>
          <T numberOfLines={1} style={[styles.cellValue, { marginTop: s(3), fontSize: s(story ? 18 : 16), lineHeight: s(story ? 23 : 20), letterSpacing: s(-0.2) }]}>{cell.value}</T>
        </View>)}
      </View>
    </View>
  </PosterRoot>;
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', },
  brand: { color: colors.ink, fontFamily: fonts.extraBold },
  date: { color: colors.muted, fontFamily: fonts.semibold, flexShrink: 1 },
  title: { color: colors.ink, fontFamily: fonts.extraBold },
  heroWrap: { flex: 1 },
  hero: { color: HOT, fontFamily: fonts.extraBold, fontVariant: ['tabular-nums'] },
  unit: { color: colors.ink, fontFamily: fonts.extraBold },
  quip: { color: colors.muted, fontFamily: fonts.semibold },
  grid: { flexDirection: 'row', flexWrap: 'wrap', borderTopColor: colors.ink },
  cellLabel: { color: colors.muted, fontFamily: fonts.semibold },
  cellValue: { color: colors.ink, fontFamily: fonts.extraBold },
});
