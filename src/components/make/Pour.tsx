import { memo, useMemo } from 'react';
import { G, Path } from 'react-native-svg';
import Reanimated, { useAnimatedProps, useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { useReducedMotion } from '../../lib/motionPreferences';
import type { Pour } from './contract';
import { clamp, easeInOut, easeOut, G as GRAVITY, noise, particle, rand, window01, NOTHING } from './physics';

/**
 * Pouring, for the make stage: a bottle (or carafe, jug, dasher, dropper) swings in from the upper right, tilts, and a
 * ballistic stream falls into the vessel; then the next ingredient. Rendered as <G> content in the 360 x 260 stage.
 *
 * Physics, all from time: liquid leaving the spout at time e is a projectile, so the stream at time t is the set of
 * parcels emitted in the flow window, each on its own parabola. That gives, for free, a stream whose head falls and
 * lands, a tail that detaches and falls in, and a stream that drifts when the bottle moves. Width follows continuity
 * (the jet narrows as it accelerates), wobble travels down with the liquid, and the impact throws a crown, droplets on
 * ballistic arcs and expanding ripples. The liquid inside each bottle stays level as it tilts (it is clipped by a
 * horizontal line found by area), so you see it run into the neck before it pours.
 */

const AnimatedPath = Reanimated.createAnimatedComponent(Path);
const DEG = Math.PI / 180;
const EMPTY = NOTHING;
/** Typical fall time from spout to surface, used by pourFlow so the glass fills as the stream arrives. */
const LAG = 250;

/**
 * `mirror` pours from the upper left instead of the upper right (the whole pour is reflected about the mouth's centre
 * line): for the tool, which stands left of the serving glass, so the bottles never cross the glass.
 */
export type PourTarget = {
  x: number; top: number; surfaceY: SharedValue<number>; halfWidth: number; mirror?: boolean;
  /** The vessel's floor (stage y): a thick pour only pools and spreads there; into liquid it plunges and sinks (the glass draws that). */
  floor?: number;
};

// ---------- colour (JS thread, once per pour) ----------
const channels = (hex: string) => { const v = hex.replace('#', '').padEnd(6, '0'); return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) || 0); };
const mix = (a: string, b: string, t: number) => {
  const from = channels(a), to = channels(b);
  return `#${from.map((c, i) => Math.round(c + (to[i] - c) * t).toString(16).padStart(2, '0')).join('')}`;
};
const darken = (hex: string, t: number) => mix(hex, '#000000', t);
const lighten = (hex: string, t: number) => mix(hex, '#FFFFFF', t);
const luminance = (hex: string) => { const [r, g, b] = channels(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
/** Clear spirits and water are near-white: give them the same cool glassy tint the glass art uses, so they read. */
const visible = (hex: string) => luminance(hex) > .88 ? mix(hex, '#BFDCE3', .55) : hex;
/** The colour a pour reads as: clear liquids get a glassy tint, creamy ones stay creamy. */
export const tint = (pour: Pour) => pour.style === 'thick' || /cream|milk|egg|coconut|yogh?urt/i.test(pour.label ?? '') ? pour.colour : visible(pour.colour);

// ---------- vessels ----------
type VesselKind = 'spirit' | 'liqueur' | 'syrup' | 'carafe' | 'jug' | 'soda' | 'dasher' | 'dropper';
type Part = { pts: number[]; fill: string; stroke?: string; width?: number };
type Shape = {
  kind: VesselKind;
  outline: number[]; inner: number[]; shade: number[]; base: number[];
  glints: number[]; glintsThin: number[];
  parts: Part[]; handle: number[];
  lip: [number, number];
  /** Lowest corners of the body (half width, y), for keeping the body clear of the rim. */
  corner: [number, number];
  tilt: number; speed: number; width: number; level: number;
  glass: string; glassAlpha: number; edge: string;
};

type Seg = [number, number, (u: number) => number];
/** Samples a bottle's profile (half width along its axis, mouth at y = 0) into rows. */
function profile(segs: Seg[], step = 2.5) {
  const rows: number[][] = [];
  for (const [y0, y1, h] of segs) {
    const n = Math.max(1, Math.ceil((y1 - y0) / step));
    for (let i = rows.length ? 1 : 0; i <= n; i++) rows.push([y0 + (y1 - y0) * i / n, h(i / n)]);
  }
  return rows;
}
const flat = (h: number) => () => h;
const ease = (a: number, b: number) => (u: number) => a + (b - a) * (1 - Math.cos(Math.PI * u)) / 2;
const swell = (a: number, b: number) => (u: number) => a + (b - a) * Math.sin(Math.PI / 2 * u);
const corner = (h: number, r: number) => (u: number) => h - r + Math.sqrt(Math.max(0, r * r - (u * r) * (u * r)));
const ring = (rows: number[][], inset: number, from = -Infinity, to = Infinity) => {
  const kept = rows.filter(([y]) => y >= from && y <= to);
  const right = kept.map(([y, h]) => [Math.max(.3, h - inset), y]);
  const left = kept.slice().reverse().map(([y, h]) => [-Math.max(.3, h - inset), y]);
  return [...right, ...left].flat();
};
const line = (rows: number[][], fac: number, from: number, to: number) =>
  rows.filter(([y]) => y >= from && y <= to).flatMap(([y, h]) => [h * fac, y]);
const rect = (x0: number, y0: number, x1: number, y1: number, chamfer = 0) =>
  [x0 + chamfer, y0, x1 - chamfer, y0, x1, y0 + chamfer, x1, y1 - chamfer, x1 - chamfer, y1, x0 + chamfer, y1, x0, y1 - chamfer, x0, y0 + chamfer];
const ellipsePts = (cx: number, cy: number, rx: number, ry: number, n = 18) =>
  Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * Math.PI * 2) * rx, cy + Math.sin(i / n * Math.PI * 2) * ry]).flat();

const METAL = '#AEB7BC', METAL_LIGHT = '#E9EDEF', RUBBER = '#3A3F44';
/** A stainless speed pourer in a black rubber collar, as on a bar's bottles. */
const pourer = (neck: number): Part[] => [
  { pts: [-1.5, 1, 1.5, 1, 1.15, -9.5, .2, -11.6, -1.05, -10.6], fill: METAL, stroke: '#8E989E', width: .5 },
  { pts: [-.5, -1, -.35, -9.6], fill: 'none', stroke: METAL_LIGHT, width: .7 },
  { pts: rect(-neck - 1.1, -2.2, neck + 1.1, 4.2, 1.2), fill: RUBBER },
  { pts: [-neck - .4, -1.2, -neck - .4, 3.2], fill: 'none', stroke: '#7B8287', width: .8 },
];

/** Bottles are drawn a little smaller than life next to the glass, so the whole pour fits the stage. */
const SCALE: Record<VesselKind, number> = { spirit: .84, liqueur: .9, syrup: .86, carafe: .92, jug: 1, soda: .86, dasher: 1, dropper: 1 };

