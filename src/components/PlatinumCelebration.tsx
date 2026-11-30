import { useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, StyleSheet, Text, useWindowDimensions, View, type ViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import Reanimated, { cancelAnimation, Easing, interpolate, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { SmoothModal } from './SmoothModal';
import { SpringPressable, WiggleIcon } from './Motion';
import { PlatinumBadge } from './PlatinumBadge';
import { Firework } from './NewYearCelebration';
import { Confetti } from './VerifiedCelebration';
import { ConfettiRain } from './ConfettiRain';
import { useReducedMotion } from '../lib/motionPreferences';
import { fonts } from '../theme';

const EASE = Easing.bezier(.16, 1, .3, 1);
// Platinum blues and ice, with a little champagne so it reads as a party, not a settings screen.
const CONFETTI = ['#1673E6', '#5FA2F5', '#B9D7FF', '#FFFFFF', '#D8E9FF', '#E9C993', '#7DB4FF', '#F3D88C'];
const FIREWORKS = ['#7DB4FF', '#D8E9FF', '#5FA2F5', '#FFFFFF', '#E9C993', '#B9D7FF'];

/**
 * "Welcome to Platinum": a full-screen celebration on the night-sky treatment the New Year screen uses, with
 * fireworks, a confetti burst from behind the diamond and confetti that keeps falling until it's closed.
 */
export function PlatinumCelebration({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!visible) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => back.remove();
  }, [onClose, visible]);
  return <SmoothModal motion="screen" visible={visible} onRequestClose={onClose}>
    {visible ? <PlatinumCelebrationScreen onClose={onClose} /> : null}
  </SmoothModal>;
}

function PlatinumCelebrationScreen({ onClose }: { onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [burstY, setBurstY] = useState<number | null>(null);
  const stage = useRef<ViewInstance>(null);
  useEffect(() => { const listener = AppState.addEventListener('change', (state) => setForeground(state === 'active')); return () => listener.remove(); }, []);

  const badge = useSharedValue(reduced ? 1 : 0);
  const halo = useSharedValue(reduced ? 1 : 0);
  const copy = useSharedValue(reduced ? 1 : 0);
  const shimmer = useSharedValue(0);
  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    const thump = setTimeout(() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => undefined); }, 420);
    if (reduced) { badge.value = 1; halo.value = 1; copy.value = 1; return () => clearTimeout(thump); }
    badge.value = withDelay(260, withSpring(1, { damping: 11, stiffness: 120, mass: .9 }));
    halo.value = withDelay(380, withTiming(1, { duration: 1600, easing: EASE }));
    copy.value = withDelay(620, withTiming(1, { duration: 1100, easing: EASE }));
    shimmer.value = withDelay(1500, withRepeat(withSequence(withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.sin) }), withTiming(0, { duration: 2200, easing: Easing.inOut(Easing.sin) })), -1));
    return () => { clearTimeout(thump); [badge, halo, copy, shimmer].forEach((value) => cancelAnimation(value)); };
  }, [badge, copy, halo, reduced, shimmer]);

  const badgeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(badge.value, [0, .25, 1], [0, 1, 1]),
    transform: [{ scale: interpolate(badge.value, [0, 1], [.2, 1]) }, { rotate: `${interpolate(badge.value, [0, 1], [-160, 0])}deg` }, { translateY: shimmer.value * -6 }],
  }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: interpolate(halo.value, [0, .3, 1], [0, 1, .9]),
    transform: [{ scale: interpolate(halo.value, [0, 1], [.6, 1]) }],
  }));
  const line = (from: number) => useAnimatedStyle(() => {
    const p = interpolate(copy.value, [from, Math.min(1, from + .55)], [0, 1], 'clamp');
    return { opacity: p, transform: [{ translateY: (1 - p) * 18 }] };
  });
  const kicker = line(0);
  const title = line(.08);
  const action = line(.34);

  return <View accessibilityViewIsModal style={s.screen}>
    <StatusBar style="light" />
    <LinearGradient colors={['#050912', '#0A1A36', '#0E2550']} start={{ x: .5, y: 0 }} end={{ x: .5, y: 1 }} style={StyleSheet.absoluteFill} />
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({ length: 6 }, (_, index) => <Firework key={`${index}:${width}:${height}`} index={index} width={width} height={height} reduced={reduced} running={foreground} palette={FIREWORKS} />)}
    </View>
    <ConfettiRain width={width} height={height} reduced={reduced} palette={CONFETTI} />
    <SafeAreaView edges={['top', 'bottom']} style={s.safe}>
      <View style={s.top}>
        <Text style={s.brand}>drink2</Text>
        <SpringPressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={14} onPress={onClose} style={s.close}><WiggleIcon name="close" size={18} color="#FFFFFF" /></SpringPressable>
      </View>
      <View style={s.message}>
        <View ref={stage} style={s.stage} onLayout={() => stage.current?.measureInWindow((_x, y, _w, h) => setBurstY(y + h / 2))}>
          <Reanimated.View style={[s.ring, haloStyle]} />
          <Reanimated.View style={[s.badge, badgeStyle]}><PlatinumBadge size={104} /></Reanimated.View>
        </View>
        <Reanimated.Text style={[s.kicker, kicker]}>CONGRATULATIONS</Reanimated.Text>
        <Reanimated.Text accessibilityRole="header" style={[s.title, title]}>Welcome to{'\n'}Platinum.</Reanimated.Text>
      </View>
      <Reanimated.View style={[s.bottom, action]}>
        <SpringPressable accessibilityRole="button" onPress={onClose} style={s.button}><Text style={s.buttonText}>Let’s go</Text></SpringPressable>
      </Reanimated.View>
    </SafeAreaView>
    {burstY !== null ? <><Confetti colors={CONFETTI} originY={burstY} /><Confetti colors={CONFETTI} originY={burstY + 12} /><Confetti colors={CONFETTI} originY={burstY - 12} /></> : null}
  </View>;
}

const s = StyleSheet.create({
  screen: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000, backgroundColor: '#050912' },
  safe: { flex: 1 },
  top: { minHeight: 68, paddingHorizontal: 27, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { fontFamily: fonts.bold, fontSize: 23, letterSpacing: -1.5, color: '#F2F6FF' },
  close: { width: 31, height: 31, borderRadius: 16, backgroundColor: '#FFFFFF14', alignItems: 'center', justifyContent: 'center' },
  message: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24, paddingBottom: 20 },
  stage: { width: 240, height: 200, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 176, height: 176, borderRadius: 88, borderWidth: 1, borderColor: '#9FC4FF40', backgroundColor: '#1673E612' },
  badge: { shadowColor: '#5FA2F5', shadowOpacity: .55, shadowRadius: 22, shadowOffset: { width: 0, height: 0 } },
  kicker: { color: '#9FC4FF', fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 2.6, marginTop: 18 },
  title: { color: '#FFFFFF', fontFamily: fonts.medium, textAlign: 'center', fontSize: 46, lineHeight: 58, letterSpacing: -2.4, marginTop: 12 },
  bottom: { paddingHorizontal: 24, paddingBottom: 18 },
  button: { height: 56, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  buttonText: { color: '#0A1A36', fontFamily: fonts.bold, fontSize: 14, letterSpacing: -.2 },
});
