import { useEffect } from 'react';
import { View } from 'react-native';
import Svg, { Path, Polygon } from 'react-native-svg';
import Reanimated, { cancelAnimation, Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';

export const PLATINUM_BADGE_SIZE = 18;

// A brilliant cut in a 24 x 24 box (crown: table + two sides, over three pavilion facets), in the
// same blue family as the verified tick so the two read as a set beside a name.
const FACETS: { points: string; fill: string }[] = [
  { points: '5.5,10.4 8.6,6.9 10.1,10.4', fill: '#7DB4FF' },
  { points: '8.6,6.9 15.4,6.9 13.9,10.4 10.1,10.4', fill: '#D8E9FF' },
  { points: '15.4,6.9 18.5,10.4 13.9,10.4', fill: '#5A9CFA' },
  { points: '5.5,10.4 10.1,10.4 12,18.4', fill: '#1E78E8' },
  { points: '10.1,10.4 13.9,10.4 12,18.4', fill: '#4A93F5' },
  { points: '13.9,10.4 18.5,10.4 12,18.4', fill: '#1062CC' },
];

/** The drink2 Platinum mark: a blue diamond beside a subscriber's name (they can turn it off). */
export function PlatinumBadge({ size = PLATINUM_BADGE_SIZE }: { size?: number }) {
  return <Svg accessible={false} width={size} height={size} viewBox="4.6 5.4 14.8 14.8">
    {FACETS.map((facet) => <Polygon key={facet.points} points={facet.points} fill={facet.fill} stroke="#0B4FA8" strokeWidth={.45} strokeLinejoin="round" />)}
  </Svg>;
}

const AnimatedPolygon = Reanimated.createAnimatedComponent(Polygon);

/**
 * The diamond's entrance beside a name on a profile: it rises and settles into place on a calm,
 * critically damped spring (no wobble), then light catches the crown once and a small four-point
 * glint blinks at its shoulder. Reduced motion shows it settled.
 */
export function PlatinumBadgeReveal({ size = PLATINUM_BADGE_SIZE, delay = 120 }: { size?: number; delay?: number }) {
  const reduced = useReducedMotion();
  const enter = useSharedValue(reduced ? 1 : 0);
  const shine = useSharedValue(0);
  const glint = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    enter.value = withDelay(delay, withSpring(1, { damping: 20, stiffness: 210, mass: .9, overshootClamping: false }));
    shine.value = withDelay(delay + 300, withSequence(withTiming(1, { duration: 170, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 420, easing: Easing.in(Easing.quad) })));
    glint.value = withDelay(delay + 360, withSequence(withTiming(1, { duration: 200, easing: Easing.out(Easing.back(2)) }), withTiming(0, { duration: 320, easing: Easing.in(Easing.cubic) })));
    return () => { cancelAnimation(enter); cancelAnimation(shine); cancelAnimation(glint); };
  }, [delay, enter, glint, reduced, shine]);
  const badge = useAnimatedStyle(() => ({
    opacity: Math.min(1, enter.value * 2),
    transform: [{ translateY: (1 - enter.value) * size * .35 }, { scale: .55 + .45 * enter.value }],
  }));
  const crown = useAnimatedProps(() => ({ fillOpacity: shine.value * .85 }));
  const spark = useAnimatedStyle(() => ({ opacity: glint.value, transform: [{ scale: .3 + .7 * glint.value }, { rotate: `${glint.value * 45}deg` }] }));
  const sparkSize = Math.max(6, size * .42);
  return <View style={{ width: size, height: size }}>
    <Reanimated.View style={[{ width: size, height: size }, badge]}>
      <Svg accessible={false} width={size} height={size} viewBox="4.6 5.4 14.8 14.8">
        {FACETS.map((facet) => <Polygon key={facet.points} points={facet.points} fill={facet.fill} stroke="#0B4FA8" strokeWidth={.45} strokeLinejoin="round" />)}
        <AnimatedPolygon points="5.5,10.4 8.6,6.9 15.4,6.9 18.5,10.4" fill="#FFFFFF" animatedProps={crown} />
      </Svg>
    </Reanimated.View>
    <Reanimated.View pointerEvents="none" style={[{ position: 'absolute', width: sparkSize, height: sparkSize, top: -sparkSize * .3, right: -sparkSize * .35 }, spark]}>
      <Svg width={sparkSize} height={sparkSize} viewBox="0 0 10 10">
        <Path d="M5 0 L6 4 L10 5 L6 6 L5 10 L4 6 L0 5 L4 4 Z" fill="#7DB4FF" />
      </Svg>
    </Reanimated.View>
  </View>;
}
