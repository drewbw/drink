import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Reanimated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useReducedMotion } from '../lib/motionPreferences';
import { VERIFIED_BADGE_SIZE } from './VerifiedBadge';
import { useEntranceMode } from './ScreenMotion';

const EASE_OUT = Easing.bezier(.22, 1, .36, 1);

/**
 * Content that arrives after the page is already on screen. Instead of snapping into the layout,
 * the space it needs glides open while the content rises, un-blurs (scale) and fades in, so
 * nothing below it jumps.
 */
export function SmoothReveal({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  // Offscreen (preloaded) screens show it settled rather than gliding open where nobody can see.
  const offscreen = useEntranceMode() === 'none';
  const reduced = useReducedMotion() || offscreen;
  const [height, setHeight] = useState(0);
  const open = useSharedValue(reduced ? 1 : 0);
  const content = useSharedValue(reduced ? 1 : 0);
  const measuredHeight = useSharedValue(0);

  const measure = useCallback((event: LayoutChangeEvent) => {
    const next = Math.ceil(event.nativeEvent.layout.height);
    setHeight(previous => previous === next ? previous : next);
  }, []);

  useEffect(() => {
    measuredHeight.value = height;
  }, [height, measuredHeight]);

  useEffect(() => {
    if (!height || reduced) return;
    open.value = withDelay(delay, withTiming(1, { duration: 420, easing: EASE_OUT }));
    content.value = withDelay(delay + 80, withTiming(1, { duration: 480, easing: EASE_OUT }));
    return () => { cancelAnimation(open); cancelAnimation(content); };
    // Only the first measurement starts the entrance; later size changes follow instantly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height > 0, reduced]);

  const frame = useAnimatedStyle(() => ({
    height: open.value >= 1 ? measuredHeight.value : measuredHeight.value * open.value,
    overflow: open.value >= 1 ? 'visible' as const : 'hidden' as const,
  }));
  const inner = useAnimatedStyle(() => ({
    opacity: content.value,
    transform: [
      { translateY: interpolate(content.value, [0, 1], [6, 0]) },
    ],
  }));

  return <Reanimated.View collapsable={false} style={[style, frame]}>
    <Reanimated.View onLayout={measure} style={[styles.measure, inner]}>{children}</Reanimated.View>
  </Reanimated.View>;
}

/** Fill a progress bar from empty once its card has landed. */
export function useProgressFill(target: number, delay = 0) {
  const reduced = useReducedMotion();
  const fill = useSharedValue(reduced ? target : 0);
  useEffect(() => {
    fill.value = reduced ? target : withDelay(delay, withTiming(target, { duration: 700, easing: EASE_OUT }));
    return () => cancelAnimation(fill);
  }, [delay, fill, reduced, target]);
  return useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));
}

const BADGE_PATH = 'M8.67 3.96 Q12.00 0.30 15.33 3.96 Q20.27 3.73 20.04 8.67 Q23.70 12.00 20.04 15.33 Q20.27 20.27 15.33 20.04 Q12.00 23.70 8.67 20.04 Q3.73 20.27 3.96 15.33 Q0.30 12.00 3.96 8.67 Q3.73 3.73 8.67 3.96Z';

/**
 * The verified badge rolls in from the right like a coin and settles beside the name. Rotation is
 * tied to travel (one full turn over its own circumference), so it reads as a real roll, and the
 * small spring overshoot rocks it back into place.
 */
export function VerifiedBadgeReveal({ delay = 140, size = VERIFIED_BADGE_SIZE }: { delay?: number; size?: number }) {
  const offscreen = useEntranceMode() === 'none';
  const reduced = useReducedMotion() || offscreen;
  const travel = Math.PI * size; // one full rotation
  const x = useSharedValue(reduced ? 0 : travel);
  const fade = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) return;
    x.value = withDelay(delay, withSpring(0, { damping: 13, stiffness: 120, mass: .8 }));
    fade.value = withDelay(delay, withTiming(1, { duration: 220, easing: EASE_OUT }));
    return () => { cancelAnimation(x); cancelAnimation(fade); };
  }, [delay, fade, reduced, travel, x]);

  const badge = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: [
      { translateX: x.value },
      { rotate: `${(x.value / travel) * 360}deg` },
    ],
  }));

  return <Reanimated.View pointerEvents="none" style={[{ width: size, height: size }, badge]}>
    <Svg accessible={false} width={size} height={size} viewBox="0 0 24 24">
      <Path fill="#1673E6" d={BADGE_PATH} />
      <Path d="m7.85 12 2.72 2.73 5.57-5.59" fill="none" stroke="#FFFFFF" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.9} />
    </Svg>
  </Reanimated.View>;
}

const styles = StyleSheet.create({
  measure: { position: 'absolute', left: 0, right: 0, top: 0 },
});
