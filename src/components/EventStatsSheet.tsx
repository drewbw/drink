import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
import { Entrance, IconButton, SpringPressable } from './Motion';
import { SOFT_LINE } from './RoleAvatar';
import { SmoothModal as Modal } from './SmoothModal';
import { getEventFunStats, statNumber, type EventFunStats } from '../lib/eventStats';
import { bigVolume, formatVolume, useVolumeUnit } from '../lib/units';
import { colors, fonts } from '../theme';

const BATH_LITRES = 150;

export function EventStatsSheet({ eventId, total, onClose }: { eventId: string; total: number; onClose: () => void }) {
  useVolumeUnit(); // re-render when mL/oz changes
  const [stats, setStats] = useState<EventFunStats | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setError(false);
    void getEventFunStats(eventId).then((next) => { if (active) setStats(next); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [eventId, total, retry]);
  return <Modal transparent motion="screen" animationType="slide" presentationStyle="pageSheet" visible onRequestClose={onClose}><View accessibilityViewIsModal style={styles.overlay}>
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}><IconButton accessibilityLabel="Close event statistics" color={colors.ink} name="close" size={18} onPress={onClose} style={styles.close} /></View>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>Event stats</Text>
        {error ? <View style={styles.failure}><Text style={styles.failureText}>These stats couldn’t refresh.</Text><SpringPressable containerStyle={styles.retryWrap} onPress={() => setRetry((value) => value + 1)} style={styles.retry}><Text style={styles.retryText}>Try again</Text></SpringPressable></View>
          : !stats ? <ActivityIndicator color={colors.ink} style={styles.loader} /> : <Stats stats={stats} />}
      </ScrollView>
    </SafeAreaView>
  </View></Modal>;
}

function Stats({ stats }: { stats: EventFunStats }) {
  const poured = bigVolume(stats.volume_ml / 1000);
  const bath = bigVolume(BATH_LITRES);
  const sugar = stats.sugar_grams;
  const kg = sugar != null && sugar >= 1000;
  return <>
    <Entrance delay={40}><View style={styles.totals}>
      <Total label={stats.total_served === 1 ? 'Drink served' : 'Drinks served'} value={statNumber(stats.total_served, 0)} />
      <View style={styles.totalsLine} />
      <Total label={`${poured.noun.charAt(0).toLocaleUpperCase()}${poured.noun.slice(1)} poured`} value={String(poured.value)} />
    </View></Entrance>
    <Text style={styles.section}>That’s about</Text>
    <Entrance delay={90}><Metric
      art={<SugarArt />}
      caption={stats.sugar_unknown ? `Partial. ${statNumber(stats.sugar_unknown, 0)} ${stats.sugar_unknown === 1 ? 'drink needs' : 'drinks need'} nutrition data.` : 'From the recipes served'}
      tint="#FDF3EE" title="of sugar" unit={sugar == null ? undefined : kg ? 'kg' : 'g'} value={sugar == null ? '—' : statNumber(kg ? sugar / 1000 : sugar)}
    /></Entrance>
    <Entrance delay={140}><Metric art={<CupArt count={stats.total_served} />} caption={`${formatVolume(250)} cups, end to end`} tint="#F5F2FB" title="tower of cups" unit="m" value={statNumber(stats.cup_stack_metres)} /></Entrance>
    <Entrance delay={190}><Metric art={<BathArt fill={stats.bathtub_count} />} caption={`${bath.value} ${bath.noun} in each`} tint="#EDF6F5" title={stats.bathtub_count === 1 ? 'bathtub filled' : 'bathtubs filled'} value={statNumber(stats.bathtub_count, 3)} /></Entrance>
    <Text style={styles.method}>These are playful estimates, not a measurement of what anyone drank. Counts include orders marked delivered or ready. Portions default to {formatVolume(250)}; brand, ice and recipe variations can change the result. Blended mixers use equal shares. Unknown nutrition is excluded and flagged above.</Text>
  </>;
}

function Total({ label, value }: { label: string; value: string }) {
  return <View accessible accessibilityLabel={`${value} ${label}`} style={styles.total}>
    <Text adjustsFontSizeToFit minimumFontScale={.45} numberOfLines={1} style={styles.totalValue}>{value}</Text>
    <Text style={styles.totalLabel}>{label}</Text>
  </View>;
}

function Metric({ art, caption, tint, title, unit, value }: { art: ReactNode; caption: string; tint: string; title: string; unit?: string; value: string }) {
  return <View accessible accessibilityLabel={`${value} ${unit ?? ''} ${title}. ${caption}`} style={styles.metric}>
    <View style={[styles.tile, { backgroundColor: tint }]}>{art}</View>
    <View style={styles.copy}>
      <View style={styles.figureRow}><Text adjustsFontSizeToFit minimumFontScale={.5} numberOfLines={1} style={styles.figure}>{value}</Text>{unit ? <Text style={styles.unit}>{unit}</Text> : null}</View>
      <Text style={styles.metricTitle}>{title}</Text>
      <Text style={styles.caption}>{caption}</Text>
    </View>
  </View>;
}

