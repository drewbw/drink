import { useId, useMemo } from 'react';
import { ClipPath, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import Reanimated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import { useReducedMotion } from '../../lib/motionPreferences';
import type { GlassFrame } from '../CocktailGlass';
import { GLASS_X, SURFACE_Y } from './contract';
import { FruitProp } from './Props';
import { G as GRAVITY, clamp, easeInOut, easeOut, noise, rand, window01, NOTHING } from './physics';

/**
 * One-off effects for the make stage: muddling, chilling, rimming, expressing a peel, dusting, flaming, swizzling,
 * rinsing and steam. Each returns <G> content for the shared stage Svg (viewBox 0 0 360 260, stage coordinates) and
 * is a pure function of `t` (ms since the step started) and `duration` (ms), so any moment can be rendered exactly.
 * With reduced motion they render nothing: the glass's own state values show the result.
 */

const AnimatedPath = Reanimated.createAnimatedComponent(Path);
const AnimatedEllipse = Reanimated.createAnimatedComponent(Ellipse);
const AnimatedG = Reanimated.createAnimatedComponent(G);

const PI = Math.PI, TAU = PI * 2;

// ---------- shared helpers (also used by MixingGlass) ----------

/** How open a circle looks at height y (we look down on the stage slightly): matches CocktailGlass. */
export const kAt = (y: number, view = 1) => { 'worklet'; return (.12 + .0004 * (y - 40)) * view; };
export const fx = (n: number) => { 'worklet'; return Math.round(n * 10) / 10; };
/** A circle as a path fragment, so many particles can share one Path. */
export const dot = (x: number, y: number, r: number) => {
  'worklet';
  const a = fx(r);
  return `M${fx(x - r)},${fx(y)}a${a},${a} 0 1,0 ${fx(r * 2)},0a${a},${a} 0 1,0 ${fx(-r * 2)},0`;
};
/** A small rotated square: a salt or sugar crystal. */
export const crystal = (x: number, y: number, s: number, turn: number) => {
  'worklet';
  let d = '';
  for (let c = 0; c < 4; c++) d += `${c ? 'L' : 'M'}${fx(x + Math.cos(turn + c * PI / 2) * s)},${fx(y + Math.sin(turn + c * PI / 2) * s)}`;
  return `${d}Z`;
};
/** A four-pointed glint (frost sparkle, sunlit droplet). */
export const star = (x: number, y: number, s: number) => {
  'worklet';
  if (s <= .05) return NOTHING;
  const c = `${fx(x)},${fx(y)}`;
  return `M${fx(x)},${fx(y - s)}Q${c} ${fx(x + s * .8)},${fx(y)}Q${c} ${fx(x)},${fx(y + s)}Q${c} ${fx(x - s * .8)},${fx(y)}Q${c} ${fx(x)},${fx(y - s)}Z`;
};
/** Mixes two hex colours. */
export function mixHex(a: string, b: string, t: number) {
  const ch = (hex: string) => { const v = hex.replace('#', ''); return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)); };
  const from = ch(a), to = ch(b);
  return `#${from.map((c, i) => Math.round(c + (to[i] - c) * t).toString(16).padStart(2, '0')).join('')}`;
}
/** Drag-limited flight (oil mist, powder): exact solution of v' = g - λv. */
export const dragged = (t: number, x0: number, y0: number, vx: number, vy: number, lambda: number, g: number) => {
  'worklet';
  const e = 1 - Math.exp(-lambda * t);
  return { x: x0 + vx / lambda * e, y: y0 + (vy / lambda - g / (lambda * lambda)) * e + g / lambda * t };
};

/** Where an action happens: the serving glass or a tool, in stage coordinates. */
export type Target = { x: number; rim: number; floor: number; halfWidth: number; floorHalf: number; view?: number };

/** The serving glass as worklet-friendly numbers: centre, heights, and its inner radius sampled per unit of height. */
export type Serving = { cx: number; rim: number; floor: number; base: number; level: number; view: number; stemmed: boolean; radii: number[]; liquid: string };
export function servingOf(frame: GlassFrame): Serving {
  const radii = Array.from({ length: 261 }, (_, y) => Math.max(0, frame.radiusAt(Math.min(frame.floor, Math.max(frame.rim, y)))));
  return { cx: GLASS_X + 100, rim: frame.rim, floor: frame.floor, base: frame.base, level: frame.level, view: frame.kind === 'cup' ? 2.1 : 1, stemmed: frame.stemmed, radii, liquid: frame.liquid };
}
export const radiusAt = (s: Serving, y: number) => {
  'worklet';
  const i = Math.max(0, Math.min(260, y)), lo = Math.floor(i), hi = Math.min(260, lo + 1);
  return s.radii[lo] + (s.radii[hi] - s.radii[lo]) * (i - lo);
};
/** The serving glass as a Target (for Muddle). */
export function glassTarget(frame: GlassFrame): Target {
  const s = servingOf(frame);
  return { x: s.cx, rim: s.rim, floor: s.floor, halfWidth: s.radii[Math.round(s.rim)], floorHalf: Math.max(8, s.radii[Math.round(s.floor - 3)]), view: s.view };
}
function useServing(frame: GlassFrame) { return useMemo(() => servingOf(frame), [frame]); }
function useIds() { const raw = useId().replace(/[^a-zA-Z0-9]/g, ''); return (name: string) => `${name}${raw}`; }

type EffectProps = { t: SharedValue<number>; duration: number };

// ---------- Muddle ----------

const MUDDLE_PRESSES = 4;
/** Where the muddler is at step progress p: lift above the mash (negative = squashing into it), twist, and how crushed the mash is. */
function muddlePose(p: number) {
  'worklet';
  const start = .14, end = .86, span = (end - start) / MUDDLE_PRESSES;
  if (p < start) return { phase: 0, enter: easeInOut(p / start), lift: 18, twist: 0, crushed: 0 };
  if (p >= end) return { phase: 2, enter: 1, lift: 18, twist: MUDDLE_PRESSES * .9, crushed: 1, exit: easeInOut(window01(p, end, 1)) };
  const k = Math.floor((p - start) / span), c = (p - start) / span - k;
  let lift = 18, twist = k * .9;
  if (c < .3) { const u = c / .3; lift = 18 - 21 * u * u; }            // accelerating down onto the fruit
  else if (c < .56) { const u = (c - .3) / .26; lift = -3 - 1.6 * Math.sin(PI * u); twist += .9 * easeInOut(u); }   // press and twist
  else { lift = -3 + 21 * easeInOut((c - .56) / .44); twist += .9; }  // lift away
  const crushed = clamp((k + clamp((c - .3) / .26)) / MUDDLE_PRESSES);
  return { phase: 1, enter: 1, lift, twist, crushed };
}
const muddleImpact = (k: number, duration: number) => { 'worklet'; return (.14 + (.72 / MUDDLE_PRESSES) * (k + .3)) * duration / 1000; };

/**
 * A wooden muddler presses the fruit (`kind`), herbs or sugar in the base of a glass or tool four times, twisting as it
 * squashes; juice spurts and bits fly on each press and a pool of juice spreads across the floor.
 * `juice` is the juice colour, `mash` the colour of what's being muddled.
 */
