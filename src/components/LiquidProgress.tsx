import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Reanimated, { cancelAnimation, useAnimatedProps, useSharedValue, withSequence, withSpring, withTiming, Easing } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';

const AnimatedPath = Reanimated.createAnimatedComponent(Path);
/** Segment drawing space: 100 wide (stretched to the segment), H tall. */
const W = 100, H = 10;
/** Never a zero-size shape (see make/physics.ts NOTHING): an off-canvas speck instead. */
const NONE = 'M-50,-50h1v1h-1Z';

/**
 * The guided mode's step bar, filled with the drink itself: moving on a step pours liquid along the next segment. Its
 * leading edge is a curved surface that leans forward while it flows, then rocks back and settles like liquid coming
 * to rest. `current` is half filled; everything before it is full.
 */
export function LiquidProgress({ count, index, colour, track }: { count: number; index: number; colour: string; track: string }) {
  return <View style={st.row} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: count, now: Math.min(index, count) }}>
    {Array.from({ length: count }, (_, step) => <Segment key={step} target={step < index ? 1 : step === index ? .5 : 0} colour={colour} track={track} />)}
  </View>;
}

function Segment({ target, colour, track }: { target: number; colour: string; track: string }) {
  const reduced = useReducedMotion();
  const level = useSharedValue(target);
  /** How far the surface leans: + forward (flowing), - back; a spring makes it rock and settle. */
  const lean = useSharedValue(0);
  useEffect(() => {
    if (reduced) { cancelAnimation(level); cancelAnimation(lean); level.value = target; lean.value = 0; return; }
    const filling = target > level.value;
    const span = Math.abs(target - level.value);
    if (span < .001) return;
    const duration = 380 + 520 * span;
    level.value = withTiming(target, { duration, easing: Easing.bezier(.33, 0, .2, 1) });
    // Lean into the flow while it runs, then release: the spring overshoots back and settles (sloshing to a stop).
    lean.value = withSequence(
      withTiming(filling ? 1 : -1, { duration: Math.min(220, duration * .3), easing: Easing.out(Easing.quad) }),
      withTiming(filling ? .8 : -.8, { duration: duration * .55 }),
      withSpring(0, { stiffness: 220, damping: 7, mass: .6 }),
    );
  }, [target, reduced, level, lean]);

  const body = useAnimatedProps(() => {
    const x = level.value * W;
    if (x < .4) return { d: NONE };
    // The surface: a vertical meniscus whose top runs ahead of its bottom by the lean, bowed slightly forward.
    const a = Math.max(-6, Math.min(6, lean.value * 5)) * Math.min(1, x / 12);
    const top = Math.min(W + 6, x + a), bottom = Math.min(W + 6, x - a);
    const mid = (top + bottom) / 2 + 1.6;
    return { d: `M0,0L${top.toFixed(2)},0C${(top + 1.2).toFixed(2)},${(H * .35).toFixed(2)} ${(mid).toFixed(2)},${(H * .5).toFixed(2)} ${(mid).toFixed(2)},${(H * .5).toFixed(2)}C${(mid).toFixed(2)},${(H * .5).toFixed(2)} ${(bottom + 1.2).toFixed(2)},${(H * .65).toFixed(2)} ${bottom.toFixed(2)},${H}L0,${H}Z` };
  });
  // A light catching the top of the liquid.
  const shine = useAnimatedProps(() => {
    const x = level.value * W;
    if (x < 3) return { d: NONE };
    const a = Math.max(-6, Math.min(6, lean.value * 5)) * Math.min(1, x / 12);
    const end = Math.max(1, Math.min(W, x + a * .6) - 2);
    return { d: `M1.5,1.4L${end.toFixed(2)},1.4L${end.toFixed(2)},3L1.5,3Z` };
  });

  return <View style={[st.track, { backgroundColor: track }]}>
    <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
      <AnimatedPath animatedProps={body} fill={colour} />
      <AnimatedPath animatedProps={shine} fill="#FFFFFF" fillOpacity={.28} />
    </Svg>
  </View>;
}

const st = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', gap: 6 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
});
