import { useEffect } from 'react';
import { cancelAnimation, Easing, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';

/**
 * A clock that runs 0 → `to` over `duration` ms, again and again, while `running`. Stopped, it stays where it is and
 * carries on from there, so a loop paused behind another screen (or under a moving finger) never jumps on its return.
 */
export function useLoopClock(running: boolean, duration: number, to = 1): SharedValue<number> {
  const clock = useSharedValue(0);
  useEffect(() => {
    if (!running || !(duration > 0) || !(to > 0)) return;
    const at = clock.value >= to || clock.value < 0 ? 0 : clock.value;
    clock.value = at;
    clock.value = withTiming(to, { duration: duration * (1 - at / to), easing: Easing.linear }, (finished) => {
      'worklet';
      if (!finished) return;
      clock.value = 0;
      clock.value = withRepeat(withTiming(to, { duration, easing: Easing.linear }), -1, false);
    });
    return () => cancelAnimation(clock);
  }, [clock, duration, running, to]);
  return clock;
}