export function Muddle({ t, duration, target, juice = '#C9DE7A', mash = '#4F9A3C', kind = 'herb' }: EffectProps & { target: Target; juice?: string; mash?: string; kind?: 'herb' | 'fruit' | 'sugar' }) {
  const reduced = useReducedMotion();
  const id = useIds();
  const { x: cx, rim, floor, floorHalf, halfWidth } = target;
  const view = target.view ?? 1;
  const L = Math.max(150, floor - rim + 84);
  const H0 = 10, HEAD = 7.6;
  const headBottom = (p: number) => {
    'worklet';
    const m = muddlePose(p);
    const h = H0 * (1 - .45 * m.crushed);
    const rest = floor - h;
    if (m.phase === 0) return { m, h, y: (rim - 34) + (rest - 18 - (rim - 34)) * m.enter };
    if (m.phase === 2) return { m, h, y: rest - 18 + ((rim - L * .55) - (rest - 18)) * (m.exit ?? 0) };
    return { m, h, y: rest - m.lift };
  };
  const body = useAnimatedProps(() => {
    const p = t.value / duration, { m, y } = headBottom(p);
    const lean = .05 + .02 * noise(t.value / 400, 3);
    const dx = Math.sin(lean), dy = -Math.cos(lean), nx = Math.cos(lean), ny = Math.sin(lean);
    const prof: [number, number][] = [[0, 6.6], [1.6, HEAD], [12, HEAD], [24, 5.8], [L * .45, 5.1], [L * .8, 6.2], [L - 8, 6.6], [L - 3, 6], [L, 3.6]];
    let left = '', right = '';
    for (let i = 0; i < prof.length; i++) {
      const [s, w] = prof[i];
      const px = cx + dx * s, py = y + dy * s;
      left += `${i ? 'L' : 'M'}${fx(px - nx * w)},${fx(py - ny * w)}`;
      right = `L${fx(px + nx * w)},${fx(py + ny * w)}` + right;
    }
    void m;
    return { d: `${left}${right}Z` };
  });
  const grain = useAnimatedProps(() => {
    const p = t.value / duration, { m, y } = headBottom(p);
    const lean = .05 + .02 * noise(t.value / 400, 3);
    const dx = Math.sin(lean), dy = -Math.cos(lean), nx = Math.cos(lean), ny = Math.sin(lean);
    let d = '';
    for (let j = 0; j < 5; j++) {
      const a = j * 1.26 + m.twist;
      if (Math.cos(a) < .1) continue;
      for (let i = 0; i <= 10; i++) {
        const s = 14 + (L - 22) * i / 10, w = 5.4 * Math.sin(a) + .6 * Math.sin(i * 1.7 + j);
        d += `${i ? 'L' : 'M'}${fx(cx + dx * s + nx * w)},${fx(y + dy * s + ny * w)}`;
      }
    }
    // The head's cut ring and the turned collar near the top turn with the twist too.
    const ring = (s: number, w: number) => `M${fx(cx + dx * s - nx * w)},${fx(y + dy * s - ny * w)}L${fx(cx + dx * s + nx * w)},${fx(y + dy * s + ny * w)}`;
    d += ring(12, HEAD - .4) + ring(L - 8, 6.2);
    return { d };
  });
  const shine = useAnimatedProps(() => {
    const p = t.value / duration, { y } = headBottom(p);
    const lean = .05 + .02 * noise(t.value / 400, 3);
    const dx = Math.sin(lean), dy = -Math.cos(lean), nx = Math.cos(lean), ny = Math.sin(lean);
    return { d: `M${fx(cx + dx * 4 - nx * 4.6)},${fx(y + dy * 4 - ny * 4.6)}L${fx(cx + dx * (L - 6) - nx * 3.6)},${fx(y + dy * (L - 6) - ny * 3.6)}` };
  });
  // The muddled things: leaves (herbs), chunks with rind (fruit) or a heap of grains (sugar), squashed and spread by each press.
  const pieces = (layer: 0 | 1) => {
    'worklet';
    return () => {
      'worklet';
      const p = t.value / duration, { m, h, y } = headBottom(p);
      const top = Math.max(floor - h, Math.min(floor - 1.5, y));
      const squash = (floor - top) / H0, spread = 1 + .5 * m.crushed + .5 * Math.max(0, 1 - squash);
      let d = '';
      const n = kind === 'sugar' ? 26 : 7;
      for (let i = 0; i < n; i++) {
        const u = (i / (n - 1)) * 2 - 1 + (rand(i + 60) - .5) * .3;
        const under = Math.abs(u) * (HEAD + 4) * spread < HEAD + 2;
        const x = cx + u * (HEAD + 5) * spread, lift = (1 - Math.abs(u) * .5) * (rand(i + 61) * .6 + .4);
        const yy = floor - 2 - (under ? (floor - top) * lift * .7 : H0 * (.55 - .2 * m.crushed) * lift);
        const flat = under ? Math.max(.3, squash) : 1 - .4 * m.crushed;
        const ang = (rand(i + 62) - .5) * 1.4 + (under ? 0 : u * .4), ca = Math.cos(ang), sa = Math.sin(ang);
        const P = (a: number, b: number) => `${fx(x + a * ca - b * sa * flat)},${fx(yy + a * sa * flat + b * ca * flat)}`;
        if (kind === 'sugar') { d += layer ? '' : crystal(x + (rand(i) - .5) * 6, floor - 1.5 - rand(i + 3) * 5 * (1 - m.crushed) * (1 - .5 * Math.abs(u)), .9 + rand(i + 4) * .5 * (1 - m.crushed), i); continue; }
        const L = 8 + 3 * rand(i + 63), W = kind === 'herb' ? 3.6 : 4.4;
        if (kind === 'herb') d += layer ? `M${P(-L * .45, 0)}L${P(L * .4, 0)}` : `M${P(-L / 2, 0)}Q${P(0, -W * 1.6)} ${P(L / 2, 0)}Q${P(0, W * 1.6)} ${P(-L / 2, 0)}Z`;
        else d += layer ? `M${P(-L / 2, W * .7)}Q${P(0, W * 1.5)} ${P(L / 2, W * .7)}` : `M${P(-L / 2, W * .7)}Q${P(0, -W * 1.4)} ${P(L / 2, W * .7)}Q${P(0, W * 1.5)} ${P(-L / 2, W * .7)}Z`;
      }
      return { d };
    };
  };
  const pieceFn = pieces(0), detailFn = pieces(1);
  const mashProps = useAnimatedProps(() => pieceFn());
  const mashDetail = useAnimatedProps(() => detailFn());
  const poolProps = useAnimatedProps(() => {
    const p = t.value / duration, { m } = headBottom(p);
    const rx = floorHalf * (.3 + .62 * m.crushed), ry = Math.max(1, rx * kAt(floor, view));
    return { cx, cy: floor - 1.5, rx, ry: ry + 1.5 * m.crushed, opacity: .25 + .45 * m.crushed };
  });
  const drops = useAnimatedProps(() => {
    const p = t.value / duration, { m, h } = headBottom(p);
    let d = '';
    for (let k = 0; k < MUDDLE_PRESSES; k++) {
      const age = t.value / 1000 - muddleImpact(k, duration);
      if (age < 0 || age > .8) continue;
      for (let i = 0; i < 11; i++) {
        const seed = k * 31 + i;
        const side = i % 2 ? 1 : -1;
        const x0 = cx + side * (HEAD + 1 + rand(seed) * 3), y0 = floor - h * (1 - .4 * m.crushed);
        const vx = side * (30 + 100 * rand(seed + 7)), vy = -(70 + 170 * rand(seed + 3)) * (1 - k * .08);
        let x = x0 + vx * age, y = y0 + vy * age + .5 * GRAVITY * age * age;
        if (y > floor - 1) continue;
        x = Math.max(cx - floorHalf + 2, Math.min(cx + floorHalf - 2, x));
        const r = (.7 + .9 * rand(seed + 11)) * (1 - age * .6);
        d += dot(x, y, r);
      }
    }
    return { d };
  });
  const bits = useAnimatedProps(() => {
    let d = '';
    for (let k = 0; k < MUDDLE_PRESSES; k++) {
      const age = t.value / 1000 - muddleImpact(k, duration);
      if (age < 0 || age > .6) continue;
      for (let i = 0; i < 4; i++) {
        const seed = k * 17 + i + 400, side = i % 2 ? 1 : -1;
        const x = cx + side * (HEAD + 2 + 50 * rand(seed) * age), y = floor - 6 - (90 + 60 * rand(seed + 1)) * age + .5 * GRAVITY * age * age;
        if (y > floor - 1) continue;
        d += crystal(x, y, 1.1 + rand(seed + 2) * .9, age * 9 + seed);
      }
    }
    return { d };
  });
  const fade = useAnimatedProps(() => ({ opacity: clamp((1 - t.value / duration) / .05) }));
  const poolFade = useAnimatedProps(() => ({ opacity: clamp((1 - t.value / duration) / .12) }));
  if (reduced) return null;
  const streak = `M${fx(cx - halfWidth * .8)},${fx(rim + 10)}L${fx(cx - floorHalf * .8)},${fx(floor - 12)}`;
  const muddler = <>
    <AnimatedPath animatedProps={body} fill={`url(#${id('wood')})`} stroke="#7A5230" strokeWidth={.7} />
    <AnimatedPath animatedProps={grain} stroke="#8A5E35" strokeOpacity={.55} strokeWidth={.7} fill="none" strokeLinecap="round" />
    <AnimatedPath animatedProps={shine} stroke="#F4DDB8" strokeOpacity={.65} strokeWidth={1.6} strokeLinecap="round" />
  </>;
  return <G>
    <Defs>
      <LinearGradient id={id('wood')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#B88653" /><Stop offset=".35" stopColor="#D9AE78" /><Stop offset=".75" stopColor="#BD8A55" /><Stop offset="1" stopColor="#93633A" />
      </LinearGradient>
      <ClipPath id={id('above')}><Rect x={-50} y={-400} width={460} height={rim + 400} /></ClipPath>
      <ClipPath id={id('inside')}><Rect x={-50} y={rim} width={460} height={300} /></ClipPath>
    </Defs>
    <AnimatedG animatedProps={poolFade}>
      <AnimatedEllipse animatedProps={poolProps} fill={juice} />
      <AnimatedPath animatedProps={mashProps} fill={mash} stroke={mixHex(mash, '#000000', kind === 'sugar' ? .15 : .3)} strokeWidth={.5} />
      <AnimatedPath animatedProps={mashDetail} stroke={kind === 'herb' ? '#2C6424' : mixHex(mash, '#000000', .35)} strokeWidth={kind === 'herb' ? .6 : 1.4} fill="none" strokeLinecap="round" />
      <AnimatedPath animatedProps={bits} fill={mixHex(mash, '#000000', .15)} />
      <AnimatedPath animatedProps={drops} fill={juice} stroke="#FFFFFF" strokeOpacity={.5} strokeWidth={.3} />
    </AnimatedG>
    <AnimatedG animatedProps={fade}>
      <G clipPath={`url(#${id('above')})`}>{muddler}</G>
      <G clipPath={`url(#${id('inside')})`} opacity={.86}>{muddler}</G>
    </AnimatedG>
    <Path d={streak} stroke="#FFFFFF" strokeOpacity={.35} strokeWidth={4} strokeLinecap="round" />
  </G>;
}

// ---------- Chill ----------

/** The glass's outer silhouette half-width at y (the bowl only for stemmed glasses). */
const outerAt = (s: Serving, y: number) => { 'worklet'; return radiusAt(s, y) + 3.5; };

/**
 * Freezer cold: soft mist curls off the glass and, being cold, sinks and spills over the rim and down the sides,
 * pooling on the bench; tiny glints flash as frost forms. Drive the glass's `frost` 0 → 1 alongside.
 */
export function Chill({ t, duration, frame }: EffectProps & { frame: GlassFrame }) {
  const reduced = useReducedMotion();
  const id = useIds();
  const s = useServing(frame);
  const puffs = useMemo(() => Array.from({ length: 15 }, (_, i) => ({ i, rimPuff: i % 3 === 0, side: i % 2 ? 1 : -1, start: rand(i * 3 + 7) * 2.2, h: rand(i * 5 + 2) })), []);
  const glints = useAnimatedProps(() => {
    const p = t.value / duration;
    let d = '';
    for (let j = 0; j < 7; j++) {
      const born = .2 + .65 * rand(j * 9 + 1), u = (p - born) / .1;
      if (u <= 0 || u >= 1) continue;
      const y = s.rim + 8 + (Math.min(s.floor, s.base) - s.rim - 12) * rand(j * 4 + 3);
      const x = s.cx + (rand(j * 7 + 5) * 2 - 1) * outerAt(s, y) * .8;
      d += star(x, y, 6 * Math.sin(PI * u));
    }
    return { d };
  });
  if (reduced) return null;
  return <G>
    <Defs>
      <RadialGradient id={id('mist')} cx="50%" cy="50%" rx="50%" ry="50%">
        <Stop offset="0" stopColor="#F4F9FC" stopOpacity={1} /><Stop offset=".5" stopColor="#DCE9F0" stopOpacity={.6} /><Stop offset="1" stopColor="#DCE9F0" stopOpacity={0} />
      </RadialGradient>
    </Defs>
    {puffs.map((puff) => <MistPuff key={puff.i} t={t} duration={duration} s={s} puff={puff} fill={`url(#${id('mist')})`} />)}
    <AnimatedPath animatedProps={glints} fill="#FFFFFF" />
  </G>;
}

function MistPuff({ t, duration, s, puff, fill }: EffectProps & { s: Serving; puff: { i: number; rimPuff: boolean; side: number; start: number; h: number }; fill: string }) {
  const props = useAnimatedProps(() => {
    const sec = t.value / 1000, life = 2.1, period = 2.2;
    const local = sec - puff.start * .5;
    if (local < 0) return { cx: -999, cy: -999, rx: .5, ry: .5, opacity: 0 }; // never radius 0: Android can't build a radial gradient over nothing
    const age = local % period, born = sec - age;
    if (born * 1000 > duration * .78 || age > life) return { cx: -999, cy: -999, rx: .5, ry: .5, opacity: 0 }; // never radius 0: Android can't build a radial gradient over nothing
    const u = age / life;
    const bottom = s.stemmed ? s.floor : s.base;
    let x: number, y: number;
    if (puff.rimPuff) {
      // Spills over the rim and falls down the outside.
      const x0 = s.cx + puff.side * radiusAt(s, s.rim) * (.4 + .5 * puff.h);
      x = x0 + puff.side * (10 * u + 4 * Math.sin(age * 2 + puff.i));
      y = s.rim - 2 + 46 * u * u;
    } else {
      const y0 = s.rim + 10 + (bottom - s.rim - 16) * puff.h;
      x = s.cx + puff.side * (outerAt(s, y0) + 2 + 16 * easeOut(u) + 4 * Math.sin(age * 2.4 + puff.i));
      y = Math.min(SURFACE_Y - 4, y0 + 22 * u + 8 * u * u);
    }
    const r = 7 + 20 * easeOut(u);
    const env = clamp(t.value / (duration * .08)) * clamp((1 - t.value / duration) / .2);
    return { cx: x, cy: y, rx: r * 1.3, ry: r * .8, opacity: .9 * Math.pow(Math.sin(PI * u), 1.3) * env };
  });
  return <AnimatedEllipse animatedProps={props} fill={fill} />;
}

// ---------- Rim ----------

/**
 * A lime wedge runs round the rim, leaving it wet and glistening, then a pinch of salt (or sugar) is sprinkled round
 * the front of the rim: the crystals fall, cling to the wet rim, and a few miss. Drive the glass's `rim` 0 → 1 over
 * p 0.6 → 0.95; the clinging crystals here fade out over the last 8% as the glass's own rim takes over.
 */
export function RimSalt({ t, duration, frame, sugar = false, fruit = 'lime' }: EffectProps & { frame: GlassFrame; sugar?: boolean; fruit?: 'lime' | 'lemon' | 'orange' }) {
  const reduced = useReducedMotion();
  const s = useServing(frame);
  const R = radiusAt(s, s.rim) + 2.5, kr = kAt(s.rim, s.view);
  const rimPoint = (a: number) => { 'worklet'; return { x: s.cx + R * Math.cos(a), y: s.rim + R * kr * Math.sin(a) }; };
  const wedgeAngle = (p: number) => { 'worklet'; return TAU * easeInOut(window01(p, .1, .5)); };
  const wedgePose = (p: number) => {
    'worklet';
    const a = wedgeAngle(p), on = rimPoint(a);
    const tangent = Math.atan2(R * kr * Math.cos(a), -R * Math.sin(a));
    let rot = tangent;
    while (rot > PI / 2) rot -= PI;
    while (rot < -PI / 2) rot += PI;
    rot = Math.max(-.45, Math.min(.45, rot));
    if (p < .1) { const u = easeOut(p / .1); return { x: on.x + 60 * (1 - u), y: on.y - 3 - 50 * (1 - u), rot: rot * u, o: clamp(p / .04) }; }
    if (p > .5) { const u = easeInOut(window01(p, .5, .6)); return { x: on.x + 70 * u, y: on.y - 3 - 60 * u, rot: rot * (1 - u), o: 1 - window01(p, .55, .6) }; }
    return { x: on.x, y: on.y - 3 - .6 * Math.sin(a * 7), rot, o: 1 };
  };
  const C = { lime: ['#3F7F22', '#EEF5D2', '#B5D457'], lemon: ['#DDA60B', '#FFF9DC', '#F5DB62'], orange: ['#D9670C', '#FFEBD0', '#F59C33'] }[fruit];
  const wedgePart = (part: 0 | 1 | 2) => {
    'worklet';
    return (p: number) => {
      'worklet';
      const w = wedgePose(p), r = part === 0 ? 15 : part === 1 ? 13.4 : 12.2;
      const c = Math.cos(w.rot), sn = Math.sin(w.rot);
      let d = '';
      for (let i = 0; i <= 12; i++) {
        const a = PI + PI * i / 12, u = Math.cos(a) * r, v = Math.sin(a) * r * .9 - (part === 0 ? 0 : 1.2);
        d += `${i ? 'L' : 'M'}${fx(w.x + u * c - v * sn)},${fx(w.y + u * sn + v * c)}`;
      }
      return { d: `${d}Z`, opacity: w.o };
    };
  };
  const rindFn = wedgePart(0), pithFn = wedgePart(1), fleshFn = wedgePart(2);
  const rind = useAnimatedProps(() => rindFn(t.value / duration));
  const pith = useAnimatedProps(() => pithFn(t.value / duration));
  const flesh = useAnimatedProps(() => fleshFn(t.value / duration));
  const wet = useAnimatedProps(() => {
    const p = t.value / duration, a1 = wedgeAngle(p);
    let d = '';
    const n = Math.max(1, Math.round(a1 / TAU * 48));
    for (let i = 0; i <= n; i++) { const q = rimPoint(a1 * i / n); d += `${i ? 'L' : 'M'}${fx(q.x)},${fx(q.y - .6)}`; }
    return { d: a1 > .02 ? d : NOTHING, opacity: .75 * (1 - window01(p, .85, 1)) };
  });
  const salt = useAnimatedProps(() => {
    const p = t.value / duration, sec = t.value / 1000;
    let d = '';
    const N = 80;
    for (let i = 0; i < N; i++) {
      const born = (.56 + .3 * (i / N) + .01 * rand(i)) * duration / 1000;
      const age = sec - born;
      if (age < 0) continue;
      const a = PI * (.96 - .92 * (i / N)) + (rand(i + 50) - .5) * .12;
      const goal = rimPoint(a);
      const x0 = goal.x + (rand(i + 9) - .5) * 5, y0 = goal.y - 30 - rand(i + 3) * 10;
      const vx = (goal.x - x0) / .26 + (rand(i + 5) - .5) * 14;
      const miss = rand(i + 77) < .22;
      let x = x0 + vx * age, y = y0 + 20 * age + .5 * GRAVITY * .7 * age * age;
      const land = goal.y + (rand(i + 21) - .5) * 2.6;
      if (!miss && y >= land) {
        if (p > .99) continue;
        x = x0 + vx * Math.max(0, (land - y0) / Math.max(1, (y - y0) / Math.max(.01, age)));
        y = land;
        x = Math.max(goal.x - 3, Math.min(goal.x + 3, x));
      } else if (miss && y > goal.y + 40) continue;
      d += crystal(x, y, .65 + rand(i * 3 + 1) * .6, i + age * (y < land ? 12 : 0));
    }
    return { d, opacity: 1 - window01(p, .92, 1) };
  });
  if (reduced) return null;
  return <G>
    <AnimatedPath animatedProps={wet} stroke={C[2]} strokeWidth={2.6} strokeOpacity={.55} fill="none" strokeLinecap="round" />
    <AnimatedPath animatedProps={wet} stroke="#FFFFFF" strokeWidth={1} fill="none" strokeLinecap="round" />
    <AnimatedPath animatedProps={rind} fill={C[0]} />
    <AnimatedPath animatedProps={pith} fill={C[1]} />
    <AnimatedPath animatedProps={flesh} fill={C[2]} />
    <AnimatedPath animatedProps={salt} fill={sugar ? '#FFFDF4' : '#FFFFFF'} stroke={sugar ? '#E3D6B2' : '#C9D3D8'} strokeWidth={.35} />
  </G>;
}

// ---------- Express ----------

type Fruit = 'orange' | 'lemon' | 'lime' | 'grapefruit';
const PEEL: Record<Fruit, { rind: string; zest: string; pith: string; oil: string }> = {
  orange: { rind: '#D9670C', zest: '#F8A139', pith: '#FFEBD0', oil: '#FFC65C' },
  lemon: { rind: '#DDA60B', zest: '#F7D746', pith: '#FFF9DC', oil: '#FFE477' },
  lime: { rind: '#3F7F22', zest: '#78B443', pith: '#EEF5D2', oil: '#E3F08A' },
  grapefruit: { rind: '#E58A42', zest: '#F7B77A', pith: '#FFEDE2', oil: '#FFC79A' },
};
/** A strip of peel seen from the side, skin down: `bend` lifts its ends (a pinch), rotated by rot about its middle. */
function peelBand(x: number, y: number, rot: number, bend: number, len: number, thick: number, layer: 0 | 1 | 2) {
  'worklet';
  const c = Math.cos(rot), sn = Math.sin(rot), n = 12;
  const at = (u: number, v: number) => `${fx(x + u * c - v * sn)},${fx(y + u * sn + v * c)}`;
  const mid = (u: number) => -bend * (u / len) * (u / len) * 4;
  let top = '', bottom = '';
  for (let i = 0; i <= n; i++) {
    const u = -len / 2 + len * i / n, taper = .55 + .45 * Math.sin(PI * i / n);
    const v = mid(u);
    if (layer === 2) { top += `${i ? 'L' : 'M'}${at(u, v - thick * taper * .5)}`; continue; }
    const t0 = layer === 0 ? thick * taper * .5 : thick * taper * .5 - 1.4;
    top += `${i ? 'L' : 'M'}${at(u, v - t0)}`;
    bottom = `L${at(u, v + thick * taper * .5)}` + bottom;
  }
  return layer === 2 ? top : `${top}${bottom}Z`;
}

/**
 * A citrus peel is pinched skin-side down over the drink: it flexes, a fine fan of sunlit oil mist sprays out and
 * settles on the surface as a sheen, then the peel is rubbed round the rim and dropped in (`finish` 'drop'), perched on
 * the rim ('perch') or set aside ('discard'). The peel fades over the last 6% so the glass's garnish can take over.
 */
export function Express({ t, duration, frame, fruit = 'orange', finish = 'drop', surfaceY }: EffectProps & { frame: GlassFrame; fruit?: Fruit; finish?: 'drop' | 'perch' | 'discard'; surfaceY?: number }) {
  const reduced = useReducedMotion();
  const id = useIds();
  const s = useServing(frame);
  const surf = surfaceY ?? s.level;
  const R = radiusAt(s, s.rim) + 2, kr = kAt(s.rim, s.view);
  const rs = radiusAt(s, surf), ks = kAt(surf, s.view);
  const c = PEEL[fruit];
  const LEN = 44, TH = 8.5;
  const SPRAY = .25;
  const pose = (p: number, sec: number) => {
    'worklet';
    const hx = s.cx + 6, hy = s.rim - 30;
    if (p < .15) { const u = easeOut(p / .15); return { x: hx + 70 * (1 - u), y: hy - 60 * (1 - u), rot: -.5 * (1 - u), bend: 2, o: clamp(p / .05) }; }
    if (p < .38) {
      const squeeze = p < SPRAY ? easeInOut(window01(p, .15, SPRAY)) : 1 - easeOut(window01(p, SPRAY + .02, .38)) * .7;
      const kick = p > SPRAY ? Math.exp(-(sec - SPRAY * duration / 1000) * 14) * 2.5 : 0;
      return { x: hx, y: hy + kick, rot: 0, bend: 2 + 8 * squeeze, o: 1 };
    }
    if (p < .72) {
      const u = easeInOut(window01(p, .4, .7)), a = TAU * u;
      const on = { x: s.cx + R * Math.cos(a), y: s.rim + R * kr * Math.sin(a) - 3 };
      const tangent = Math.atan2(R * kr * Math.cos(a), -R * Math.sin(a));
      let rot = tangent; while (rot > PI / 2) rot -= PI; while (rot < -PI / 2) rot += PI;
      rot = Math.max(-.45, Math.min(.45, rot));
      const into = easeInOut(window01(p, .38, .42));
      // Seen end-on at the sides of the rim, the peel foreshortens.
      return { x: hx + (on.x - hx) * into, y: hy + (on.y - hy) * into, rot: rot * into, bend: 4.5, o: 1, len: 1 - into * .5 * (1 - Math.abs(Math.sin(a))) };
    }
    const from = { x: s.cx + R, y: s.rim - 3 };
    if (finish === 'perch') {
      const u = window01(p, .72, .8);
      const sec2 = (p - .72) * duration / 1000;
      return { x: from.x + 4 * easeOut(u), y: from.y + 2 * easeOut(u) + (u >= 1 ? 0 : 0), rot: .5 * (1 - Math.exp(-sec2 * 8) * Math.cos(sec2 * 18)), bend: 9, o: 1 - window01(p, .94, 1) };
    }
    if (finish === 'discard') { const u = easeInOut(window01(p, .72, .9)); return { x: from.x + 90 * u, y: from.y - 70 * u, rot: -.4 * u, bend: 4, o: 1 - window01(p, .85, .92) }; }
    // Drop: carried over the middle, released, splashes in, bobs and floats.
    const u = easeInOut(window01(p, .72, .8)), above = { x: s.cx + 4, y: s.rim - 22 };
    if (p < .8) return { x: from.x + (above.x - from.x) * u, y: from.y + (above.y - from.y) * u, rot: 0, bend: 4.5, o: 1 };
    const tt = (p - .8) * duration / 1000;
    const fall = Math.sqrt(2 * Math.max(0, surf - above.y) / GRAVITY);
    let y: number;
    if (tt < fall) y = above.y + .5 * GRAVITY * tt * tt;
    else { const st = tt - fall; y = surf - 1 + 5 * Math.exp(-st * 5) * Math.cos(st * 13); }
    return { x: above.x - 3 * Math.min(1, tt / fall), y, rot: .25 * Math.min(1, tt / fall), bend: 4.5 - 2 * Math.min(1, tt / fall), o: 1 - window01(p, .94, 1) };
  };
  const shape = (layer: 0 | 1 | 2) => {
    'worklet';
    return () => { 'worklet'; const p = t.value / duration, w = pose(p, t.value / 1000); return { d: peelBand(w.x, w.y, w.rot, w.bend, LEN * ((w as { len?: number }).len ?? 1), TH, layer), opacity: w.o }; };
  };
  const zFn = shape(0), pFn = shape(1), eFn = shape(2);
  const zest = useAnimatedProps(() => zFn());
  const pithP = useAnimatedProps(() => pFn());
  const edge = useAnimatedProps(() => eFn());
  const mist = (bright: boolean) => {
    'worklet';
    return () => {
      'worklet';
      const sec = t.value / 1000, age = sec - SPRAY * duration / 1000;
      let d = '';
      if (age < 0) return { d, opacity: 0 };
      const ox = s.cx + 6, oy = s.rim - 30 + TH * .4;
      for (let i = 0; i < 80; i++) {
        if ((i % 4 === 0) !== bright) continue;
        const delay = rand(i + 3) * .06, a = age - delay;
        if (a < 0 || a > 1.6) continue;
        const ang = PI / 2 + (rand(i * 7 + 1) - .5) * 2.1, sp = 160 + 300 * rand(i * 3 + 2);
        const x0 = ox + (rand(i + 11) - .5) * LEN * .7;
        const q = dragged(a, x0, oy, Math.cos(ang) * sp, Math.sin(ang) * sp, 7, 220);
        const sy = surf + (rand(i + 19) * 2 - 1) * rs * ks * .8;
        if (q.y >= sy && Math.abs(q.x - s.cx) < rs * .95) continue; // settled into the sheen
        if (q.y > SURFACE_Y) continue;
        const r = bright ? .55 + .5 * rand(i) : .35 + .45 * rand(i + 1);
        const fade = 1 - clamp(a / 1.6);
        d += bright ? star(q.x, q.y, (1.2 + 1.6 * rand(i + 4)) * fade * (.6 + .4 * Math.sin(a * 40 + i))) : dot(q.x, q.y, r * (.5 + .5 * fade));
      }
      return { d, opacity: 1 - window01(age, 1, 1.6) };
    };
  };
  const oilFn = mist(false), glintFn = mist(true);
  const oil = useAnimatedProps(() => oilFn());
  const glint = useAnimatedProps(() => glintFn());
  const haze = useAnimatedProps(() => {
    const age = t.value / 1000 - SPRAY * duration / 1000;
    const u = clamp(age / .45);
    return { cx: s.cx + 6, cy: s.rim - 22 + 26 * easeOut(u), rx: 8 + 34 * easeOut(u), ry: 5 + 18 * easeOut(u), opacity: age < 0 ? 0 : .45 * (1 - u) };
  });
  const sheen = useAnimatedProps(() => {
    const age = t.value / 1000 - SPRAY * duration / 1000;
    let d = '';
    if (age > .15) {
      for (let i = 0; i < 14; i++) {
        const u = rand(i * 5 + 90) * 2 - 1, v = rand(i * 3 + 91) * 2 - 1;
        if (u * u + v * v > .8) continue;
        d += dot(s.cx + u * rs, surf + v * rs * ks, .6 + 1.4 * rand(i + 92));
      }
    }
    return { d, opacity: clamp((age - .15) / .4) * .55 * (1 - window01(t.value / duration, .9, 1)) };
  });
  if (reduced) return null;
  return <G>
    <Defs>
      <RadialGradient id={id('haze')} cx="50%" cy="40%" rx="50%" ry="60%">
        <Stop offset="0" stopColor={c.oil} stopOpacity={.6} /><Stop offset="1" stopColor={c.oil} stopOpacity={0} />
      </RadialGradient>
    </Defs>
    <AnimatedPath animatedProps={sheen} fill={c.oil} />
    <AnimatedEllipse animatedProps={haze} fill={`url(#${id('haze')})`} />
    <AnimatedPath animatedProps={oil} fill={c.oil} />
    <AnimatedPath animatedProps={glint} fill="#FFFFFF" />
    <AnimatedPath animatedProps={zest} fill={c.rind} stroke={mixHex(c.rind, '#000000', .2)} strokeWidth={.5} />
    <AnimatedPath animatedProps={pithP} fill={c.zest} />
    <AnimatedPath animatedProps={edge} stroke={c.pith} strokeWidth={1.6} fill="none" strokeLinecap="round" />
  </G>;
}

// ---------- Dust ----------

type Spice = 'nutmeg' | 'cinnamon' | 'cocoa';
const SPICE: Record<Spice, string> = { nutmeg: '#8A5A34', cinnamon: '#9A5B2E', cocoa: '#4A2C1C' };
const DUST_STROKES = 4;
/** Grater pose: where the nutmeg is along the blade (0..1) and whether it is grating (a down stroke). */
function grate(p: number) {
  'worklet';
  const a = .14, b = .84;
  if (p < a || p > b) return { u: p < a ? .15 : .15, on: false };
  const c = (p - a) / (b - a) * DUST_STROKES, k = Math.floor(c), f = c - k;
  if (f < .62) return { u: .15 + .7 * easeInOut(f / .62), on: true, k };
  return { u: .85 - .7 * easeInOut((f - .62) / .38), on: false, k };
}

/**
 * Fresh spice over the drink: a microplane with a nutmeg (or a cinnamon stick) strokes above the glass and a fine
 * powder drifts down, fluttering, to land and sit on the surface; cocoa is tapped through a small sieve instead.
 * The landed dust fades over the last 8% so the glass's own dusting can take over.
 */
export function Dust({ t, duration, frame, spice = 'nutmeg', surfaceY }: EffectProps & { frame: GlassFrame; spice?: Spice; surfaceY?: number }) {
  const reduced = useReducedMotion();
  const id = useIds();
  const s = useServing(frame);
  const surf = surfaceY ?? s.level;
  const rs = radiusAt(s, surf), ks = kAt(surf, s.view);
  const colour = SPICE[spice];
  const sieve = spice === 'cocoa';
  const top = Math.max(18, s.rim - 46);
  // The grater: a blade from (x0, y0) to (x1, y1), handle to the left.
  const gx0 = s.cx - 44, gy0 = top - 10, gx1 = s.cx + 40, gy1 = top + 12;
  const enter = (p: number) => { 'worklet'; return { dx: 80 * (1 - easeOut(window01(p, 0, .12))) + 90 * easeInOut(window01(p, .88, 1)), dy: -40 * (1 - easeOut(window01(p, 0, .12))) - 30 * easeInOut(window01(p, .88, 1)) }; };
  const tap = (p: number) => {
    'worklet';
    // Sieve: three taps; each one jolts it down and back with a little ring.
    let y = 0;
    for (let k = 0; k < 3; k++) { const at = .2 + k * .2, sec = (p - at) * duration / 1000; if (sec > 0) y += 4 * Math.exp(-sec * 9) * Math.sin(Math.min(PI, sec * 40)) + (sec < .04 ? 0 : 0); }
    return y;
  };
  const tool = useAnimatedProps(() => {
    const p = t.value / duration, e = enter(p);
    if (sieve) {
      const y = top + tap(p) + e.dy, x = s.cx + e.dx;
      let d = `M${fx(x - 20)},${fx(y)}Q${fx(x)},${fx(y + 22)} ${fx(x + 20)},${fx(y)}Z`;
      d += `M${fx(x + 19)},${fx(y - 1)}L${fx(x + 58)},${fx(y - 16)}L${fx(x + 58)},${fx(y - 12)}L${fx(x + 19)},${fx(y + 2)}Z`;
      return { d };
    }
    const n = Math.hypot(gx1 - gx0, gy1 - gy0), ux = (gx1 - gx0) / n, uy = (gy1 - gy0) / n, vx = -uy, vy = ux;
    const P = (a: number, b: number) => `${fx(gx0 + e.dx + ux * a + vx * b)},${fx(gy0 + e.dy + uy * a + vy * b)}`;
    return { d: `M${P(0, -4.5)}L${P(n, -4.5)}Q${P(n + 4, 0)} ${P(n, 4.5)}L${P(0, 4.5)}Z` };
  });
  const toolHandle = useAnimatedProps(() => {
    const p = t.value / duration, e = enter(p);
    if (sieve) return { d: NOTHING };
    const n = Math.hypot(gx1 - gx0, gy1 - gy0), ux = (gx1 - gx0) / n, uy = (gy1 - gy0) / n, vx = -uy, vy = ux;
    const P = (a: number, b: number) => `${fx(gx0 + e.dx + ux * a + vx * b)},${fx(gy0 + e.dy + uy * a + vy * b)}`;
    return { d: `M${P(-2, -5)}L${P(-34, -4)}Q${P(-40, 0)} ${P(-34, 4)}L${P(-2, 5)}Z` };
  });
  const holes = useAnimatedProps(() => {
    const p = t.value / duration, e = enter(p);
    let d = '';
    if (sieve) {
      const y = top + tap(p) + e.dy, x = s.cx + e.dx;
      for (let i = 0; i < 9; i++) { const u = -16 + 4 * i; d += `M${fx(x + u)},${fx(y + 1)}L${fx(x + u * .7)},${fx(y + 14 * (1 - (u / 20) * (u / 20)))}`; }
      for (let j = 1; j < 4; j++) { d += `M${fx(x - 19 + j * 2)},${fx(y + j * 4)}Q${fx(x)},${fx(y + j * 4 + 10 - j * 2.4)} ${fx(x + 19 - j * 2)},${fx(y + j * 4)}`; }
      return { d };
    }
    const n = Math.hypot(gx1 - gx0, gy1 - gy0), ux = (gx1 - gx0) / n, uy = (gy1 - gy0) / n, vx = -uy, vy = ux;
    for (let i = 0; i < 16; i++) {
      const a = 5 + (n - 10) * i / 15, b = (i % 2 ? 1.5 : -1.5);
      d += `M${fx(gx0 + e.dx + ux * a + vx * b - ux * 1.4)},${fx(gy0 + e.dy + uy * a + vy * b - uy * 1.4)}l${fx(ux * 2.8)},${fx(uy * 2.8)}`;
    }
    return { d };
  });
  const nut = useAnimatedProps(() => {
    const p = t.value / duration, e = enter(p), g = grate(p);
    if (sieve) {
      const y = top + tap(p) + e.dy, x = s.cx + e.dx;
      return { d: `M${fx(x - 17)},${fx(y + 1)}Q${fx(x)},${fx(y - 7)} ${fx(x + 17)},${fx(y + 1)}Q${fx(x)},${fx(y + 9)} ${fx(x - 17)},${fx(y + 1)}Z` };
    }
    const n = Math.hypot(gx1 - gx0, gy1 - gy0), ux = (gx1 - gx0) / n, uy = (gy1 - gy0) / n, vx = -uy, vy = ux;
    const press = g.on ? 1 : 3;
    const cx = gx0 + e.dx + ux * n * g.u - vx * (spice === 'cinnamon' ? 9 + press : 8 + press), cy = gy0 + e.dy + uy * n * g.u - vy * (8 + press);
    if (spice === 'cinnamon') {
      // A cinnamon stick, laid across the blade.
      const a = Math.atan2(uy, ux) + 1.2, L = 26, w = 4;
      const ca = Math.cos(a), sa = Math.sin(a);
      const P = (u: number, v: number) => `${fx(cx + u * ca - v * sa)},${fx(cy + u * sa + v * ca)}`;
      return { d: `M${P(-L / 2, -w)}L${P(L / 2, -w)}Q${P(L / 2 + 2, 0)} ${P(L / 2, w)}L${P(-L / 2, w)}Q${P(-L / 2 - 2, 0)} ${P(-L / 2, -w)}Z` };
    }
    return { d: `M${fx(cx - 7.5)},${fx(cy)}a7.5,6 0 1,0 15,0a7.5,6 0 1,0 -15,0` };
  });
  const N = 110;
  const powder = useAnimatedProps(() => {
    const p = t.value / duration, sec = t.value / 1000;
    let d = '';
    const n = Math.hypot(gx1 - gx0, gy1 - gy0), ux = (gx1 - gx0) / n, uy = (gy1 - gy0) / n;
    for (let i = 0; i < N; i++) {
      let born: number, x0: number, y0: number;
      if (sieve) {
        const k = i % 3; born = (.2 + k * .2) * duration / 1000 + rand(i) * .12;
        x0 = s.cx + (rand(i + 1) - .5) * 30; y0 = top + 6;
      } else {
        const f = (i + .5) / N, k = Math.floor(f * DUST_STROKES), w = f * DUST_STROKES - k;
        const at = .14 + (k + w * .62) * (.84 - .14) / DUST_STROKES;
        born = at * duration / 1000;
        const u = .15 + .7 * easeInOut(w);
        x0 = gx0 + ux * n * u + (rand(i + 1) - .5) * 4; y0 = gy0 + uy * n * u + 5;
      }
      const age = sec - born;
      if (age < 0) continue;
      const vt = 55 + 45 * rand(i + 2);
      const y = y0 + vt * (age - (1 - Math.exp(-age * 7)) / 7);
      const drift = (rand(i + 6) - .5) * 14;
      let x = x0 + drift * age + 4 * noise(age * 1.6 + i * 3.1, 2);
      // Anything over the drink lands on it, somewhere on the surface's ellipse at that x (front or back).
      const dx = Math.min(1, Math.abs(x - s.cx) / Math.max(1, rs));
      const v = (rand(i + 4) * 2 - 1) * Math.sqrt(Math.max(0, 1 - dx * dx)), landY = surf + v * rs * ks * .85;
      const inside = dx < .94;
      let yy = y;
      if (inside && y >= landY) {
        yy = landY;
        const ta = (landY - y0) / vt + 1 / 7;
        x = x0 + drift * ta + 4 * noise(ta * 1.6 + i * 3.1, 2);
        // Specks ride the surface and spread a touch as they wet.
        if (p > .995) continue;
      } else if (y > SURFACE_Y) continue;
      d += dot(x, yy, .45 + .55 * rand(i + 8));
    }
    return { d, opacity: 1 - window01(p, .92, 1) };
  });
  if (reduced) return null;
  return <G>
    <Defs>
      <LinearGradient id={id('steel')} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor="#F4F6F7" /><Stop offset=".5" stopColor="#C9CFD3" /><Stop offset="1" stopColor="#9EA6AC" />
      </LinearGradient>
      <RadialGradient id={id('nut')} cx="40%" cy="35%" rx="60%" ry="60%">
        <Stop offset="0" stopColor={spice === 'cinnamon' ? '#C27A45' : spice === 'cocoa' ? '#6A4230' : '#B88560'} /><Stop offset="1" stopColor={spice === 'cinnamon' ? '#7E4320' : spice === 'cocoa' ? '#3A2116' : '#6E4426'} />
      </RadialGradient>
    </Defs>
    <AnimatedPath animatedProps={powder} fill={colour} />
    {sieve ? null : <AnimatedPath animatedProps={toolHandle} fill="#2E2E30" />}
    <AnimatedPath animatedProps={tool} fill={`url(#${id('steel')})`} stroke="#8D959B" strokeWidth={.6} />
    <AnimatedPath animatedProps={holes} stroke={sieve ? '#8D959B' : '#5E666C'} strokeWidth={sieve ? .5 : 1} fill="none" strokeLinecap="round" />
    <AnimatedPath animatedProps={nut} fill={`url(#${id('nut')})`} stroke={sieve ? 'none' : '#5A3820'} strokeWidth={.5} />
  </G>;
}

// ---------- Flame ----------

/** One flame tongue rooted at (x, y): height h, half-width w, tip swayed sideways by sway. */
function tongue(x: number, y: number, h: number, w: number, sway: number) {
  'worklet';
  if (h < .5) return NOTHING;
  return `M${fx(x - w)},${fx(y)}C${fx(x - w * 1.1)},${fx(y - h * .45)} ${fx(x + sway * .4 - w * .3)},${fx(y - h * .7)} ${fx(x + sway)},${fx(y - h)}`
    + `C${fx(x + sway * .4 + w * .5)},${fx(y - h * .62)} ${fx(x + w * 1.1)},${fx(y - h * .4)} ${fx(x + w)},${fx(y)}Q${fx(x)},${fx(y + w * .5)} ${fx(x - w)},${fx(y)}Z`;
}

/**
 * Fire, with care. 'peel' (a flamed orange): a match is struck and held between the peel and the drink, warming the
 * skin; the peel is squeezed and its oil flashes through the flame in a blue-to-amber burst with sparks; the match is
 * shaken out with a curl of smoke. 'surface': a blue flame dances across the drink's surface, then is put out.
 */
export function Flame({ t, duration, frame, mode = 'peel', fruit = 'orange', surfaceY }: EffectProps & { frame: GlassFrame; mode?: 'peel' | 'surface'; fruit?: Fruit; surfaceY?: number }) {
  const reduced = useReducedMotion();
  const id = useIds();
  const s = useServing(frame);
  const surf = surfaceY ?? s.level;
  const rs = radiusAt(s, surf), ks = kAt(surf, s.view);
  const c = PEEL[fruit];
  const peelAt = { x: s.cx + 40, y: Math.max(26, s.rim - 46) };
  const FLASH = .52;
  // The match: wooden stick with its flame at the head; the head sits between peel and drink.
  const matchPose = (p: number) => {
    'worklet';
    const head = { x: peelAt.x - 22, y: peelAt.y + 16 };
    if (mode === 'surface') { head.x = s.cx + rs * .5; head.y = surf - 4; }
    const strike = { x: head.x + 50, y: head.y + 30 };
    if (p < .12) { const u = easeOut(p / .12); return { x: strike.x + 40 * (1 - u), y: strike.y + 20 * (1 - u), o: clamp(p / .04) }; }
    if (p < .22) { const u = easeInOut(window01(p, .14, .22)); return { x: strike.x + (head.x - strike.x) * u, y: strike.y + (head.y - strike.y) * u, o: 1 }; }
    if (mode === 'surface' && p < .34) { const u = easeInOut(window01(p, .28, .34)); return { x: head.x + 60 * u, y: head.y - 40 * u, o: 1 - u }; }
    if (mode === 'surface') return { x: head.x + 60, y: head.y - 40, o: 0 };
    if (p < .78) return { x: head.x + .8 * noise(p * 30, 4), y: head.y + .6 * noise(p * 30, 5), o: 1 };
    // Shaken out and taken away.
    const u = window01(p, .78, .95);
    return { x: head.x + 6 * Math.sin(u * 40) * (1 - u) + 50 * u * u, y: head.y + 30 * u * u, o: 1 - window01(p, .9, .97) };
  };
  // How big the match flame is: flares when struck, steady, then out.
  const matchFlame = (p: number) => {
    'worklet';
    if (p < .12) return 0;
    const sec = (p - .12) * duration / 1000;
    const flare = 1 + 1.4 * Math.exp(-sec * 7);
    if (mode === 'surface') return p < .3 ? flare : 0;
    return p < .8 ? flare : 1 - clamp((p - .8) / .04);
  };
  const stick = useAnimatedProps(() => {
    const p = t.value / duration, m = matchPose(p);
    const a = .9, L = 46;
    return { d: `M${fx(m.x)},${fx(m.y)}L${fx(m.x + Math.cos(a) * L)},${fx(m.y + Math.sin(a) * L)}`, opacity: m.o };
  });
  const head = useAnimatedProps(() => {
    const p = t.value / duration, m = matchPose(p);
    return { cx: m.x, cy: m.y, rx: 2.8, ry: 2.2, opacity: m.o, fill: p > .13 ? '#2A1A14' : '#B3392B' };
  });
  const flameLayer = (layer: 0 | 1 | 2) => {
    'worklet';
    return () => {
      'worklet';
      const p = t.value / duration, sec = t.value / 1000;
      let d = '';
      const scale = layer === 0 ? 1 : layer === 1 ? .62 : mode === 'surface' ? .75 : .4;
      // The match flame.
      const m = matchPose(p), f = matchFlame(p);
      if (f > .02 && m.o > .05) {
        const h = 13 * f * (1 + .2 * noise(sec * 11, 1)) * scale, w = 3.6 * Math.sqrt(f) * scale;
        d += tongue(m.x, m.y + (layer === 2 ? 1.5 : 0), layer === 2 ? h * .5 : h, w, 2.5 * noise(sec * 6, 2) - 2.5);
      }
      if (mode === 'peel') {
        // The oil flash: a ball of flame rolling from the peel through the match flame towards the drink.
        const age = sec - FLASH * duration / 1000;
        if (age > 0 && age < .55) {
          const u = age / .55, grow = Math.sin(PI * Math.pow(u, .5));
          const x = peelAt.x - 24 - 30 * easeOut(u), y = peelAt.y + 26 + 18 * easeOut(u);
          for (let j = 0; j < 6; j++) {
            const off = (j - 2.5) / 2.5, jx = x + off * 13 * grow;
            const h = (30 + 10 * noise(sec * 14 + j * 3, j)) * grow * (1 - .45 * off * off) * scale, w = 7.5 * grow * scale;
            d += tongue(jx, y + 4 * grow * off * off, layer === 2 ? h * .45 : h, w, 7 * noise(sec * 9 + j, j + 7) - 4 * off);
          }
        }
      } else {
        // Blue flames dancing over the surface, then smothered.
        const on = easeOut(window01(p, .2, .32)) * (1 - easeInOut(window01(p, .82, .9)));
        if (on > .01) {
          for (let j = 0; j < 7; j++) {
            const u = (j / 6) * 2 - 1, x = s.cx + u * rs * .8, y = surf + (rand(j + 3) - .5) * rs * ks;
            const h = (18 + 10 * noise(sec * 7 + j * 2.3, j)) * on * (1 - .45 * u * u) * scale, w = (6.5 + 2 * rand(j)) * on * scale;
            d += tongue(x, y, layer === 2 ? h * 1.25 : layer === 1 ? h * .5 : h, w, 4 * noise(sec * 5 + j, j + 9));
          }
        }
      }
      return { d };
    };
  };
  const outerFn = flameLayer(0), innerFn = flameLayer(1), blueFn = flameLayer(2);
  const outer = useAnimatedProps(() => outerFn());
  const inner = useAnimatedProps(() => innerFn());
  const blue = useAnimatedProps(() => blueFn());
  const glow = useAnimatedProps(() => {
    const p = t.value / duration, sec = t.value / 1000, m = matchPose(p);
    const age = sec - FLASH * duration / 1000;
    const flash = mode === 'peel' && age > 0 ? Math.exp(-age * 5) * clamp(age / .05) : 0;
    const surfOn = mode === 'surface' ? easeOut(window01(p, .2, .32)) * (1 - easeInOut(window01(p, .82, .9))) : 0;
    const f = matchFlame(p) * m.o;
    const x = surfOn > flash && surfOn > f * .5 ? s.cx : flash > .05 ? peelAt.x - 34 : m.x;
    const y = surfOn > flash && surfOn > f * .5 ? surf - 6 : flash > .05 ? peelAt.y + 20 : m.y - 6;
    const r = 18 * f + 60 * flash + rs * 1.2 * surfOn;
    return { cx: x, cy: y, rx: Math.max(.5, r), ry: Math.max(.4, r * .8), opacity: Math.min(.75, .35 * f + .7 * flash + .4 * surfOn) * (1 + .1 * noise(sec * 10, 3)) };
  });
  const sparks = useAnimatedProps(() => {
    const sec = t.value / 1000, p = t.value / duration;
    let d = '';
    const bursts = mode === 'peel' ? [[.12, peelAt.x + 28, peelAt.y + 46, 8], [FLASH, peelAt.x - 26, peelAt.y + 16, 22]] : [[.12, s.cx + rs * .5 + 50, surf + 26, 8], [.22, s.cx + rs * .5, surf - 4, 10]];
    for (let b = 0; b < bursts.length; b++) {
      const [at, x0, y0, n] = bursts[b];
      const age = sec - at * duration / 1000;
      if (age < 0 || age > .7) continue;
      for (let i = 0; i < n; i++) {
        const a = -PI / 2 + (rand(i * 3 + b * 50) - .5) * 2.6, sp = 60 + 160 * rand(i * 7 + b);
        const q = dragged(age, x0, y0, Math.cos(a) * sp, Math.sin(a) * sp, 3, 500);
        const life = .25 + .45 * rand(i + b * 9);
        if (age > life) continue;
        d += dot(q.x, q.y, .7 * (1 - age / life) + .3);
      }
    }
    void p;
    return { d };
  });
  const smoke = useAnimatedProps(() => {
    const p = t.value / duration, sec = t.value / 1000;
    const out = mode === 'peel' ? .8 : .86, age = (p - out) * duration / 1000;
    if (age < 0 || age > 1.6) return { d: NOTHING, opacity: 0 };
    const m = mode === 'peel' ? matchPose(out + .001) : { x: s.cx, y: surf - 4 };
    let d = '';
    for (let w = 0; w < (mode === 'peel' ? 1 : 3); w++) {
      const bx = m.x + (w - 1) * rs * .4 * (mode === 'peel' ? 0 : 1);
      for (let j = 0; j <= 14; j++) {
        const h = j / 14 * (20 + 50 * clamp(age / 1.2));
        const x = bx + Math.sin(h * .12 - sec * 3 + w) * (1 + h * .12) + 4 * noise(h * .05 + sec + w, 6);
        d += `${j ? 'L' : 'M'}${fx(x)},${fx(m.y - 4 - h)}`;
      }
    }
    return { d, opacity: .45 * Math.sin(PI * clamp(age / 1.6)) };
  });
  const peel = useAnimatedProps(() => {
    const p = t.value / duration, sec = t.value / 1000;
    if (mode === 'surface') return { d: NOTHING, opacity: 0 };
    const enter = easeOut(window01(p, 0, .12)), leave = easeInOut(window01(p, .82, .96));
    const squeeze = clamp((p - (FLASH - .05)) / .05) * (1 - clamp((p - FLASH - .06) / .1));
    const kick = sec > FLASH * duration / 1000 ? Math.exp(-(sec - FLASH * duration / 1000) * 12) * 2 : 0;
    const x = peelAt.x + 60 * (1 - enter) + 60 * leave, y = peelAt.y - 50 * (1 - enter) - 40 * leave + kick;
    // Skin facing the flame and the drink: rotated so the skin side faces down-left.
    return { d: peelBand(x, y, .55, 2 + 7 * squeeze, 34, 7, 0), opacity: 1 - window01(p, .9, .96) };
  });
  const peelPith = useAnimatedProps(() => {
    const p = t.value / duration, sec = t.value / 1000;
    if (mode === 'surface') return { d: NOTHING, opacity: 0 };
    const enter = easeOut(window01(p, 0, .12)), leave = easeInOut(window01(p, .82, .96));
    const squeeze = clamp((p - (FLASH - .05)) / .05) * (1 - clamp((p - FLASH - .06) / .1));
    const kick = sec > FLASH * duration / 1000 ? Math.exp(-(sec - FLASH * duration / 1000) * 12) * 2 : 0;
    const x = peelAt.x + 60 * (1 - enter) + 60 * leave, y = peelAt.y - 50 * (1 - enter) - 40 * leave + kick;
    return { d: peelBand(x, y, .55, 2 + 7 * squeeze, 34, 7, 2), opacity: 1 - window01(p, .9, .96) };
  });
  if (reduced) return null;
  return <G>
    <Defs>
      <RadialGradient id={id('glow')} cx="50%" cy="50%" rx="50%" ry="50%">
        <Stop offset="0" stopColor="#FFC46B" stopOpacity={.75} /><Stop offset=".45" stopColor="#FFB04A" stopOpacity={.25} /><Stop offset="1" stopColor="#FFB04A" stopOpacity={0} />
      </RadialGradient>
      <LinearGradient id={id('stick')} x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#E7CFA2" /><Stop offset="1" stopColor="#C9A66D" /></LinearGradient>
    </Defs>
    <AnimatedEllipse animatedProps={glow} fill={`url(#${id('glow')})`} />
    <AnimatedPath animatedProps={smoke} stroke="#9AA0A4" strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    <AnimatedPath animatedProps={peel} fill={c.rind} stroke={mixHex(c.rind, '#000000', .2)} strokeWidth={.5} />
    <AnimatedPath animatedProps={peelPith} stroke={c.pith} strokeWidth={1.6} fill="none" strokeLinecap="round" />
    <AnimatedPath animatedProps={stick} stroke="#D8BB86" strokeWidth={2.6} strokeLinecap="round" />
    <AnimatedEllipse animatedProps={head} />
    <AnimatedPath animatedProps={outer} fill="#FF9F2E" fillOpacity={mode === 'surface' ? .7 : .9} />
    <AnimatedPath animatedProps={inner} fill="#FFE7A0" fillOpacity={mode === 'surface' ? .8 : 1} />
    <AnimatedPath animatedProps={blue} fill="#4C7DFF" fillOpacity={mode === 'surface' ? .6 : .7} />
    <AnimatedPath animatedProps={sparks} fill="#FFE2A0" />
  </G>;
}

// ---------- Swizzle ----------

/**
 * A swizzle stick spun back and forth between the palms down in crushed ice, rising and plunging as it goes: its
 * prongs whirl (with a little motion blur), ice chips flick up, and frost glints spark on the glass.
 */
export function Swizzle({ t, duration, frame, surfaceY }: EffectProps & { frame: GlassFrame; surfaceY?: number }) {
  const reduced = useReducedMotion();
  const s = useServing(frame);
  const surf = surfaceY ?? s.level;
  const low = s.floor - 14, high = Math.max(surf + 10, s.floor - 60);
  const L = Math.max(150, s.floor - s.rim + 70);
  const pose = (p: number, sec: number) => {
    'worklet';
    const enter = easeOut(window01(p, 0, .12)), leave = easeInOut(window01(p, .88, 1));
    const spinning = window01(p, .1, .16) * (1 - window01(p, .82, .88));
    const ud = (1 - Math.cos(TAU * .55 * Math.max(0, sec - .1 * duration / 1000))) / 2;
    const y = low - (low - high) * ud * spinning;
    const off = -(L + 20) * (1 - enter) - (L * .6) * leave;
    const rot = spinning * 5.5 * Math.sin(TAU * 3.2 * sec);
    const speed = spinning * Math.abs(Math.cos(TAU * 3.2 * sec));
    return { y: y + off, rot, speed, spinning };
  };
  const stick = useAnimatedProps(() => {
    const p = t.value / duration, w = pose(p, t.value / 1000);
    return { d: `M${fx(s.cx)},${fx(w.y)}L${fx(s.cx)},${fx(w.y - L)}` };
  });
  const prongs = (blur: number) => {
    'worklet';
    return () => {
      'worklet';
      const sec = t.value / 1000, p = t.value / duration, w = pose(p, sec);
      const k = kAt(w.y, s.view);
      let d = '';
      for (let g = 0; g < (blur ? 3 : 1); g++) {
        const rot = w.rot - (blur ? (g + 1) * .35 * w.speed * Math.sign(Math.cos(TAU * 3.2 * sec)) : 0);
        for (let j = 0; j < 5; j++) {
          const a = rot + j * TAU / 5, len = 12;
          d += `M${fx(s.cx)},${fx(w.y)}L${fx(s.cx + Math.cos(a) * len)},${fx(w.y + Math.sin(a) * len * k * 2.2 + 1)}`;
        }
      }
      return { d, opacity: blur ? .22 * w.speed : 1 };
    };
  };
  const sharpFn = prongs(0), blurFn = prongs(1);
  const sharp = useAnimatedProps(() => sharpFn());
  const blurred = useAnimatedProps(() => blurFn());
  const bark = useAnimatedProps(() => {
    const sec = t.value / 1000, p = t.value / duration, w = pose(p, sec);
    let d = '';
    for (let i = 0; i < 9; i++) {
      const y = w.y - 16 - (L - 26) * i / 8, a = w.rot * 1.0 + i * 1.9, off = 1.4 * Math.sin(a);
      if (Math.cos(a) < 0) continue;
      d += `M${fx(s.cx + off - 1)},${fx(y)}l2,-.8`;
    }
    return { d };
  });
  const chips = useAnimatedProps(() => {
    const sec = t.value / 1000, p = t.value / duration, w = pose(p, sec);
    let d = '';
    if (w.spinning < .2) return { d };
    for (let i = 0; i < 9; i++) {
      const period = .55 + .3 * rand(i), age = (sec + rand(i + 3) * period) % period;
      const side = rand(i + 7) < .5 ? -1 : 1;
      const x0 = s.cx + side * (4 + 8 * rand(i + 1)), vx = side * (20 + 40 * rand(i + 2)), vy = -(70 + 70 * rand(i + 4));
      const x = x0 + vx * age, y = surf - 2 + vy * age + .5 * GRAVITY * age * age;
      if (y > surf || Math.abs(x - s.cx) > radiusAt(s, surf) - 2) continue;
      d += crystal(x, y, 1.2 + rand(i + 9), age * 10 + i);
    }
    return { d };
  });
  const glints = useAnimatedProps(() => {
    const p = t.value / duration;
    let d = '';
    for (let j = 0; j < 8; j++) {
      const born = .2 + .65 * rand(j * 9 + 11), u = (p - born) / .08;
      if (u <= 0 || u >= 1) continue;
      const y = s.rim + 10 + (s.floor - s.rim - 16) * rand(j * 4 + 13);
      d += star(s.cx + (rand(j * 7 + 15) * 2 - 1) * outerAt(s, y) * .85, y, 4 * Math.sin(PI * u));
    }
    return { d };
  });
  const fade = useAnimatedProps(() => ({ opacity: clamp(t.value / (duration * .04)) }));
  if (reduced) return null;
  return <AnimatedG animatedProps={fade}>
    <AnimatedPath animatedProps={blurred} stroke="#9A6A3C" strokeWidth={2.4} strokeLinecap="round" />
    <AnimatedPath animatedProps={sharp} stroke="#8A5A30" strokeWidth={2.4} strokeLinecap="round" />
    <AnimatedPath animatedProps={stick} stroke="#9C6B3E" strokeWidth={4.2} strokeLinecap="round" />
    <AnimatedPath animatedProps={bark} stroke="#6E4524" strokeWidth={.8} strokeLinecap="round" />
    <AnimatedPath animatedProps={chips} fill="#FFFFFF" stroke="#CFE0E6" strokeWidth={.4} />
    <AnimatedPath animatedProps={glints} fill="#FFFFFF" />
  </AnimatedG>;
}

// ---------- Rinse ----------

/**
 * How the serving glass moves during a rinse, so the choreography can move the glass with it: it is rolled with a
 * gentle wobble while the spirit coats the walls, then lifted and tipped to the right to pour the excess away, and
 * set back down. Apply to the glass as `translate(0 dy) rotate(angle pivotX pivotY)` (degrees, clockwise); Rinse
 * applies the same to its own drawing.
 */
export function rinsePose(tMs: number, duration: number) {
  'worklet';
  const p = tMs / duration, sec = tMs / 1000;
  const roll = window01(p, .18, .26) * (1 - window01(p, .62, .7));
  let angle = 8 * Math.sin(TAU * 1.1 * (sec - .18 * duration / 1000)) * roll;
  const lift = easeInOut(window01(p, .68, .76)) * (1 - easeInOut(window01(p, .9, .98)));
  const tip = easeInOut(window01(p, .72, .8)) * (1 - easeInOut(window01(p, .88, .95)));
  angle += 58 * tip;
  return { angle, pivotX: GLASS_X + 100, pivotY: SURFACE_Y - 4, dy: -34 * lift, tip };
}

/**
 * A rinse: a splash of spirit (absinthe, a peaty Scotch) goes in, is rolled round so it washes up and round the walls
 * leaving a glossy film, and the excess is tipped out; drips then run down the coated walls.
 */
export function Rinse({ t, duration, frame, colour = '#B8D88A' }: EffectProps & { frame: GlassFrame; colour?: string }) {
  const reduced = useReducedMotion();
  const s = useServing(frame);
  const view = s.view;
  const world = (x: number, y: number, a: number, px: number, py: number, dy: number) => {
    'worklet';
    const c = Math.cos(a), sn = Math.sin(a), ux = x - px, uy = y - py;
    return `${fx(px + ux * c - uy * sn)},${fx(py + ux * sn + uy * c + dy)}`;
  };
  const amountAt = (p: number) => { 'worklet'; return window01(p, .05, .17) * (1 - easeInOut(window01(p, .76, .86))); };
  const pool = useAnimatedProps(() => {
    const p = t.value / duration, sec = t.value / 1000;
    const pose = rinsePose(t.value, duration), a = pose.angle * PI / 180;
    const amount = amountAt(p);
    if (amount < .01) return { d: NOTHING };
    const fl = s.floor - 1, r0 = radiusAt(s, fl), k0 = kAt(fl, view);
    const roll = window01(p, .2, .26) * (1 - window01(p, .62, .7));
    const az = TAU * 1.1 * (sec - .18 * duration / 1000);
    // The liquid's surface stays level in the world, so in the glass it leans against the tilt; while rolling, it
    // also washes up the walls as a wave that runs round the glass.
    const h0 = 7 * amount, H = (s.floor - s.rim) * .5 * roll;
    let top = '', bottom = '';
    const n = 16;
    for (let i = 0; i <= n; i++) {
      const u = -1 + 2 * i / n, y0 = fl;
      const r = radiusAt(s, y0 - 4) - .6;
      const lean = Math.tan(a) * u * r;
      const wash = H * Math.pow(Math.max(0, Math.cos(Math.asin(u) - Math.sin(az) * 1.2)), 3) * (.6 + .4 * Math.abs(u));
      const h = Math.max(0, h0 + lean + wash + .8 * Math.sin(sec * 9 + i));
      const yt = y0 - h, rt = radiusAt(s, yt) - .6;
      top += `${i ? 'L' : 'M'}${world(s.cx + u * rt, yt, a, pose.pivotX, pose.pivotY, pose.dy)}`;
      bottom = `L${world(s.cx + u * r0, fl + Math.sqrt(Math.max(0, 1 - u * u)) * r0 * k0, a, pose.pivotX, pose.pivotY, pose.dy)}` + bottom;
    }
    return { d: `${top}${bottom}Z` };
  });
  const film = useAnimatedProps(() => {
    const p = t.value / duration;
    const pose = rinsePose(t.value, duration), a = pose.angle * PI / 180;
    const coat = window01(p, .24, .6);
    let d = '';
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i <= 12; i++) {
        const y = s.floor - 3 - (s.floor - s.rim - 8) * coat * i / 12, r = radiusAt(s, y) - 1.4;
        d += `${i ? 'L' : 'M'}${world(s.cx + side * r, y, a, pose.pivotX, pose.pivotY, pose.dy)}`;
      }
    }
    return { d, opacity: .5 * coat };
  });
  const drips = useAnimatedProps(() => {
    const p = t.value / duration;
    const pose = rinsePose(t.value, duration), a = pose.angle * PI / 180;
    let d = '';
    for (let j = 0; j < 6; j++) {
      const start = (j < 3 ? .45 : .9) + .06 * rand(j + 30), u = clamp((p - start) / .2);
      if (u <= 0) continue;
      const side = j % 2 ? 1 : -1, y0 = s.rim + 8 + 26 * rand(j + 31), y = y0 + (s.floor - y0 - 6) * easeOut(u) * (.4 + .6 * rand(j + 32));
      const r = (radiusAt(s, y) - 2) * (.55 + .4 * rand(j + 33));
      d += `M${world(s.cx + side * r, y0, a, pose.pivotX, pose.pivotY, pose.dy)}L${world(s.cx + side * r, y, a, pose.pivotX, pose.pivotY, pose.dy)}`;
    }
    return { d };
  });
  const streams = useAnimatedProps(() => {
    const p = t.value / duration, sec = t.value / 1000;
    let d = '';
    // The splash going in, from a bottle neck above: the stream's head falls, its tail follows when the pour stops.
    const pin = (p - .04) * duration / 1000, stop = (.15 - .04) * duration / 1000;
    if (pin > 0 && pin < stop + .4) {
      const top = Math.max(4, s.rim - 70), x = s.cx + 10, bottom = s.floor - 3;
      const head = Math.min(bottom, top + .5 * GRAVITY * pin * pin), tailT = Math.max(0, pin - stop), tail = Math.min(bottom, top + .5 * GRAVITY * tailT * tailT);
      if (head > tail + 1) {
        let left = '', right = '';
        for (let i = 0; i <= 8; i++) {
          const y = tail + (head - tail) * i / 8, w = 2.2 / Math.sqrt(1 + (y - top) / 30) + .3 * Math.sin(sec * 40 + i);
          left += `${i ? 'L' : 'M'}${fx(x - w)},${fx(y)}`; right = `L${fx(x + w)},${fx(y)}` + right;
        }
        d += `${left}${right}Z`;
      }
    }
    // Pouring away over the tipped rim and down past the counter edge into the sink.
    const pose = rinsePose(t.value, duration), a = pose.angle * PI / 180;
    const pour = window01(p, .74, .77) * (1 - window01(p, .82, .86));
    if (pour > .02) {
      const lipX = s.cx + radiusAt(s, s.rim) + 2.5, lipY = s.rim;
      const c = Math.cos(a), sn = Math.sin(a), ux = lipX - pose.pivotX, uy = lipY - pose.pivotY;
      const x0 = pose.pivotX + ux * c - uy * sn, y0 = pose.pivotY + ux * sn + uy * c + pose.dy;
      let left = '', right = '';
      for (let i = 0; i <= 12; i++) {
        const tt = .45 * i / 12, x = x0 + 30 * tt, y = y0 + 10 * tt + .5 * GRAVITY * tt * tt;
        const w = 4 * pour / Math.sqrt(1 + tt * 6);
        left += `${i ? 'L' : 'M'}${fx(x - w)},${fx(y)}`;
        right = `L${fx(x + w)},${fx(y)}` + right;
        if (y > 270) break;
      }
      d += `${left}${right}Z`;
    }
    return { d };
  });
  if (reduced) return null;
  return <G>
    <AnimatedPath animatedProps={film} stroke={colour} strokeWidth={2.4} fill="none" strokeLinecap="round" />
    <AnimatedPath animatedProps={pool} fill={colour} fillOpacity={.8} stroke="#FFFFFF" strokeOpacity={.35} strokeWidth={.6} />
    <AnimatedPath animatedProps={drips} stroke={colour} strokeOpacity={.55} strokeWidth={1.4} strokeLinecap="round" fill="none" />
    <AnimatedPath animatedProps={streams} fill={colour} fillOpacity={.9} />
  </G>;
}