const art = (children: ReactNode) => <Svg accessible={false} height={76} viewBox="0 0 80 80" width={76}>{children}</Svg>;

/** One sugar cube, drawn from its top corner. */
const cube = (x: number, y: number) => <G key={`${x}-${y}`}>
  <Path d={`M${x} ${y}L${x + 16} ${y + 8}L${x} ${y + 16}L${x - 16} ${y + 8}Z`} fill="#FFFFFF" />
  <Path d={`M${x - 16} ${y + 8}L${x} ${y + 16}V${y + 34}L${x - 16} ${y + 26}Z`} fill="#F3D3C4" />
  <Path d={`M${x + 16} ${y + 8}L${x} ${y + 16}V${y + 34}L${x + 16} ${y + 26}Z`} fill="#E6B6A2" />
</G>;
const SugarArt = () => art([cube(23, 38), cube(57, 38), cube(40, 12)]);

/** The tower grows with the night: a cup for roughly every eight drinks, up to five. */
function CupArt({ count }: { count: number }) {
  const cups = count ? Math.min(5, Math.max(1, Math.ceil(count / 8))) : 0;
  return art(<>
    <Rect fill="#DDD5F0" height={3} rx={1.5} width={48} x={16} y={73} />
    {Array.from({ length: cups }, (_, index) => {
      const y = 57 - index * 13;
      return <G key={index}><Path d={`M27 ${y}H53L49.500 ${y + 15}H30.500Z`} fill={index % 2 ? '#C4B7E6' : '#A897D8'} /><Rect fill={index % 2 ? '#D9D0F0' : '#C4B7E6'} height={4} rx={2} width={30} x={25} y={y - 2} /></G>;
    })}
  </>);
}

/** The water rises with the real figure, up to one full bath; anything at all shows as a puddle. */
function BathArt({ fill }: { fill: number }) {
  const level = fill > 0 ? Math.max(5, 27 * Math.min(1, fill)) : 0;
  const tub = 'M10 40H70V50Q70 67 53 67H27Q10 67 10 50Z';
  return art(<>
    <Defs><ClipPath id="stats-tub"><Path d={tub} /></ClipPath></Defs>
    <Path d="M18 38V20Q18 12 25.500 12T33 19" fill="none" stroke="#8FBFBC" strokeLinecap="round" strokeWidth={4} />
    <Path d="M23 66L20 73M57 66L60 73" stroke="#8FBFBC" strokeLinecap="round" strokeWidth={4} />
    <Path d={tub} fill="#FFFFFF" />
    {level > 0 ? <Rect clipPath="url(#stats-tub)" fill="#8CCAC8" height={level} width={60} x={10} y={67 - level} /> : null}
    <Rect fill="#BFDEDB" height={6} rx={3} width={70} x={5} y={36} />
  </>);
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.canvas }, safe: { flex: 1 },
  header: { minHeight: 58, paddingHorizontal: 20, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' },
  close: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: SOFT_LINE, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 24, paddingBottom: 40, width: '100%', maxWidth: 560, alignSelf: 'center' },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 40, lineHeight: 56, letterSpacing: -1.8, marginBottom: 18 },
  totals: { flexDirection: 'row', borderRadius: 26, borderWidth: 1, borderColor: SOFT_LINE, paddingVertical: 24 },
  totalsLine: { width: 1, backgroundColor: SOFT_LINE },
  total: { flex: 1, minWidth: 0, paddingHorizontal: 20 },
  totalValue: { color: colors.ink, fontFamily: fonts.medium, fontSize: 48, lineHeight: 58, letterSpacing: -2.2, paddingRight: 4 },
  totalLabel: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13, marginTop: 2 },
  section: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 17, letterSpacing: -.3, marginTop: 30, marginBottom: 12 },
  metric: { flexDirection: 'row', alignItems: 'center', gap: 18, borderRadius: 26, borderWidth: 1, borderColor: SOFT_LINE, padding: 12, marginBottom: 10 },
  tile: { width: 108, height: 108, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, paddingRight: 6 },
  figureRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  figure: { flexShrink: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 32, lineHeight: 40, letterSpacing: -1.3, paddingRight: 2 },
  unit: { flexShrink: 0, color: colors.muted, fontFamily: fonts.medium, fontSize: 16 },
  metricTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, letterSpacing: -.2 },
  caption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, marginTop: 4 },
  method: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, marginTop: 14 },
  loader: { marginVertical: 70 },
  failure: { paddingVertical: 50, alignItems: 'center' }, failureText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 14 }, retryWrap: { alignSelf: 'center', marginTop: 16 }, retry: { minHeight: 48, justifyContent: 'center', backgroundColor: colors.ink, paddingHorizontal: 24, borderRadius: 24 }, retryText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
});
