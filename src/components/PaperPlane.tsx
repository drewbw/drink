import { Ionicons } from '@expo/vector-icons';
import { useRef } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Reanimated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { LIQUID } from '../lib/liquid';
import { useReducedMotion } from '../lib/motionPreferences';

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** How long each take-off lasts; a landing never starts before it's over. */
const FLIGHT_MS = { lift: 560, swipe: 620 } as const;

/** `lift` floats up and away; `swipe` winds back, then whips across the button face with speed lines (Moments). */
export type PlaneFlight = keyof typeof FLIGHT_MS;

/**
 * The paper-plane send, shared by song requests, messages and Moments. `takeOff()` on press: the button crouches,
 * the plane tilts back and flies away up and to the right. `land(true)` pops a tick in with a ripple, then a fresh
 * plane glides back in from the lower left; `land(false)` just brings the plane home. Pressing again mid-flight
 * simply starts a new flight (sends are never held up by the animation).
 */
export function usePaperPlane() {
  const reduced = useReducedMotion();
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const turn = useSharedValue(0);
  const size = useSharedValue(1);
  const shown = useSharedValue(1);
  const squash = useSharedValue(1);
  const tick = useSharedValue(0);
  const ripple = useSharedValue(0);
  const streak = useSharedValue(0);
  const flight = useRef({ id: 0, started: 0, ms: FLIGHT_MS.lift as number });

  const comeHome = () => {
    x.value = reduced ? 0 : -20; y.value = reduced ? 0 : 20; turn.value = 0; size.value = reduced ? 1 : .7;
    x.value = withSpring(0, LIQUID.settle); y.value = withSpring(0, LIQUID.settle); size.value = withSpring(1, LIQUID.settle);
    shown.value = withTiming(1, { duration: 200 });
  };

  const takeOff = (kind: PlaneFlight = 'lift') => {
    flight.current = { id: flight.current.id + 1, started: Date.now(), ms: FLIGHT_MS[kind] };
    tick.value = withTiming(0, { duration: 80 });
    squash.value = withSequence(withTiming(.86, { duration: 100 }), withSpring(1, LIQUID.boop));
    if (reduced) { shown.value = withTiming(0, { duration: 140 }); return flight.current.id; }
    x.value = 0; y.value = 0; turn.value = 0; size.value = 1; shown.value = 1;
    if (kind === 'swipe') {
      // Wind back like a throw, then whip across: a dip and a climb make the path a swoosh, not a straight line.
      const windUp = { duration: 150, easing: Easing.out(Easing.quad) };
      const whip = { duration: 330, easing: Easing.bezier(.55, 0, .25, 1) };
      x.value = withSequence(withTiming(-9, windUp), withTiming(78, whip));
      y.value = withSequence(withTiming(4, windUp), withTiming(9, { duration: 110, easing: Easing.out(Easing.quad) }), withTiming(-38, { duration: 220, easing: Easing.in(Easing.cubic) }));
      turn.value = withSequence(withTiming(-22, windUp), withTiming(4, { duration: 110 }), withTiming(32, { duration: 220, easing: Easing.in(Easing.quad) }));
      size.value = withSequence(withTiming(.9, windUp), withTiming(1.12, { duration: 110 }), withTiming(.55, { duration: 220, easing: Easing.in(Easing.quad) }));
      shown.value = withDelay(340, withTiming(0, { duration: 200 }));
      streak.value = 0;
      streak.value = withDelay(150, withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) }));
      return flight.current.id;
    }
    const away = { duration: 440, easing: Easing.in(Easing.cubic) };
    x.value = withSequence(withTiming(-4, { duration: 120 }), withTiming(58, away));
    y.value = withSequence(withTiming(4, { duration: 120 }), withTiming(-58, away));
    turn.value = withSequence(withTiming(-10, { duration: 120 }), withTiming(14, away));
    size.value = withDelay(120, withTiming(.5, away));
    shown.value = withDelay(300, withTiming(0, { duration: 260 }));
    return flight.current.id;
  };

  /** Finishes a flight. `holdTick` keeps the tick up (the screen is about to close), instead of a new plane. */
  const land = async (ok: boolean, options?: { holdTick?: boolean }) => {
    const { id, started, ms } = flight.current;
    await wait(Math.max(0, (reduced ? 160 : ms) - (Date.now() - started)));
    if (id !== flight.current.id) return; // a newer flight took over
    if (ok) {
      tick.value = options?.holdTick ? withSpring(1, LIQUID.boop) : withSequence(withSpring(1, LIQUID.boop), withDelay(620, withTiming(0, { duration: 180 })));
      if (!reduced) { ripple.value = 0; ripple.value = withTiming(1, { duration: 620, easing: Easing.out(Easing.cubic) }); }
      if (options?.holdTick) return;
      await wait(900);
      if (id !== flight.current.id) return;
    }
    comeHome();
  };

  const plane = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateX: x.value }, { translateY: y.value }, { rotate: `${turn.value}deg` }, { scale: size.value }],
  }));
  const tickStyle = useAnimatedStyle(() => ({ opacity: tick.value, transform: [{ scale: .4 + tick.value * .6 }] }));
  const rippleStyle = useAnimatedStyle(() => ({ opacity: (1 - ripple.value) * .35, transform: [{ scale: 1 + ripple.value * .7 }] }));
  const squashStyle = useAnimatedStyle(() => ({ transform: [{ scale: squash.value }] }));
  /** Speed lines left behind by a swipe: they stretch out of the plane's wake, then thin away to the right. */
  const streakStyle = useAnimatedStyle(() => {
    const t = streak.value;
    return { opacity: t <= 0 || t >= 1 ? 0 : Math.min(1, t * 5) * (1 - t), transform: [{ translateX: -14 + t * 46 }, { scaleX: .2 + Math.sin(Math.PI * Math.min(1, t * 1.4)) * 1.1 }] };
  });
  /** Fades in what sits under the plane (a spinner while uploading) once the plane has gone. */
  const underStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - shown.value - tick.value) }));
  return { takeOff, land, comeHome, shown, styles: { plane, tick: tickStyle, ripple: rippleStyle, squash: squashStyle, under: underStyle, streak: streakStyle } };
}

