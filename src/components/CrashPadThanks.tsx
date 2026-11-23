import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Reanimated, { cancelAnimation, Easing, interpolate, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';
import { SpringPressable } from './Motion';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { Confetti } from './VerifiedCelebration';

const EASE = Easing.bezier(.16, 1, .3, 1);
// Rainbow: red, orange, yellow, green, blue, indigo, violet, plus pink.
const CONFETTI = ['#FF4D4D', '#FF9F1C', '#FFD60A', '#34C759', '#1673E6', '#5856D6', '#AF52DE', '#FF6FB5'];

/**
 * Shown to a guest after they leave a Stayover: confetti, a warm thank-you from the host and a
 * single "Done" pill. Done, the scrim or the back gesture all call `onDone` (once).
 */
export function CrashPadThanks({ visible, hostName, onDone }: { visible: boolean; hostName: string; onDone: () => void }) {
  const [sheetTop, setSheetTop] = useState<number | null>(null);
  const finished = useRef(false);
  useEffect(() => { if (visible) finished.current = false; }, [visible]);
  const done = () => {
    if (finished.current) return;
    finished.current = true;
    onDone();
  };
  return <SmoothModal motion="sheet" onRequestClose={done} scrimColor={colors.scrim} statusBarTranslucent visible={visible}>
    <View style={s.backdrop}>
      <Pressable accessibilityLabel="Close" onPress={done} style={StyleSheet.absoluteFill} />
      {visible ? <View onLayout={(event) => setSheetTop(event.nativeEvent.layout.y)}><ThanksCard hostName={hostName} onDone={done} /></View> : null}
      {visible && sheetTop !== null ? <Confetti colors={CONFETTI} originY={sheetTop + 84} /> : null}
    </View>
  </SmoothModal>;
}

function ThanksCard({ hostName, onDone }: { hostName: string; onDone: () => void }) {
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const pop = useSharedValue(reduced ? 1 : 0);
  const copy = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    if (reduced) return;
    pop.value = withDelay(200, withSpring(1, { damping: 12, stiffness: 160 }));
    copy.value = withDelay(420, withTiming(1, { duration: 900, easing: EASE }));
    return () => { cancelAnimation(pop); cancelAnimation(copy); };
  }, [copy, pop, reduced]);

  const icon = useAnimatedStyle(() => ({ opacity: Math.min(1, pop.value * 1.4), transform: [{ scale: interpolate(pop.value, [0, 1], [.5, 1]) }, { rotate: `${interpolate(pop.value, [0, 1], [-12, 0])}deg` }] }));
  const line = (offset: number) => useAnimatedStyle(() => {
    const p = interpolate(copy.value, [offset, Math.min(1, offset + .6)], [0, 1], 'clamp');
    return { opacity: p, transform: [{ translateY: (1 - p) * 14 }] };
  });
  const title = line(0);
  const body = line(.12);
  const action = line(.24);

  return <View accessibilityViewIsModal style={[s.card, { paddingBottom: Math.max(insets.bottom, 12) + 18 }]}>
    <SheetGrip style={s.grip} />
    <Reanimated.View style={[s.stage, icon]}><Ionicons color={colors.ink} name="bed-outline" size={30} /></Reanimated.View>
    <Reanimated.Text accessibilityRole="header" style={[s.title, title]}>Thanks for staying with us</Reanimated.Text>
    <Reanimated.Text style={[s.body, body]}>{hostName} hopes you had a great stay.</Reanimated.Text>
    <Reanimated.View style={[s.actions, action]}>
      <SpringPressable accessibilityLabel="Done" accessibilityRole="button" onPress={onDone} style={s.done}><Text style={s.doneText}>Done</Text></SpringPressable>
    </Reanimated.View>
  </View>;
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  card: { width: '100%', borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 24, paddingTop: 12, backgroundColor: colors.canvas, alignItems: 'center', boxShadow: '0 -6px 24px rgba(0, 0, 0, 0.10)' },
  grip: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 18 },
  stage: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 28, lineHeight: 36, letterSpacing: -1.2, marginTop: 18, textAlign: 'center', maxWidth: 320 },
  body: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 6, maxWidth: 290 },
  actions: { alignSelf: 'stretch', marginTop: 24 },
  done: { height: 52, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  doneText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
});
