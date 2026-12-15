import { useEffect, useRef } from 'react';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { LIQUID } from '../lib/liquid';
import type { EntranceProps } from './Motion';
import { SOFT_FADE, type EntranceMode } from './ScreenMotion';

/**
 * Content fades in while it rises on a soft spring, so staggered lists land like drops rather than
 * slide on rails. In "soft" mode (content arriving after its screen has landed) it only crossfades
 * in place: no travel or scale, so late data never looks like the page loading a second time.
 */
/** LIQUID.entrance with the damping raised to critical: the same pace off the mark, rising straight to rest. */
const ENTRANCE_EXACT = { damping: 26, stiffness: 190, mass: .85 } as const;

export function EntranceNative({ children, fade = true, delay = 0, distance = 18, duration = 460, style, immediate, mode = 'full', exact = false }: EntranceProps & { immediate: boolean; mode?: EntranceMode; exact?: boolean }) {
  const soft = mode === 'soft';
  const revealed = useRef(immediate);
  const rise = useSharedValue(immediate || soft ? 1 : 0);
  const opacity = useSharedValue(immediate ? 1 : 0);
  useEffect(() => {
    if (immediate || revealed.current) { rise.value = 1; opacity.value = 1; revealed.current = true; return; }
    if (soft) {
      opacity.value = withDelay(Math.min(delay, 90), withTiming(1, { duration: SOFT_FADE, easing: Easing.out(Easing.quad) }));
    } else {
      rise.value = withDelay(delay, withSpring(1, exact ? ENTRANCE_EXACT : LIQUID.entrance));
      // Opacity keeps the caller's duration (capped), so long-standing timings stay familiar.
      opacity.value = withDelay(delay, withTiming(1, { duration: Math.min(duration, 360), easing: Easing.out(Easing.cubic) }));
    }
    const reveal = setTimeout(() => { revealed.current = true; rise.value = 1; opacity.value = 1; }, delay + duration + 500);
    return () => { clearTimeout(reveal); cancelAnimation(rise); cancelAnimation(opacity); };
    // The entrance plays once, on mount; later prop changes never replay it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const motion = useAnimatedStyle(() => ({
    // Soft arrivals always fade, even where the full entrance would only rise.
    opacity: fade || soft ? opacity.value : 1,
    // A fade-only arrival (distance 0) doesn't swell either.
    transform: distance ? [{ translateY: distance * (1 - rise.value) }, { scale: .985 + .015 * Math.min(1, rise.value) }] : [],
  }));
  return <Reanimated.View style={[style, motion]}>{children}</Reanimated.View>;
}
