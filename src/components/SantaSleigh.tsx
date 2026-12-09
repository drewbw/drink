import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, { cancelAnimation, Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { useReducedMotion } from '../lib/motionPreferences';
import { colors } from '../theme';
import { CHRISTMAS_RED } from './SantaHat';

/*
 * Santa's sleigh comes by: four reindeer in two pairs, galloping across the sky at a steady clip, the sleigh riding
 * behind on its traces. It drifts in out of the white on the left, crosses, and is gone on the right; a beat later
 * it comes round again.
 *
 * What makes it read as real:
 *   - Anatomy. Each leg is three bones (front: upper arm, forearm, cannon; hind: thigh, gaskin, cannon), drawn as a
 *     tapered silhouette from shoulder or hip down to the hoof, not as a stroke.
 *   - A true gallop. Every bone follows an eight-pose stride (extended flight, landing, support, push-off, fold,
 *     tuck, reach), interpolated with periodic Catmull-Rom splines at 2.25 strides a second, about what a deer runs
 *     at. The body heaves up in the suspension phase and pitches with the stride; the head counters it to keep the
 *     eyes level. Near and far legs of each animal are a fraction out of step, as in a rotary gallop.
 *   - A team, not clones. Each reindeer carries its own phase, so the four never move in unison, and the far pair
 *     sits a little up and behind in a lighter tone, as if seen through cold air.
 *   - Harness. Traces from the sleigh to the wheel pair and on to the leaders, and Santa's reins to the lead pair,
 *     hang slack and snap taut with each stride.
 *   - Follow-through. The sleigh rides a beat behind its team, rocking gently on the traces; Santa bounces on the
 *     seat; his hat streams in the wind; a little snow shakes off the runners and falls away under gravity.
 * Flat by design: ink, white, one red. One clock, pure functions of it, all on the UI thread.
 */

const AnimatedPath = Reanimated.createAnimatedComponent(Path);

const HEIGHT = 120;
const SPEED = 112; // pt/s across the sky
const STRIDE_HZ = 2.25;
const PAUSE = 1.7; // seconds of empty sky between passes
const EDGE = 34; // soft white fade at either edge of the strip
const FAR_INK = '#8E8F8A'; // the far pair, seen through cold air
const FAR_LEG_NEAR = '#45463F'; // a near animal's far-side legs
const FAR_LEG_FAR = '#AEAFAA'; // a far animal's far-side legs
const SKIN = '#F2D3BF';
const SACK = '#8C8D86';

// Artwork boxes. Each figure's origin (0, 0) is its centre of mass; the view puts that at (ox, oy).
const DEER = { x: -24, y: -31, w: 56, h: 56 };
const SLEIGH = { x: -36, y: -32, w: 72, h: 54 };
const HEAD_PIVOT = { x: 17, y: -15 };
const HAT_PIVOT = { x: -3, y: -23 };

// Team, drawn back to front. dx is distance behind the lead pair's near animal.
const TEAM = [
  { dx: -40 + 4, dy: -3.5, far: true, phase: .41, lead: false },
  { dx: 4, dy: -3.5, far: true, phase: .63, lead: false },
  { dx: -40, dy: 0, far: false, phase: .17, lead: false },
  { dx: 0, dy: 0, far: false, phase: 0, lead: true },
];
const SLEIGH_DX = -98;

// The stride, eight poses from extended flight. Angles are each bone's direction from straight down, + forward.
const F_UPPER = [50, 30, 10, -10, -30, -25, 0, 25];
const F_MID = [60, 32, 8, -15, -45, -82, -35, 12];
const F_LOW = [70, 35, 10, -20, -60, -100, -45, 15];
const H_UPPER = [-45, -30, -10, 10, 30, 35, 10, -25];
const H_MID = [-75, -60, -40, -15, 0, -10, -45, -70];
const H_LOW = [-40, -15, 5, 25, 45, 60, 15, -25];
const PITCH = [-3, -1.5, 1, 3, 3, 1.5, -1, -3]; // + nose down
const HEAVE = [-1.6, -1, .2, 1, 1.2, .4, -.6, -1.4]; // − up
const F_LEN = [6.5, 7, 6.5];
const H_LEN = [7.5, 7.5, 7.5];
const F_WIDTH = [3, 2.1, 1.5, 1.3];
const H_WIDTH = [3.8, 2.5, 1.6, 1.3];

// A present that bounces out of the sack halfway across, once a pass.
const G = 140; // 9.81 m/s² at this Santa's scale (≈1.75 m to 25 pt)
const PRESENT = 12; // drawn at its largest; it starts at PRESENT_START of this and grows as it falls toward us
const PRESENT_START = .67;
const PRESENT_GROW = .5; // how much bigger it gets by the time it clears the buttons
// Below the strip it falls in front of Join / Create an event (2 × 74 pt + 8 pt gap), fading out at the lower
// one's bottom edge, before the scroll view would clip it.
const BELOW = 2 + 74 * 2 + 8;
const PRESENT_FLOOR = HEIGHT + BELOW - 6;
const PRESENT_FADE = 44;
const PRESENT_POP = { x: -24, y: -64 }; // off the sack: a little back, a little up, relative to the sleigh
const PRESENT_DRAG = .7; // per second, on its speed through the air

const POWDER = Array.from({ length: 16 }, (_, i) => ({ offset: i / 16, drift: ((i * 37) % 11) / 11 - .5, size: 1.6 + ((i * 53) % 5) * .25 }));
const POWDER_LIFE = .95;

/* ---------- motion ---------- */

function pose(keys: number[], phase: number) {
  'worklet';
  const n = keys.length;
  const x = (((phase % 1) + 1) % 1) * n;
  const i = Math.floor(x);
  const t = x - i;
  const p0 = keys[(i - 1 + n) % n], p1 = keys[i % n], p2 = keys[(i + 1) % n], p3 = keys[(i + 2) % n];
  return .5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

/** The flight line: a long, gentle swell, rising a touch as they go. */
function lineY(x: number) {
  'worklet';
  return 72 - .028 * x + 6 * Math.sin(x / 380 * Math.PI * 2 + .6);
}
function lineAngle(x: number) {
  'worklet';
  const slope = -.028 + 6 * Math.cos(x / 380 * Math.PI * 2 + .6) * Math.PI * 2 / 380;
  return Math.atan(slope) * 180 / Math.PI;
}

const START = -52; // the lead's nose starts fully out of frame
function leadX(t: number) { 'worklet'; return START + SPEED * t; }

type Place = { x: number; y: number; deg: number };

function deerPlace(t: number, dx: number, dy: number, phase: number): Place {
  'worklet';
  const x = leadX(t) + dx;
  const stride = t * STRIDE_HZ + phase;
  return { x, y: lineY(x) + dy + pose(HEAVE, stride), deg: lineAngle(x) + pose(PITCH, stride) };
}

function sleighPlace(t: number): Place {
  'worklet';
  const x = leadX(t) + SLEIGH_DX;
  const w = t * STRIDE_HZ * Math.PI * 2;
  // Tugged by the wheel pair a beat late: a smaller, smoother rise and rock than the animals'.
  return { x, y: lineY(x) + 3 + .9 * Math.sin(w - 1.3), deg: lineAngle(x) + 1.1 * Math.sin(w * .5 - .8) };
}

function toWorld(at: Place, lx: number, ly: number) {
  'worklet';
  const r = at.deg * Math.PI / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return { x: at.x + lx * c - ly * s, y: at.y + lx * s + ly * c };
}

function f1(n: number) { 'worklet'; return n.toFixed(1); }

/** A leg as a tapered silhouette through its three bones. */
function limb(rx: number, ry: number, a0: number, a1: number, a2: number, lens: number[], widths: number[]) {
  'worklet';
  const angles = [a0 * Math.PI / 180, a1 * Math.PI / 180, a2 * Math.PI / 180];
  const xs = [rx], ys = [ry];
  for (let i = 0; i < 3; i++) { xs.push(xs[i] + lens[i] * Math.sin(angles[i])); ys.push(ys[i] + lens[i] * Math.cos(angles[i])); }
  let left = '', right = '';
  for (let i = 0; i < 4; i++) {
    // Normal at each joint: the average of the bones either side.
    const aIn = angles[Math.max(0, i - 1)], aOut = angles[Math.min(2, i)];
    let nx = Math.cos(aIn) + Math.cos(aOut), ny = -Math.sin(aIn) - Math.sin(aOut);
    const len = Math.hypot(nx, ny) || 1;
    nx /= len; ny /= len;
    const h = widths[i] / 2;
    left += `${i ? 'L' : 'M'}${f1(xs[i] + nx * h)} ${f1(ys[i] + ny * h)} `;
    right = `L${f1(xs[i] - nx * h)} ${f1(ys[i] - ny * h)} ` + right;
  }
  // A small hoof past the last joint.
  const a = angles[2];
  const tip = `L${f1(xs[3] + Math.sin(a) * 1.6 + Math.cos(a) * .7)} ${f1(ys[3] + Math.cos(a) * 1.6 - Math.sin(a) * .7)} `;
  return `${left}${tip}${right}Z`;
}

function legs(stride: number, side: 'near' | 'far') {
  'worklet';
  const s = side === 'near' ? stride : stride + .08; // rotary gallop: the far-side legs land a beat after the near
  const shift = side === 'near' ? 0 : -1.2;
  const front = limb(10.5 + shift, 2, pose(F_UPPER, s), pose(F_MID, s), pose(F_LOW, s), F_LEN, F_WIDTH);
  const hind = limb(-10.5 + shift, 0, pose(H_UPPER, s), pose(H_MID, s), pose(H_LOW, s), H_LEN, H_WIDTH);
  return `${front} ${hind}`;
}

/** A line that hangs slack and snaps taut with the stride. */
function hang(a: { x: number; y: number }, b: { x: number; y: number }, sag: number) {
  'worklet';
  return `M${f1(a.x)} ${f1(a.y)} Q${f1((a.x + b.x) / 2)} ${f1((a.y + b.y) / 2 + sag)} ${f1(b.x)} ${f1(b.y)}`;
}

/* ---------- component ---------- */

export function SantaSleigh() {
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const time = useSharedValue(0);
  // Until the sleigh's tail has cleared the right edge, then a beat of empty sky.
  const cycle = width ? (width - SLEIGH_DX - SLEIGH.x - START + 6) / SPEED + PAUSE : 0;

  useEffect(() => {
    if (!cycle) return;
    if (reduced) { time.value = (cycle - PAUSE) * .52; return; }
    time.value = 0;
    time.value = withRepeat(withTiming(cycle, { duration: cycle * 1000, easing: Easing.linear }), -1);
    return () => cancelAnimation(time);
  }, [cycle, reduced, time]);

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))}
      pointerEvents="none"
      style={styles.wrap}
    >
    <View style={styles.strip}>
      {width ? <>
        <Powder time={time} />
        <Harness far time={time} width={width} />
        {TEAM.filter((d) => d.far).map((d) => <Reindeer key={d.dx} spec={d} time={time} />)}
        <Sleigh time={time} />
        <Harness far={false} time={time} width={width} />
        {TEAM.filter((d) => !d.far).map((d) => <Reindeer key={d.dx} spec={d} time={time} />)}
        <Reins time={time} width={width} />
        <LinearGradient colors={[colors.canvas, `${colors.canvas}00`]} end={{ x: 1, y: 0 }} pointerEvents="none" start={{ x: 0, y: 0 }} style={[styles.edge, { left: 0 }]} />
        <LinearGradient colors={[`${colors.canvas}00`, colors.canvas]} end={{ x: 1, y: 0 }} pointerEvents="none" start={{ x: 0, y: 0 }} style={[styles.edge, { right: 0 }]} />
      </> : null}
    </View>
    {/* Unclipped, so the present falls out of the sky and down over the buttons below. */}
    {width ? <View pointerEvents="none" style={styles.fall}><Present time={time} width={width} /></View> : null}
    </View>
  );
}