function buildShape(kind: VesselKind): Shape {
  let rows: number[][]; let parts: Part[] = []; let handle: number[] = []; let lip: [number, number] = [0, -11.6];
  let tilt = 116, speed = 80, width = 6.4, level = .62, glass = '#EDF3F4', glassAlpha = .5, edge = '#A7B6BA';
  let neckEnd = 24, baseThick = 4;
  switch (kind) {
    case 'liqueur':
      rows = profile([[0, 3, flat(5.2)], [3, 14, flat(4.5)], [14, 34, swell(4.5, 22)], [34, 68, ease(22, 21)], [68, 74, corner(21, 6)]]);
      parts = pourer(4.5); tilt = 120; neckEnd = 14; width = 6.2; level = .58; glass = '#F1EEE6'; break;
    case 'syrup':
      rows = profile([[0, 3, flat(4.4)], [3, 13, flat(3.8)], [13, 26, ease(3.8, 12)], [26, 80, flat(12)], [80, 83, corner(12, 3)]]);
      parts = pourer(3.8); tilt = 122; neckEnd = 13; width = 5.4; level = .55; break;
    case 'carafe':
      rows = profile([[0, 4, ease(10.8, 9)], [4, 13, flat(9)], [13, 42, swell(9, 17.5)], [42, 70, ease(17.5, 16.5)], [70, 76, corner(16.5, 6)]]);
      lip = [-10.8, .3]; tilt = 100; speed = 46; width = 8.5; level = .7; neckEnd = 6; baseThick = 3.5; break;
    case 'jug':
      rows = profile([[0, 3, ease(9.6, 8.6)], [3, 10, flat(8.6)], [10, 30, swell(8.6, 14)], [30, 44, ease(14, 13.2)], [44, 48, corner(13.2, 4)]]);
      parts = [{ pts: [-9.6, .2, -13.4, -1.9, -12.4, -.4, -8.8, 3.6], fill: '#F4F7F7', stroke: '#A7B6BA', width: .8 }];
      handle = [12.2, 7.5, 16.5, 7.2, 19.6, 8.8, 21.2, 12.5, 21.4, 17, 20.2, 22.5, 17.6, 27, 13.6, 30.5];
      lip = [-13.2, -1.6]; tilt = 102; speed = 38; width = 8; level = .72; neckEnd = 4; baseThick = 3; break;
    case 'soda':
      rows = profile([[0, 3, flat(5.4)], [3, 20, ease(4.7, 5.3)], [20, 42, swell(5.3, 13)], [42, 92, flat(13)], [92, 95, corner(13, 3)]]);
      lip = [0, 0]; tilt = 124; speed = 92; width = 7.4; level = .8; glass = '#CFE6D6'; glassAlpha = .55; edge = '#93B39D'; neckEnd = 20; break;
    case 'dasher':
      rows = profile([[0, 5, flat(2.6)], [5, 16, swell(2.6, 10.5)], [16, 48, flat(10.5)], [48, 51, corner(10.5, 3)]]);
      parts = [
        { pts: [-3.8, 2, 3.8, 2, 3.8, -4.6, 2.6, -6.2, -2.6, -6.2, -3.8, -4.6], fill: METAL, stroke: '#8E989E', width: .5 },
        { pts: [-1.2, -6, 1.2, -6, .9, -9.6, -.9, -9.6], fill: METAL, stroke: '#8E989E', width: .4 },
        { pts: [-2.4, 1, -2.4, -4.4], fill: 'none', stroke: METAL_LIGHT, width: .8 },
      ];
      lip = [0, -9.6]; tilt = 150; speed = 150; width = 2; level = .6; glass = '#E9E2D6'; neckEnd = 5; baseThick = 3; break;
    case 'dropper':
      rows = profile([[0, 10, ease(.8, 2.5)], [10, 40, flat(2.6)], [40, 43, flat(3.3)]], 2);
      parts = [
        { pts: rect(-4.1, 41.5, 4.1, 45.5, .8), fill: '#2E2B2B' },
        // The bulb is redrawn each frame (it squeezes); this is its resting shape.
      ];
      lip = [0, 0]; tilt = 180; speed = 0; width = 2; level = .55; neckEnd = 0; baseThick = 0; break;
    default:
      rows = profile([[0, 4, flat(5)], [4, 24, flat(4.4)], [24, 50, ease(4.4, 17)], [50, 106, flat(17)], [106, 110, corner(17, 4)]]);
      parts = pourer(4.4);
  }
  const sc = SCALE[kind];
  rows = rows.map(([y, h]) => [y * sc, h * sc]);
  parts = parts.map((part) => ({ ...part, pts: part.pts.map((v) => v * sc) }));
  handle = handle.map((v) => v * sc);
  lip = [lip[0] * sc, lip[1] * sc];
  neckEnd *= sc; baseThick *= sc;
  const end = rows[rows.length - 1][0];
  const bodyTop = rows.find(([, h]) => h > rows[rows.length - 1][1] * .95)?.[0] ?? neckEnd;
  const wall = kind === 'dropper' ? .7 : 1.4;
  return {
    kind, parts, handle, lip, tilt, speed, width, level, glass, glassAlpha, edge,
    outline: ring(rows, 0),
    inner: ring(rows, wall, kind === 'dropper' ? 0 : 1.5, end - baseThick),
    shade: rows.filter(([y]) => y >= neckEnd && y <= end - 2).flatMap(([y, h]) => [h * .9, y]).concat(rows.filter(([y]) => y >= neckEnd && y <= end - 2).reverse().flatMap(([y, h]) => [h * .62, y])),
    base: baseThick ? ring(rows, wall * .6, end - baseThick - 1, end) : [],
    glints: kind === 'dropper' ? line(rows, -.45, 6, 38) : line(rows, -.62, bodyTop + 3, end - 7),
    glintsThin: kind === 'dropper' ? [] : [...line(rows, -.5, 3, neckEnd + 6), NaN, NaN, ...line(rows, .74, bodyTop + 10, end - 16)],
    corner: [rows[rows.length - 1][1] + 2, end],
  };
}

function vesselFor(pour: Pour): VesselKind {
  const label = (pour.label ?? '').toLowerCase();
  if (pour.style === 'dash') return 'dasher';
  if (pour.style === 'drops') return 'dropper';
  if (pour.style === 'fizz') return 'soda';
  if (pour.style === 'thick') return /syrup|honey|agave|grenadine|molasses|treacle|chocolate|caramel/.test(label) ? 'syrup' : 'jug';
  if (/juice|puree|purée|water|tea|coffee|espresso|milk|cream|lemonade|nectar/.test(label)) return /cream|milk/.test(label) ? 'jug' : 'carafe';
  if (/syrup|grenadine|agave|honey|cordial|orgeat|falernum|sugar/.test(label)) return 'syrup';
  if (/liqueur|triple sec|cointreau|cura[cç]ao|amaretto|kahl|chartreuse|b[ée]n[ée]dictine|campari|aperol|vermouth|maraschino|cr[èe]me|schnapps|sambuca|galliano|baileys|irish cream|chambord|st-germain|elderflower|cassis|frangelico|midori|limoncello|drambuie|amaro|lillet|sherry|port|pastis|absinthe/.test(label)) return 'liqueur';
  return 'spirit';
}

// ---------- timeline ----------
type Slot = { start: number; end: number; inMs: number; tiltMs: number; outMs: number; fs: number; fe: number; style: Pour['style'] };

/** When each pour in a step plays: one after another across the duration, overlapping as one bottle leaves and the next arrives. */
export function planPours(pours: Pour[], duration: number): Slot[] {
  'worklet';
  const n = pours.length;
  const weights: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const style = pours[i].style;
    const w = style === 'dash' || style === 'drops' ? .85 : style === 'spoon' ? 1.5 : 1 + 1.2 * clamp(pours[i].share);
    weights.push(w); total += w;
  }
  const overlap = n > 1 ? Math.min(360, duration / n * .14) : 0;
  const out: Slot[] = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const a = acc / total * duration, b = (acc + weights[i]) / total * duration;
    acc += weights[i];
    const start = Math.max(0, a - (i > 0 ? overlap / 2 : 0)), end = Math.min(duration, b + (i < n - 1 ? overlap / 2 : 0));
    const L = Math.max(1, end - start);
    const inMs = clamp(L * .22, 200, 650, ), tiltMs = clamp(L * .12, 130, 320), outMs = clamp(L * .17, 200, 560);
    let fs = start + inMs + tiltMs * .5, fe = end - outMs - tiltMs * .5;
    if (fe - fs < L * .25) { const mid = start + L * .52; fs = mid - L * .14; fe = mid + L * .14; }
    out.push({ start, end, inMs, tiltMs, outMs, fs, fe, style: pours[i].style });
  }
  return out;
}

