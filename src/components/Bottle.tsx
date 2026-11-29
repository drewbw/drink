import { useAmbientMotion } from '../lib/motionActivity';
import { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { nativeMotionAvailable } from '../lib/nativeMotion';
import { colors } from '../theme';

/** `level` is 0-1 of the bottle's own capacity, so a shelf can show how much is actually left. `fizzy` sends bubbles up. */
type Props = { level: number; tint: string; fizzy?: boolean };

const Native = nativeMotionAvailable ? (require('react-native-reanimated') as typeof import('react-native-reanimated')) : null;
const AnimatedPath = Native ? Native.default.createAnimatedComponent(Path) : null;
const AnimatedCircle = Native ? Native.default.createAnimatedComponent(Circle) : null;

const WALL = 1.5;
const BODY = 40;
const NECK = 12;
/** Inside the glass, which is what the liquid and the waves actually live in. */
const INNER = BODY - WALL * 2;
/**
 * Each wave is a near-circle a good deal wider than the bottle, sunk so only its crown breaks the
 * surface. Rounding the corners to 43% rather than a true 50% leaves a slight lobe, so spinning it
 * raises and drops the surface by a couple of pixels — a ripple, without a single extra view.
 */
const WAVE = Math.round(INNER * 1.9);

export const Bottle = memo(function Bottle({ level, tint, fizzy = false }: Props) {
  const active = useAmbientMotion();
  const on = level > 0;
  const fill = useRef(new Animated.Value(level)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const crest = useRef(new Animated.Value(0)).current;
  const swell = useRef(new Animated.Value(0)).current;
  const first = useRef(true);

  useEffect(() => {
    if (!active) { fill.stopAnimation(); fill.setValue(level); pop.stopAnimation(); pop.setValue(1); first.current = false; return; }
    if (first.current) {
      first.current = false;
      return;
    }
    const filling = Animated.spring(fill, { toValue: level, damping: 11, stiffness: 120, mass: .9, useNativeDriver: true, isInteraction: false });
    const bump = Animated.sequence([
      Animated.spring(pop, { toValue: on ? 1.06 : .96, damping: 12, stiffness: 320, mass: .5, useNativeDriver: true, isInteraction: false }),
      Animated.spring(pop, { toValue: 1, damping: 14, stiffness: 260, mass: .5, useNativeDriver: true, isInteraction: false }),
    ]);
    filling.start(); bump.start();
    return () => { filling.stop(); bump.stop(); };
  }, [active, fill, level, on, pop]);

  // With native motion the liquid is a live sloshing simulation (SloshLiquid); this older spin-wave
  // surface is only the fallback for clients without it.
  const storm = Boolean(Native && active);

  // The surface only moves while there is something in the bottle, so an untouched shelf of thirty
  // empty bottles runs no animations at all.
  useEffect(() => {
    if (!on || !active || storm) return;
    crest.setValue(0);
    swell.setValue(0);
    const loops = [
      Animated.loop(Animated.timing(crest, { toValue: 1, duration: 3600, easing: Easing.linear, useNativeDriver: true, isInteraction: false })),
      Animated.loop(Animated.timing(swell, { toValue: 1, duration: 5300, easing: Easing.linear, useNativeDriver: true, isInteraction: false })),
    ];
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [active, crest, on, storm, swell]);

  const spin = (value: Animated.Value, backwards = false) => ({
    transform: [{ rotate: value.interpolate({ inputRange: [0, 1], outputRange: backwards ? ['360deg', '0deg'] : ['0deg', '360deg'] }) }],
  });

  return (
    <Animated.View style={[styles.bottle, { transform: [{ scale: pop }] }]}>
      <View style={[styles.cap, on && styles.capOn]} />
      <View style={styles.neck} />

      {/* Neck, shoulder and body are one silhouette: a single wall of constant width whose top
          corners round hard enough to read as shoulders. Nothing steps in or out. */}
      <View style={styles.vessel}>
        {storm ? <SloshLiquid level={level} tint={tint} fizzy={fizzy} /> : <Animated.View style={[styles.liquid, { height: RISE, transform: [{ translateY: fill.interpolate({ inputRange: [0, 1], outputRange: [RISE, 0], extrapolate: 'clamp' }) }] }]}>
          <View style={[styles.pour, { backgroundColor: tint }]} />
          {on ? <>
            <Animated.View style={[styles.wave, styles.waveBack, { backgroundColor: tint }, spin(swell, true)]} />
            <Animated.View style={[styles.wave, { backgroundColor: tint }, spin(crest)]} />
          </> : null}
        </Animated.View>}

        <Animated.View pointerEvents="none" style={[styles.label, { opacity: fill.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }) }]} />
        <View pointerEvents="none" style={styles.shine} />
      </View>
    </Animated.View>
  );
});

// ---------------------------------------------------------------------------------------------
// SloshLiquid: the liquid surface from linear sloshing theory.
//
// Liquid in a container moves in standing "slosh modes": half a cosine across the bottle, a full
// one, and so on. Each mode is a lightly damped oscillator whose frequency comes from the water-wave
// dispersion relation, w_n^2 = g k_n tanh(k_n h): higher modes ripple faster, and shallow liquid
// (a nearly empty bottle) sloshes slower and lazier, exactly as real liquid does. The scale is
// slowed so the main slosh swings about every 2 s, like a big heavy bottle.
//
// Nothing moves it except motion. The fill level eases to its target like a bottle being moved;
// that motion's ACCELERATION drives the antisymmetric modes (a real container being jerked), and
// the pour drives a little of the symmetric ones. Slow changes barely ripple it; a fast flick of
// the meter starts and stops hard, and the liquid really throws itself about, then rocks itself
// calm. At rest the room keeps it rolling (~4.5 px). It runs on the UI thread.
// ---------------------------------------------------------------------------------------------

const LIQ_W = INNER;
const LIQ_H = 64 - WALL * 2;
/** How far the liquid rises from empty to full (the same travel as the original liquid). */
const RISE = 54;
const SAMPLES = 25;
const MODES = 6;
/** Fundamental slosh at full depth: one swing every ~2.1 s. */
const BASE_OMEGA = Math.PI * .95;
/** Container acceleration -> liquid. Tuned so a tap rocks it gently and a fast flick goes wild. */
const DRIVE = 24;
/** cos(n pi x / L) at every sample, for each mode: the mode shapes, computed once. */
const SHAPES: number[][] = Array.from({ length: MODES }, (_, m) =>
  Array.from({ length: SAMPLES }, (__, i) => Math.cos((m + 1) * Math.PI * (i / (SAMPLES - 1)))));
const BUBBLES = [
  { x: 9, r: .9, speed: .55, offset: .1 },
  { x: 17, r: .6, speed: .8, offset: .55 },
  { x: 24, r: 1.1, speed: .45, offset: .8 },
  { x: 29, r: .7, speed: .95, offset: .3 },
];

type Slosh = { a: number[]; v: number[]; t: number; level: number; speed: number };

/** How strongly the room sways a resting bottle (tuned for a ~4.5 px rolling slosh; a flick still doubles it). */
const AMBIENT = .5;

/**
 * The tiny, never-repeating motion a bottle on a real shelf always has (footsteps, music, the table):
 * a smooth acceleration made of incommensurate slow swells, so the surface keeps rolling gently.
 */
function ambient(t: number) {
  'worklet';
  return AMBIENT * (Math.sin(t * 1.31) + .8 * Math.sin(t * 1.93 + 1.1) + .55 * Math.sin(t * 2.47 + 2.3) + .35 * Math.sin(t * .71 + .4))
    * (.75 + .25 * Math.sin(t * .23));
}

/** Surface height offsets at each sample from the mode amplitudes (mirrored for the back wave). */
function surface(state: Slosh, limit: number, mirror: boolean) {
  'worklet';
  const out: number[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    const at = mirror ? SAMPLES - 1 - i : i;
    let eta = 0;
    for (let m = 0; m < MODES; m++) eta += state.a[m] * SHAPES[m][at];
    // Soft limit (never slams into a hard ceiling), and real waves' shape: crests (up, negative y)
    // a little sharper, troughs a little flatter.
    const soft = limit * Math.tanh(eta / limit);
    out.push(soft < 0 ? soft * 1.12 : soft * .88);
  }
  return out;
}

function liquidPath(eta: number[], base: number, lift: number, closed: boolean) {
  'worklet';
  const step = LIQ_W / (SAMPLES - 1);
  const y = (i: number) => (base + lift + eta[i]).toFixed(2);
  let d = closed ? `M0 ${LIQ_H + 2} L0 ${y(0)}` : `M0 ${y(0)}`;
  for (let i = 1; i < SAMPLES; i++) {
    const px = (i - 1) * step;
    d += ` Q${px.toFixed(2)} ${y(i - 1)} ${(px + step / 2).toFixed(2)} ${((base + lift + (eta[i - 1] + eta[i]) / 2)).toFixed(2)}`;
  }
  d += ` L${LIQ_W} ${y(SAMPLES - 1)}`;
  return closed ? `${d} L${LIQ_W} ${LIQ_H + 2} Z` : d;
}

function SloshLiquid({ level, tint, fizzy }: { level: number; tint: string; fizzy: boolean }) {
  const motion = Native!;
  const base0 = LIQ_H - Math.max(0, Math.min(1, level)) * RISE;
  const zeros = new Array(SAMPLES).fill(0) as number[];
  // Set down on the shelf: a small first rock that settles, so it reads as liquid from the start.
  const slosh = motion.useSharedValue<Slosh>({ a: [1.1, 0, .25, 0, 0, 0], v: [0, 0, 0, 0, 0, 0], t: Math.random() * 100, level, speed: 0 });
  const target = motion.useSharedValue(level);
  const resting = motion.useSharedValue(level);
  const clock = motion.useSharedValue(0);
  const front = motion.useSharedValue(liquidPath(zeros, base0, 0, true));
  const back = motion.useSharedValue(liquidPath(zeros, base0, -1.4, true));
  const crest = motion.useSharedValue(liquidPath(zeros, base0, 0, false));

  const frame = motion.useFrameCallback((info) => {
    'worklet';
    const dt = Math.min((info.timeSincePreviousFrame ?? 16.7) / 1000, 1 / 20);
    slosh.modify((state) => {
      'worklet';
      const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
      const h = dt / steps;
      for (let step = 0; step < steps; step++) {
        state.t += h;
        // The bottle's "position" is its fill level, eased like a hand moving it (critically damped).
        const accelLevel = 260 * (target.value - state.level) - 2 * Math.sqrt(260) * state.speed;
        state.speed += accelLevel * h;
        state.level += state.speed * h;
        const depth = Math.max(.5, state.level * RISE);
        const kh = Math.PI * depth / LIQ_W;
        const normal = Math.sqrt(Math.tanh(Math.PI * RISE / LIQ_W));
        // Shallow liquid swings slower (closer to the room's sway), so it gets a softer push.
        const calm = .4 + .6 * Math.min(1, depth / 27);
        const sway = ambient(state.t) * calm;
        const lift = ambient(state.t * 1.17 + 50) * calm;
        for (let m = 0; m < MODES; m++) {
          const n = m + 1;
          // Dispersion: w_n = W * sqrt(n tanh(n k h)), normalised so a full bottle's first mode is W.
          const omega = BASE_OMEGA * Math.sqrt(n * Math.tanh(n * kh)) / normal;
          // Light damping, plus extra that grows with wave size: big sloshes break and lose energy fast
          // (like real breaking waves), small ones linger.
          const zeta = .05 + .012 * n + .022 * Math.abs(state.a[m]);
          // Antisymmetric (odd) modes feel the container's acceleration; symmetric ones a little of the pour.
          const odd = n % 2 === 1;
          // The room's sway joins the container's own acceleration; a little of it lifts the middle too.
          const drive = odd
            ? -DRIVE * (accelLevel + sway) / (n * n)
            : DRIVE * .22 * Math.abs(state.speed) * 9 / (n * n) + (n === 2 ? DRIVE * .35 * lift : 0);
          state.v[m] += (drive - 2 * zeta * omega * state.v[m] - omega * omega * state.a[m]) * h;
          state.a[m] += state.v[m] * h;
        }
      }
      return state;
    }, false);
    const state = slosh.value;
    const depth = state.level * RISE;
    // Waves never get deeper than about half the liquid, so even a low bottle never shows its base.
    const limit = Math.max(.6, Math.min(11, depth * .55));
    const base = LIQ_H - state.level * RISE;
    const eta = surface(state, limit, false);
    front.value = liquidPath(eta, base, 0, true);
    back.value = liquidPath(surface(state, limit, true).map((value) => value * .8), base, -1.4, true);
    crest.value = liquidPath(eta, base, 0, false);
    resting.value = state.level;
    clock.value = state.t;
  }, false);

  useEffect(() => {
    target.value = level;
    // Run while there is liquid (and a moment after emptying, so the surface can drain out of view).
    if (level > 0) { frame.setActive(true); return; }
    const timer = setTimeout(() => frame.setActive(false), 1600);
    return () => clearTimeout(timer);
  }, [frame, level, target]);

  useEffect(() => () => frame.setActive(false), [frame]);

  const backProps = motion.useAnimatedProps(() => ({ d: back.value }));
  const frontProps = motion.useAnimatedProps(() => ({ d: front.value }));
  const crestProps = motion.useAnimatedProps(() => ({ d: crest.value }));
  const AnimatedSea = AnimatedPath!;

  return <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width={LIQ_W} height={LIQ_H} viewBox={`0 0 ${LIQ_W} ${LIQ_H}`}>
    <AnimatedSea animatedProps={backProps} fill={tint} opacity={.45} />
    <AnimatedSea animatedProps={frontProps} fill={tint} />
    <AnimatedSea animatedProps={crestProps} fill="none" stroke="#FFFFFF" strokeOpacity={.45} strokeWidth={1} strokeLinecap="round" />
    {fizzy ? BUBBLES.map((bubble) => <Bubble key={bubble.x} bubble={bubble} clock={clock} resting={resting} />) : null}
  </Svg>;
}

function Bubble({ bubble, clock, resting }: { bubble: typeof BUBBLES[number]; clock: import('react-native-reanimated').SharedValue<number>; resting: import('react-native-reanimated').SharedValue<number> }) {
  const motion = Native!;
  const props = motion.useAnimatedProps(() => {
    const surface = LIQ_H - resting.value * RISE + 2.5;
    const t = (clock.value * bubble.speed + bubble.offset) % 1;
    const bottom = LIQ_H - 2;
    // Rises from the base, wobbling, and fades as it nears the surface.
    const alpha = Math.min(1, t * 6) * Math.min(1, (1 - t) * 5);
    return {
      cy: bottom - t * Math.max(0, bottom - surface),
      cx: bubble.x + Math.sin(t * Math.PI * 4 + bubble.offset * 9) * .7,
      opacity: surface < bottom - 3 ? alpha * .7 : 0,
    };
  });
  const AnimatedBubble = AnimatedCircle!;
  return <AnimatedBubble animatedProps={props} r={bubble.r} fill="#FFFFFF" />;
}

/** The empty slot at the end of a shelf: dashed glass waiting for something the catalog missed. */
export function GhostBottle() {
  return (
    <View style={styles.bottle}>
      <View style={[styles.cap, styles.capGhost]} />
      <View style={[styles.neck, styles.ghostEdge]} />
      <View style={[styles.vessel, styles.ghostEdge]} />
    </View>
  );
}

const styles = StyleSheet.create({
  bottle: { alignItems: 'center', justifyContent: 'flex-end' },
  cap: { width: 14, height: 7, borderTopLeftRadius: 3, borderTopRightRadius: 3, backgroundColor: colors.line },
  capOn: { backgroundColor: colors.ink },
  neck: {
    width: NECK,
    height: 17,
    borderLeftWidth: WALL,
    borderRightWidth: WALL,
    borderColor: colors.line,
    backgroundColor: colors.canvas,
    // Tucks under the shoulder so the two walls meet as one line instead of butting together.
    marginBottom: -WALL,
    zIndex: 2,
  },
  vessel: {
    width: BODY,
    height: 64,
    borderWidth: WALL,
    borderColor: colors.line,
    borderTopLeftRadius: 15,
    borderTopRightRadius: 15,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
    backgroundColor: colors.canvas,
    overflow: 'hidden',
  },
  liquid: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  pour: StyleSheet.absoluteFill,
  wave: { position: 'absolute', left: (INNER - WAVE) / 2, top: -5, width: WAVE, height: WAVE, borderRadius: WAVE * .41 },
  waveBack: { top: -9, opacity: .45 },
  label: { position: 'absolute', left: 0, right: 0, top: 22, height: 17, backgroundColor: '#FFFFFFC7' },
  shine: { position: 'absolute', left: 6, top: 12, bottom: 10, width: 3, borderRadius: 2, backgroundColor: '#FFFFFF6B' },
  ghostEdge: { borderStyle: 'dashed' },
  capGhost: { backgroundColor: 'transparent' },
});