type Clock = { time: SharedValue<number> };

function Reindeer({ spec, time }: Clock & { spec: typeof TEAM[number] }) {
  const body = useAnimatedStyle(() => {
    const at = deerPlace(time.value, spec.dx, spec.dy, spec.phase);
    return { transform: [{ translateX: at.x + DEER.x }, { translateY: at.y + DEER.y }, { rotate: `${at.deg}deg` }] };
  });
  // The head counters the body's pitch a touch late, keeping the eyes level through the stride.
  const head = useAnimatedStyle(() => ({ transform: [{ rotate: `${-.8 * pose(PITCH, time.value * STRIDE_HZ + spec.phase - .06)}deg` }] }));
  const nearLegs = useAnimatedProps(() => ({ d: legs(time.value * STRIDE_HZ + spec.phase, 'near') }));
  const farLegs = useAnimatedProps(() => ({ d: legs(time.value * STRIDE_HZ + spec.phase, 'far') }));
  const ink = spec.far ? FAR_INK : colors.ink;
  const box = `${DEER.x} ${DEER.y} ${DEER.w} ${DEER.h}`;
  return (
    <Reanimated.View style={[styles.figure, { width: DEER.w, height: DEER.h, transformOrigin: [-DEER.x, -DEER.y, 0] }, body]}>
      <Svg height={DEER.h} style={StyleSheet.absoluteFill} viewBox={box} width={DEER.w}>
        <AnimatedPath animatedProps={farLegs} fill={spec.far ? FAR_LEG_FAR : FAR_LEG_NEAR} />
        <Path d="M-15 -6 C-17 -7.5 -18.4 -6.6 -18.6 -5 C-17.2 -5 -16 -4.4 -15.2 -3.4 Z" fill={ink} />
        <Path d="M-15 -3 C-16 -7 -13 -9.5 -8 -9.5 L6 -9.8 C10 -10 13 -9 15 -6.5 C17 -4 17 0 15.5 3 C14 5.5 11 6.5 8 6.4 L-6 6.6 C-11 6.8 -14.5 4 -15 0 Z" fill={ink} />
        <Path d="M10 -8 C12 -12 15 -16 18.5 -19 L22 -16.5 C19.5 -13 17 -8 16 -3 Z" fill={ink} />
        <AnimatedPath animatedProps={nearLegs} fill={ink} />
      </Svg>
      <Reanimated.View style={[StyleSheet.absoluteFill, { transformOrigin: [HEAD_PIVOT.x - DEER.x, HEAD_PIVOT.y - DEER.y, 0] }, head]}>
        <Svg height={DEER.h} viewBox={box} width={DEER.w}>
          <Path d="M17.5 -19.5 C19 -21.8 22.5 -22 24.5 -20.6 L29.4 -17.6 C30.6 -16.8 30.4 -15.2 29 -14.8 L24.6 -14 C22 -13.6 19 -14.6 18 -16.4 Z" fill={ink} />
          <Path d="M19.2 -20.6 L16 -22.6 L18.4 -19.2 Z" fill={ink} />
          <Path d="M21 -21.4 C20.4 -24.6 18.2 -27 15 -28 M19.2 -24.8 L21 -27.2 M17 -26.9 L17.6 -29.4 M22.5 -21.4 C23 -24.8 25 -27 27.8 -28 M24 -24.6 L22.6 -27.2 M26 -26.9 L25.6 -29.6" fill="none" stroke={ink} strokeLinecap="round" strokeWidth={1.1} />
          {spec.lead ? <Circle cx={29.8} cy={-16.2} fill={CHRISTMAS_RED} r={1.3} /> : null}
        </Svg>
      </Reanimated.View>
    </Reanimated.View>
  );
}

