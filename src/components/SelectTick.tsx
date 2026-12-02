import { memo, useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Reanimated, { Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors } from '../theme';

const AnimatedPath = Reanimated.createAnimatedComponent(Path);
const CHECK = 'M6.5 11.2 L9.6 14.2 L15.6 8.2';
const LENGTH = 13;

/**
 * A selected tick that arrives smoothly: the ink dot eases in, then the check draws itself on, stroke by stroke.
 * No bounce or overshoot. Going away it simply fades. Already-selected cards show it at rest, with no animation.
 */
export const SelectTick = memo(function SelectTick({ on, size = 22 }: { on: boolean; size?: number }) {
  const reduced = useReducedMotion();
  const dot = useSharedValue(on ? 1 : 0);
  const draw = useSharedValue(on ? 1 : 0);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (reduced) { dot.value = on ? 1 : 0; draw.value = on ? 1 : 0; return; }
    if (on) {
      draw.value = 0;
      dot.value = withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) });
      draw.value = withDelay(120, withTiming(1, { duration: 300, easing: Easing.out(Easing.quad) }));
    } else {
      dot.value = withTiming(0, { duration: 160, easing: Easing.in(Easing.quad) });
    }
  }, [dot, draw, on, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: dot.value, transform: [{ scale: .6 + dot.value * .4 }] }));
  const stroke = useAnimatedProps(() => ({ strokeDashoffset: LENGTH * (1 - draw.value) }));
  return <Reanimated.View pointerEvents="none" style={[s.dot, { width: size, height: size, borderRadius: size / 2 }, style]}>
    <Svg width={size} height={size} viewBox="0 0 22 22">
      <AnimatedPath d={CHECK} fill="none" stroke={colors.inverse} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={LENGTH} animatedProps={stroke} />
    </Svg>
  </Reanimated.View>;
});

const s = StyleSheet.create({
  dot: { position: 'absolute', top: 9, right: 9, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
});
