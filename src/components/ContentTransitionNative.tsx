import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';
export function ContentTransitionNative({ children, previous }: { children: ReactNode; previous: ReactNode }) {
  const [old, setOld] = useState(previous);
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 1 : 0);
  useEffect(() => { progress.value = withTiming(1, { duration: reduced ? 0 : 340, easing: Easing.out(Easing.quad) }); const timer = setTimeout(() => setOld(null), reduced ? 0 : 360); return () => { cancelAnimation(progress); clearTimeout(timer); }; }, [progress, reduced]);
  // Sequential, not overlapping: the old view is gone before the new one fades up.
  const style = useAnimatedStyle(() => { const p = Math.max(0, (progress.value - .35) / .65); return { opacity: p, transform: [{ translateY: (1 - p) * 10 }] }; });
  const outgoing = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - progress.value / .35), transform: [{ translateY: -6 * Math.min(1, progress.value / .35) }] }));
  return <View style={{ flex: 1 }}>{old ? <Reanimated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, outgoing]}>{old}</Reanimated.View> : null}<Reanimated.View pointerEvents={old ? 'none' : 'auto'} style={[{ flex: 1 }, style]}>{children}</Reanimated.View></View>;
}
