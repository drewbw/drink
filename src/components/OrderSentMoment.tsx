import { useEffect } from 'react';
import { StyleSheet, Text } from 'react-native';
import Reanimated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { SuccessTick } from './SuccessTick';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

export const ORDER_SENT_MS = 1500;

/** Full-screen "sent" moment for a guest order, in the same ink-and-white style as "Delivered". */
export function OrderSentMoment({ name, detail }: { name: string; detail: string }) {
  const reduced = useReducedMotion();
  const veil = useSharedValue(reduced ? 1 : 0);
  const copy = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    veil.value = withTiming(1, { duration: 280, easing: Easing.bezier(.22, 1, .36, 1) });
    copy.value = withDelay(300, withTiming(1, { duration: 520, easing: Easing.bezier(.22, 1, .36, 1) }));
  }, [copy, reduced, veil]);
  const veilStyle = useAnimatedStyle(() => ({ opacity: veil.value }));
  const copyStyle = useAnimatedStyle(() => ({ opacity: copy.value, transform: [{ translateY: 12 * (1 - copy.value) }] }));
  return <Reanimated.View accessibilityLiveRegion="polite" pointerEvents="auto" style={[s.veil, veilStyle]}>
    <SuccessTick size={88} delay={120} />
    <Reanimated.View style={[s.copy, copyStyle]}>
      <Text style={s.kicker}>ORDER SENT</Text>
      <Text style={s.name}>{name}</Text>
      <Text style={s.detail}>{detail}</Text>
    </Reanimated.View>
  </Reanimated.View>;
}

const s = StyleSheet.create({
  veil: { ...StyleSheet.absoluteFill, zIndex: 50, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  copy: { alignItems: 'center', marginTop: 24 },
  kicker: { color: '#FFFFFF99', fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 2 },
  name: { color: colors.inverse, fontFamily: fonts.regular, fontSize: 30, lineHeight: 40, letterSpacing: -1.2, textAlign: 'center', marginTop: 8 },
  detail: { color: '#FFFFFFB3', fontFamily: fonts.regular, fontSize: 13, textAlign: 'center', marginTop: 6 },
});