function Sleigh({ time }: Clock) {
  const body = useAnimatedStyle(() => {
    const at = sleighPlace(time.value);
    return { transform: [{ translateX: at.x + SLEIGH.x }, { translateY: at.y + SLEIGH.y }, { rotate: `${at.deg}deg` }] };
  });
  // Santa rides the seat a fraction behind the sleigh's own rise; his hat streams and snaps in the wind.
  const rider = useAnimatedStyle(() => ({ transform: [{ translateY: -.8 * Math.max(0, Math.sin(time.value * STRIDE_HZ * Math.PI * 2 - 2.1)) }] }));
  const hat = useAnimatedStyle(() => {
    const t = time.value;
    return { transform: [{ rotate: `${2.6 * Math.sin(t * 13.1) + 1.4 * Math.sin(t * 21.7 + 1)}deg` }] };
  });
  const box = `${SLEIGH.x} ${SLEIGH.y} ${SLEIGH.w} ${SLEIGH.h}`;
  return (
    <Reanimated.View style={[styles.figure, { width: SLEIGH.w, height: SLEIGH.h, transformOrigin: [-SLEIGH.x, -SLEIGH.y, 0] }, body]}>
      <Svg height={SLEIGH.h} style={StyleSheet.absoluteFill} viewBox={box} width={SLEIGH.w}>
        <Path d="M-26 -10 C-29 -18 -22 -24 -16 -21 C-12.5 -19 -12.5 -13 -14.5 -10 Z" fill={SACK} />
        <Path d="M-19.4 -21.6 L-17.4 -23.8" stroke={SACK} strokeLinecap="round" strokeWidth={1.3} />
      </Svg>
      <Reanimated.View style={[StyleSheet.absoluteFill, rider]}>
        <Svg height={SLEIGH.h} style={StyleSheet.absoluteFill} viewBox={box} width={SLEIGH.w}>
          <Path d="M-14 1 C-15 -9 -11.5 -15 -5 -15.5 C1 -16 4.5 -10.5 5 1 Z" fill={CHRISTMAS_RED} />
          <Path d="M-1 -10 L8.6 -9.2" stroke={CHRISTMAS_RED} strokeLinecap="round" strokeWidth={3.6} />
          <Circle cx={9.8} cy={-9.2} fill={colors.ink} r={2} />
          <Circle cx={-3} cy={-20} fill={SKIN} r={4.2} />
          <Path d="M-6.6 -19.4 C-6.6 -14.4 -3.8 -12.6 -1.8 -12.6 C.8 -12.6 1.8 -15.4 1.2 -19.6 C0 -18.4 -1.4 -18 -2.8 -18.2 C-4.2 -18.4 -5.4 -18.8 -6.6 -19.4 Z" fill={colors.inverse} stroke={colors.line} strokeWidth={.5} />
          <Circle cx={.6} cy={-20.4} fill="#E7A58F" r={1.1} />
          <Circle cx={-1.2} cy={-21.6} fill={colors.ink} r={.6} />
        </Svg>
        <Reanimated.View style={[StyleSheet.absoluteFill, { transformOrigin: [HAT_PIVOT.x - SLEIGH.x, HAT_PIVOT.y - SLEIGH.y, 0] }, hat]}>
          <Svg height={SLEIGH.h} viewBox={box} width={SLEIGH.w}>
            <Path d="M-7.5 -22 L1 -23.4 C0 -28 -5 -30 -10 -28.6 C-13 -27.8 -15 -25.6 -15.6 -23 C-13.6 -24.2 -10.8 -24.2 -7.5 -22 Z" fill={CHRISTMAS_RED} />
            <Path d="M-8 -21 L1.6 -22.6 L1.9 -24.4 L-7.7 -22.9 Z" fill={colors.inverse} stroke={colors.line} strokeWidth={.5} />
            <Circle cx={-15.8} cy={-23.2} fill={colors.inverse} r={1.8} stroke={colors.line} strokeWidth={.5} />
          </Svg>
        </Reanimated.View>
      </Reanimated.View>
      <Svg height={SLEIGH.h} style={StyleSheet.absoluteFill} viewBox={box} width={SLEIGH.w}>
        <Path d="M-28 12 C-31 12 -32 8 -31.5 3 C-31 -3 -30 -9 -27 -11 C-25 -12 -23.5 -10.5 -24 -8.5 C-24.6 -5 -24 -1 -20 .5 L6 .5 C12 .5 17 -2 21 -6 C22.5 -7.5 25 -7 25 -4.5 C25 4 18 12 9 12 Z" fill={colors.ink} />
        <Path d="M-27 8 L14 8" opacity={.2} stroke={colors.inverse} strokeWidth={.8} />
        <Rect fill={colors.inverse} height={1.4} opacity={.9} rx={.7} width={36} x={-22} y={-.4} />
        <Path d="M-30 18 L22 18 C29 18 33 14 32 9 C31.4 6 28.6 5.2 27 7 M-20 12 L-20 18 M14 12 L14 18" fill="none" stroke={colors.ink} strokeLinecap="round" strokeWidth={1.6} />
      </Svg>
    </Reanimated.View>
  );
}

