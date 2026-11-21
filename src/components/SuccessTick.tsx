import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, { interpolate, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors } from '../theme';

/**
 * The "Delivered" mark used across the app: a white disc on ink with an ink tick. The disc settles
 * with a soft spring, then the tick lands with a small overshoot.
 */
export function SuccessTick({ size = 84, delay = 0 }: { size?: number; delay?: number }) {
  const reduced = useReducedMotion();
  const disc = useSharedValue(reduced ? 1 : 0);
  const tick = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    disc.value = withDelay(delay, withSpring(1, { damping: 15, stiffness: 170, mass: .8 }));
    tick.value = withDelay(delay + 140, withSpring(1, { damping: 10, stiffness: 210, mass: .6 }));
  }, [delay, disc, reduced, tick]);
  const discStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, disc.value * 2), transform: [{ scale: interpolate(disc.value, [0, 1], [.7, 1]) }] }));
  const tickStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, tick.value * 2), transform: [{ scale: interpolate(tick.value, [0, 1], [.4, 1]) }, { rotate: `${interpolate(tick.value, [0, 1], [-14, 0])}deg` }] }));
  return <Reanimated.View style={[s.disc, { width: size, height: size, borderRadius: size / 2 }, discStyle]}>
    <Reanimated.View style={tickStyle}><Ionicons name="checkmark" size={size * .5} color={colors.ink} /></Reanimated.View>
  </Reanimated.View>;
}

const s = StyleSheet.create({ disc: { backgroundColor: colors.inverse, alignItems: 'center', justifyContent: 'center' } });
