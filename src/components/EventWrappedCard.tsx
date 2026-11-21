import type { LayoutChangeEvent, ViewInstance } from 'react-native';
import type { Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Ellipse, Path } from 'react-native-svg';
import { fonts } from '../theme';

export type WrappedHighlight = { label: string; value: string | null; count: number };
export const WRAPPED_HEIGHT_RATIO = 1.25;
type Props = { width: number; title: string; date: string; hostName: string; total: number; highlights: WrappedHighlight[]; posterRef?: Ref<ViewInstance>; onLayout?: (event: LayoutChangeEvent) => void };

export function EventWrappedCard({ width, title, date, hostName, total, highlights, posterRef, onLayout }: Props) {
  const s = width / 360;
  const count = total.toLocaleString();
  const totalSize = Math.min(82, 310 / count.length);
  const text = { allowFontScaling: false } as const;
  const description = `${title}. ${date}. ${count} drinks served. ${highlights.map((item) => `${item.label}: ${item.value || 'None yet'}${item.count ? `, ${item.count}` : ''}`).join('. ')}. Hosted by ${hostName}.`;
  return <View ref={posterRef} onLayout={onLayout} collapsable={false} accessible accessibilityRole="image" accessibilityLabel={description} style={[styles.poster, { width, minHeight: width * WRAPPED_HEIGHT_RATIO, borderRadius: 24 * s, padding: 20 * s }]}>
    <View style={[styles.header, { minHeight: 24 * s }]}><Text {...text} style={[styles.brand, { fontSize: 17 * s, lineHeight: 24 * s }]}>drink2</Text><Text {...text} style={[styles.edition, { fontSize: 8 * s, letterSpacing: 1.8 * s }]}>WRAPPED</Text></View>
    <View style={{ marginTop: 8 * s, minHeight: 62 * s }}>
      <Text {...text} style={[styles.title, { fontSize: 22 * s, lineHeight: 31 * s }]}>{title}</Text>
      <Text {...text} style={[styles.date, { fontSize: 9 * s, lineHeight: 11 * s, marginTop: 3 * s }]}>{date}</Text>
    </View>
    <View style={{ height: 132 * s, marginTop: 2 * s }}>
      <Svg accessible={false} width="100%" height="100%" viewBox="0 0 310 160" preserveAspectRatio="xMaxYMid meet" style={StyleSheet.absoluteFill}>
        <Path d="M216 5C258 -7 304 8 306 63C310 111 288 133 246 123C202 114 183 28 216 5Z" fill="#F1D8CD" />
        <Path d="M10 127C44 109 76 117 115 133C164 153 188 126 226 117C267 105 302 126 304 142C300 160 257 155 227 150C183 141 154 144 111 153C68 165 15 153 8 142Q3 134 10 127Z" fill="#E8E0F1" />
        <Path d="M146 146C177 126 220 126 254 135C278 143 299 148 295 155C270 163 226 153 191 157C164 162 133 157 146 146Z" fill="#D6E9E0" />
        <Ellipse cx={254} cy={119} rx={33} ry={5} fill="#567D6D13" />
        <Path d="M223 17H285L278 94Q276 112 254 112Q232 112 230 94Z" fill="#FCFCF3" stroke="#72867B" strokeWidth={1.4} transform="rotate(9 254 65)" />
        <Path d="M227 59Q254 52 281 59L278 94Q276 106 254 106Q234 106 234 94Z" fill="#BED8CC" transform="rotate(9 254 65)" />
        <Path d="M239 48L255 45L259 61L242 64Z M254 76L270 71L276 87L260 93Z" fill="#F7FAF0" stroke="#96B3A3" strokeWidth={.8} transform="rotate(9 254 65)" />
        <Path d="M226 21Q254 25 282 21" fill="none" stroke="#B4BDB3" strokeWidth={1} transform="rotate(9 254 65)" />
      </Svg>
      <View style={{ position: 'absolute', left: 0, top: 2 * s, width: 194 * s }}>
        <Text {...text} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.4} style={[styles.total, { fontSize: totalSize * s, lineHeight: 96 * s, letterSpacing: -totalSize * .035 * s }]}>{count}</Text>
        <Text {...text} style={[styles.totalLabel, { fontSize: 11 * s }]}>{total === 1 ? 'drink served' : 'drinks served'}</Text>
      </View>
    </View>
    <View style={{ marginTop: 8 * s }}>
      {highlights.map((item, index) => <View key={item.label} style={[styles.highlight, { minHeight: 46 * s, paddingVertical: 4 * s, borderBottomWidth: index < highlights.length - 1 ? 1 : 0 }]}>
        <View style={styles.copy}><Text {...text} style={[styles.label, { fontSize: 7 * s, lineHeight: 10 * s, letterSpacing: .8 * s }]}>{item.label}</Text><Text {...text} style={[styles.value, { fontSize: ((item.value?.length ?? 0) > 24 ? 12 : 16) * s, lineHeight: ((item.value?.length ?? 0) > 24 ? 17 : 23) * s, marginTop: 3 * s }]}>{item.value || '—'}</Text></View>
        {item.count > 0 ? <Text {...text} numberOfLines={1} adjustsFontSizeToFit style={[styles.count, { maxWidth: 70 * s, fontSize: Math.min(21, 90 / item.count.toLocaleString().length) * s }]}>{item.count.toLocaleString()}</Text> : null}
      </View>)}
    </View>
    <View style={[styles.footer, { paddingTop: 8 * s }]}><Text {...text} style={[styles.host, { fontSize: 8 * s, lineHeight: 12 * s }]}>Hosted by {hostName}</Text></View>
  </View>;
}
const styles = StyleSheet.create({
  poster: { backgroundColor: '#FCFBF7', overflow: 'hidden' }, header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { color: '#27382E', fontFamily: fonts.bold, letterSpacing: -.5, includeFontPadding: false }, edition: { color: '#68766B', fontFamily: fonts.medium }, title: { color: '#27382E', fontFamily: fonts.medium, letterSpacing: -.6, includeFontPadding: false }, date: { color: '#758075', fontFamily: fonts.regular },
  total: { color: '#294435', fontFamily: fonts.medium, fontVariant: ['tabular-nums'], includeFontPadding: false }, totalLabel: { color: '#526B59', fontFamily: fonts.medium },
  highlight: { flexDirection: 'row', alignItems: 'center', gap: 14, borderBottomColor: '#DFE3D9' }, copy: { flex: 1, minWidth: 0 }, label: { color: '#768073', fontFamily: fonts.medium, includeFontPadding: false }, value: { color: '#2C3E31', fontFamily: fonts.medium, includeFontPadding: false }, count: { color: '#6B786A', fontFamily: fonts.regular, fontVariant: ['tabular-nums'] }, footer: { marginTop: 'auto' }, host: { color: '#798174', fontFamily: fonts.regular },
});