/** Traces: sleigh to the wheel pair, wheel pair to the leaders. */
function Harness({ far, time, width }: Clock & { far: boolean; width: number }) {
  const props = useAnimatedProps(() => {
    const t = time.value;
    const pair = TEAM.filter((d) => d.far === far);
    const wheel = pair[0], leader = pair[1];
    const sleigh = sleighPlace(t);
    const dash = toWorld(sleigh, 23 + (far ? 3 : 0), -4.5 + (far ? -3 : 0));
    const w = deerPlace(t, wheel.dx, wheel.dy, wheel.phase);
    const l = deerPlace(t, leader.dx, leader.dy, leader.phase);
    const wCollar = toWorld(w, 13, -3), wHip = toWorld(w, -12, -2);
    const lCollar = toWorld(l, 13, -3);
    const pull = (phase: number) => .5 + .5 * Math.cos((t * STRIDE_HZ + phase) * Math.PI * 2);
    return { d: `${hang(dash, wCollar, .6 + 1.6 * pull(wheel.phase))} ${hang(wHip, lCollar, .4 + 1.2 * pull(leader.phase))}` };
  });
  return (
    <Svg height={HEIGHT} style={StyleSheet.absoluteFill} width={width}>
      <AnimatedPath animatedProps={props} fill="none" stroke={far ? FAR_INK : colors.ink} strokeLinecap="round" strokeWidth={.8} />
    </Svg>
  );
}

