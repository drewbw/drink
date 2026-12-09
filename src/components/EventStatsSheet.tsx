import { SmoothModal as Modal } from './SmoothModal';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, Stop } from 'react-native-svg';
import { IconButton, SpringPressable } from './Motion';
import { getEventFunStats, statNumber, type EventFunStats } from '../lib/eventStats';
import { bigVolume, formatVolume, useVolumeUnit } from '../lib/units';
import { colors, fonts } from '../theme';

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
  const sugar = stats?.sugar_grams;
  const kg = sugar != null && sugar >= 1000;
  return <Modal transparent motion="screen" animationType="slide" presentationStyle="pageSheet" visible onRequestClose={onClose}><View accessibilityViewIsModal style={styles.overlay}>
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}><Text style={styles.brand}>drink2</Text><IconButton accessibilityLabel="Close event statistics" color={colors.ink} name="close" size={21} onPress={onClose} style={styles.close} /></View>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>THE NIGHT, MEASURED</Text>
        <Text style={styles.title}>Event stats</Text>
        <Text style={styles.intro}>{stats ? `${statNumber(stats.total_served, 0)} ${stats.total_served === 1 ? 'drink' : 'drinks'} served. A few unexpected ways to see them.` : 'A few unexpected ways to see the night.'}</Text>
        {error ? <View style={styles.failure}><Text style={styles.failureText}>These stats couldn’t refresh.</Text><SpringPressable onPress={() => setRetry((value) => value + 1)} style={styles.retry}><Text style={styles.retryText}>Try again</Text></SpringPressable></View> : !stats ? <ActivityIndicator color={colors.ink} style={{ marginVertical: 70 }} /> : <>
          <View style={[styles.panel, styles.sugar]}>
            <View style={styles.metricTop}><Text style={styles.index}>01 / THE SWEET STUFF</Text><Text style={styles.estimate}>ESTIMATE</Text></View>
            <View style={styles.figureRow}><Text adjustsFontSizeToFit minimumFontScale={0.45} numberOfLines={1} style={styles.figure}>{sugar == null ? '—' : statNumber(kg ? sugar / 1000 : sugar)}</Text>{sugar != null ? <Text style={styles.unit}>{kg ? 'kg' : 'g'}</Text> : null}</View>
            <Text style={styles.metricTitle}>Sugar consumed</Text><SugarSculpture />
            <Text style={styles.caption}>{stats.sugar_unknown ? `Partial estimate · ${statNumber(stats.sugar_unknown, 0)} ${stats.sugar_unknown === 1 ? 'drink needs' : 'drinks need'} nutrition data.` : 'Based on the served recipes and their pour ratios.'}</Text>
          </View>
          <View style={[styles.panel, styles.cups]}>
            <View style={styles.metricTop}><Text style={styles.index}>02 / REACHING NEW HEIGHTS</Text><Text style={styles.estimate}>ESTIMATE</Text></View>
            <View style={styles.figureRow}><Text adjustsFontSizeToFit minimumFontScale={0.45} numberOfLines={1} style={styles.figure}>{statNumber(stats.cup_stack_metres)}</Text><Text style={styles.unit}>m</Text></View>
            <Text style={styles.metricTitle}>A tower of cups</Text><CupSculpture count={stats.total_served} />
            <Text style={styles.caption}>{formatVolume(250)} cups, 9 cm tall, stacked end to end.</Text>
          </View>
          <View style={[styles.panel, styles.baths]}>
            <View style={styles.metricTop}><Text style={styles.index}>03 / POUR SOMETHING BIGGER</Text><Text style={styles.estimate}>ESTIMATE</Text></View>
            <View style={styles.figureRow}><Text adjustsFontSizeToFit minimumFontScale={0.45} numberOfLines={1} style={styles.figure}>{statNumber(stats.bathtub_count, 3)}</Text><Text style={styles.unit}>{stats.bathtub_count === 1 ? 'bath' : 'baths'}</Text></View>
            <Text style={styles.metricTitle}>Enough to fill a bathtub</Text><BathSculpture fill={stats.bathtub_count} />
            <Text style={styles.caption}>{`${bigVolume(stats.volume_ml / 1000).value} ${bigVolume(stats.volume_ml / 1000).noun} of drinks · ${bigVolume(150).value} ${bigVolume(150).noun} per bathtub.`}</Text>
          </View>
          <Text style={styles.method}>A playful estimate, not a measurement of what anyone drank. Counts include orders marked delivered or ready. Portions default to {formatVolume(250)}; brand, ice and recipe variations can change the result. Blended mixers use equal shares. Unknown nutrition is excluded and flagged above.</Text>
        </>}
      </ScrollView>
    </SafeAreaView>
  </View></Modal>;
}
function SugarSculpture() {
  return <Svg accessible={false} width="100%" height={130} viewBox="0 0 280 130">
    <Ellipse cx={142} cy={115} rx={84} ry={9} fill="#A7575020" />
    {[[65, 56], [111, 65], [156, 48], [109, 20]].map(([x, y], index) => <Path key={index} d={`M${x} ${y + 14} l23 -13 23 13 v27 l-23 13 -23 -13 z M${x} ${y + 14} l23 13 23 -13 M${x + 23} ${y + 27} v27`} fill={index % 2 ? '#FFFAEE' : '#FFF3D8'} stroke="#BE8471" strokeWidth={1} />)}
    <Circle cx={52} cy={40} r={2} fill="#B88B73" /><Circle cx={221} cy={81} r={2.5} fill="#B88B73" /><Circle cx={198} cy={23} r={1.5} fill="#B88B73" />
  </Svg>;
}
function CupSculpture({ count }: { count: number }) {
  return <Svg accessible={false} width="100%" height={132} viewBox="0 0 280 132">
    <Path d="M192 18 v96 M188 18 h8 M188 114 h8" stroke="#736CAF" strokeWidth={1} strokeDasharray="3 4" />
    {Array.from({ length: count ? Math.min(4, Math.max(1, Math.ceil(count / 8))) : 0 }, (_, index) => <Path key={index} d={`M110 ${93 - index * 25} h53 l-6 23 h-41 z`} fill={['#AAA0DB', '#BDB4E9', '#CFC8F1', '#E0DBFA'][index]} stroke="#7568A9" strokeWidth={1} />)}
    <Ellipse cx={137} cy={121} rx={63} ry={5} fill="#7067A91A" />
  </Svg>;
}
function BathSculpture({ fill }: { fill: number }) {
  const amount = Math.min(1, Math.max(0, fill));
  return <Svg accessible={false} width="100%" height={125} viewBox="0 0 280 125">
    <Defs><LinearGradient id="bath-water" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#7EB6BC" /><Stop offset="1" stopColor="#B9D9D3" /></LinearGradient></Defs>
    <Path d="M69 74 v-39 q0 -17 17 -17 h7 v13 M88 31 h16" fill="none" stroke="#4D7478" strokeWidth={5} strokeLinecap="round" />
    <Path d="M58 65 h166 l-11 30 q-4 12 -20 12 h-100 q-17 0 -22 -12 z" fill="#ECFAF7" stroke="#59858A" strokeWidth={1.5} />
    {amount > 0 ? <Ellipse cx={141} cy={67} rx={77} ry={7} fill="url(#bath-water)" opacity={.35 + .65 * amount} /> : null}
    <Path d="M80 107 l-5 9 M203 107 l5 9 M53 65 h176" fill="none" stroke="#59858A" strokeWidth={4} strokeLinecap="round" />
    <Circle cx={195} cy={47} r={4} fill="#F5FCFA" /><Circle cx={185} cy={35} r={2.5} fill="#F5FCFA" /><Circle cx={214} cy={52} r={2} fill="#F5FCFA" />
  </Svg>;
}
const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.canvas }, safe: { flex: 1 },
  header: { minHeight: 60, paddingHorizontal: 24, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, brand: { color: colors.ink, fontFamily: fonts.bold, flexShrink: 1, fontSize: 18, letterSpacing: -.9 }, close: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 24, paddingTop: 26, paddingBottom: 40 }, eyebrow: { fontFamily: fonts.semibold, color: colors.muted, fontSize: 9, letterSpacing: 1.8 }, title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 30, lineHeight: 42, letterSpacing: -.5, marginTop: 12 }, intro: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, marginTop: 16, marginBottom: 28, maxWidth: 280 },
  panel: { padding: 22, borderRadius: 25, marginBottom: 14, overflow: 'hidden' }, sugar: { backgroundColor: '#F4DDD2' }, cups: { backgroundColor: '#E7E1F4' }, baths: { backgroundColor: '#D9EDE7' },
  metricTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 }, index: { flexShrink: 1, color: '#343B3D', fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1 }, estimate: { flexShrink: 0, color: '#56605F', fontFamily: fonts.medium, fontSize: 7, letterSpacing: .8 },
  figureRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 28 }, figure: { flexShrink: 1, color: '#20292C', fontFamily: fonts.medium, fontSize: 54, lineHeight: 64, letterSpacing: -2.7, paddingRight: 4, fontVariant: ['tabular-nums'] }, unit: { fontFamily: fonts.regular, flexShrink: 0, fontSize: 18, color: '#394648', marginLeft: 8 }, metricTitle: { fontFamily: fonts.medium, color: '#283538', fontSize: 14, marginTop: 1 }, caption: { color: '#56605F', fontFamily: fonts.regular, fontSize: 10, lineHeight: 16 }, method: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, lineHeight: 17, marginTop: 12 },
  failure: { paddingVertical: 50, alignItems: 'center' }, failureText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12 }, retry: { backgroundColor: colors.ink, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 13, marginTop: 16 }, retryText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
});
