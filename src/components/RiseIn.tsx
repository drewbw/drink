import { useEffect, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';

const STAGGER = 65;
const TRAVEL = 18;
/** Quick off the mark with a long, soft landing: no bounce. */
const EASE = Easing.bezier(.16, 1, .3, 1);

/**
 * One piece of a section that arrives together. It holds its full place in the layout from the start, unseen, and
 * once `shown` it rises and fades in, each `order` a beat after the last. Only opacity and position move, on the UI
 * thread, so nothing around it is ever pushed. A piece that turns up late, already `shown`, still rises in on its own.
 */
export function RiseIn({ shown, order = 0, style, children }: { shown: boolean; order?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const reduced = useReducedMotion();
  const fade = useSharedValue(0);
  const rise = useSharedValue(0);
  useEffect(() => {
    if (!shown) return;
    const delay = reduced ? 0 : order * STAGGER;
    fade.value = withDelay(delay, withTiming(1, { duration: reduced ? 160 : 420, easing: Easing.out(Easing.quad) }));
    rise.value = reduced ? 1 : withDelay(delay, withTiming(1, { duration: 760, easing: EASE }));
    return () => { cancelAnimation(fade); cancelAnimation(rise); };
    // Plays once, when it is first shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);
  const motion = useAnimatedStyle(() => ({ opacity: fade.value, transform: [{ translateY: TRAVEL * (1 - rise.value) }] }));
  return <Reanimated.View pointerEvents={shown ? 'auto' : 'none'} style={[style, motion]}>{children}</Reanimated.View>;
}
