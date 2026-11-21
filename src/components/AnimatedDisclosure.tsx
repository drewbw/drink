import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, View } from 'react-native';
import { useReducedMotion } from '../lib/motionPreferences';
import { nativeMotionAvailable } from '../lib/nativeMotion';
export type DisclosureTiming = { duration: number; curve: readonly [number, number, number, number] };
type Props = { open: boolean; children: ReactNode; timing?: DisclosureTiming };
const DEFAULT_CURVE = [.22, 1, .36, 1] as const;

const NativeHeight = nativeMotionAvailable ? (require('./AutoHeightNative') as typeof import('./AutoHeightNative')).AutoHeightNative : null;

/** Measure once at natural height, then retain the content while it folds away. */
export function AnimatedDisclosure({ open, children, timing }: Props) {
  if (NativeHeight) return <NativeHeight open={open} timing={timing}>{children}</NativeHeight>;
  return <FallbackDisclosure open={open} timing={timing}>{children}</FallbackDisclosure>;
}
function FallbackDisclosure({ open, children, timing }: Props) {
  const reduced = useReducedMotion();
  const [height, setHeight] = useState(0);
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.timing(progress, { toValue: open ? height : 0, duration: reduced ? 0 : timing?.duration ?? 360, easing: Easing.bezier(...(timing?.curve ?? DEFAULT_CURVE)), useNativeDriver: false });
    animation.start(); return () => animation.stop();
  }, [open, height, progress, reduced, timing]);
  return <Animated.View {...(!open ? { 'aria-hidden': true } : {})} pointerEvents={open ? 'auto' : 'none'} accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'} style={{ height: progress, overflow: 'hidden' }}>
    <View onLayout={(event) => setHeight(event.nativeEvent.layout.height)} style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>{children}</View>
  </Animated.View>;
}