// ---------- Steam ----------

/**
 * Steam for heat steps: soft wisps rise from the surface, curling and widening as they cool and thin, peeling away
 * and re-forming. Fades in over the first 20% and out over the last 10% of the step.
 */
export function Steam({ t, duration, frame, surfaceY, strength = 1 }: EffectProps & { frame: GlassFrame; surfaceY?: number; strength?: number }) {
  const reduced = useReducedMotion();
  const id = useIds();
  const s = useServing(frame);
  const surf = surfaceY ?? s.level;
  const rs = radiusAt(s, surf);
  const wisps = useMemo(() => Array.from({ length: 5 }, (_, i) => ({ i, x: s.cx + ((i + .5) / 5 * 2 - 1) * rs * .6, offset: rand(i * 3 + 40) * 2.6 })), [s.cx, rs]);
  if (reduced) return null;
  return <G>
    <Defs>
      <LinearGradient id={id('steam')} x1="0" y1={surf} x2="0" y2={surf - 90} gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor="#D3DCE0" stopOpacity={.9} /><Stop offset=".55" stopColor="#E2E8EB" stopOpacity={.5} /><Stop offset="1" stopColor="#EEF2F4" stopOpacity={0} />
      </LinearGradient>
    </Defs>
    {wisps.map((w) => <Wisp key={w.i} t={t} duration={duration} x={w.x} offset={w.offset} seed={w.i} surf={surf} strength={strength} stroke={`url(#${id('steam')})`} />)}
  </G>;
}

