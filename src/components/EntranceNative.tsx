import { useEffect, useRef } from 'react';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import type { EntranceProps } from './Motion';

export function EntranceNative({ children, fade = true, delay = 0, distance = 18, duration = 460, style, immediate }: EntranceProps & { immediate: boolean }) {
  const revealed = useRef(immediate);
  const progress = useSharedValue(immediate ? 1 : 0);
  useEffect(() => {
    if (immediate || revealed.current) { progress.value = 1; revealed.current = true; return; }
    else progress.value = withDelay(delay, withTiming(1, { duration, easing: Easing.out(Easing.cubic) }));
    const reveal = setTimeout(() => { revealed.current = true; progress.value = 1; }, delay + duration + 500);
    return () => { clearTimeout(reveal); cancelAnimation(progress); };
  }, [delay, duration, immediate, progress]);
  const motion = useAnimatedStyle(() => ({ opacity: fade ? progress.value : 1, transform: [{ translateY: distance * (1 - progress.value) }] }));
  return <Reanimated.View style={[style, motion]}>{children}</Reanimated.View>;
}