const smooth = (x: number) => { 'worklet'; const u = clamp(x); return u * u * (3 - 2 * u); };
/** ∫₀ˣ smooth(u) du. */
const smoothInt = (x: number) => { 'worklet'; const u = clamp(x); return u * u * u - u * u * u * u / 2; };

/** Flow rate 0..1 leaving the spout at time e: eases on as the liquid reaches the lip, eases off as the bottle rights. */
function qFlow(s: Slot, e: number) {
  'worklet';
  if (e <= s.fs || e >= s.fe) return 0;
  const span = s.fe - s.fs, ru = Math.min(170, span * .3), rd = Math.min(210, span * .3);
  return smooth((e - s.fs) / ru) * smooth((s.fe - e) / rd);
}
/** Fraction (0..1) of this pour that has left the spout by time e. */
function qPoured(s: Slot, e: number) {
  'worklet';
  if (e <= s.fs) return 0;
  if (e >= s.fe) return 1;
  const span = s.fe - s.fs, ru = Math.min(170, span * .3), rd = Math.min(210, span * .3);
  const whole = span - ru / 2 - rd / 2;
  const up = ru * smoothInt((e - s.fs) / ru);
  const plateau = Math.max(0, Math.min(e, s.fe - rd) - (s.fs + ru));
  const down = e > s.fe - rd ? rd * (.5 - smoothInt((s.fe - e) / rd)) : 0;
  return clamp((up + plateau + down) / whole);
}
/** Discrete events (dashes, drops) in a slot: when each leaves the bottle. */
function eventTime(s: Slot, k: number, n: number) {
  'worklet';
  return s.fs + (s.fe - s.fs) * (k + .35) / n;
}
const DASHES = 3, DROPS = 3;

/**
 * The summed flow (0..1) arriving in the target at time t (ms since the step started), and the cumulative share poured
 * so far (in the same units as Pour.share, so `from.fill + poured` is the live fill). Use it to raise the fill and the
 * agitation in step with the streams.
 */
export function pourFlow(pours: Pour[], duration: number, t: number) {
  'worklet';
  const plan = planPours(pours, duration);
  let flow = 0, poured = 0;
  for (let i = 0; i < plan.length; i++) {
    const s = plan[i], share = pours[i].share;
    if (s.style === 'dash' || s.style === 'drops') {
      const n = s.style === 'dash' ? DASHES : DROPS;
      for (let k = 0; k < n; k++) {
        const land = eventTime(s, k, n) + (s.style === 'dash' ? 90 : 0) + 260;
        if (t >= land) { poured += share / n; flow += .4 * Math.exp(-(t - land) / 140); }
      }
    } else {
      flow += qFlow(s, t - LAG) * (s.style === 'spoon' ? .35 : s.style === 'thick' ? .7 : 1);
      poured += share * qPoured(s, t - LAG);
    }
  }
  return { flow: Math.min(1, flow), poured };
}