/** Santa's reins to the lead pair: long, light, swinging with his hands and the leaders' heads. */
function Reins({ time, width }: Clock & { width: number }) {
  const props = useAnimatedProps(() => {
    const t = time.value;
    const sleigh = sleighPlace(t);
    const hands = toWorld(sleigh, 9.8, -9.2 - .8 * Math.max(0, Math.sin(t * STRIDE_HZ * Math.PI * 2 - 2.1)));
    const leader = TEAM[3];
    const l = deerPlace(t, leader.dx, leader.dy, leader.phase);
    const bit = toWorld(l, 27, -15);
    const sway = 2.6 + 1.4 * Math.sin((t * STRIDE_HZ + .3) * Math.PI * 2);
    return { d: hang(hands, bit, sway) };
  });
  return (
    <Svg height={HEIGHT} style={StyleSheet.absoluteFill} width={width}>
      <AnimatedPath animatedProps={props} fill="none" stroke={colors.ink} strokeLinecap="round" strokeWidth={.6} />
    </Svg>
  );
}

/**
 * The one that got away. When the sleigh is halfway across, a present jolts out of the sack. It leaves with the
 * sleigh's own speed plus a small pop up and back, then air drag bleeds off its forward speed (so it drops behind),
 * gravity pulls it down, and it tumbles end over end, slowing a little as it leaves the sky and drops in front of
 * the buttons below, growing a touch as it falls toward us, and fading out at their bottom edge.
 */