function Wisp({ t, duration, x, offset, seed, surf, strength, stroke }: EffectProps & { x: number; offset: number; seed: number; surf: number; strength: number; stroke: string }) {
  const props = useAnimatedProps(() => {
    const sec = t.value / 1000, period = 2.6, age = (sec + offset) % period, u = age / period;
    const env = clamp(t.value / (duration * .2)) * clamp((1 - t.value / duration) / .1) * strength;
    const tail = Math.max(0, (u - .45) / .55) * 80, head = Math.min(90, 22 + u * 110);
    let d = '';
    for (let j = 0; j <= 14; j++) {
      const h = tail + (head - tail) * j / 14;
      const px = x + Math.sin(h * .08 - sec * 2.2 + seed * 1.7) * (1.5 + h * .1) + 5 * noise(h * .03 + sec * .5, seed + 20);
      d += `${j ? 'L' : 'M'}${fx(px)},${fx(surf - 4 - h)}`;
    }
    return { d, opacity: .8 * env * Math.sin(PI * Math.min(1, u * 1.15)), strokeWidth: 5 + 6 * u };
  });
  return <AnimatedPath animatedProps={props} stroke={stroke} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
}

// ---------- Cut a peel ----------

/** Where the fruit sits on the bench while it's peeled: right of the glass, under where bottles come in. */
const CUT_X = 314, CUT_R = 23;

