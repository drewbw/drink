import { memo, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';

export const STAR_GOLD = '#FFB800';
const EMPTY = '#E4E4DE';

/**
 * Five stars filled to an exact average (4.3 fills four and a third). Gold stars sit over grey ones and are
 * revealed left to right; with `animate` they sweep in from empty, like a pour.
 */
export const RatingStars = memo(function RatingStars({ value, size = 14, gap = 2, animate = false, delay = 0, empty = EMPTY }: {
  value: number; size?: number; gap?: number; animate?: boolean; delay?: number; empty?: string;
}) {
  const reduced = useReducedMotion();
  const clamped = Math.min(5, Math.max(0, value || 0));
  const whole = Math.floor(clamped);
  // Width of the gold layer: every full star with its gap, plus the part of the next one.
  const target = whole * (size + gap) + (clamped - whole) * size;
  const width = useSharedValue(animate && !reduced ? 0 : target);
  useEffect(() => {
    if (!animate || reduced) { width.value = target; return; }
    width.value = withDelay(delay, withTiming(target, { duration: 900 + clamped * 80, easing: Easing.out(Easing.cubic) }));
  }, [animate, clamped, delay, reduced, target, width]);
  const reveal = useAnimatedStyle(() => ({ width: width.value }));
  const row = (color: string) => [0, 1, 2, 3, 4].map((index) => <Ionicons key={index} name="star" size={size} color={color} style={{ marginRight: index < 4 ? gap : 0 }} />);
  return <View accessible={false} style={[s.wrap, { height: size }]}>
    <View style={s.row}>{row(empty)}</View>
    <Reanimated.View style={[s.gold, { height: size }, reveal]}><View style={s.row}>{row(STAR_GOLD)}</View></Reanimated.View>
  </View>;
});

const s = StyleSheet.create({
  wrap: { flexDirection: 'row' },
  row: { flexDirection: 'row' },
  gold: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
});
