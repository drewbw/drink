import { useEffect, useRef, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { colors } from '../theme';

/** A card's arrival spring (CARD_SPRING in lib/homeSwipe, kept in step by hand): fast off the mark, lands exactly, never overshoots. */
const ENTER_SPRING = { stiffness: 800, damping: 57, mass: 1, overshootClamping: true, energyThreshold: 1.2e-4 } as const;

export type EventExitSurfaceProps = {
  exiting: boolean;
  height: number;
  duration: number;
  curve: readonly [number, number, number, number];
  onExited: () => void;
  /** Slide up into place on arrival (the route itself then opens with no animation of its own). */
  entering?: boolean;
  onEntered?: () => void;
  children: ReactNode;
};

export function EventExitSurfaceNative({ exiting, height, duration, curve, onExited, entering = false, onEntered, children }: EventExitSurfaceProps) {
  // 0 in place, 1 a screen below. Arriving, it starts below and is on its way up from its very first frame, on the
  // UI thread: the same spring a card arrives on, which lands exactly, without drifting or overshooting.
  const progress = useSharedValue(entering ? 1 : 0);
  const arriving = useRef(entering);
  const entered = useRef(onEntered); entered.current = onEntered;
  const epoch = useRef(0);
  useEffect(() => {
    if (!arriving.current) return;
    const land = () => { if (!arriving.current) return; arriving.current = false; entered.current?.(); };
    progress.value = withSpring(0, ENTER_SPRING, (finished) => { if (finished) scheduleOnRN(land); });
  }, [progress]);
  useEffect(() => {
    const current = ++epoch.current;
    if (!exiting) {
      if (!arriving.current) progress.value = 0;
      return;
    }
    arriving.current = false;
    const finish = () => { if (epoch.current === current) onExited(); };
    progress.value = withTiming(1, { duration, easing: Easing.bezier(...curve) }, (finished) => {
      if (finished) scheduleOnRN(finish);
    });
    return () => { epoch.current++; cancelAnimation(progress); };
  }, [curve, duration, exiting, onExited, progress]);
  const motion = useAnimatedStyle(() => ({ transform: [{ translateY: progress.value * height }] }));
  return <Reanimated.View style={[styles.surface, motion]} pointerEvents={exiting ? 'none' : 'auto'}>{children}</Reanimated.View>;
}

const styles = StyleSheet.create({
  surface: { flex: 1, backgroundColor: colors.surface },
});