// ---------- geometry helpers (worklets) ----------
const fx = (n: number) => { 'worklet'; return n.toFixed(1); };
function placed(pts: number[], ox: number, oy: number, c: number, s: number) {
  'worklet';
  const out: number[] = [];
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1];
    if (x !== x) { out.push(NaN, NaN); continue; }
    out.push(ox + x * c + y * s, oy - x * s + y * c);
  }
  return out;
}
function polyD(p: number[], close: boolean) {
  'worklet';
  let d = '', pen = false;
  for (let i = 0; i < p.length; i += 2) {
    if (p[i] !== p[i]) { pen = false; continue; }
    d += (pen ? 'L' : 'M') + fx(p[i]) + ',' + fx(p[i + 1]);
    pen = true;
  }
  return d ? d + (close ? 'Z' : '') : EMPTY;
}
function area(p: number[]) {
  'worklet';
  let a = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    a += p[i] * p[j + 1] - p[j] * p[i + 1];
  }
  return Math.abs(a) / 2;
}
/** The part of a polygon below the line y = level + slope·(x − cx) (a liquid surface), and where the line crosses it. */
function below(p: number[], level: number, slope: number, cx: number, hits?: number[]) {
  'worklet';
  const out: number[] = [];
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[((i + 1) % n) * 2], by = p[((i + 1) % n) * 2 + 1];
    const fa = ay - level - slope * (ax - cx), fb = by - level - slope * (bx - cx);
    if (fa >= 0) out.push(ax, ay);
    if ((fa >= 0) !== (fb >= 0)) {
      const u = fa / (fa - fb), x = ax + (bx - ax) * u, y = ay + (by - ay) * u;
      out.push(x, y);
      if (hits) hits.push(x, y);
    }
  }
  return out;
}
function oval(x: number, y: number, rx: number, ry: number) {
  'worklet';
  if (rx <= .05) return NOTHING;
  return `M${fx(x - rx)},${fx(y)}a${fx(rx)},${fx(ry)} 0 1,0 ${fx(rx * 2)},0a${fx(rx)},${fx(ry)} 0 1,0 ${fx(-rx * 2)},0Z`;
}
const dot = (x: number, y: number, r: number) => { 'worklet'; return oval(x, y, r, r); };
/** How open a circle looks at height y (matches the glass art's perspective). */
const persp = (y: number) => { 'worklet'; return .12 + .0004 * (y - 40); };
/** Time for a body leaving at vertical speed vy to fall `drop` units. */
const flight = (vy: number, drop: number) => { 'worklet'; return (-vy + Math.sqrt(vy * vy + 2 * GRAVITY * Math.max(0, drop))) / GRAVITY; };
const easeIn = (x: number) => { 'worklet'; return x * x * x; };
const easeOutBack = (x: number) => { 'worklet'; const c = 1.2; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

type Aim = { x: number; y: number; k: number; ix: number; iy: number };
/**
 * Where to hold the spout so a full-flow stream leaving at angle θ lands at (ix, iy), slowing the pour (a gentler
 * tilt) until the stream clears the rim of a narrow mouth and the spout itself sits over the mouth.
 */
function aimAt(ix: number, iy: number, ey: number, th: number, speed: number, tx: number, top: number, hw: number, extraVy = 0): Aim {
  'worklet';
  const dx = -Math.sin(th), dy = -Math.cos(th);
  let x = ix, k = 1;
  for (let i = 0; i < 6; i++) {
    k = 1 - i * .14;
    const vx = dx * speed * k, vy = dy * speed * k + extraVy;
    x = ix - vx * flight(vy, iy - ey);
    const atRim = x + vx * flight(vy, top - ey);
    if (atRim - tx <= hw * .72 && x - tx <= hw * .85) break;
  }
  return { x, y: ey, k, ix, iy };
}

type Pose = { ex: number; ey: number; th: number; ox: number; oy: number };
/** Where the vessel is at time t: swing in, tilt to pour (pivoting on the lip), pour with a little hand tremor, right it, leave. */
function poseAt(t: number, s: Slot, aim: Aim, shape: { lip: [number, number]; corner: [number, number]; tilt: number }, top: number, seed: number, pourTilt: number, fixed = false): Pose {
  'worklet';
  const hold = Math.min(pourTilt, 40 * DEG), extra = shape.tilt >= 150 ? 0 : 9 * DEG;
  const inEnd = s.start + s.inMs, outStart = s.fe + s.tiltMs * .65;
  let th = .1 + (hold - .1) * easeOut(window01(t, s.start, inEnd));
  th += (pourTilt - hold) * easeInOut(window01(t, inEnd, s.fs + s.tiltMs * .4));
  th += extra * window01(t, s.fs, s.fe);
  th -= (pourTilt + extra - hold) * easeInOut(window01(t, s.fe - s.tiltMs * .35, outStart));
  th -= (hold - .08) * easeInOut(window01(t, outStart, s.end));
  th += noise(t * .003, seed) * .012;
  if (fixed) th = pourTilt + noise(t * .003, seed) * .02;
  const pin = easeOutBack(window01(t, s.start, inEnd)), pout = easeIn(window01(t, outStart, s.end));
  // In from above and to the right; out to the right, clear of the next bottle coming in.
  const ex = aim.x + 120 * (1 - pin) + 240 * pout + noise(t * .004, seed + 3) * .7;
  let ey = aim.y - 175 * (1 - pin) - 90 * pout + noise(t * .004, seed + 5) * .5;
  // Keep the body above the rim: an upright bottle hangs below its lip.
  const c = Math.cos(th), sn = Math.sin(th);
  const lipY = -shape.lip[0] * sn + shape.lip[1] * c, lipX = shape.lip[0] * c + shape.lip[1] * sn;
  const low = Math.max(-shape.corner[0] * sn + shape.corner[1] * c, shape.corner[0] * sn + shape.corner[1] * c) - lipY;
  ey -= Math.max(0, ey + low - (top - 8));
  return { ex, ey, th, ox: ex - lipX, oy: ey - lipY };
}

// ---------- vessel art ----------
type VesselPose = { ox: number; oy: number; th: number; level: number; slope: number; on: number; squeeze: number };
function VesselArt({ shape, pose, liquid }: { shape: Shape; pose: SharedValue<VesselPose>; liquid: string }) {
  const paths = useDerivedValue(() => {
    const p = pose.value;
    if (!p.on) return { body: EMPTY, liquid: EMPTY, meniscus: EMPTY, shade: EMPTY, base: EMPTY, glints: EMPTY, thin: EMPTY, handle: EMPTY, bulb: EMPTY, parts: [] as string[] };
    const c = Math.cos(p.th), s = Math.sin(p.th);
    const inner = placed(shape.inner, p.ox, p.oy, c, s);
    let minY = 1e9, maxY = -1e9, cx = 0;
    for (let i = 1; i < inner.length; i += 2) { minY = Math.min(minY, inner[i]); maxY = Math.max(maxY, inner[i]); cx += inner[i - 1]; }
    cx /= inner.length / 2;
    const want = area(inner) * p.level;
    let lo = minY - 30, hi = maxY + 30;
    for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2; if (area(below(inner, mid, p.slope, cx)) > want) lo = mid; else hi = mid; }
    const hits: number[] = [];
    const liq = p.level > .01 ? below(inner, (lo + hi) / 2, p.slope, cx, hits) : [];
    // Pair the surface crossings left to right: one meniscus per pocket of liquid.
    const xs: number[][] = [];
    for (let i = 0; i < hits.length; i += 2) xs.push([hits[i], hits[i + 1]]);
    xs.sort((a, b) => a[0] - b[0]);
    let men = '';
    for (let i = 0; i + 1 < xs.length; i += 2) men += `M${fx(xs[i][0] + .8)},${fx(xs[i][1])}L${fx(xs[i + 1][0] - .8)},${fx(xs[i + 1][1])}`;
    let bulb = EMPTY;
    if (shape.kind === 'dropper') {
      const pts: number[] = [];
      for (let i = 0; i < 28; i++) {
        const a = i / 28 * Math.PI * 2;
        // A rubber bulb: necked into the collar, round at the top, pinched in at the sides when squeezed.
        const fromNeck = (1 - Math.cos(a)) / 2;
        pts.push(Math.sin(a) * 5.8 * (.5 + .5 * Math.sqrt(fromNeck)) * (1 - .22 * p.squeeze * Math.sin(Math.PI * fromNeck)), 55.5 - 10.5 * Math.cos(a));
      }
      bulb = polyD(placed(pts, p.ox, p.oy, c, s), true);
    }
    return {
      body: polyD(placed(shape.outline, p.ox, p.oy, c, s), true),
      liquid: liq.length > 4 ? polyD(liq, true) : EMPTY,
      meniscus: men || EMPTY,
      shade: polyD(placed(shape.shade, p.ox, p.oy, c, s), true),
      base: shape.base.length ? polyD(placed(shape.base, p.ox, p.oy, c, s), true) : EMPTY,
      glints: polyD(placed(shape.glints, p.ox, p.oy, c, s), false),
      thin: shape.glintsThin.length ? polyD(placed(shape.glintsThin, p.ox, p.oy, c, s), false) : EMPTY,
      handle: shape.handle.length ? polyD(placed(shape.handle, p.ox, p.oy, c, s), false) : EMPTY,
      bulb,
      parts: shape.parts.map((part) => polyD(placed(part.pts, p.ox, p.oy, c, s), part.fill !== 'none')),
    };
  });
  const handleBack = shape.handle.length ? <Live frame={paths} k="handle" stroke={shape.edge} strokeOpacity={.55} strokeWidth={4.2} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : null;
  return <G>
    {handleBack}
    {shape.handle.length ? <Live frame={paths} k="handle" stroke="#FFFFFF" strokeOpacity={.85} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : null}
    <Live frame={paths} k="body" fill={shape.glass} fillOpacity={shape.glassAlpha} />
    <Live frame={paths} k="liquid" fill={liquid} fillOpacity={.88} />
    <Live frame={paths} k="shade" fill={darken(liquid, .35)} fillOpacity={.12} />
    <Live frame={paths} k="meniscus" stroke={lighten(liquid, .45)} strokeWidth={1.1} strokeLinecap="round" fill="none" />
    <Live frame={paths} k="base" fill="#FFFFFF" fillOpacity={.45} />
    <Live frame={paths} k="body" fill="none" stroke={shape.edge} strokeOpacity={.85} strokeWidth={.9} strokeLinejoin="round" />
    <Live frame={paths} k="glints" stroke="#FFFFFF" strokeOpacity={.9} strokeWidth={shape.kind === 'dropper' ? .9 : 2.4} strokeLinecap="round" fill="none" />
    <Live frame={paths} k="thin" stroke="#FFFFFF" strokeOpacity={.75} strokeWidth={1} strokeLinecap="round" fill="none" />
    {shape.kind === 'dropper' ? <Live frame={paths} k="bulb" fill="#4A2F33" stroke="#2E1E21" strokeWidth={.6} /> : null}
    {shape.parts.map((part, i) => <LivePart key={i} frame={paths} i={i} part={part} />)}
  </G>;
}