function Present({ time, width }: Clock & { width: number }) {
  const dropAt = (width * .52 - SLEIGH_DX - START) / SPEED;
  const style = useAnimatedStyle(() => {
    const tau = time.value - dropAt;
    if (tau < 0 || tau > 4) return { opacity: 0 };
    const at = sleighPlace(dropAt);
    const from = toWorld(at, -20, -21); // the mouth of the sack
    const vx = SPEED + PRESENT_POP.x;
    const x = from.x + vx * (1 - Math.exp(-PRESENT_DRAG * tau)) / PRESENT_DRAG;
    const y = from.y + PRESENT_POP.y * tau + .5 * G * tau * tau;
    if (y > PRESENT_FLOOR) return { opacity: 0 };
    const spin = -(540 * tau - 60 * Math.min(tau, 4.5) * Math.min(tau, 4.5)); // backspin from the pop, easing off
    const fallen = Math.min(1, Math.max(0, (y - from.y) / (PRESENT_FLOOR - from.y)));
    const scale = PRESENT_START * (1 + PRESENT_GROW * fallen * fallen);
    const opacity = Math.min(1, (PRESENT_FLOOR - y) / PRESENT_FADE);
    return { opacity, transform: [{ translateX: x - PRESENT / 2 }, { translateY: y - PRESENT / 2 }, { rotate: `${spin}deg` }, { scale }] };
  });
  return (
    <Reanimated.View style={[styles.present, style]}>
      <Svg height={PRESENT} viewBox="0 0 8 8" width={PRESENT}>
        <Rect fill={CHRISTMAS_RED} height={6} rx={.6} width={7} x={.5} y={1.8} />
        <Rect fill={colors.inverse} height={6} width={1.3} x={3.35} y={1.8} />
        <Rect fill={colors.inverse} height={1.2} width={7} x={.5} y={4.2} />
        <Path d="M4 1.9 C3 .2 1.4 .4 1.8 1.4 C2.1 2 3.2 2 4 1.9 C4.8 2 5.9 2 6.2 1.4 C6.6 .4 5 .2 4 1.9 Z" fill={colors.inverse} stroke={colors.line} strokeWidth={.3} />
      </Svg>
    </Reanimated.View>
  );
}

