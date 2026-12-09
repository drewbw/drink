import { memo, useEffect, useState, useSyncExternalStore } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import HeatwaveStage from './heatwave/HeatwaveStage';
import { SpringPressable } from './Motion';
import { useReducedMotion } from '../lib/motionPreferences';
import { getActivePanel, subscribeStrip } from '../lib/pagerStrip';
import { RECAP_INK, RECAP_LAST_DAY, RECAP_LOOKS, getYearRecap, heatwaveLook } from '../lib/recap';

const LOOK = heatwaveLook(RECAP_LOOKS.card);
import { fonts } from '../theme';

const STAGE = { style: { flex: 1, backgroundColor: RECAP_INK }, scrollEnabled: false, bounces: false, overScrollMode: 'never' as const };
type Focus = { isFocused: () => boolean; addListener: (event: 'focus' | 'blur', listener: () => void) => () => void };

/**
 * Home's way into the recap, there from 16 December until it expires. The heat behind it is the real Heatwave
 * component (see HeatwaveStage), brought in a beat after Home has settled and moving only while Home is on screen.
 */
export const RecapHomeCard = memo(function RecapHomeCard({ year, navigation, onPress }: { year: number; navigation: Focus; onPress: () => void }) {
  const reduced = useReducedMotion();
  const [focused, setFocused] = useState(() => navigation.isFocused());
  useEffect(() => {
    setFocused(navigation.isFocused());
    const offFocus = navigation.addListener('focus', () => setFocused(true));
    const offBlur = navigation.addListener('blur', () => setFocused(false));
    return () => { offFocus(); offBlur(); };
  }, [navigation]);
  const onHome = useSyncExternalStore(subscribeStrip, () => getActivePanel() === 'Home');
  const [lit, setLit] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setLit(true), 700); return () => clearTimeout(timer); }, []);
  // Read ahead of the tap, so the story opens with its numbers already there.
  useEffect(() => { void getYearRecap(year).catch(() => undefined); }, [year]);

  return <SpringPressable accessibilityRole="button" accessibilityLabel={`Your ${year} drink2 recap. Your year in drinks is here until ${RECAP_LAST_DAY}.`} onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined); onPress(); }} style={styles.card}>
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>{lit ? <HeatwaveStage look={LOOK} lookKey="card" filmGrain={.15} backgroundColor={RECAP_INK} paused={reduced || !focused || !onHome} dom={STAGE} /> : null}</View>
    <LinearGradient pointerEvents="none" colors={[`${RECAP_INK}E6`, `${RECAP_INK}80`, `${RECAP_INK}00`]} locations={[0, .55, 1]} start={{ x: 0, y: .5 }} end={{ x: 1, y: .5 }} style={styles.veil} />
    <View style={styles.copy}>
      <Text style={styles.kicker}>{year} RECAP</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={styles.title}>Your year in drinks</Text>
      <Text numberOfLines={1} style={styles.until}>Here until {RECAP_LAST_DAY}</Text>
    </View>
    <View style={styles.go}><Ionicons name="play" size={16} color={RECAP_INK} style={styles.play} /></View>
  </SpringPressable>;
});

const styles = StyleSheet.create({
  card: { height: 124, borderRadius: 22, overflow: 'hidden', backgroundColor: RECAP_INK, paddingLeft: 18, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  veil: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '78%' },
  copy: { flex: 1, minWidth: 0 },
  kicker: { color: '#FFFFFFCC', fontFamily: fonts.semibold, fontSize: 9.5, letterSpacing: 1.6 },
  title: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 25, lineHeight: 31, letterSpacing: -1, marginTop: 5 },
  until: { color: '#FFFFFFB3', fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, marginTop: 4 },
  go: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  play: { marginLeft: 2 },
});