/**
 * A strip of peel cut from the fruit: the fruit rolls in on the bench, a Y-peeler draws one long stroke over its top
 * (the bare pith shows behind it and the strip curls up off the blade), then the strip is lifted clear and held up,
 * ready, as the fruit is set aside. The strip fades at the end, where the express or garnish takes over.
 */
export function CutPeel({ t, duration, fruit = 'orange' }: EffectProps & { fruit?: Fruit }) {
  const reduced = useReducedMotion();
  const c = PEEL[fruit];
  const cy = SURFACE_Y - CUT_R + 1;
  const A0 = -2.75, A1 = -.42;
  /** Peeler progress 0..1 over the stroke. */
  const stroke = (p: number) => { 'worklet'; return easeInOut(window01(p, .2, .62)); };
  const fruitPose = () => {
    'worklet';
    const p = t.value / duration;
    const roll = 1 - easeOut(window01(p, 0, .14));
    // Rolled in along the bench (lit from the same side throughout, so it slides rather than spins).
    return { x: CUT_X + 40 * roll, y: cy + CUT_R, rot: 0, sx: 1, sy: 1, op: clamp(p / .06) * (1 - window01(p, .86, .97)) };
  };
  const bare = useAnimatedProps(() => {
    const p = t.value / duration, u = stroke(p);
    if (u <= .01) return { d: NOTHING, opacity: 0 };
    const a1 = A0 + (A1 - A0) * u;
    let out = '', inn = '';
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const a = A0 + (a1 - A0) * i / n;
      out += `${i ? 'L' : 'M'}${fx(CUT_X + (CUT_R + .3) * Math.cos(a))},${fx(cy + (CUT_R + .3) * Math.sin(a))}`;
      inn = `L${fx(CUT_X + (CUT_R - 4.5) * Math.cos(a))},${fx(cy + (CUT_R - 4.5) * Math.sin(a))}` + inn;
    }
    return { d: `${out}${inn}Z`, opacity: 1 - window01(p, .86, .97) };
  });
  // The strip: hugging the fruit behind the blade and curling off it, then lifted free as a band.
  const strip = (layer: 0 | 1) => {
    'worklet';
    return () => {
      'worklet';
      const p = t.value / duration, u = stroke(p);
      if (u <= .01) return { d: NOTHING, opacity: 0 };
      const len = 46 * u;
      if (p < .64) {
        // Still on the blade: the cut end lifts off the fruit in a curl as the blade moves on.
        const a1 = A0 + (A1 - A0) * u;
        const n = 12;
        let top = '', bot = '';
        for (let i = 0; i <= n; i++) {
          const f = i / n, a = A0 + (a1 - A0) * f;
          const lift = 16 * Math.pow(1 - f, 1.8) * Math.min(1, u * 2.5);
          // The zest faces out; the white pith underside shows as the cut end curls away.
          const r0 = CUT_R + .4 + lift + (layer === 1 ? -1.6 : 0), th = layer === 0 ? 3.8 : 1.8;
          top += `${i ? 'L' : 'M'}${fx(CUT_X + (r0 + th) * Math.cos(a))},${fx(cy + (r0 + th) * Math.sin(a))}`;
          bot = `L${fx(CUT_X + r0 * Math.cos(a))},${fx(cy + r0 * Math.sin(a))}` + bot;
        }
        return { d: `${top}${bot}Z`, opacity: 1 };
      }
      // Lifted clear and held up, ready.
      const v = easeInOut(window01(p, .64, .82));
      const x = CUT_X - 4 - 22 * v, y = cy - CUT_R - 6 - 46 * v;
      const sec = (p - .82) * duration / 1000;
      const sway = p > .82 ? .05 * Math.sin(sec * 5) : 0;
      return { d: peelBand(x, y, -.35 + .35 * v + sway, 4 - 2 * v, len, 8.5, layer), opacity: 1 - window01(p, .9, 1) };
    };
  };
  const zFn = strip(0), pFn = strip(1);
  const zest = useAnimatedProps(() => zFn());
  const pith = useAnimatedProps(() => pFn());
  const peeler = useAnimatedProps(() => {
    const p = t.value / duration;
    const show = window01(p, .12, .2) * (1 - window01(p, .64, .72));
    if (show <= 0) return { d: NOTHING, opacity: 0 };
    const u = stroke(p), a = A0 + (A1 - A0) * u;
    // The blade rides the fruit's surface; the handle points up and away.
    const bx = CUT_X + (CUT_R + 1) * Math.cos(a), by = cy + (CUT_R + 1) * Math.sin(a);
    // The blade lies along the surface; the hand holds the handle up and to the right throughout the stroke.
    const ha = -1.62 + .32 * u, nx = Math.cos(ha), ny = Math.sin(ha), tx = -Math.sin(a), ty = Math.cos(a);
    const hx = bx + nx * 40, hy = by + ny * 40;
    const blade = `M${fx(bx - tx * 7)},${fx(by - ty * 7)}L${fx(bx + tx * 7)},${fx(by + ty * 7)}L${fx(bx + tx * 7 + nx * 2.4)},${fx(by + ty * 7 + ny * 2.4)}L${fx(bx - tx * 7 + nx * 2.4)},${fx(by - ty * 7 + ny * 2.4)}Z`;
    const yoke = `M${fx(bx - tx * 7 + nx * 2)},${fx(by - ty * 7 + ny * 2)}L${fx(bx + nx * 11)},${fx(by + ny * 11)}L${fx(bx + tx * 7 + nx * 2)},${fx(by + ty * 7 + ny * 2)}L${fx(bx + tx * 5.6 + nx * 2)},${fx(by + ty * 5.6 + ny * 2)}L${fx(bx + nx * 9)},${fx(by + ny * 9)}L${fx(bx - tx * 5.6 + nx * 2)},${fx(by - ty * 5.6 + ny * 2)}Z`;
    const handle = `M${fx(bx + nx * 10 - tx * 2.2)},${fx(by + ny * 10 - ty * 2.2)}L${fx(hx - tx * 2.6)},${fx(hy - ty * 2.6)}L${fx(hx + tx * 2.6)},${fx(hy + ty * 2.6)}L${fx(bx + nx * 10 + tx * 2.2)},${fx(by + ny * 10 + ty * 2.2)}Z`;
    return { d: blade + yoke + handle, opacity: show };
  });
  if (reduced) return null;
  return <G>
    <FruitProp pose={fruitPose} fruit={fruit} r={CUT_R} />
    <AnimatedPath animatedProps={bare} fill={c.pith} />
    <AnimatedPath animatedProps={zest} fill={c.rind} stroke={mixHex(c.rind, '#000000', .2)} strokeWidth={.5} />
    <AnimatedPath animatedProps={pith} fill={c.pith} />
    <AnimatedPath animatedProps={peeler} fill="#AEB7BC" stroke="#6E777C" strokeWidth={.6} />
  </G>;
}

