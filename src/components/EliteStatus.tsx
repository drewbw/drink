import { useEffect } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Reanimated, { cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, Easing } from 'react-native-reanimated';
import Svg, { Polygon } from 'react-native-svg';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';
import { VERIFIED_BADGE_SIZE } from './VerifiedBadge';

/**
 * Elite palette. Deliberately quiet so it sits inside the brand: ink and white surfaces,
 * hairline borders, and one cool crystal accent carried by the diamond itself.
 */
export const ELITE = {
  card: colors.surface,
  cardDeep: colors.surface,
  champagne: colors.ink,
  champagneSoft: colors.muted,
  champagneMuted: colors.muted,
  crystal: '#5E7FA6',
  metal: [colors.line, colors.line] as const,
  fill: [colors.ink, colors.ink] as const,
};

// Facets of a brilliant cut in a 24 x 24 box: crown (table + two sides) over three pavilion facets.
// Cool, desaturated crystal tones so the stone reads as a diamond without shouting.
const FACETS: { points: string; fill: string }[] = [
  { points: '5.5,10.4 8.6,6.9 10.1,10.4', fill: '#D7E3F0' },
  { points: '8.6,6.9 15.4,6.9 13.9,10.4 10.1,10.4', fill: '#F4F8FC' },
  { points: '15.4,6.9 18.5,10.4 13.9,10.4', fill: '#C6D6E8' },
  { points: '5.5,10.4 10.1,10.4 12,18.4', fill: '#9DB5D1' },
  { points: '10.1,10.4 13.9,10.4 12,18.4', fill: '#DCE7F2' },
  { points: '13.9,10.4 18.5,10.4 12,18.4', fill: '#B3C7DD' },
];

/** A faceted diamond glyph, cropped to the stone so it can sit on its own beside a name. */
export function EliteDiamond({ size = VERIFIED_BADGE_SIZE }: { size?: number; seal?: boolean }) {
  return <Svg accessible={false} width={size} height={size} viewBox="4.6 5.4 14.8 14.8">
    {FACETS.map((facet) => <Polygon key={facet.points} points={facet.points} fill={facet.fill} stroke="#3F5F86" strokeWidth={.5} strokeLinejoin="round" />)}
  </Svg>;
}

/**
 * The name-row diamond rolls in from the left (it sits on the left of the name), mirroring the
 * verified tick rolling in from the right, then settles with a soft spring.
 */
export function EliteDiamondReveal({ delay = 260, size = VERIFIED_BADGE_SIZE }: { delay?: number; size?: number }) {
  const reduced = useReducedMotion();
  const travel = Math.PI * size;
  const x = useSharedValue(reduced ? 0 : -travel);
  const fade = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) { x.value = 0; fade.value = 1; return; }
    x.value = withDelay(delay, withSpring(0, { damping: 13, stiffness: 120, mass: .8 }));
    fade.value = withDelay(delay, withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) }));
    return () => { cancelAnimation(x); cancelAnimation(fade); };
  }, [delay, fade, reduced, x]);
  const style = useAnimatedStyle(() => ({ opacity: fade.value, transform: [{ translateX: x.value }, { rotate: `${(x.value / travel) * 360}deg` }] }));
  return <Reanimated.View pointerEvents="none" style={[{ width: size, height: size }, style]}>
    <EliteDiamond size={size} />
  </Reanimated.View>;
}

/** Kept for compatibility; elite surfaces no longer animate a sheen. */
export function EliteSheen(_: { delay?: number; period?: number; style?: StyleProp<ViewStyle> }) {
  return null;
}

/** The status pill under the handle: white, hairline border, small diamond, letter-spaced type. */
export function EliteBadge() {
  return <View accessibilityLabel="drink2 Elite member" accessibilityRole="text" accessible style={styles.badge}>
    <EliteDiamond size={12} />
    <Text allowFontScaling={false} style={styles.badgeText}>ELITE</Text>
  </View>;
}

const styles = StyleSheet.create({
  badge: {
    marginTop: 12,
    height: 26,
    minWidth: 84,
    borderRadius: 999,
    paddingLeft: 11,
    paddingRight: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.canvas,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.line,
  },
  // Letter spacing adds trailing space after the last glyph; the negative margin re-centres it.
  badgeText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, lineHeight: 12, letterSpacing: 2.4, marginRight: -2.4 },
});