export type PaperPlane = ReturnType<typeof usePaperPlane>;

/** The plane and the tick that replaces it, stacked in the middle of a send button. */
export function PaperPlaneGlyph({ plane, color, size = 21, tickSize = 24, outline = false, style }: {
  plane: PaperPlane; color: string; size?: number; tickSize?: number; outline?: boolean; style?: StyleProp<ViewStyle>;
}) {
  return <>
    <Reanimated.View style={[plane.styles.plane, style]}>
      <Ionicons color={color} name={outline ? 'paper-plane-outline' : 'paper-plane'} size={size} style={{ marginLeft: -2, marginTop: 1 }} />
    </Reanimated.View>
    <Reanimated.View pointerEvents="none" style={[styles.center, plane.styles.tick]}><Ionicons color={color} name="checkmark" size={tickSize} /></Reanimated.View>
  </>;
}

/** The soft ring that spreads out behind the button when a send lands. Sized like the button face. */
export function PaperPlaneRipple({ plane, diameter, color }: { plane: PaperPlane; diameter: number; color: string }) {
  return <Reanimated.View pointerEvents="none" style={[styles.ripple, { width: diameter, height: diameter, borderRadius: diameter / 2, backgroundColor: color }, plane.styles.ripple]} />;
}

/** The speed lines a `swipe` leaves across the button face. Put it before the glyph so it sits behind the plane. */
export function PaperPlaneStreak({ plane, color }: { plane: PaperPlane; color: string }) {
  return <Reanimated.View pointerEvents="none" style={[styles.center, plane.styles.streak]}>
    <Reanimated.View style={[styles.line, { width: 26, marginLeft: -16, backgroundColor: color }]} />
    <Reanimated.View style={[styles.line, { width: 16, marginLeft: -4, marginTop: 5, backgroundColor: color, opacity: .6 }]} />
    <Reanimated.View style={[styles.line, { width: 10, marginLeft: -22, marginTop: 5, backgroundColor: color, opacity: .4 }]} />
  </Reanimated.View>;
}

/** Re-exported so buttons can drive their own pieces from the plane's values. */
export type PlaneValue = SharedValue<number>;

const styles = StyleSheet.create({
  center: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  ripple: { position: 'absolute' },
  line: { height: 2.5, borderRadius: 2 },
});
