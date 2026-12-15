import { memo, useEffect, useState, useSyncExternalStore } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Unbounded_800ExtraBold, useFonts } from '@expo-google-fonts/unbounded';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import HeatwaveStage from './heatwave/HeatwaveStage';
import { SpringPressable } from './Motion';
import { useReducedMotion } from '../lib/motionPreferences';
import { getFocusedPanel, subscribePanelFocus } from '../lib/pagerStrip';
import { RECAP_FONTS, RECAP_INK, RECAP_SCENES, RECAP_TINTS, getYearRecap } from '../lib/recap';
import { fonts } from '../theme';
import { useAmbientMotion } from '../lib/motionActivity';

// A frame of the card scene, rendered by Heatwave itself at 3x: shown at once, drifting, while the live heat loads
// over it (and kept if the live heat cannot run).
const HEAT = require('../../assets/recap/card-heat.png') as number;
// The .99 opacity makes Android clip the web view to the card's rounded corners.
const STAGE = { style: { flex: 1, backgroundColor: 'transparent', opacity: .99 }, scrollEnabled: false, bounces: false, overScrollMode: 'never' as const };
/** The card's height, and its slim form's, for when Home has little room under the greeting. */
export const RECAP_CARD_HEIGHT = 132;
export const RECAP_CARD_SLIM = 72;
type Focus = { isFocused: () => boolean; addListener: (event: 'focus' | 'blur', listener: () => void) => () => void };

/**
 * Home's way into the recap, there from 16 December until it expires: the story's charcoal, wide type and the live
 * Heatwave. The live heat comes in a beat after Home has settled and moves only while Home is on screen.
 */
export const RecapHomeCard = memo(function RecapHomeCard({ year, navigation, onPress, slim = false, tile = false }: { year: number; navigation: Focus; onPress: () => void; slim?: boolean; tile?: boolean }) {
  const reduced = useReducedMotion();
  const [fontsReady] = useFonts({ Unbounded_800ExtraBold });
  // Read ahead of the tap, so the story opens with its numbers already there.
  useEffect(() => { void getYearRecap(year).catch(() => undefined); }, [year]);

  // The heat breathes: a slow drift and swell, back and forth.
  const drift = useSharedValue(0);
  // Only while Home is the page showing (not behind Mix, Moments, a card or a sheet), and never under a moving finger.
  const ambient = useAmbientMotion({ yieldToTouch: true });
  useEffect(() => {
    if (!ambient) return;
    // Carries on from wherever it stopped, toward the far end first.
    drift.value = withTiming(1, { duration: 5200 * (1 - drift.value), easing: Easing.inOut(Easing.sin) }, (finished) => {
      'worklet';
      if (finished) drift.value = withRepeat(withTiming(0, { duration: 5200, easing: Easing.inOut(Easing.sin) }), -1, true);
    });
    return () => cancelAnimation(drift);
  }, [ambient, drift]);
  const heat = useAnimatedStyle(() => ({ transform: [{ translateX: -10 * drift.value }, { scale: 1.04 + .03 * drift.value }] }));
  const [lit, setLit] = useState(false);
  const [focused, setFocused] = useState(() => navigation.isFocused());
  useEffect(() => {
    setFocused(navigation.isFocused());
    const offFocus = navigation.addListener('focus', () => setFocused(true));
    const offBlur = navigation.addListener('blur', () => setFocused(false));
    return () => { offFocus(); offBlur(); };
  }, [navigation]);
  const onHome = useSyncExternalStore(subscribePanelFocus, () => getFocusedPanel() === 'Home');
  const [live, setLive] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setLive(true), 700); return () => clearTimeout(timer); }, []);

  return <SpringPressable accessibilityRole="button" accessibilityLabel={`Your ${year} drink2 recap. Your year in drinks.`} onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined); onPress(); }} style={[styles.card, slim && styles.cardSlim, tile && styles.cardTile]}>
    <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, heat, { opacity: lit ? 1 : 0 }]}>
      <Image source={HEAT} contentFit="cover" contentPosition="right" transition={400} onLoad={() => setLit(true)} style={StyleSheet.absoluteFill} />
    </Reanimated.View>
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>{live ? <HeatwaveStage look={RECAP_SCENES.card} lookKey="card" backgroundColor={RECAP_INK} paused={reduced || !focused || !onHome} dom={STAGE} /> : null}</View>
    <LinearGradient pointerEvents="none" colors={[`${RECAP_INK}F2`, `${RECAP_INK}99`, `${RECAP_INK}00`]} locations={[0, .55, 1]} start={{ x: 0, y: .5 }} end={{ x: 1, y: .5 }} style={styles.veil} />
    <View style={styles.copy}>
      <Text numberOfLines={1} style={styles.kicker}>{tile ? `${year}` : `YOUR ${year} RECAP`}</Text>
      <Text numberOfLines={slim ? 1 : 2} adjustsFontSizeToFit={slim} style={[styles.title, fontsReady && styles.titleWide, slim && styles.titleSlim]}>{tile ? 'Recap' : slim ? 'Your year in drinks' : 'Your year\nin drinks'}</Text>
    </View>
    <View style={[styles.go, slim && styles.goSlim, tile && styles.goTile]}><Ionicons name="play" size={tile ? 12 : slim ? 14 : 16} color={RECAP_INK} style={styles.play} /></View>
  </SpringPressable>;
});

const styles = StyleSheet.create({
  card: { height: RECAP_CARD_HEIGHT, borderRadius: 22, overflow: 'hidden', backgroundColor: RECAP_INK, paddingLeft: 20, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardSlim: { height: RECAP_CARD_SLIM, borderRadius: 20 },
  titleSlim: { fontSize: 15, lineHeight: 21, marginTop: 3 },
  goSlim: { width: 36, height: 36, borderRadius: 18 },
  // Half width, beside the live event card.
  cardTile: { paddingLeft: 16, paddingRight: 12, gap: 10 },
  goTile: { width: 32, height: 32, borderRadius: 16 },
  veil: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '80%' },
  copy: { flex: 1, minWidth: 0 },
  kicker: { color: '#FFFFFFB3', fontFamily: fonts.bold, fontSize: 10, lineHeight: 14, letterSpacing: 1.4 },
  title: { color: RECAP_TINTS.lavender, fontFamily: fonts.extraBold, fontSize: 21, lineHeight: 28, letterSpacing: -.8, marginTop: 6 },
  titleWide: { fontFamily: RECAP_FONTS.display, fontSize: 18, lineHeight: 25, letterSpacing: -.6 },
  go: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  play: { marginLeft: 2 },
});