type Frame = Record<string, unknown>;
/** A path whose d (and optionally opacity) comes from a derived frame. */
function Live({ frame, k, o, ...paint }: { frame: SharedValue<Frame> | SharedValue<any>; k: string; o?: string } & Omit<React.ComponentProps<typeof Path>, 'd'>) {
  const props = useAnimatedProps(() => {
    const f = frame.value as Frame;
    // Native props must never be undefined or NaN (Android's SVG views crash on them): a missing opacity hides the part.
    const op = f[o ?? ''];
    return o ? { d: (f[k] as string) || EMPTY, opacity: typeof op === 'number' && Number.isFinite(op) ? op : 0 } : { d: (f[k] as string) || EMPTY };
  });
  return <AnimatedPath animatedProps={props} {...paint} />;
}
function LivePart({ frame, i, part }: { frame: SharedValue<any>; i: number; part: Part }) {
  const props = useAnimatedProps(() => ({ d: (frame.value.parts as string[])[i] ?? EMPTY }));
  return <AnimatedPath animatedProps={props} fill={part.fill} stroke={part.stroke} strokeWidth={part.width ?? 0} strokeLinecap="round" strokeLinejoin="round" />;
}

// ---------- the stream ----------
type StyleCfg = { speed: number; width: number; wobble: number; splash: number; droplets: number; ropey: number };
const STYLE: Record<'stream' | 'fizz' | 'thick' | 'spoon', StyleCfg> = {
  stream: { speed: 1, width: 1, wobble: 1.1, splash: 1, droplets: 9, ropey: 0 },
  fizz: { speed: 1, width: 1, wobble: 1.3, splash: 1.2, droplets: 14, ropey: 0 },
  thick: { speed: .45, width: 1.25, wobble: .5, splash: .25, droplets: 0, ropey: 1 },
  spoon: { speed: .42, width: .55, wobble: .4, splash: 0, droplets: 0, ropey: 0 },
};
const SAMPLES = 18;

type Props = { pour: Pour; slot: Slot; t: SharedValue<number>; target: PourTarget; index: number };

