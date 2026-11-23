import { StyleSheet, View } from 'react-native';
import Svg, { Ellipse, Path } from 'react-native-svg';
import { count, fonts, litresText, LOGICAL_WIDTH, name, PosterRoot, T, type WrappedData, type WrappedStyleComponentProps } from './shared';

/**
 * "Classic": the original drink2 Wrapped card from release 1.1.0, ported to the
 * style registry. Same cream paper, sage ink, watercolour glass, big total and
 * three highlight rows. Post is the original 4:5 card; Story keeps every
 * proportion and spends the extra height on a taller illustration and a fourth row.
 * The litres of drink poured sit under the total, in the same quiet label type.
 */

type Highlight = { label: string; value: string | null; count: number };

const PAPER = '#FCFBF7';

/** The 1.1.0 date line: "22 November 2026". Built from the receipt's "SAT 22 NOV 2026". */
const MONTHS: Record<string, string> = {
  JAN: 'January', FEB: 'February', MAR: 'March', APR: 'April', MAY: 'May', JUN: 'June',
  JUL: 'July', AUG: 'August', SEP: 'September', OCT: 'October', NOV: 'November', DEC: 'December',
};
function longDate(stampDate: string) {
  const [day, month, year] = stampDate.trim().split(/\s+/);
  const full = MONTHS[(month ?? '').slice(0, 3).toUpperCase()];
  return full && day && year ? `${Number(day)} ${full} ${year}` : stampDate;
}

function highlights(r: WrappedData, story: boolean): Highlight[] {
  const list: Highlight[] = [
    { label: 'HIGHEST DRINKER', value: name(r.topDrinker), count: count(r.topDrinkerCount) },
    { label: 'TOP BARTENDER', value: name(r.server), count: count(r.topBartenderCount) },
    { label: 'ALCO OF THE NIGHT', value: name(r.topSpirit), count: count(r.topSpiritCount) },
  ];
  if (story) list.push({ label: 'DRINK OF THE NIGHT', value: name(r.topDrink), count: count(r.topDrinkCount) });
  return list;
}

/** The original watercolour glass on its three washes, verbatim from 1.1.0. */
function Illustration() {
  return <Svg accessible={false} width="100%" height="100%" viewBox="0 0 310 160" preserveAspectRatio="xMaxYMid meet" style={StyleSheet.absoluteFill}>
    <Path d="M216 5C258 -7 304 8 306 63C310 111 288 133 246 123C202 114 183 28 216 5Z" fill="#F1D8CD" />
    <Path d="M10 127C44 109 76 117 115 133C164 153 188 126 226 117C267 105 302 126 304 142C300 160 257 155 227 150C183 141 154 144 111 153C68 165 15 153 8 142Q3 134 10 127Z" fill="#E8E0F1" />
    <Path d="M146 146C177 126 220 126 254 135C278 143 299 148 295 155C270 163 226 153 191 157C164 162 133 157 146 146Z" fill="#D6E9E0" />
    <Ellipse cx={254} cy={119} rx={33} ry={5} fill="#567D6D13" />
    <Path d="M223 17H285L278 94Q276 112 254 112Q232 112 230 94Z" fill="#FCFCF3" stroke="#72867B" strokeWidth={1.4} transform="rotate(9 254 65)" />
    <Path d="M227 59Q254 52 281 59L278 94Q276 106 254 106Q234 106 234 94Z" fill="#BED8CC" transform="rotate(9 254 65)" />
    <Path d="M239 48L255 45L259 61L242 64Z M254 76L270 71L276 87L260 93Z" fill="#F7FAF0" stroke="#96B3A3" strokeWidth={.8} transform="rotate(9 254 65)" />
    <Path d="M226 21Q254 25 282 21" fill="none" stroke="#B4BDB3" strokeWidth={1} transform="rotate(9 254 65)" />
  </Svg>;
}

