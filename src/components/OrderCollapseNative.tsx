import { useEffect, useRef, type ReactNode } from 'react';
import { View } from 'react-native';
import Reanimated, { cancelAnimation, Easing, interpolate, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors } from '../theme';
import { ORDER_COLLAPSE_CURVE, ORDER_COLLAPSE_DURATION, ORDER_DETAIL_FADE_STOPS, ORDER_DETAIL_FADE_VALUES, ORDER_TICKET_GAP } from '../lib/orderCollapseMotion';

export function OrderCollapseNative({ collapsing, radius, onCollapsed, children }: { collapsing: boolean; radius: number; onCollapsed: () => void; children: ReactNode }) {
  const measured = useRef(0), generation = useRef(0), callback = useRef(onCollapsed); callback.current = onCollapsed;
  const height = useSharedValue(-1), progress = useSharedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    const epoch = ++generation.current;
    if (!collapsing) { height.value = -1; progress.value = 0; return; }
    const done = () => { if (epoch === generation.current) callback.current(); };
    height.value = measured.current;
    progress.value = withTiming(1, { duration: reduced ? 0 : ORDER_COLLAPSE_DURATION, easing: Easing.bezier(...ORDER_COLLAPSE_CURVE) }, (finished) => {
      if (finished) scheduleOnRN(done);
    });
    return () => { generation.current++; cancelAnimation(progress); };
  }, [collapsing, height, progress, reduced]);

  const space = useAnimatedStyle(() => ({
    height: height.value < 0 ? undefined : (height.value + ORDER_TICKET_GAP) * (1 - progress.value),
    paddingBottom: height.value < 0 ? ORDER_TICKET_GAP : 0,
  }));
  const shell = useAnimatedStyle(() => ({
    height: height.value < 0 ? undefined : height.value * (1 - progress.value),
  }));
  const details = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, ORDER_DETAIL_FADE_STOPS, ORDER_DETAIL_FADE_VALUES),
    transform: [{ translateY: reduced ? 0 : -12 * progress.value }],
  }));
  return <Reanimated.View style={space}>
    <Reanimated.View style={[{ borderRadius: radius, overflow: 'hidden', backgroundColor: collapsing ? colors.ink : undefined }, shell]}>
      <View onLayout={collapsing ? undefined : event => { measured.current = event.nativeEvent.layout.height; }}>
        <Reanimated.View style={details}>{children}</Reanimated.View>
      </View>
    </Reanimated.View>
  </Reanimated.View>;
}