/** A poured stream (stream, fizz, thick, spoon): the bottle, the jet, and what happens where it lands. */
function StreamPour({ pour, slot, t, target, index }: Props) {
  const shape = useMemo(() => buildShape(vesselFor(pour)), [pour]);
  const style = pour.style === 'fizz' || pour.style === 'thick' || pour.style === 'spoon' ? pour.style : 'stream';
  const cfg = STYLE[style];
  const colour = tint(pour);
  const { x: tx, top, halfWidth: hw, surfaceY } = target;
  const floorY = target.floor ?? -1;
  const steep = !!target.mirror && shape.tilt < 150;
  const seed = index * 7.3 + 1;
  const spoon = style === 'spoon';

  const frame = useDerivedValue(() => {
    const now = t.value;
    const surface = surfaceY.value;
    const off = { on: 0 };
    if (now < slot.start || now > slot.end + 400) return { ...off, v: { ox: 0, oy: 0, th: 0, level: 0, slope: 0, on: 0, squeeze: 0 } } as Frame;
    const ts = now / 1000;
    // Where the jet lands: the live surface, or the back of the bar spoon held just above it.
    const spoonIn = spoon ? easeOutBack(window01(now, slot.start, slot.start + slot.inMs * .9)) - easeIn(window01(now, slot.fe + 180, slot.end)) : 0;
    const bx = tx - hw * .22 - (1 - spoonIn) * 34, by = surface - 4.5 - (1 - spoonIn) * 90;
    const ix = spoon ? bx - 1 : tx + hw * .12, iy = spoon ? by - 3.6 : surface;
    // Into the tool (left of the glass, near the stage edge) the bottle is held up more steeply over the tin's mouth.
    let pourTilt = (steep ? Math.max(shape.tilt, 148) : shape.tilt) * DEG;
    const ey = spoon ? Math.max(26, top - 18) : Math.max(26, top - 26);
    if (ey < 50 && shape.tilt < 150) pourTilt -= 12 * DEG;
    const speed = shape.speed * cfg.speed;
    const aim = aimAt(ix, iy, ey, pourTilt, speed, tx, top, hw);
    const pose = (tm: number) => poseAt(tm, slot, aim, shape, top, seed, pourTilt);

    // The liquid in the bottle runs into the neck as it tilts, sloshing a little against the turn.
    const p = pose(now), pPrev = pose(now - 90);
    const poured = qPoured(slot, now);
    const v: VesselPose = { ox: p.ox, oy: p.oy, th: p.th, level: shape.level - .25 * poured, slope: clamp((p.th - pPrev.th) * -1.6, -.45, .45), on: 1, squeeze: 0 };

    // Parcels leaving the spout at time e, each on its own parabola.
    const emit = (age: number) => {
      const e = now - age * 1000;
      const q = qFlow(slot, e);
      const pe = pose(e);
      const sp = speed * aim.k * (.5 + .5 * q);
      const vx = -Math.sin(pe.th) * sp, vy = -Math.cos(pe.th) * sp;
      const wob = (noise(e * .006 * (cfg.ropey ? .4 : 1), seed) * cfg.wobble) * Math.min(1, age * 4);
      return {
        x: pe.ex + vx * age + wob, y: pe.ey + vy * age + .5 * GRAVITY * age * age, q,
        v: Math.hypot(vx, vy + GRAVITY * age), v0: Math.max(10, sp), e,
      };
    };
    const vy0 = -Math.cos(pourTilt) * speed * aim.k;
    const T0 = flight(vy0, iy - aim.y);
    const sHead = (now - slot.fs) / 1000, sTail = Math.max(0, (now - slot.fe) / 1000);
    const sHi = Math.min(sHead, T0 * 1.6);
    const out: Frame = { v };
    let landed = false, endX = ix, endHalf = 1.5, tImpact = T0;
    if (sHi > sTail) {
      const left: number[] = [], right: number[] = [], hiL: number[] = [], edge: number[] = [], pts: { x: number; y: number; h: number }[] = [];
      for (let i = 0; i <= SAMPLES; i++) {
        const age = sTail + (sHi - sTail) * i / SAMPLES;
        const a = emit(age);
        if (a.y >= iy && i > 0) {
          // Cut the stream exactly at the surface.
          const prev = pts[pts.length - 1];
          const u = clamp((iy - prev.y) / Math.max(.01, a.y - prev.y));
          pts.push({ x: prev.x + (a.x - prev.x) * u, y: iy, h: prev.h });
          landed = true; tImpact = sTail + (sHi - sTail) * (i - 1 + u) / SAMPLES;
          break;
        }
        if (a.y >= iy) { landed = true; break; }
        const vary = cfg.ropey ? 1 + .22 * noise(a.e * .004, seed + 9) : 1 + .06 * Math.sin(age * 90 + seed);
        const h = a.q > .01 ? Math.max(.35, .5 * shape.width * cfg.width * Math.sqrt(a.q) * Math.pow(a.v0 / Math.max(a.v0, a.v), .3) * vary) : 0;
        pts.push({ x: a.x, y: a.y, h });
      }
      if (pts.length >= 2) {
        for (let i = 0; i < pts.length; i++) {
          const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
          let dx = b.x - a.x, dy = b.y - a.y;
          const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
          const nx = -dy, ny = dx; // points to the lit (left) side of a downward stream
          const h = pts[i].h;
          left.push(pts[i].x + nx * h, pts[i].y + ny * h);
          right.push(pts[i].x - nx * h, pts[i].y - ny * h);
          if (h > .5) { hiL.push(pts[i].x + nx * h * .42, pts[i].y + ny * h * .42); edge.push(pts[i].x - nx * h * .62, pts[i].y - ny * h * .62); }
          else { hiL.push(NaN, NaN); edge.push(NaN, NaN); }
        }
        const rev: number[] = [];
        for (let i = right.length - 2; i >= 0; i -= 2) rev.push(right[i], right[i + 1]);
        let d = polyD(left.concat(rev), true);
        const last = pts[pts.length - 1], first = pts[0];
        // A round head on the falling front, and a last bead when the tail lets go.
        if (!landed && sHead < T0 * 1.6) d += dot(last.x, last.y, Math.max(1, shape.width * cfg.width * .32));
        if (sTail > 0) d += dot(first.x, first.y + .6, Math.max(.8, shape.width * cfg.width * .2));
        out.stream = d;
        out.hi = polyD(hiL, false);
        out.edge = polyD(edge, false);
        endX = last.x; endHalf = Math.max(.8, pts[Math.max(0, pts.length - 2)].h);
        if (cfg.ropey === 0 && style === 'fizz') {
          // Bubbles carried down the jet.
          let b = '';
          for (let j = 0; j < 9; j++) {
            const age = ((ts * 1.0 + j / 9 * T0) % T0);
            if (age < sTail || age > sHi) continue;
            const a = emit(age);
            if (a.q < .25 || a.y > iy - 2) continue;
            b += dot(a.x + (rand(j + Math.floor(ts / T0) * 13) - .5) * shape.width * .7, a.y, .5 + rand(j * 3) * .5);
          }
          out.bubbles = b || EMPTY;
        }
      }
    }

    // ---- where it lands ----
    const qAt = (tm: number) => qFlow(slot, tm - tImpact * 1000);
    const qI = landed ? qAt(now) : 0;
    const k = persp(iy);
    if (!spoon) {
      // Crown: a thin sheet thrown up around the jet, its rim broken into points.
      if (qI > .03 && cfg.splash > 0) {
        const rb = 1.4 + endHalf * 1.2 + 2.2 * qI, h = (2.2 + 6.5 * qI * cfg.splash);
        const n = 7, rt = rb * 1.7;
        let d = `M${fx(endX - rb)},${fx(iy)}`;
        for (let j = 0; j <= n; j++) {
          const u = j / n, x = endX - rt + 2 * rt * u;
          const hj = h * (.55 + .45 * Math.sin(Math.PI * u)) * (.75 + .35 * noise(now * .02 + j * 3.1, seed));
          d += `L${fx(x)},${fx(iy - hj)}`;
          if (j < n) d += `L${fx(x + rt / n)},${fx(iy - hj * .45 - 1)}`;
        }
        d += `L${fx(endX + rb)},${fx(iy)}Q${fx(endX)},${fx(iy + rb * k * 2.4)} ${fx(endX - rb)},${fx(iy)}Z`;
        out.crown = d;
      }
      // Droplets thrown out on ballistic arcs, falling back in.
      let drops = '';
      const nd = cfg.droplets;
      for (let j = 0; j < nd; j++) {
        const period = .34 + rand(j * 5.7 + seed) * .22, phase = rand(j * 3.3 + seed) * period;
        const launch = Math.floor((ts + phase) / period) * period - phase, age = ts - launch;
        const qL = qAt(launch * 1000);
        if (qL < .15 || !landed) continue;
        const side = rand(j * 9.1 + Math.floor((ts + phase) / period)) * 2 - 1;
        const vx = side * (40 + 60 * rand(j * 2.7)) * Math.min(1, hw / 50) * (style === 'fizz' ? 1.1 : 1);
        const vy = -(110 + 170 * rand(j * 4.1 + 1)) * qL * cfg.splash * (style === 'fizz' ? 1.15 : 1);
        const pt = particle(age, endX + side * 2, iy - 1, vx, vy, iy + .5);
        if (!pt) continue;
        drops += dot(pt.x, pt.y, (style === 'fizz' ? .55 : .75) + rand(j * 6.1) * .7);
      }
      out.drops = drops || EMPTY;
      // Ripples: rings born at the impact, spreading out and fading.
      const maxR = Math.min(hw * .82, 44);
      for (let j = 0; j < 3; j++) {
        const period = cfg.ropey ? 1.1 : .75, age = (ts + j * period / 3) % period, born = ts - age;
        const strength = qAt(born * 1000) * (cfg.ropey ? .5 : 1);
        const r = 2 + (maxR - 2) * easeOut(age / period);
        out[`r${j}`] = strength > .02 ? oval(endX + (tx - endX) * .3 * (age / period), iy, r, r * k) : EMPTY;
        out[`o${j}`] = strength * (1 - age / period) * .8;
      }
      // Aerated bloom where the jet plunges in.
      const bloom = landed ? qI : 0;
      out.bloom = bloom > .02 ? oval(endX, iy + .5, 3 + endHalf * 2 + 5 * bloom, (3 + endHalf * 2 + 5 * bloom) * k * 1.4) : EMPTY;
      out.bloomO = bloom * .7;
      if (style === 'fizz') {
        // Froth: a heap of bubbles at the impact that keeps fizzing a moment after the pour stops.
        const linger = now > slot.fe + tImpact * 1000 ? Math.exp(-(now - slot.fe - tImpact * 1000) / 450) : 1;
        const amount = landed || now > slot.fe ? Math.max(qI, linger * (now > slot.fs + tImpact * 1000 ? 1 : 0)) : 0;
        let f = '';
        for (let j = 0; j < 13; j++) {
          const a = rand(j * 2.3) * 2 - 1, spread = (3 + 13 * amount) * a;
          const bob = noise(now * .012 + j * 1.7, seed) * 1.2;
          const r = (1 + 1.9 * rand(j * 7.7)) * (.4 + .6 * amount);
          f += dot(endX + spread, iy - .5 - (1 - Math.abs(a)) * 2.6 * amount + bob * .5, r);
        }
        out.foam = amount > .03 ? f : EMPTY;
        out.foamO = Math.min(1, amount * 1.3);
      }
      if (cfg.ropey) {
        // A thick pour folds onto itself and spreads as a slick on the surface.
        const pile = qI;
        const w = 2.5 + endHalf * 1.6 + 2 * pile;
        out.pile = pile > .03 ? `M${fx(endX - w)},${fx(iy + .5)}Q${fx(endX)},${fx(iy - w * .9 * pile - 1)} ${fx(endX + w)},${fx(iy + .5)}Q${fx(endX)},${fx(iy + w * k * 2)} ${fx(endX - w)},${fx(iy + .5)}Z` : EMPTY;
        out.folds = pile > .1 ? `M${fx(endX - w * .6)},${fx(iy - w * .25 * pile)}Q${fx(endX)},${fx(iy - w * .65 * pile)} ${fx(endX + w * .5)},${fx(iy - w * .2 * pile)}` : EMPTY;
        const spread = qPoured(slot, now - tImpact * 1000);
        // Only on (nearly) bare floor does syrup spread into a pool; landing in a drink, it dives in and sinks.
        const bare = floorY < 0 ? 1 : 1 - window01(floorY - surface, 3, 9);
        const fade = (1 - window01(now, slot.end - 250, slot.end + 250)) * bare;
        const lr = 4 + (hw * .72 - 4) * Math.sqrt(spread);
        out.slick = spread > 0 && fade > 0 ? oval(endX + (tx - endX) * spread * .6, iy + .3, lr, lr * k) : EMPTY;
        out.slickO = .8 * fade;
      }
    } else {
      // The bar spoon: back of the bowl up, just above the surface, the handle leaning out over the rim.
      // The handle leans out over the far rim, away from the bottle.
      const hx = bx - 52, hy = Math.min(top - 50, by - 70);
      const dirx = hx - (bx - 7), diry = hy - (by - 1.5), dl = Math.hypot(dirx, diry);
      out.handle = `M${fx(bx - 7)},${fx(by - 1.5)}L${fx(hx)},${fx(hy)}`;
      let twist = '';
      for (let j = 1; j < 26; j++) {
        const u = j / 26, x = bx - 7 + dirx * u, y = by - 1.5 + diry * u, nx = -diry / dl, ny = dirx / dl;
        twist += `M${fx(x + nx * 1.1)},${fx(y + ny * 1.1)}L${fx(x - nx * 1.1 + dirx / dl * 1.4)},${fx(y - ny * 1.1 + diry / dl * 1.4)}`;
      }
      out.twist = twist;
      out.bowl = `M${fx(bx - 9)},${fx(by)}Q${fx(bx - 8)},${fx(by - 6.2)} ${fx(bx)},${fx(by - 6.4)}Q${fx(bx + 8.5)},${fx(by - 6.2)} ${fx(bx + 9.5)},${fx(by - .5)}Q${fx(bx)},${fx(by + 2.4)} ${fx(bx - 9)},${fx(by)}Z`;
      out.bowlShine = `M${fx(bx - 6.5)},${fx(by - 1.8)}Q${fx(bx - 5.4)},${fx(by - 4.9)} ${fx(bx - 1)},${fx(by - 5.3)}`;
      const film = Math.max(qI, now > slot.fe ? Math.exp(-(now - slot.fe) / 300) * (now > slot.fs ? 1 : 0) : 0);
      out.film = film > .03 ? `M${fx(bx - 9.6)},${fx(by + .3)}Q${fx(bx - 8.6)},${fx(by - 6.8)} ${fx(bx)},${fx(by - 7.1)}Q${fx(bx + 9)},${fx(by - 6.8)} ${fx(bx + 10.1)},${fx(by - .2)}Q${fx(bx)},${fx(by + 1.2)} ${fx(bx - 9.6)},${fx(by + .3)}Z` : EMPTY;
      out.filmO = film * .8;
      const drip = (s0: number) => {
        let d = '';
        for (let j = 0; j < 2; j++) {
          const side = j ? 1 : -1, x = bx + side * 9.6;
          const wob = Math.sin(now * .02 + j) * .4;
          d += `M${fx(x)},${fx(by)}Q${fx(x + side * 1.6 + wob)},${fx(by + 2.5)} ${fx(x + side * 2.4)},${fx(surface + .5)}`;
          d += dot(x + side * 2.4, surface + .3 + ((now * .01 + j * .5 + s0) % 1) * .6, .7);
        }
        return d;
      };
      out.trickle = film > .1 && spoonIn > .97 ? drip(0) : EMPTY;
      out.trickleW = 1.3 * film;
      // The floated layer spreads out from under the spoon across the surface.
      const spread = qPoured(slot, now - tImpact * 1000 - 120);
      const fade = 1 - window01(now, slot.end - 200, slot.end + 300);
      const lr = 8 + (hw * .9 - 8) * Math.sqrt(spread);
      out.lens = spread > 0 && fade > 0 ? oval(bx + (tx - bx) * Math.min(1, spread * 1.2), surface + .4, lr, lr * k * 1.15) : EMPTY;
      out.lensO = .62 * fade;
    }
    return out;
  });

  const vessel = useDerivedValue(() => frame.value.v as VesselPose);
  return <G>
    {spoon ? <Live frame={frame} k="lens" o="lensO" fill={colour} /> : null}
    {cfgHasSlick(style) ? <Live frame={frame} k="slick" o="slickO" fill={colour} /> : null}
    {!spoon ? <>
      <Live frame={frame} k="r0" o="o0" fill="none" stroke="#FFFFFF" strokeWidth={1.1} />
      <Live frame={frame} k="r1" o="o1" fill="none" stroke="#FFFFFF" strokeWidth={1.1} />
      <Live frame={frame} k="r2" o="o2" fill="none" stroke="#FFFFFF" strokeWidth={1.1} />
      <Live frame={frame} k="bloom" o="bloomO" fill={lighten(colour, .5)} />
    </> : null}
    {spoon ? <>
      <Live frame={frame} k="handle" stroke="#9AA4A9" strokeWidth={2.6} strokeLinecap="round" fill="none" />
      <Live frame={frame} k="twist" stroke="#E6EAEC" strokeWidth={.6} strokeLinecap="round" fill="none" />
      <Live frame={frame} k="bowl" fill="#C3CBCF" stroke="#8E989E" strokeWidth={.6} />
      <Live frame={frame} k="bowlShine" stroke="#FFFFFF" strokeWidth={1.3} strokeLinecap="round" fill="none" />
      <Live frame={frame} k="film" o="filmO" fill={colour} />
      <Live frame={frame} k="trickle" o="filmO" stroke={colour} strokeWidth={1.2} strokeLinecap="round" fill="none" />
    </> : null}
    <Live frame={frame} k="stream" fill={colour} fillOpacity={style === 'thick' ? 1 : .9} />
    <Live frame={frame} k="edge" stroke={darken(colour, .35)} strokeOpacity={.3} strokeWidth={.8} strokeLinecap="round" fill="none" />
    <Live frame={frame} k="hi" stroke="#FFFFFF" strokeOpacity={style === 'thick' ? .55 : .8} strokeWidth={.9} strokeLinecap="round" fill="none" />
    {style === 'fizz' ? <Live frame={frame} k="bubbles" fill="#FFFFFF" fillOpacity={.55} stroke="#FFFFFF" strokeWidth={.4} /> : null}
    {style === 'thick' ? <>
      <Live frame={frame} k="pile" fill={colour} />
      <Live frame={frame} k="folds" stroke={lighten(colour, .4)} strokeWidth={.8} strokeLinecap="round" fill="none" />
    </> : null}
    {!spoon ? <>
      <Live frame={frame} k="crown" fill={lighten(colour, .2)} fillOpacity={.92} stroke="#FFFFFF" strokeOpacity={.55} strokeWidth={.5} strokeLinejoin="round" />
      <Live frame={frame} k="drops" fill={lighten(colour, .15)} stroke="#FFFFFF" strokeOpacity={.6} strokeWidth={.35} />
    </> : null}
    {style === 'fizz' ? <Live frame={frame} k="foam" o="foamO" fill="#FFFFFF" fillOpacity={.88} stroke={darken(colour, .12)} strokeOpacity={.35} strokeWidth={.45} /> : null}
    <VesselArt shape={shape} pose={vessel} liquid={colour} />
  </G>;
}
const cfgHasSlick = (style: string) => style === 'thick';

