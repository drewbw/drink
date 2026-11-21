import { useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { ModalTransitionContext } from '../lib/modalTransition';
import { useReducedMotion } from '../lib/motionPreferences';
import type { DisclosureTiming } from './AnimatedDisclosure';

const DEFAULT_CURVE = [.22, 1, .36, 1] as const;

/** Animate each measured result height, including updates while the search stays open. */
export function AutoHeightNative({ open, children, timing }: { open: boolean; children: ReactNode; timing?: DisclosureTiming }) {
  const [height, setHeight] = useState(0);
  const transitioning = useContext(ModalTransitionContext);
  const reduced = useReducedMotion();
  const animatedHeight = useSharedValue(0);
  const measure = useCallback((event: LayoutChangeEvent) => {
    const next = Math.ceil(event.nativeEvent.layout.height);
    setHeight(previous => previous === next ? previous : next);
  }, []);
  useEffect(() => {
    animatedHeight.value = withTiming(open ? height : 0, { duration: reduced || transitioning ? 0 : timing?.duration ?? 300, easing: Easing.bezier(...(timing?.curve ?? DEFAULT_CURVE)) });
    return () => cancelAnimation(animatedHeight);
  }, [animatedHeight, height, open, reduced, transitioning, timing]);
  const style = useAnimatedStyle(() => ({ height: animatedHeight.value, overflow: 'hidden' as const }));
  return <Reanimated.View pointerEvents={open ? 'auto' : 'none'} accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'} style={style} collapsable={false}>
    <View onLayout={measure} style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>{children}</View>
  </Reanimated.View>;
}