export function ClassicStyle({ width, format, receipt, posterRef, onLayout }: WrappedStyleComponentProps) {
  const s = width / LOGICAL_WIDTH;
  const story = format === 'story';
  const total = count(receipt.total);
  const totalText = total.toLocaleString();
  const totalSize = Math.min(82, 310 / totalText.length);
  const title = receipt.title.replace(/\s+/g, ' ').trim() || 'Untitled night';
  const host = name(receipt.host) ?? 'Host';
  const date = longDate(receipt.stampDate || receipt.date);
  const rows = highlights(receipt, story);
  const art = story ? 214 : 132;
  const litres = litresText(receipt.litres);
  const litresLine = litres ? `${litres} of drink` : null;
  // Story centres the total block on the art; the litres line (17) makes it taller.
  const block = 120 + (litresLine ? 17 : 0);
  const description = `${title}. ${date}. ${totalText} ${total === 1 ? 'drink' : 'drinks'} served.${litresLine ? ` ${litresLine}.` : ''} ${rows.map((item) => `${item.label}: ${item.value || 'None yet'}${item.count ? `, ${item.count}` : ''}`).join('. ')}. Hosted by ${host}.`;

  return <PosterRoot width={width} format={format} background={PAPER} posterRef={posterRef} onLayout={onLayout} label={description}>
    <View style={{ flex: 1, padding: 20 * s, paddingTop: (story ? 28 : 20) * s, paddingBottom: (story ? 26 : 20) * s }}>
      <View style={[styles.header, { minHeight: 24 * s }]}>
        <T style={[styles.brand, { fontSize: 17 * s, lineHeight: 24 * s, letterSpacing: -.5 * s }]}>drink2</T>
        <T style={[styles.edition, { fontSize: 8 * s, letterSpacing: 1.8 * s }]}>WRAPPED</T>
      </View>

      <View style={{ marginTop: (story ? 22 : 8) * s, minHeight: 62 * s }}>
        <T numberOfLines={2} adjustsFontSizeToFit minimumFontScale={.7} style={[styles.title, { fontSize: 22 * s, lineHeight: 31 * s, letterSpacing: -.6 * s }]}>{title}</T>
        <T numberOfLines={1} style={[styles.date, { fontSize: 9 * s, lineHeight: 11 * s, marginTop: 3 * s }]}>{date}</T>
      </View>

      <View style={{ height: art * s, marginTop: (story ? 10 : 2) * s }}>
        <Illustration />
        <View style={{ position: 'absolute', left: 0, top: (story ? (art - block) / 2 : 2) * s, width: 194 * s }}>
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.4} style={[styles.total, { fontSize: totalSize * s, lineHeight: 96 * s, letterSpacing: -totalSize * .035 * s, paddingRight: totalSize * .035 * s }]}>{totalText}</T>
          <T style={[styles.totalLabel, { fontSize: 11 * s, lineHeight: 15 * s }]}>{total === 1 ? 'drink served' : 'drinks served'}</T>
          {litresLine ? <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.7} style={[styles.totalLabel, { fontSize: 11 * s, lineHeight: 15 * s, marginTop: 2 * s }]}>{litresLine}</T> : null}
        </View>
      </View>

      <View style={{ marginTop: (story ? 18 : 8) * s }}>
        {rows.map((item, index) => {
          const long = (item.value?.length ?? 0) > 24;
          return <View key={item.label} style={[styles.highlight, { columnGap: 14 * s, minHeight: (story ? 52 : 46) * s, paddingVertical: 4 * s, borderBottomWidth: index < rows.length - 1 ? Math.max(1, s * .9) : 0 }]}>
            <View style={styles.copy}>
              <T style={[styles.label, { fontSize: 7 * s, lineHeight: 10 * s, letterSpacing: .8 * s }]}>{item.label}</T>
              <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.5} style={[styles.value, { fontSize: (long ? 12 : 16) * s, lineHeight: (long ? 17 : 23) * s, marginTop: 3 * s }]}>{item.value || '—'}</T>
            </View>
            {item.count > 0 ? <T numberOfLines={1} adjustsFontSizeToFit style={[styles.count, { maxWidth: 70 * s, fontSize: Math.min(21, 90 / item.count.toLocaleString().length) * s }]}>{item.count.toLocaleString()}</T> : null}
          </View>;
        })}
      </View>

      <View style={[styles.footer, { paddingTop: 8 * s }]}>
        <T numberOfLines={1} style={[styles.host, { fontSize: 8 * s, lineHeight: 12 * s }]}>Hosted by {host}</T>
      </View>
    </View>
  </PosterRoot>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { color: '#27382E', fontFamily: fonts.bold },
  edition: { color: '#68766B', fontFamily: fonts.medium },
  title: { color: '#27382E', fontFamily: fonts.medium },
  date: { color: '#758075', fontFamily: fonts.regular },
  total: { color: '#294435', fontFamily: fonts.medium, fontVariant: ['tabular-nums'] },
  totalLabel: { color: '#526B59', fontFamily: fonts.medium },
  highlight: { flexDirection: 'row', alignItems: 'center', borderBottomColor: '#DFE3D9' },
  copy: { flex: 1, minWidth: 0 },
  label: { color: '#768073', fontFamily: fonts.medium },
  value: { color: '#2C3E31', fontFamily: fonts.medium },
  count: { color: '#6B786A', fontFamily: fonts.regular, fontVariant: ['tabular-nums'] },
  footer: { marginTop: 'auto' },
  host: { color: '#798174', fontFamily: fonts.regular },
});
