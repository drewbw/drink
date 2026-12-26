import { useCallback, useEffect, useRef, type ReactNode } from 'react';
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
  /**
   * Filled with a function that starts the exit straight away on the UI thread. The screen calls it the moment
   * back is pressed, so the slide never waits for the (large) event page to re-render with `exiting` first.
   */
  starter?: { current: (() => void) | null };
  children: ReactNode;
};

export function EventExitSurfaceNative({ exiting, height, duration, curve, onExited, entering = false, onEntered, starter, children }: EventExitSurfaceProps) {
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
  // Read through a ref, so a re-render mid-slide (live event data keeps arriving) never restarts the animation.
  const config = useRef({ duration, curve, onExited }); config.current = { duration, curve, onExited };
  const leaving = useRef(false);
  const start = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    arriving.current = false;
    const current = ++epoch.current;
    const finish = () => { if (epoch.current === current) config.current.onExited(); };
    progress.value = withTiming(1, { duration: config.current.duration, easing: Easing.bezier(...config.current.curve) }, (finished) => {
      if (finished) scheduleOnRN(finish);
    });
  }, [progress]);
  useEffect(() => {
    if (!starter) return;
    starter.current = start;
    return () => { if (starter.current === start) starter.current = null; };
  }, [start, starter]);
  useEffect(() => {
    if (exiting) { start(); return; }
    // Not leaving (first mount, or an exit that was called off): back in place.
    if (leaving.current) { leaving.current = false; epoch.current++; cancelAnimation(progress); }
    if (!arriving.current) progress.value = 0;
  }, [exiting, progress, start]);
  useEffect(() => () => { epoch.current++; cancelAnimation(progress); }, [progress]);
  const motion = useAnimatedStyle(() => ({ transform: [{ translateY: progress.value * height }] }));
  return <Reanimated.View style={[styles.surface, motion]} pointerEvents={exiting ? 'none' : 'auto'}>{children}</Reanimated.View>;
}

const styles = StyleSheet.create({
  surface: { flex: 1, backgroundColor: colors.surface },
});
