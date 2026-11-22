import { useEffect, useRef, type ReactNode } from 'react';
import { View } from 'react-native';
import Reanimated, { cancelAnimation, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors } from '../theme';
import { ORDER_COLLAPSE_SPRING, ORDER_DETAIL_FADE_STOPS, ORDER_DETAIL_FADE_VALUES, ORDER_TICKET_GAP } from '../lib/orderCollapseMotion';

export function OrderCollapseNative({ collapsing, radius, onCollapsed, children }: { collapsing: boolean; radius: number; onCollapsed: () => void; children: ReactNode }) {
  const measured = useRef(0), generation = useRef(0), callback = useRef(onCollapsed); callback.current = onCollapsed;
  const height = useSharedValue(-1), progress = useSharedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    const epoch = ++generation.current;
    if (!collapsing) { height.value = -1; progress.value = 0; return; }
    const done = () => { if (epoch === generation.current) callback.current(); };
    height.value = measured.current;
    const settled = (finished?: boolean) => { 'worklet'; if (finished) scheduleOnRN(done); };
    // A clamped spring: the row eases shut with liquid weight but never bounces open again.
    progress.value = reduced ? withTiming(1, { duration: 0 }, settled) : withSpring(1, ORDER_COLLAPSE_SPRING, settled);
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
    transform: [{ translateY: reduced ? 0 : -12 * progress.value }, { scale: reduced ? 1 : 1 - .05 * progress.value }],
  }));
  return <Reanimated.View style={space}>
    <Reanimated.View style={[{ borderRadius: radius, overflow: 'hidden', backgroundColor: collapsing ? colors.ink : undefined }, shell]}>
      <View onLayout={collapsing ? undefined : event => { measured.current = event.nativeEvent.layout.height; }}>
        {/* Flatten the card into one layer while it fades: Android otherwise applies the alpha to each
            child separately, so the card's light fill and hairline rim show through the ink. */}
        <Reanimated.View needsOffscreenAlphaCompositing={collapsing} renderToHardwareTextureAndroid={collapsing} style={details}>{children}</Reanimated.View>
      </View>
    </Reanimated.View>
  </Reanimated.View>;
}