// ---------- Squeeze ----------

const JUICE: Record<Fruit, string> = { lime: '#C9DE7A', lemon: '#F3E48A', orange: '#F5A63A', grapefruit: '#F4A18C' };

/**
 * A citrus half, cut face down, squeezed by hand over a vessel: it squashes and twists as the juice runs, falling in
 * drops and a thin dribble onto `target.y`; then it's released and taken away. `flow` [start, end] (ms) is when the
 * juice runs. With `target.jigger` a small steel jigger stands on the bench to catch it, and fills.
 */
export function Squeeze({ t, duration, flow, fruit = 'lime', target }: EffectProps & { flow: [number, number]; fruit?: Fruit; target: { x: number; y: number; top: number; jigger: boolean } }) {
  const reduced = useReducedMotion();
  const id = useIds();
  const c = PEEL[fruit], juice = JUICE[fruit];
  const [f0, f1] = flow;
  const hx = target.x + 4, hy = target.top - 24;
  const RX = 15, RY = 13;
  const pose = (ms: number) => {
    'worklet';
    const inU = easeOut(clamp(ms / Math.max(1, f0 * .8)));
    const outU = easeInOut(clamp((ms - f1 - 150) / Math.max(1, duration - f1 - 150)));
    const q = Math.sin(PI * clamp((ms - f0 + 120) / (f1 - f0 + 240))) ;
    const pulse = .12 * Math.sin((ms - f0) / 1000 * TAU * 2.2);
    const squash = clamp(q * (.85 + pulse), 0, 1);
    return { x: hx + 70 * (1 - inU) + 60 * outU, y: hy - 55 * (1 - inU) - 50 * outU, squash, twist: .12 * squash * Math.sin((ms - f0) / 1000 * 5), o: clamp(ms / 120) * (1 - window01(ms, duration - 160, duration)) };
  };
  const dome = (part: 0 | 1) => {
    'worklet';
    return () => {
      'worklet';
      const w = pose(t.value);
      const rx = RX * (1 + .14 * w.squash), ry = RY * (1 - .32 * w.squash);
      const cs = Math.cos(w.twist), sn = Math.sin(w.twist);
      const P = (dx: number, dy: number) => `${fx(w.x + dx * cs - dy * sn)},${fx(w.y + dx * sn + dy * cs)}`;
      let d = '';
      const n = 16;
      if (part === 0) {
        for (let i = 0; i <= n; i++) { const a = PI + PI * i / n; d += `${i ? 'L' : 'M'}${P(rx * Math.cos(a), ry * Math.sin(a))}`; }
        for (let i = n; i >= 0; i--) { const a = PI * i / n; d += `L${P(rx * Math.cos(a), rx * .22 * Math.sin(a))}`; }
        return { d: `${d}Z`, opacity: w.o };
      }
      // The cut face's near edge: pith ring and flesh, seen just below the rind.
      for (let i = 0; i <= n; i++) { const a = PI * i / n; d += `${i ? 'L' : 'M'}${P(rx * .94 * Math.cos(a), rx * .2 * Math.sin(a) + .4)}`; }
      for (let i = n; i >= 0; i--) { const a = PI * i / n; d += `L${P(rx * .94 * Math.cos(a), rx * .2 * Math.sin(a) - 1.6)}`; }
      return { d: `${d}Z`, opacity: w.o };
    };
  };
  const rFn = dome(0), fFn = dome(1);
  const rind = useAnimatedProps(() => rFn());
  const face = useAnimatedProps(() => fFn());
  const drops = useAnimatedProps(() => {
    const ms = t.value;
    let d = '';
    const fall = (y0: number) => Math.sqrt(2 * Math.max(1, target.y - y0) / GRAVITY) * 1000;
    const N = 14;
    for (let k = 0; k < N; k++) {
      const born = f0 + (f1 - f0) * (k + rand(k + 7) * .6) / N;
      const w = pose(born), y0 = w.y + RX * .22 + 1;
      const age = ms - born, T = fall(y0);
      if (age < 0 || age > T) continue;
      const s = age / 1000, y = y0 + .5 * GRAVITY * s * s, x = w.x + (rand(k + 3) - .5) * 9;
      const r = 1.3 + .8 * rand(k + 11), len = r * (1 + Math.min(1.4, GRAVITY * s / 500));
      d += `M${fx(x)},${fx(y - len * 2)}L${fx(x + r)},${fx(y)}A${fx(r)},${fx(r)} 0 1,1 ${fx(x - r)},${fx(y)}Z`;
    }
    // A thin dribble while it's squeezed hardest.
    const w = pose(ms);
    if (ms > f0 + 150 && ms < f1 - 100 && w.squash > .5) {
      const y0 = w.y + RX * .22, y1 = target.y, wd = .7 + .5 * w.squash;
      d += `M${fx(w.x - wd)},${fx(y0)}L${fx(w.x + wd)},${fx(y0)}L${fx(w.x + wd * .6)},${fx(y1)}L${fx(w.x - wd * .6)},${fx(y1)}Z`;
    }
    return { d: d || NOTHING };
  });
  const level = useAnimatedProps(() => {
    // The jigger filling.
    const u = clamp((t.value - f0 - 300) / Math.max(1, f1 - f0));
    if (!target.jigger || u <= .02) return { d: NOTHING, opacity: 0 };
    const x = target.x, base = SURFACE_Y - 16, h = 13 * u, w0 = 2.6, w1 = 2.6 + 6.4 * h / 16;
    return { d: `M${fx(x - w0)},${fx(base)}L${fx(x + w0)},${fx(base)}L${fx(x + w1)},${fx(base - h)}L${fx(x - w1)},${fx(base - h)}Z`, opacity: 1 };
  });
  const jiggerO = useAnimatedProps(() => ({ opacity: clamp(t.value / 250) * (1 - window01(t.value, duration - 200, duration)) }));
  if (reduced) return null;
  const jx = target.x, jb = SURFACE_Y;
  return <G>
    {target.jigger ? <AnimatedG animatedProps={jiggerO}>
      <Path d={`M${jx - 9},${jb}L${jx + 9},${jb}L${jx + 2.6},${jb - 16}L${jx + 9},${jb - 32}L${jx - 9},${jb - 32}L${jx - 2.6},${jb - 16}Z`} fill="#D5DCE0" stroke="#8C969B" strokeWidth={.7} />
    </AnimatedG> : null}
    <AnimatedPath animatedProps={level} fill={juice} />
    <AnimatedPath animatedProps={drops} fill={juice} stroke={mixHex(juice, '#000000', .2)} strokeWidth={.3} />
    <Defs><RadialGradient id={id('sqRind')} cx="38%" cy="30%" r="75%">
      <Stop offset="0" stopColor={c.zest} /><Stop offset=".6" stopColor={c.rind} /><Stop offset="1" stopColor={mixHex(c.rind, '#000000', .3)} />
    </RadialGradient></Defs>
    <AnimatedPath animatedProps={rind} fill={`url(#${id('sqRind')})`} stroke={mixHex(c.rind, '#000000', .25)} strokeWidth={.6} />
    <AnimatedPath animatedProps={face} fill={c.pith} stroke={juice} strokeWidth={.8} />
  </G>;
}