/** A little snow shaken off the runners: it stays where it fell from, drifts and drops away under gravity. */
function Powder({ time }: Clock) {
  return <>{POWDER.map((grain, i) => <Grain key={i} grain={grain} time={time} />)}</>;
}

function Grain({ grain, time }: Clock & { grain: typeof POWDER[number] }) {
  const style = useAnimatedStyle(() => {
    const t = time.value;
    const age = (t / POWDER_LIFE + grain.offset) % 1;
    const born = t - age * POWDER_LIFE;
    if (born < 0) return { opacity: 0 };
    const at = sleighPlace(born);
    const from = toWorld(at, -28 + grain.drift * 6, 18);
    const fall = age * POWDER_LIFE;
    const x = from.x + grain.drift * 8 * fall;
    const y = from.y + 30 * fall * fall + 4 * fall;
    return { opacity: .55 * (1 - age), transform: [{ translateX: x - grain.size / 2 }, { translateY: y - grain.size / 2 }] };
  });
  return <Reanimated.View style={[styles.grain, { width: grain.size, height: grain.size, borderRadius: grain.size / 2 }, style]} />;
}

const styles = StyleSheet.create({
  // Above the buttons that follow, so the falling present passes in front of them.
  wrap: { height: HEIGHT, marginBottom: 2, zIndex: 2, elevation: 0 },
  strip: { height: HEIGHT, overflow: 'hidden' },
  fall: { position: 'absolute', left: 0, right: 0, top: 0, height: HEIGHT + BELOW, overflow: 'visible' },
  figure: { position: 'absolute', left: 0, top: 0 },
  edge: { position: 'absolute', top: 0, bottom: 0, width: EDGE },
  grain: { position: 'absolute', left: 0, top: 0, backgroundColor: colors.faint },
  present: { position: 'absolute', left: 0, top: 0, width: PRESENT, height: PRESENT },
});