// ---------- dashes and drops ----------
/** A dash: the dasher bottle held upside down and flicked; on each flick a drop shoots out and falls in. */
function DashPour({ pour, slot, t, target, index }: Props) {
  const dropper = pour.style === 'drops';
  const shape = useMemo(() => buildShape(dropper ? 'dropper' : 'dasher'), [dropper]);
  const colour = tint(pour);
  const { x: tx, top, halfWidth: hw, surfaceY } = target;
  const seed = index * 5.1 + 2;
  const n = dropper ? DROPS : DASHES;
  // Into the tool, near the stage's left edge, the dasher is held almost upside down so it stays on stage.
  const steepDash = !!target.mirror && !dropper;

  const frame = useDerivedValue(() => {
    const now = t.value, surface = surfaceY.value;
    if (now < slot.start || now > slot.end + 900) return { v: { ox: 0, oy: 0, th: 0, level: 0, slope: 0, on: 0, squeeze: 0 } } as Frame;
    const ix = tx + hw * (dropper ? .08 : .1), iy = surface;
    const tilt = (steepDash ? 168 : shape.tilt) * DEG;
    const ey = dropper ? Math.min(Math.max(66, top - 14), surface - 14) : Math.max(28, top - 30);
    const flickV = 150;
    const aim = dropper ? { x: ix, y: ey, k: 1, ix, iy } : aimAt(ix, iy, ey, tilt, flickV, tx, top, hw, 60);
    // A flick is a sharp downward snap of the wrist (the drop leaves at the bottom of it) and a slower recovery.
    const flick = (tm: number) => {
      let f = 0;
      for (let k = 0; k < n; k++) {
        const tau = tm - eventTime(slot, k, n);
        if (tau > 0 && tau < 90) f += Math.sin(tau / 90 * Math.PI / 2);
        else if (tau >= 90 && tau < 320) f += 1 - easeInOut((tau - 90) / 230);
      }
      return f;
    };
    const pose = (tm: number) => {
      // A dropper is held tip-down the whole time; it just comes and goes.
      const p = poseAt(tm, slot, aim, shape, top, seed, tilt, dropper);
      if (dropper) return p;
      const f = flick(tm);
      const th = p.th + f * 14 * DEG, ey2 = p.ey + f * 7;
      const c = Math.cos(th), s = Math.sin(th);
      return { ex: p.ex, ey: ey2, th, ox: p.ex - (shape.lip[0] * c + shape.lip[1] * s), oy: ey2 - (-shape.lip[0] * s + shape.lip[1] * c) };
    };
    const p = pose(now), prev = pose(now - 90);
    let squeeze = 0, done = 0;
    for (let k = 0; k < n; k++) {
      const rel = eventTime(slot, k, n);
      if (now > rel) done++;
      if (dropper) squeeze = Math.max(squeeze, smooth((now - rel + 380) / 300) * (1 - smooth((now - rel - 60) / 260)));
    }
    const v: VesselPose = { ox: p.ox, oy: p.oy, th: p.th, level: shape.level - .12 * done / n, slope: clamp((p.th - prev.th) * -1.2, -.45, .45), on: 1, squeeze };
    const out: Frame = { v };
    const k = persp(iy);
    let drops = '', bits = '', bead = '';
    for (let j = 0; j < n; j++) {
      const rel = eventTime(slot, j, n) + (dropper ? 0 : 85);
      const ps = pose(rel);
      // Launch: from the lip at the bottom of the flick, or let go from the dropper's tip.
      const sx = ps.ex, sy = ps.ey + (dropper ? 2.4 : 0);
      const vx = dropper ? 0 : -Math.sin(ps.th) * flickV, vy = dropper ? 0 : -Math.cos(ps.th) * flickV + 60;
      if (dropper && now > rel - 420 && now < rel) {
        // The bead swells at the tip, then necks down and lets go.
        const g = clamp((now - rel + 420) / 420), r = 2.5 * Math.pow(easeOut(g), .6), stretch = g > .75 ? (g - .75) * 6 : 0;
        bead = dot(p.ex, p.ey + r * .9 + stretch, r) + `M${fx(p.ex - 1)},${fx(p.ey)}L${fx(p.ex + 1)},${fx(p.ey)}L${fx(p.ex + r * .5)},${fx(p.ey + r * .6 + stretch)}L${fx(p.ex - r * .5)},${fx(p.ey + r * .6 + stretch)}Z`;
      }
      const age = (now - rel) / 1000;
      if (age < 0) { out[`r${j}`] = EMPTY; out[`o${j}`] = 0; continue; }
      const fall = flight(vy, iy - sy);
      if (age < fall) {
        const x = sx + vx * age, y = sy + vy * age + .5 * GRAVITY * age * age, vyy = vy + GRAVITY * age;
        // A falling drop, pulled a little long by its speed, with a short tail.
        const sp = Math.hypot(vx, vyy), ux = vx / sp, uy = vyy / sp, r = dropper ? 2.4 : 2.1, len = r * (1 + Math.min(.6, sp / 900));
        drops += `M${fx(x - ux * len * 2.2)},${fx(y - uy * len * 2.2)}L${fx(x + uy * r)},${fx(y - ux * r)}A${fx(r)},${fx(r)} 0 1,1 ${fx(x - uy * r)},${fx(y + ux * r)}Z`;
        out[`r${j}`] = EMPTY; out[`o${j}`] = 0;
        continue;
      }
      // Landed: rings, a little crown, and the jet that bounces up (Worthington) and throws a droplet back up.
      const since = age - fall, lx = sx + vx * fall;
      const r = 2 + Math.min(hw * .7, 34) * easeOut(Math.min(1, since / 1.1));
      out[`r${j}`] = since < 1.1 ? oval(lx, iy, r, r * k) + (since > .12 ? oval(lx, iy, Math.max(1, r * .55 - 1), Math.max(1, r * .55 - 1) * k) : '') : EMPTY;
      out[`o${j}`] = Math.max(0, 1 - since / 1.1) * .85;
      if (since < .14) {
        const h = 5 * Math.sin(Math.PI * since / .14);
        bits += `M${fx(lx - 1)},${fx(iy)}L${fx(lx - .5)},${fx(iy - h)}A.6,.6 0 0,1 ${fx(lx + .5)},${fx(iy - h)}L${fx(lx + 1)},${fx(iy)}Z`;
      }
      const jet = particle(since - .1, lx, iy - 5, (rand(j + seed) - .5) * 20, -95, iy);
      if (since > .1 && jet) bits += dot(jet.x, jet.y, 1.1);
      for (let m = 0; m < 3; m++) {
        const sp2 = particle(since, lx, iy - .5, (m - 1) * 38 + (rand(j * 3 + m) - .5) * 10, -70 - 40 * rand(m + j), iy + .5);
        if (sp2 && since < .3) bits += dot(sp2.x, sp2.y, .55);
      }
    }
    out.drops = (drops + bead) || EMPTY;
    out.bits = bits || EMPTY;
    return out;
  });
  const vessel = useDerivedValue(() => frame.value.v as VesselPose);
  return <G>
    {Array.from({ length: n }, (_, j) => <Live key={j} frame={frame} k={`r${j}`} o={`o${j}`} fill="none" stroke="#FFFFFF" strokeWidth={1} />)}
    <Live frame={frame} k="bits" fill={lighten(colour, .15)} stroke="#FFFFFF" strokeOpacity={.5} strokeWidth={.35} />
    <Live frame={frame} k="drops" fill={colour} stroke={darken(colour, .3)} strokeOpacity={.35} strokeWidth={.4} />
    <VesselArt shape={shape} pose={vessel} liquid={colour} />
  </G>;
}

/**
 * The pours of one step, played one after another across `duration` ms. Render inside the stage's <Svg viewBox="0 0
 * 360 260">. `t` is ms since the step started; `target` is the vessel mouth in stage coordinates (surfaceY live).
 */
export const PourAction = memo(function PourAction({ pours, t, duration, target }: { pours: Pour[]; t: SharedValue<number>; duration: number; target: PourTarget }) {
  const reduced = useReducedMotion();
  const plan = useMemo(() => planPours(pours, duration), [pours, duration]);
  if (reduced || !pours.length) return null;
  return <G transform={target.mirror ? `translate(${(target.x * 2).toFixed(1)} 0) scale(-1 1)` : undefined}>
    {pours.map((pour, i) => pour.style === 'dash' || pour.style === 'drops'
      ? <DashPour key={i} pour={pour} slot={plan[i]} t={t} target={target} index={i} />
      : <StreamPour key={i} pour={pour} slot={plan[i]} t={t} target={target} index={i} />)}
  </G>;
});
