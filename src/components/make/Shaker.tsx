import { memo, useId, useMemo, type ComponentType, type ReactNode } from 'react';
import { ClipPath, Defs, Ellipse, G, type GProps, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import Reanimated, { useAnimatedProps, useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { useReducedMotion } from '../../lib/motionPreferences';
import { SURFACE_Y, type ToolLive } from './contract';
import { clamp, drop, easeInOut, easeOut, G as GRAVITY, noise, rand, rimClearance, streamPoint, window01, NOTHING } from './physics';

/**
 * The make stage's tools: a Boston shaker (a glass mixing half you can see into, and a brushed stainless tin) and a
 * countertop blender. Each returns <G> content for the shared 360 x 260 stage. Both are drawn in their own local
 * space (base centre at 0,0, up is -y) and placed on the stage with one animated matrix, so the art stays static and
 * only the pose and the contents are computed per frame, from time and the live values.
 */

// G takes its transform natively as `matrix` [a, b, c, d, e, f]; animating it moves a whole drawing in one prop.
const AnimatedG = Reanimated.createAnimatedComponent(G as unknown as ComponentType<GProps & { matrix?: number[]; children?: ReactNode }>);
const AnimatedPath = Reanimated.createAnimatedComponent(Path);
const AnimatedEllipse = Reanimated.createAnimatedComponent(Ellipse);

const PI = Math.PI, TAU = PI * 2;
/** Where a tool stands on the stage (base centre). */
const HOME_X = 70;

// ---------- colour ----------
const channels = (hex: string) => { const v = hex.replace('#', '').padEnd(6, '0'); return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) || 0); };
const mix = (a: string, b: string, t: number) => {
  const from = channels(a), to = channels(b);
  return `#${from.map((c, i) => Math.round(c + (to[i] - c) * t).toString(16).padStart(2, '0')).join('')}`;
};
const darken = (hex: string, t: number) => mix(hex, '#000000', t);
const lighten = (hex: string, t: number) => mix(hex, '#FFFFFF', t);
const luminance = (hex: string) => { const [r, g, b] = channels(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

// ---------- static geometry helpers (JS thread, once) ----------
const f = (n: number) => n.toFixed(1);
const P = (x: number, y: number) => `${f(x)},${f(y)}`;
/** How open a circle looks at a stage height: we look down on things a little (as CocktailGlass does). */
const kL = (y: number) => .12 + .0004 * (SURFACE_Y + y - 40);
function arc(cx: number, cy: number, rx: number, a0: number, a1: number, n = 24, ry = rx * kL(cy)) {
  return Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return P(cx + rx * Math.cos(a), cy + ry * Math.sin(a)); });
}
const join = (...parts: string[][]) => parts.flat().join('L');
const dot = (x: number, y: number, r: number) => `M${f(x - r)},${f(y)}a${f(r)},${f(r)} 0 1,0 ${f(r * 2)},0a${f(r)},${f(r)} 0 1,0 ${f(-r * 2)},0`;
const tear = (x: number, y: number, rr: number) => `M${P(x, y - rr * 1.7)}C${P(x + rr * .55, y - rr * .95)} ${P(x + rr, y - rr * .45)} ${P(x + rr, y + rr * .05)}A${f(rr)},${f(rr)} 0 0,1 ${P(x - rr, y + rr * .05)}C${P(x - rr, y - rr * .45)} ${P(x - rr * .55, y - rr * .95)} ${P(x, y - rr * 1.7)}Z`;
const srand = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
/** A tapered wall between two heights, sampled so it can be followed by arcs. */
const wallPts = (r: (y: number) => number, from: number, to: number, side: -1 | 1, n = 4) =>
  Array.from({ length: n + 1 }, (_, i) => { const y = from + (to - from) * i / n; return P(side * r(y), y); });

// ---------- worklet helpers ----------
const fx = (n: number) => { 'worklet'; return n.toFixed(1); };
/** Keep the part of a convex polygon (flat x,y list) where n·p >= c. */
function clipHalf(poly: number[], nx: number, ny: number, c: number) {
  'worklet';
  const out: number[] = [];
  const count = poly.length / 2;
  for (let i = 0; i < count; i++) {
    const ax = poly[i * 2], ay = poly[i * 2 + 1];
    const j = (i + 1) % count;
    const bx = poly[j * 2], by = poly[j * 2 + 1];
    const da = nx * ax + ny * ay - c, db = nx * bx + ny * by - c;
    if (da >= 0) out.push(ax, ay);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push(ax + (bx - ax) * t, ay + (by - ay) * t); }
  }
  return out;
}
function polyArea(poly: number[]) {
  'worklet';
  let a = 0;
  const count = poly.length / 2;
  for (let i = 0; i < count; i++) { const j = (i + 1) % count; a += poly[i * 2] * poly[j * 2 + 1] - poly[j * 2] * poly[i * 2 + 1]; }
  return Math.abs(a) / 2;
}
/** The cut c for which {n·p >= c} holds `want` area of the vessel: where the liquid's surface sits. */
function cutFor(poly: number[], nx: number, ny: number, want: number) {
  'worklet';
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i += 2) { const d = nx * poly[i] + ny * poly[i + 1]; lo = Math.min(lo, d); hi = Math.max(hi, d); }
  for (let k = 0; k < 20; k++) {
    const mid = (lo + hi) / 2;
    if (polyArea(clipHalf(poly, nx, ny, mid)) > want) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
/** Where the line n·p = c crosses the vessel's walls: the surface chord (two points) or null. */
function chord(poly: number[], nx: number, ny: number, c: number) {
  'worklet';
  const hits: number[] = [];
  const count = poly.length / 2;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const ax = poly[i * 2], ay = poly[i * 2 + 1], bx = poly[j * 2], by = poly[j * 2 + 1];
    const da = nx * ax + ny * ay - c, db = nx * bx + ny * by - c;
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); hits.push(ax + (bx - ax) * t, ay + (by - ay) * t); }
  }
  return hits.length >= 4 ? hits : null;
}
/**
 * How far to tip a vessel so it just starts to pour: the angle at which what it can hold below its lowest mouth point
 * equals what's in it, plus `extra`. Pourers tip only as far as they need to, and further as it empties.
 */
function pourAngle(poly: number[], mouthY: number, mouthHalf: number, want: number, extra: number) {
  'worklet';
  let lo = 0, hi = 2.5;
  for (let k = 0; k < 16; k++) {
    const mid = (lo + hi) / 2, nx = Math.sin(mid), ny = Math.cos(mid);
    const c = Math.max(nx * mouthHalf + ny * mouthY, -nx * mouthHalf + ny * mouthY);
    if (polyArea(clipHalf(poly, nx, ny, c)) > want) lo = mid; else hi = mid;
  }
  return lo + extra;
}
/** An ellipse path centred between two chord points, flattened along the normal (the surface seen from above). */
function surfaceEllipse(x0: number, y0: number, x1: number, y1: number, flat: number, wob: number) {
  'worklet';
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const hx = (x1 - x0) / 2, hy = (y1 - y0) / 2;
  const len = Math.hypot(hx, hy) || 1;
  // Unit normal to the chord, pointing into the liquid side (+y-ish).
  let nx = -hy / len, ny = hx / len;
  if (ny < 0) { nx = -nx; ny = -ny; }
  const ry = len * flat;
  let d = '';
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * TAU;
    const w = wob * Math.sin(3 * a + 1.3);
    const px = cx + hx * Math.cos(a) + nx * (ry * Math.sin(a) + w);
    const py = cy + hy * Math.cos(a) + ny * (ry * Math.sin(a) + w);
    d += `${i ? 'L' : 'M'}${fx(px)},${fx(py)}`;
  }
  return `${d}Z`;
}
/** A rounded ice cube (outline, inner bevel or glint) at a pose. Same shape language as CocktailGlass's cubes. */
function cubePath(px: number, py: number, rot: number, s: number, part: 0 | 1 | 2) {
  'worklet';
  const c = Math.cos(rot), sn = Math.sin(rot), h = s / 2;
  const at = (u: number, v: number) => `${fx(px + u * c - v * sn)},${fx(py + u * sn + v * c)}`;
  if (part === 2) return `M${at(-h + s * .16, -h + s * .38)}Q${at(-h + s * .18, -h + s * .18)} ${at(-h + s * .4, -h + s * .15)}`;
  const half = part === 0 ? h : h * .58, q = half - (part === 0 ? s * .24 : s * .13);
  return `M${at(-q, -half)}L${at(q, -half)}Q${at(half, -half)} ${at(half, -q)}L${at(half, q)}Q${at(half, half)} ${at(q, half)}L${at(-q, half)}Q${at(-half, half)} ${at(-half, q)}L${at(-half, -q)}Q${at(-half, -half)} ${at(-q, -half)}Z`;
}
/** Contents slamming from end to end: a sine sharpened into a slam with a dwell at each end. */
const slam = (x: number) => { 'worklet'; return Math.sign(x) * Math.pow(Math.abs(x), .42); };
const mat = (x: number, y: number, rot: number, scale = 1) => { 'worklet'; const c = Math.cos(rot) * scale, s = Math.sin(rot) * scale; return [c, s, -s, c, x, y]; };
const lerp = (a: number, b: number, t: number) => { 'worklet'; return a + (b - a) * t; };

/**
 * The liquid as a region of the vessel: everything past a (wavy) surface line n·p = cut, optionally cut off by a
 * second face across the vessel's axis (the trailing end of a slug of liquid in flight). Drawn wide and clipped by
 * the vessel's interior, so the walls trim it.
 */
function liquidPath(nx: number, ny: number, cut: number, wave: (s: number) => number, bottomY: number | null, span: number) {
  'worklet';
  const tx = ny, ty = -nx;
  let top = '', bottom = '';
  const N = 14;
  for (let i = 0; i <= N; i++) {
    const s = -span + (2 * span * i) / N;
    const h = cut + wave(s);
    top += `${i ? 'L' : 'M'}${fx(nx * h + tx * s)},${fx(ny * h + ty * s)}`;
    let hb = cut + 400;
    if (bottomY !== null && Math.abs(ny) > .2) hb = Math.max(h + .6, (bottomY - ty * s) / ny);
    bottom = `L${fx(nx * hb + tx * s)},${fx(ny * hb + ty * s)}` + bottom;
  }
  return `${top}${bottom}Z`;
}

/** A stream of liquid falling from a lip to a surface: a ballistic ribbon, thinning as it speeds up. */
function streamRibbon(x0: number, y0: number, xEnd: number, yEnd: number, vy0: number, w0: number, reach: number, thin: number, wobble: number, t: number, lumpy: number) {
  'worklet';
  const y1 = Math.max(y0 + 6, yEnd);
  const tEnd = (-vy0 + Math.sqrt(vy0 * vy0 + 2 * GRAVITY * (y1 - y0))) / GRAVITY;
  const vx = Math.max(-90, Math.min(240, (xEnd - x0) / Math.max(.02, tEnd)));
  const v0 = Math.hypot(vx, vy0) + 30;
  const N = 16;
  const xs: number[] = [], ys: number[] = [], ws: number[] = [];
  for (let i = 0; i <= N; i++) {
    const u = (i / N) * reach;
    const p = streamPoint(u, x0, y0, vx, vy0, y1);
    const v = Math.hypot(vx, vy0 + GRAVITY * p.t) + 30;
    xs.push(p.x + noise(t * 5 + u * 3, 7) * wobble * u);
    ys.push(p.y);
    ws.push(Math.max(.9, w0 * Math.pow(v0 / v, thin) * (1 + lumpy * noise(t * 9 - u * 7, 3))));
  }
  let left = '', right = '';
  for (let i = 0; i <= N; i++) {
    const a = Math.max(0, i - 1), b = Math.min(N, i + 1);
    const dx = xs[b] - xs[a], dy = ys[b] - ys[a];
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len, w = ws[i] / 2;
    left += `${i ? 'L' : 'M'}${fx(xs[i] + nx * w)},${fx(ys[i] + ny * w)}`;
    right = `L${fx(xs[i] - nx * w)},${fx(ys[i] - ny * w)}` + right;
  }
  // A rounded front where the stream ends.
  const w = ws[N] / 2;
  const tip = `Q${fx(xs[N] + (xs[N] - xs[N - 1]) * .2)},${fx(ys[N] + w * 1.4)} `;
  let hi = '';
  for (let i = 1; i < N; i++) hi += `${i > 1 ? 'L' : 'M'}${fx(xs[i] - ws[i] * .18)},${fx(ys[i])}`;
  return { body: `${left}${tip}${right.replace(/^L/, '')}Z`, hi, x: xs[N], y: ys[N], w: ws[N], vx };
}

// ======================================================================================================
// Boston shaker
// ======================================================================================================
// Glass half: outer base y 0 (stands on the surface), inner floor GF, mouth GM. Tin (inverted on top when seated):
// mouth TM (overlapping the glass), closed end TT.
const GF = -12, GM = -96, TM = -72, TT = -172;
const gIn = (y: number) => { 'worklet'; return 16.5 + 8.5 * (GF - y) / (GF - GM); };
const gOut = (y: number) => 19.5 + 8 * (-y) / 96;
const tR = (y: number) => 31 - 8 * (TM - y) / (TM - TT);
const GLASS_POLY = [-16.5, GF, 16.5, GF, 25, GM, -25, GM];
const GLASS_AREA = polyArea(GLASS_POLY);
/** The area a full measure fills (upright, to y = -64): fill 1. */
const SHAKER_FULL = polyArea(clipHalf(GLASS_POLY, 0, 1, -64));
/** Ice resting in the glass half: x, y, rotation, size. */
const SHAKER_CUBES = [[-8, -20, -.2, 14.5], [8.5, -20.5, .22, 14], [-.5, -34.5, .45, 13.5], [-9.5, -47.5, .1, 13], [9.5, -49, -.3, 12.5]];
/** Ice held back behind the strainer when the shaker is tipped right over. */
const SHAKER_HELD = [[-9, -80, .3, 14.5], [8, -82, -.2, 14], [-1, -68, .6, 13.5], [-11, -58, .2, 13], [10, -57, -.4, 12.5]];
/** Where the pour leaves: the inner corner of the mouth on the pouring side, under the strainer. */
const SHAKER_LIP = [26, -96];
const SHAKE_HZ = 4.4;
/** The pose held while shaking: the shaker's middle, and its tilt (radians, top to the left). */
const SHAKE_CENTRE = [64, 140], SHAKE_TILT = -.42, SHAKER_MID = -86;

type Target = { x: number; y: SharedValue<number> };
type ToolProps = {
  live: ToolLive; colour: string; target: Target;
  /** Stage y of the serving glass's rim, and its outer half width there, so the tool and its pour clear it. */
  rim?: number; rimHalf?: number;
};

type ShakerFrame = {
  m: number[]; tinM: number[]; tinO: number; strM: number[]; strO: number;
  liquid: string; liquidO: number; surface: string; surfaceO: number; froth: string; aer: number; film: number;
  cubes: string; cubeInner: string; cubeGlint: string; spray: string; sprayO: number; muddledO: number;
  stream: string; streamHi: string; splash: string; streamO: number;
  shadowX: number; shadowRx: number; shadowO: number;
};

function shakerFrame(
  fill: number, ice: number, muddled: number, energy: number, tilt: number, lid: number, enter: number, frost: number,
  clockMs: number, targetX: number, targetY: number, rim: number, reduced: boolean, rimHalf = 50, sl = 0, rip = 0,
): ShakerFrame {
  'worklet';
  const t = reduced ? 0 : clockMs / 1000;
  const e = clamp(enter);
  const restX = HOME_X - (1 - easeOut(e)) * 190;
  // Sliding in and stopping: it leans into the stop, then rocks back upright.
  const rock = reduced ? 0 : .11 * Math.sin(PI * e) * Math.pow(1 - e, .7);

  const want = Math.min(GLASS_AREA * .96, clamp(fill) * SHAKER_FULL * (1 + .3 * clamp(ice)));

  // ---- pose ----
  let bx = restX, by = SURFACE_Y, rot = rock, amp = 0, ph = 0;
  const pouring = tilt > .0005;
  if (pouring) {
    // Lift, carry the lip over the serving glass, and tip about the lip; tip further as it empties.
    const m = easeInOut(window01(tilt, .12, .78));
    // The lip goes in over the near side of the mouth, so the tipped body stays off to the left of the glass.
    const lipTX = Math.max(112, Math.min(330, targetX - Math.max(18, rimHalf * .55))), lipTY = Math.max(28, rim - 34);
    const restLipX = restX + 27, restLipY = SURFACE_Y - 97;
    const lx = lerp(restLipX, lipTX, m), ly = lerp(restLipY, lipTY, m) - 46 * Math.sin(PI * m);
    rot = pourAngle(GLASS_POLY, GM, 25, Math.max(want, SHAKER_FULL * .03), .13) * easeInOut(window01(tilt, .12, 1));
    const c = Math.cos(rot), s = Math.sin(rot);
    bx = lx - (27 * c - (-97) * s);
    by = ly - (27 * s + (-97) * c);
    by -= rimClearance(GLASS_POLY, 1.12, bx, by, c, s, 1, targetX, rim, rimHalf);
  } else if (energy > .0005) {
    const lift = easeInOut(clamp(energy / .32));
    amp = reduced ? 0 : clamp((energy - .1) / .45);
    // A hand-driven stroke at ~4.4 Hz with a little irregularity in its timing.
    ph = TAU * SHAKE_HZ * t + .55 * noise(t * 1.6, 3);
    const d = 15 * amp * (Math.sin(ph) + .16 * Math.sin(2 * ph + .7));
    rot = lerp(rock, SHAKE_TILT, lift) + .065 * amp * Math.cos(ph) + .02 * amp * noise(t * 3, 5);
    const cx = lerp(restX, SHAKE_CENTRE[0], easeOut(lift)) + 2.5 * amp * Math.cos(ph);
    const cy = lerp(SURFACE_Y + SHAKER_MID, SHAKE_CENTRE[1], easeOut(lift)) + 1.5 * amp * noise(t * 2.2, 9);
    const s = Math.sin(rot), c = Math.cos(rot);
    // Displacement along the shaker's own axis (towards the tin is +d).
    const ax = cx + s * d, ay = cy - c * d;
    bx = ax + SHAKER_MID * s;
    by = ay - SHAKER_MID * c;
  }
  const cR = Math.cos(rot), sR = Math.sin(rot);

  // ---- tin and strainer ----
  const lidP = clamp(lid) * (1 - window01(tilt, 0, .12));
  const tap = lid > .86 && lid < 1 ? 2.2 * Math.sin(PI * (lid - .86) / .14) : 0;
  const tinY = -Math.pow(1 - lidP, 1.6) * 170 + tap;
  const st = easeOut(window01(tilt, .04, .16));

  // ---- liquid ----
  // Gravity in the shaker's frame: world down, rotated into local coordinates; at rest the contents slosh about it.
  const slosh = pouring || reduced ? 0 : sl * (1 - amp);
  const nx = Math.sin(rot - slosh), ny = Math.cos(rot - slosh);
  let liquid = '', surface = '', froth = '', surfaceO = 0, flow = 0, cut = 0;
  const shaking = amp > .001;
  const qMain = shaking ? slam(Math.sin(ph - 1.05)) : -1;
  if (want > 4) {
    cut = cutFor(GLASS_POLY, nx, ny, want);
    if (pouring) {
      // The surface can't rise above the lowest point of the mouth: the excess is pouring out.
      const lipC = Math.max(nx * 25 + ny * GM, -nx * 25 + ny * GM);
      if (cut < lipC) { flow = clamp((want - polyArea(clipHalf(GLASS_POLY, nx, ny, lipC))) / (SHAKER_FULL * .1)); cut = lipC; }
    }
    // In a shake the liquid is a slug flying between the ends: its leading face races ahead, the tail follows.
    const qa = (qMain + 1) / 2 * amp;
    const stretch = (1 - qMain * qMain) * 28 * amp;
    const shift = qa * 150 + stretch * .5;
    const lift = Math.max(0, qa * 150 - stretch * .5);
    const cutTop = cut - shift * ny;
    const W = .5 + 3.2 * amp + (reduced ? 0 : .6 * flow);
    const rp = reduced ? 0 : rip * 1.4;
    const wave = (s: number) => { 'worklet'; return W * (Math.sin(s * .2 + ph * 1.3 + t * 3) + .55 * Math.sin(s * .47 - ph * 2.1 - t * 5 + 1)) + rp * Math.sin(s * .3 + slosh * 40); };
    liquid = liquidPath(nx, ny, cutTop, wave, lift > .5 ? GF - lift : null, 60);
    const ch = chord(GLASS_POLY, nx, ny, cutTop);
    if (ch) {
      surface = surfaceEllipse(ch[0], ch[1], ch[2], ch[3], .17, reduced ? 0 : .5 * Math.sin(t * 2.2) + rp * .5 * Math.sin(slosh * 40));
      surfaceO = 1 - .85 * amp;
    }
    // Froth: small bubbles riding the top face, more when shaken.
    const aer = Math.max(amp, clamp(frost) * .7);
    if (aer > .02) {
      const tx = ny, ty = -nx;
      for (let i = 0; i < 16; i++) {
        const s = (rand(i * 3 + 1) - .5) * 44;
        const h = cutTop + wave(s) + 1 + rand(i * 7 + 2) * (6 + 10 * amp);
        const r = .6 + rand(i * 5 + 3) * 1.3;
        const x = nx * h + tx * s, y = ny * h + ty * s;
        froth += `M${fx(x - r)},${fx(y)}a${fx(r)},${fx(r)} 0 1,0 ${fx(r * 2)},0a${fx(r)},${fx(r)} 0 1,0 ${fx(-r * 2)},0`;
      }
    }
  }

  // ---- ice ----
  let cubes = '', cubeInner = '', cubeGlint = '';
  const iceN = clamp(ice);
  // Upright and resting: a raft that floats up once there's enough liquid around it.
  const floatUp = !pouring && want > 4 ? Math.max(0, Math.min(18, -54 - cut)) : 0;
  const held = pouring ? easeInOut(clamp((rot - 1.05) / .7)) : 0;
  for (let i = 0; i < SHAKER_CUBES.length; i++) {
    const p = clamp((iceN - i * .17) / .2);
    if (p <= 0) continue;
    const base = SHAKER_CUBES[i];
    let x = base[0], y = base[1] - floatUp, r = base[2];
    const size = base[3];
    if (p < 1) {
      const fall = drop(p * .78, -178, y, { e: .28 });
      x += (1 - p) * (i % 2 ? 5 : -5);
      y = fall.y;
      r += (1 - p) * 2.2 * (i % 2 ? 1 : -1);
    }
    if (shaking) {
      const qi = slam(Math.sin(ph - 1.05 - i * .16));
      const qa = (qi + 1) / 2 * amp;
      y = Math.max(-150 + size * .5, y - qa * (108 + i * 9));
      x = x * (1 - qa * .3) + 5.5 * amp * Math.sin(ph * 1.7 + i * 2.1) * (1 - Math.abs(qi));
      r += amp * (qi * .9 + .5 * Math.sin(ph + i * 1.9));
      // Each arrival at the glass end lands with a jolt.
      y += amp * 2.4 * Math.max(0, -qi) * Math.sin(ph * 2 + i);
    }
    if (held > 0) {
      const h = SHAKER_HELD[i];
      x = lerp(x, h[0], held); y = lerp(y, h[1], held); r = lerp(r, h[2], held);
    }
    cubes += cubePath(x, y, r, size, 0);
    cubeInner += cubePath(x, y, r, size, 1);
    cubeGlint += cubePath(x, y, r, size, 2);
  }

  // ---- spray in flight ----
  let spray = '';
  const sprayO = shaking && want > 4 ? amp * (1 - Math.abs(qMain) * .7) : 0;
  if (sprayO > .02) {
    for (let i = 0; i < 12; i++) {
      const u = (rand(i * 11 + 4) + (qMain + 1) * .35 + t * .9 * (i % 3 + 1)) % 1;
      const y = GF - 4 - u * 82;
      const x = (rand(i * 13 + 5) - .5) * 2 * gIn(y) * .85;
      const r = .7 + rand(i * 17 + 6) * 1.1;
      spray += `M${fx(x - r)},${fx(y)}a${fx(r)},${fx(r * 1.4)} 0 1,0 ${fx(r * 2)},0a${fx(r)},${fx(r * 1.4)} 0 1,0 ${fx(-r * 2)},0`;
    }
  }

  // ---- pour ----
  let stream = '', streamHi = '', splash = '', streamO = 0;
  if (pouring && flow > .004) {
    const lx = bx + SHAKER_LIP[0] * cR - SHAKER_LIP[1] * sR, ly = by + SHAKER_LIP[0] * sR + SHAKER_LIP[1] * cR;
    const reach = clamp(flow * 6);
    const r = streamRibbon(lx, ly, targetX, targetY, 28, 1.6 + 4.6 * Math.sqrt(flow), reach, .5, reduced ? 0 : .9, t, reduced ? 0 : .06);
    stream = r.body; streamHi = r.hi; streamO = 1;
    if (reach >= 1) {
      // A small crown where it lands, and droplets thrown up and falling back.
      const cw = 3 + 5 * flow;
      splash = `M${fx(r.x - cw)},${fx(r.y)}Q${fx(r.x)},${fx(r.y - 2.2 - 2 * flow)} ${fx(r.x + cw)},${fx(r.y)}Q${fx(r.x)},${fx(r.y + 1.6)} ${fx(r.x - cw)},${fx(r.y)}Z`;
      for (let i = 0; i < 6; i++) {
        const period = .34 + rand(i + 20) * .12;
        const tau = ((t + rand(i * 5 + 21) * period) % period);
        const vx = (rand(i * 7 + 22) - .5) * 120 + r.vx * .15, vy = -(70 + rand(i * 3 + 23) * 90) * (.5 + flow);
        const px = r.x + vx * tau, py = r.y - 1 + vy * tau + .5 * GRAVITY * tau * tau;
        if (py > r.y + 1) continue;
        const rr = .5 + rand(i + 24) * .8 * (.5 + flow);
        splash += `M${fx(px - rr)},${fx(py)}a${fx(rr)},${fx(rr)} 0 1,0 ${fx(rr * 2)},0a${fx(rr)},${fx(rr)} 0 1,0 ${fx(-rr * 2)},0`;
      }
    }
  }

  // ---- contact shadow: fades as it leaves the surface ----
  const lowest = Math.max(by + Math.abs(19.5 * sR), by - 172 * cR);
  const gap = Math.max(0, SURFACE_Y - lowest);
  return {
    m: mat(bx, by, rot), tinM: mat(0, tinY, 0), tinO: clamp(lidP * 4), strM: mat(0, -(1 - st) * 34, 0), strO: clamp(st * 1.6),
    liquid, liquidO: want > 4 ? 1 : 0, surface, surfaceO, froth, aer: Math.max(amp, clamp(frost) * .7), film: shaking ? amp * clamp((qMain + .2) * 1.2) * .7 : 0,
    cubes, cubeInner, cubeGlint, spray, sprayO, muddledO: clamp(muddled) * (1 - held) * (1 - .5 * amp),
    stream, streamHi, splash, streamO,
    shadowX: bx + 4, shadowRx: 34 * Math.max(.4, 1 - gap / 140), shadowO: clamp(1 - gap / 60) * (pouring ? 1 - window01(tilt, .1, .3) : 1),
  };
}

/** The static art of the shaker, in its local space. */
function buildShaker() {
  const base = 0;
  const outer = `M${join(wallPts(gOut, GM, base, -1), arc(0, base, gOut(base), PI, 0), wallPts(gOut, base, GM, 1), arc(0, GM, gOut(GM), 0, -PI))}Z`;
  const interior = `M${join(wallPts(gIn, GM, GF, -1), arc(0, GF, gIn(GF), PI, 0), wallPts(gIn, GF, GM, 1), arc(0, GM, gIn(GM), 0, -PI))}Z`;
  const rimBack = `M${join(arc(0, GM, gOut(GM) - 1, 0, -PI))}`;
  const rimFront = `M${join(arc(0, GM, gOut(GM) - .8, PI, 0))}`;
  const rimInner = `M${join(arc(0, GM + 7, gOut(GM + 7) - 2.6, PI * .96, PI * .04))}`;
  const baseBlock = `M${join(arc(0, GF, gIn(GF), PI, 0), arc(0, base, gOut(base) - .6, 0, PI))}Z`;
  const floorFront = `M${join(arc(0, GF, gIn(GF) - 1, PI * .9, PI * .1, 16))}`;
  const baseFront = `M${join(arc(0, base, gOut(base) - 1.2, PI * .92, PI * .08, 16))}`;
  const baseShine = `M${join(arc(0, base - 3, gOut(base) - 4, PI * .82, PI * .6, 8))}`;
  const streakL = `M${join(wallPts((y) => gOut(y) * .74, GM + 10, GF - 2, -1, 6))}`;
  const streakR = `M${join(wallPts((y) => gOut(y) * .84, GM + 14, GF - 10, 1, 6))}`;
  const sparkle = `M${P(-gOut(GM) * .7, GM - 1)}m0,-4.5q0,4.5 4.5,4.5q-4.5,0 -4.5,4.5q0,-4.5 -4.5,-4.5q4.5,0 4.5,-4.5z`;
  const beadsGlass = Array.from({ length: 11 }, (_, i) => {
    const y = GM + 14 + srand(i * 3 + 1) * (GF - GM - 16); const u = (srand(i * 7 + 2) * 2 - 1) * .78;
    return tear(u * gOut(y), y, (1 + srand(i * 11 + 5) * 1.3) * (1 - Math.abs(u) * .35));
  }).join('');

  // Tin: inverted over the glass. Its closed end is on top; its mouth (with a rolled rim) at the bottom.
  const tinBody = `M${join(wallPts(tR, TM, TT, -1), arc(0, TT, tR(TT), PI, TAU), wallPts(tR, TT, TM, 1), arc(0, TM, tR(TM), 0, PI))}Z`;
  const tinTop = `M${join(arc(0, TT, tR(TT), 0, TAU, 40))}Z`;
  const tinTopRing = `M${join(arc(0, TT, tR(TT) * .72, 0, TAU, 32))}Z`;
  const tinTopEdge = `M${join(arc(0, TT, tR(TT) - .6, PI * 1.05, PI * 1.95, 18))}`;
  const rolled = `M${join(arc(0, TM - 6, tR(TM - 6) + .6, PI, 0, 20), [P(tR(TM) + 1.2, TM)], arc(0, TM, tR(TM) + 1.2, 0, PI, 20), [P(-tR(TM - 6) - .6, TM - 6)])}Z`;
  const rolledHi = `M${join(arc(0, TM - 2.6, tR(TM) + .8, PI * .9, PI * .12, 18))}`;
  const rolledLo = `M${join(arc(0, TM + .6, tR(TM) + 1, PI * .97, PI * .03, 18))}`;
  const brushA: string[] = [], brushB: string[] = [];
  for (let y = TM - 9, i = 0; y > TT + 3; y -= 2.6, i++) {
    const a0 = PI * (.94 - srand(i) * .2), a1 = PI * (.06 + srand(i + 50) * .2);
    (i % 2 ? brushA : brushB).push(`M${join(arc(0, y, tR(y) - .4, a0, a1, 10))}`);
  }
  const tinShine = `M${join(wallPts((y) => tR(y) * .52, TT + 6, TM - 10, -1, 4))}`;
  const tinShine2 = `M${join(wallPts((y) => tR(y) * .74, TT + 10, TM - 12, 1, 4))}`;
  // Frost creeps up from the cold mouth end in bands with ragged edges.
  const BANDS = 5;
  const edgeAt = (k: number) => (k === 0 ? TM + 3 : k === BANDS ? TT - 6 : TM + (TT - TM) * k / BANDS);
  const ragged = (k: number, a0: number, a1: number) => Array.from({ length: 19 }, (_, i) => {
    const a = a0 + (a1 - a0) * i / 18, y = edgeAt(k);
    const jag = k === 0 || k === BANDS ? 0 : (srand(k * 40 + i) - .5) * 7;
    const r = tR(y) + 1.4;
    return P(r * Math.cos(a), y + r * kL(y) * Math.sin(a) + jag);
  });
  const frostBands = Array.from({ length: BANDS }, (_, k) => {
    // Each band reaches a little below its edge (into the band beneath, already frosted) so no seam shows.
    const lower = ragged(k, PI, 0).map((pt) => { const [x, y] = pt.split(',').map(Number); return P(x, y + (k ? 2.2 : 0)); });
    const upper = k + 1 === BANDS ? arc(0, TT, tR(TT) + .4, 0, -PI, 18) : ragged(k + 1, 0, PI);
    const shape = `M${join(lower, upper)}Z`;
    const y0 = edgeAt(k), y1 = edgeAt(k + 1);
    const speck = Array.from({ length: 34 }, (_, i) => {
      const y = y0 + (y1 - y0) * srand(k * 100 + i * 3 + 1), u = (srand(k * 100 + i * 7 + 2) * 2 - 1) * .95;
      return dot(u * tR(y), y, .35 + srand(k * 100 + i * 5 + 3) * .55);
    }).join('');
    const beads = Array.from({ length: 5 }, (_, i) => {
      const y = y0 + (y1 - y0) * (.2 + .6 * srand(k * 60 + i * 3 + 9)), u = (srand(k * 60 + i * 7 + 8) * 2 - 1) * .75;
      return tear(u * tR(y), y, (1 + srand(k * 60 + i * 11 + 7) * 1.2) * (1 - Math.abs(u) * .35));
    }).join('');
    return { shape, speck, beads };
  });

  // Hawthorne strainer seated on the glass mouth: perforated plate, a coil spring tucked into the mouth, a handle.
  const sY = GM - 2, sR = gOut(GM) + 2.5;
  const plate = `M${join(arc(0, sY, sR, 0, TAU, 40))}Z`;
  const plateRim = `M${join(arc(0, sY, sR - .5, PI, 0, 24))}`;
  const holes = Array.from({ length: 22 }, (_, i) => {
    const a = (i / 22) * TAU, rr = (i % 2 ? .45 : .7) * sR;
    return dot(rr * Math.cos(a), sY + rr * Math.sin(a) * kL(sY), .7);
  }).join('');
  const coil: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const u = i / 120, a = PI * (1.06 - 1.12 * u);
    const r = gIn(GM) - 4.5;
    const cx = r * Math.cos(a), cy = GM + 6.5 + r * kL(GM) * Math.sin(a);
    const w = u * TAU * 13;
    coil.push(P(cx + 2.6 * Math.cos(w) * .6, cy + 3.2 * Math.sin(w)));
  }
  const spring = `M${coil.join('L')}`;
  const handle = `M${P(-sR + 2, sY - 2.4)}L${P(-sR - 22, sY - 7)}Q${P(-sR - 28, sY - 7.8)} ${P(-sR - 28, sY - 4)}Q${P(-sR - 28, sY - .4)} ${P(-sR - 22, sY)}L${P(-sR + 2, sY + 2.4)}Z`;
  const handleHi = `M${P(-sR - 2, sY - 3.2)}L${P(-sR - 22, sY - 6)}`;
  const tab = `M${P(sR - 3, sY + 1)}L${P(sR + 5, sY + 3.5)}Q${P(sR + 7, sY + 4.5)} ${P(sR + 5, sY + 6)}L${P(sR - 3, sY + 4)}Z`;

  // Muddled fruit and herbs pressed into the floor of the glass.
  const leaves = Array.from({ length: 6 }, (_, i) => {
    const x = (srand(i * 3 + 80) - .5) * 26, y = GF - 3 - srand(i * 5 + 81) * 9, a = srand(i * 7 + 82) * TAU, l = 5 + srand(i + 83) * 3;
    const c = Math.cos(a), s = Math.sin(a);
    const at = (u: number, v: number) => P(x + u * c - v * s, y + (u * s + v * c) * .6);
    return `M${at(-l, 0)}Q${at(0, -l * .55)} ${at(l, 0)}Q${at(0, l * .55)} ${at(-l, 0)}Z`;
  }).join('');
  const pulp = Array.from({ length: 9 }, (_, i) => {
    const x = (srand(i * 3 + 90) - .5) * 28, y = GF - 2 - srand(i * 5 + 91) * 8;
    const r = 2.2 + srand(i + 92) * 2.6;
    return `M${P(x - r, y)}Q${P(x - r * .6, y - r * 1.1)} ${P(x + r * .3, y - r * .8)}Q${P(x + r * 1.1, y - r * .2)} ${P(x + r * .7, y + r * .5)}Q${P(x, y + r * .8)} ${P(x - r, y)}Z`;
  }).join('');
  return { outer, interior, rimBack, rimFront, rimInner, baseBlock, floorFront, baseFront, baseShine, streakL, streakR, sparkle, beadsGlass,
    tinBody, tinTop, tinTopRing, tinTopEdge, rolled, rolledHi, rolledLo, brushA: brushA.join(''), brushB: brushB.join(''), tinShine, tinShine2, frostBands,
    plate, plateRim, holes, spring, handle, handleHi, tab, leaves, pulp };
}

/** Colours derived from the drink: clear spirits get a faint cool tint so they still read through glass. */
function palette(colour: string) {
  const clear = luminance(colour) > .91;
  const liquid = clear ? mix(colour, '#D6ECF0', .5) : colour;
  return { liquid, clear, alpha: clear ? .5 : .88, veil: clear ? .12 : .32, edge: darken(liquid, .18), light: lighten(liquid, .38), froth: lighten(liquid, .62), slush: mix(lighten(liquid, .22), '#F4F1EA', .12) };
}

function Metal({ id }: { id: (name: string) => string }) {
  return <>
    <LinearGradient id={id('steel')} x1="0" y1="0" x2="1" y2="0">
      <Stop offset="0" stopColor="#5C646A" /><Stop offset="0.06" stopColor="#8E979D" /><Stop offset="0.17" stopColor="#D8DDE1" /><Stop offset="0.26" stopColor="#F8FAFB" />
      <Stop offset="0.35" stopColor="#C3CAD0" /><Stop offset="0.55" stopColor="#99A1A8" /><Stop offset="0.74" stopColor="#B7BEC4" /><Stop offset="0.86" stopColor="#E3E7EA" />
      <Stop offset="0.94" stopColor="#8C949A" /><Stop offset="1" stopColor="#566066" />
    </LinearGradient>
    <LinearGradient id={id('steelShade')} x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.16} /><Stop offset="0.4" stopColor="#FFFFFF" stopOpacity={0} /><Stop offset="1" stopColor="#1C2226" stopOpacity={.16} />
    </LinearGradient>
    <RadialGradient id={id('steelTop')} cx="40%" cy="40%" rx="65%" ry="65%">
      <Stop offset="0" stopColor="#FBFCFC" /><Stop offset="0.55" stopColor="#C9D0D5" /><Stop offset="1" stopColor="#8E979D" />
    </RadialGradient>
    <LinearGradient id={id('frost')} x1="0" y1="0" x2="1" y2="0">
      <Stop offset="0" stopColor="#C9D4DA" /><Stop offset="0.25" stopColor="#F7FAFB" /><Stop offset="0.6" stopColor="#E4EBEE" /><Stop offset="0.88" stopColor="#F1F5F7" /><Stop offset="1" stopColor="#C3CED5" />
    </LinearGradient>
  </>;
}

function GlassDefs({ id, liquid }: { id: (name: string) => string; liquid: string }) {
  return <>
    <LinearGradient id={id('body')} x1="0" y1="0" x2="1" y2="0">
      <Stop offset="0" stopColor="#EEF1F1" stopOpacity={.55} /><Stop offset="0.08" stopColor="#FFFFFF" stopOpacity={.42} /><Stop offset="0.3" stopColor="#FFFFFF" stopOpacity={.14} />
      <Stop offset="0.7" stopColor="#FFFFFF" stopOpacity={.06} /><Stop offset="0.92" stopColor="#FFFFFF" stopOpacity={.32} /><Stop offset="1" stopColor="#EEF1F1" stopOpacity={.55} />
    </LinearGradient>
    <LinearGradient id={id('edge')} x1="0" y1="0" x2="1" y2="0">
      <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.65} /><Stop offset="0.05" stopColor="#FFFFFF" stopOpacity={.2} /><Stop offset="0.11" stopColor="#FFFFFF" stopOpacity={0} />
      <Stop offset="0.89" stopColor="#FFFFFF" stopOpacity={0} /><Stop offset="0.95" stopColor="#FFFFFF" stopOpacity={.2} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={.6} />
    </LinearGradient>
    <LinearGradient id={id('liq')} x1="0" y1="0" x2="1" y2="0">
      <Stop offset="0" stopColor={darken(liquid, .16)} /><Stop offset="0.16" stopColor={darken(liquid, .03)} /><Stop offset="0.38" stopColor={lighten(liquid, .16)} />
      <Stop offset="0.62" stopColor={liquid} /><Stop offset="0.88" stopColor={darken(liquid, .05)} /><Stop offset="1" stopColor={darken(liquid, .18)} />
    </LinearGradient>
    <LinearGradient id={id('surf')} x1="0" y1="0" x2="1" y2="0.4">
      <Stop offset="0" stopColor={lighten(liquid, .12)} /><Stop offset="0.4" stopColor={lighten(liquid, .42)} /><Stop offset="1" stopColor={lighten(liquid, .15)} />
    </LinearGradient>
    <LinearGradient id={id('ice')} x1="0" y1="0" x2="1" y2="1">
      <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.95} /><Stop offset="0.55" stopColor="#EEF5F7" stopOpacity={.6} /><Stop offset="1" stopColor="#CFE0E6" stopOpacity={.75} />
    </LinearGradient>
    <LinearGradient id={id('haze')} x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.25} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={.5} />
    </LinearGradient>
    <RadialGradient id={id('shadow')} cx="50%" cy="50%" rx="50%" ry="50%"><Stop offset="0" stopColor="#1B1A16" stopOpacity={.3} /><Stop offset="1" stopColor="#1B1A16" stopOpacity={0} /></RadialGradient>
  </>;
}

/** A Boston shaker: glass half you can see into, a brushed stainless tin, and a Hawthorne strainer for the pour. */
export const Shaker = memo(function Shaker({ live, colour, target, rim = 92, rimHalf = 50 }: ToolProps) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '');
  const id = (name: string) => `sk${name}${raw}`;
  const url = (name: string) => `url(#${id(name)})`;
  const reduced = useReducedMotion();
  const art = useMemo(buildShaker, []);
  const c = useMemo(() => palette(colour), [colour]);
  // What was in the tin before this step's pours: drawn over the new mix and faded out as they land.
  const before = live.tint && live.tint.colours.length > 1 ? live.tint.colours[0] : null;
  const cb = useMemo(() => before ? palette(before) : null, [before]);
  const tintAt = live.tint?.at;
  const tx = target.x, ty = target.y;

  const frame = useDerivedValue(() => shakerFrame(
    live.fill.value, live.ice.value, live.muddled.value, live.energy.value, live.tilt.value, live.lid.value, live.enter.value, live.frost.value,
    live.clock.value, tx, ty.value, rim, reduced, rimHalf, live.slosh ? live.slosh.value[0] : 0, live.slosh ? live.slosh.value[2] : 0,
  ));
  const pose = useAnimatedProps(() => ({ matrix: frame.value.m }));
  const tin = useAnimatedProps(() => ({ matrix: frame.value.tinM, opacity: frame.value.tinO }));
  const strainer = useAnimatedProps(() => ({ matrix: frame.value.strM, opacity: frame.value.strO }));
  const liquid = useAnimatedProps(() => ({ d: frame.value.liquid || NOTHING, opacity: frame.value.liquidO }));
  const liquidVeil = useAnimatedProps(() => ({ d: frame.value.liquid || NOTHING, opacity: frame.value.liquidO }));
  const liquidBefore = useAnimatedProps(() => ({ d: frame.value.liquid || NOTHING, opacity: frame.value.liquidO * (tintAt ? clamp(1 - tintAt.value) : 0) }));
  const surfaceBefore = useAnimatedProps(() => ({ d: frame.value.surface || NOTHING, opacity: frame.value.surfaceO * (tintAt ? clamp(1 - tintAt.value) : 0) }));
  const cloud = useAnimatedProps(() => ({ d: frame.value.liquid || NOTHING, opacity: frame.value.liquidO * frame.value.aer * .34 }));
  const surface = useAnimatedProps(() => ({ d: frame.value.surface || NOTHING, opacity: frame.value.surfaceO }));
  const surfaceLine = useAnimatedProps(() => ({ d: frame.value.surface || NOTHING, opacity: frame.value.surfaceO * .8 }));
  const froth = useAnimatedProps(() => ({ d: frame.value.froth || NOTHING, opacity: frame.value.aer }));
  const film = useAnimatedProps(() => ({ opacity: frame.value.film * .22 }));
  const cubes = useAnimatedProps(() => ({ d: frame.value.cubes || NOTHING }));
  const cubeShade = useAnimatedProps(() => ({ d: frame.value.cubes || NOTHING }));
  const cubeInner = useAnimatedProps(() => ({ d: frame.value.cubeInner || NOTHING }));
  const cubeGlint = useAnimatedProps(() => ({ d: frame.value.cubeGlint || NOTHING }));
  const spray = useAnimatedProps(() => ({ d: frame.value.spray || NOTHING, opacity: frame.value.sprayO }));
  const muddled = useAnimatedProps(() => ({ opacity: frame.value.muddledO }));
  const stream = useAnimatedProps(() => ({ d: frame.value.stream || NOTHING, opacity: frame.value.streamO }));
  const streamHi = useAnimatedProps(() => ({ d: frame.value.streamHi || NOTHING, opacity: frame.value.streamO * .55 }));
  const splash = useAnimatedProps(() => ({ d: frame.value.splash || NOTHING, opacity: frame.value.streamO }));
  const shadow = useAnimatedProps(() => ({ cx: frame.value.shadowX, rx: Math.max(.5, frame.value.shadowRx), opacity: frame.value.shadowO }));
  const frostGlass = useAnimatedProps(() => ({ opacity: clamp(live.frost.value) * .55 }));
  const bands = [0, 1, 2, 3, 4].map((k) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useAnimatedProps(() => ({ opacity: clamp(live.frost.value * 1.9 - k * .22) })));

  return <G>
    <Defs>
      <Metal id={id} />
      <GlassDefs id={id} liquid={c.liquid} />
      {cb ? <GlassDefs id={(name) => id(`b${name}`)} liquid={cb.liquid} /> : null}
      <ClipPath id={id('inside')}><Path d={art.interior} /></ClipPath>
      <ClipPath id={id('open')}>
        <Path d={art.interior} />
        <Rect x={-gIn(GM)} y={-320} width={gIn(GM) * 2} height={320 + GM} />
      </ClipPath>
    </Defs>

    <AnimatedEllipse animatedProps={shadow} cy={SURFACE_Y + 1} ry={6} fill={url('shadow')} />

    {/* The pour, behind the lip it leaves from. */}
    <AnimatedPath animatedProps={stream} fill={c.liquid} fillOpacity={c.clear ? .7 : .92} />
    <AnimatedPath animatedProps={streamHi} stroke="#FFFFFF" strokeWidth={.9} strokeLinecap="round" fill="none" />
    <AnimatedPath animatedProps={splash} fill={c.light} fillOpacity={.9} />

    <AnimatedG animatedProps={pose}>
      {/* Back of the glass half. */}
      <Path d={art.outer} fill={url('body')} />
      <Path d={art.rimBack} stroke="#C8CFCE" strokeOpacity={.8} strokeWidth={1} fill="none" />

      {/* Contents, seen through the glass. */}
      <G clipPath={url('inside')}>
        <AnimatedPath animatedProps={film} d={art.interior} fill={c.liquid} />
        <AnimatedG animatedProps={muddled}>
          <Path d={art.pulp} fill={mix(c.liquid, '#8DBB3E', .55)} stroke={darken(mix(c.liquid, '#8DBB3E', .55), .2)} strokeWidth={.5} />
          <Path d={art.leaves} fill="#3F8A34" stroke="#2C6424" strokeWidth={.5} />
        </AnimatedG>
        <AnimatedPath animatedProps={liquid} fill={url('liq')} fillOpacity={c.alpha} />
        <G clipPath={url('open')}>
          <AnimatedPath animatedProps={cubeShade} fill="none" stroke="#9FB6C1" strokeOpacity={.55} strokeWidth={2} />
          <AnimatedPath animatedProps={cubes} fill={url('ice')} stroke="#FFFFFF" strokeOpacity={.95} strokeWidth={1} />
          <AnimatedPath animatedProps={cubeInner} fill="none" stroke="#FFFFFF" strokeOpacity={.55} strokeWidth={.8} />
          <AnimatedPath animatedProps={cubeGlint} fill="none" stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
        </G>
        <AnimatedPath animatedProps={liquidVeil} fill={c.liquid} fillOpacity={c.veil} />
        {cb ? <AnimatedPath animatedProps={liquidBefore} fill={url('bliq')} fillOpacity={cb.alpha} /> : null}
        <AnimatedPath animatedProps={cloud} fill="#FFFFFF" />
        <AnimatedPath animatedProps={surface} fill={url('surf')} />
        {cb ? <AnimatedPath animatedProps={surfaceBefore} fill={url('bsurf')} /> : null}
        <AnimatedPath animatedProps={surfaceLine} fill="none" stroke={lighten(c.liquid, .6)} strokeWidth={.9} />
        <AnimatedPath animatedProps={froth} fill="#FFFFFF" fillOpacity={.55} stroke="#FFFFFF" strokeWidth={.4} />
        <AnimatedPath animatedProps={spray} fill={c.light} />
      </G>

      {/* Front of the glass: thick edges, outline, a heavy base, condensation when cold. */}
      <Path d={art.baseBlock} fill={c.liquid} opacity={.1} />
      <Path d={art.baseBlock} fill="#FFFFFF" opacity={.32} />
      <Path d={art.floorFront} stroke="#FFFFFF" strokeOpacity={.6} strokeWidth={1.1} fill="none" />
      <Path d={art.outer} fill={url('edge')} />
      <Path d={art.outer} fill="none" stroke="#C3CAC9" strokeOpacity={.8} strokeWidth={1} />
      <AnimatedG animatedProps={frostGlass}>
        <Path d={art.outer} fill={url('haze')} />
        <Path d={art.beadsGlass} fill={c.edge} fillOpacity={.16} stroke="#FFFFFF" strokeOpacity={.9} strokeWidth={.6} />
      </AnimatedG>
      <Path d={art.streakL} stroke="#FFFFFF" strokeWidth={2.6} strokeOpacity={.62} strokeLinecap="round" fill="none" />
      <Path d={art.streakR} stroke="#FFFFFF" strokeWidth={1.2} strokeOpacity={.5} strokeLinecap="round" fill="none" />
      <Path d={art.baseFront} stroke="#FFFFFF" strokeOpacity={.85} strokeWidth={1.4} fill="none" strokeLinecap="round" />
      <Path d={art.baseShine} stroke="#FFFFFF" strokeOpacity={.7} strokeWidth={1.8} fill="none" strokeLinecap="round" />
      <Path d={art.rimInner} stroke="#FFFFFF" strokeOpacity={.45} strokeWidth={1} fill="none" />
      <Path d={art.rimFront} stroke="#FFFFFF" strokeWidth={1.8} strokeOpacity={.95} fill="none" strokeLinecap="round" />
      <Path d={art.sparkle} fill="#FFFFFF" />

      {/* Hawthorne strainer, for the pour. */}
      <AnimatedG animatedProps={strainer}>
        <Path d={art.spring} stroke="#8F989E" strokeWidth={1.3} fill="none" />
        <Path d={art.spring} stroke="#F2F5F7" strokeWidth={.5} fill="none" transform="translate(-.3 -.4)" />
        <Path d={art.handle} fill={url('steel')} stroke="#7D868C" strokeWidth={.6} />
        <Path d={art.handleHi} stroke="#FFFFFF" strokeOpacity={.8} strokeWidth={.8} strokeLinecap="round" />
        <Path d={art.tab} fill={url('steel')} stroke="#7D868C" strokeWidth={.5} />
        <Path d={art.plate} fill={url('steelTop')} stroke="#7D868C" strokeWidth={.7} />
        <Path d={art.holes} fill="#5E676D" />
        <Path d={art.plateRim} stroke="#FFFFFF" strokeOpacity={.85} strokeWidth={1} fill="none" />
      </AnimatedG>

      {/* The tin, seated over the glass. */}
      <AnimatedG animatedProps={tin}>
        <Path d={art.tinBody} fill={url('steel')} />
        <Path d={art.tinBody} fill={url('steelShade')} />
        <Path d={art.brushA} stroke="#FFFFFF" strokeOpacity={.16} strokeWidth={.5} fill="none" />
        <Path d={art.brushB} stroke="#2E363B" strokeOpacity={.07} strokeWidth={.5} fill="none" />
        <Path d={art.tinShine} stroke="#FFFFFF" strokeOpacity={.55} strokeWidth={3.2} strokeLinecap="round" fill="none" />
        <Path d={art.tinShine2} stroke="#FFFFFF" strokeOpacity={.3} strokeWidth={1.4} strokeLinecap="round" fill="none" />
        {art.frostBands.map((band, k) => <AnimatedG key={k} animatedProps={bands[k]}>
          <Path d={band.shape} fill={url('frost')} fillOpacity={.9} />
          <Path d={band.speck} fill="#FFFFFF" />
          <Path d={band.beads} fill="#9FB0B9" fillOpacity={.28} stroke="#FFFFFF" strokeOpacity={.95} strokeWidth={.6} />
        </AnimatedG>)}
        <Path d={art.tinBody} fill="none" stroke="#6F787E" strokeOpacity={.7} strokeWidth={.8} />
        <Path d={art.tinTop} fill={url('steelTop')} stroke="#7A838A" strokeWidth={.7} />
        <Path d={art.tinTopRing} fill="none" stroke="#9AA3A9" strokeWidth={.7} />
        <Path d={art.tinTopEdge} stroke="#FFFFFF" strokeOpacity={.9} strokeWidth={1} fill="none" />
        <Path d={art.rolled} fill={url('steel')} stroke="#6F787E" strokeWidth={.6} />
        <Path d={art.rolledHi} stroke="#FFFFFF" strokeOpacity={.9} strokeWidth={1.2} fill="none" strokeLinecap="round" />
        <Path d={art.rolledLo} stroke="#4E575D" strokeOpacity={.5} strokeWidth={.7} fill="none" />
      </AnimatedG>
    </AnimatedG>
  </G>;
});

// ======================================================================================================
// Blender
// ======================================================================================================
// Motor base from 0 to BB; the jar's collar BB..JB; the jar's inner floor JF, rim JR; lid above.
const BB = -44, JB = -54, JF = -60, JR = -166;
const jIn = (y: number) => { 'worklet'; return 21 + 12 * (JF - y) / (JF - JR); };
const jOut = (y: number) => 23.6 + 12 * (JF - y) / (JF - JR);
const JAR_POLY = [-21, JF, 21, JF, 33, JR, -33, JR];
const JAR_AREA = polyArea(JAR_POLY);
const BLENDER_FULL = polyArea(clipHalf(JAR_POLY, 0, 1, -128));
const BLENDER_LIP = [36, -167];
/** The blender is drawn a little smaller than the shaker so its tall jar can tip over the glass on stage. */
const BLENDER_SCALE = .86;
/** Ice chunks: resting x, y offset, size, orbit radius, phase. */
const CHUNKS = [[-9, 0, 15, .7, 0], [8, -2, 14, .55, 2.1], [-1, -14, 14, .8, 4.2], [12, -16, 12, .4, 1.1], [-12, -17, 13, .65, 3.3], [3, -29, 12, .5, 5.2]];

type BlenderFrame = {
  m: number[]; jarM: number[]; lidM: number[]; lidO: number;
  liquid: string; liquidO: number; slushO: number; surface: string; surfaceO: number; swirl: string; swirlO: number; crystals: string;
  chunksFront: string; chunksBack: string; chunkGlint: string; blades: string; blur: number; led: number;
  stream: string; streamHi: string; splash: string; streamO: number;
};

function blenderFrame(
  fill: number, ice: number, frost: number, energy: number, tilt: number, lid: number, enter: number,
  clockMs: number, targetX: number, targetY: number, rim: number, reduced: boolean, rimHalf = 50, sl = 0, rip = 0,
): BlenderFrame {
  'worklet';
  const t = reduced ? 0 : clockMs / 1000;
  const e = clamp(enter);
  const restX = HOME_X - (1 - easeOut(e)) * 190;
  const rock = reduced ? 0 : .07 * Math.sin(PI * e) * Math.pow(1 - e, .7);
  const pouring = tilt > .0005;
  const amp = pouring || reduced ? 0 : clamp(energy);
  // The motor hums the whole machine.
  const jx = amp * .8 * noise(t * 38, 1), jy = amp * .45 * noise(t * 41, 2);

  const iceN = clamp(ice), smooth = clamp(frost);
  const want = Math.min(JAR_AREA * .96, clamp(fill) * BLENDER_FULL * (1 + .25 * iceN * (1 - smooth)));

  // ---- jar pose ----
  let jarX = 0, jarY = 0, rot = 0;
  if (pouring) {
    const m = easeInOut(window01(tilt, .12, .78));
    const lipTX = Math.max(112, Math.min(330, targetX - Math.max(22, rimHalf * .5))), lipTY = Math.max(28, rim - 18);
    const restLipX = restX + BLENDER_LIP[0] * BLENDER_SCALE, restLipY = SURFACE_Y + BLENDER_LIP[1] * BLENDER_SCALE;
    const lx = lerp(restLipX, lipTX, m), ly = lerp(restLipY, lipTY, m) - 30 * Math.sin(PI * m);
    rot = pourAngle(JAR_POLY, JR, 33, Math.max(want, BLENDER_FULL * .03), .16) * easeInOut(window01(tilt, .12, 1));
    const c = Math.cos(rot), s = Math.sin(rot);
    // The jar's own origin (base centre) in stage space, minus the motor base's position.
    jarX = (lx - restX) / BLENDER_SCALE - (BLENDER_LIP[0] * c - BLENDER_LIP[1] * s);
    jarY = (ly - SURFACE_Y) / BLENDER_SCALE - (BLENDER_LIP[0] * s + BLENDER_LIP[1] * c);
    jarY -= rimClearance(JAR_POLY, 1.1, restX + jarX * BLENDER_SCALE, SURFACE_Y + jarY * BLENDER_SCALE, c, s, BLENDER_SCALE, targetX, rim, rimHalf) / BLENDER_SCALE;
  }
  const cR = Math.cos(rot), sR = Math.sin(rot);
  const lidP = clamp(lid) * (1 - window01(tilt, 0, .12));

  // ---- contents ----
  const slosh = pouring || reduced ? 0 : sl * (1 - amp);
  const nx = Math.sin(rot - slosh), ny = Math.cos(rot - slosh);
  let liquid = '', surface = '', swirl = '', crystals = '', flow = 0, cut = JF, surfaceO = 0;
  const spin = TAU * 2.4 * t;
  if (want > 4) {
    cut = cutFor(JAR_POLY, nx, ny, want);
    if (pouring) {
      const lipC = Math.max(nx * 33 + ny * JR, -nx * 33 + ny * JR);
      if (cut < lipC) { flow = clamp((want - polyArea(clipHalf(JAR_POLY, nx, ny, lipC))) / (BLENDER_FULL * .1)); cut = lipC; }
    }
    const rr = jIn(cut);
    // The vortex: the surface pulled down into a funnel over the blades, climbing the walls.
    const depth = Math.min(34 * amp, (JF - cut) * 1.1);
    const wave = (s: number) => {
      'worklet';
      const u = Math.min(1, Math.abs(s) / rr);
      const funnel = depth * ((1 - Math.pow(u, 1.5)) - .6);
      return funnel + (.4 + 2.4 * amp) * Math.sin(s * .3 - t * 11) * (amp > 0 ? 1 : 0) + (reduced ? 0 : .4 * Math.sin(s * .2 + t * 2) + rip * 1.4 * Math.sin(s * .25 + slosh * 40));
    };
    liquid = liquidPath(nx, ny, cut, wave, null, 70);
    if (!pouring && amp > .02) {
      // Flow lines spiralling down: the drink turning over.
      for (let j = 0; j < 4; j++) {
        let d = '';
        for (let i = 0; i <= 12; i++) {
          const x = -rr + 2 * rr * i / 12;
          const top = cut + wave(x) + 4;
          const y = Math.max(top, cut + 8 + j * ((JF - cut - 10) / 4) + 5 * Math.sin(x * .12 + spin * .5 + j * 1.9) - 7 * (1 - Math.abs(x) / rr));
          d += `${i ? 'L' : 'M'}${fx(x)},${fx(Math.min(JF - 2, y))}`;
        }
        swirl += d;
      }
    }
    const ch = chord(JAR_POLY, nx, ny, cut);
    if (ch && amp < .5) { surface = surfaceEllipse(ch[0], ch[1], ch[2], ch[3], .17, 0); surfaceO = 1 - amp * 2; }
    if (smooth > .02) {
      for (let i = 0; i < 40; i++) {
        const y = JF - 3 - rand(i * 3 + 7) * (JF - JR - 8);
        const x = (rand(i * 7 + 8) * 2 - 1) * (jIn(y) - 2);
        if (nx * x + ny * y < cut + wave(x) + 2) continue;
        const r = .4 + rand(i * 5 + 9) * .6;
        crystals += `M${fx(x - r)},${fx(y)}a${fx(r)},${fx(r)} 0 1,0 ${fx(r * 2)},0a${fx(r)},${fx(r)} 0 1,0 ${fx(-r * 2)},0`;
      }
    }
  }

  // ---- ice chunks: pile, float, then tumble in the vortex and get smaller ----
  let chunksFront = '', chunksBack = '', chunkGlint = '';
  const size = iceN;
  if (size > .04) {
    for (let i = 0; i < CHUNKS.length; i++) {
      const p = clamp((iceN * 1.4 - i * .12) / .3);
      if (p <= 0) continue;
      const c = CHUNKS[i];
      const s = c[2] * (.35 + .65 * size) * (1 - .4 * smooth);
      // At rest: piled on the floor, or floating at the surface once there's liquid.
      let x = c[0], y = JF - s * .5 + c[1];
      if (want > 4 && !pouring) y = Math.min(y, cut + s * .25 - c[1] * .4);
      let r = c[4], front = true;
      if (amp > 0) {
        const a = spin * (.55 + c[3] * .3) + c[4];
        const rr = jIn(y) * c[3];
        const ox = rr * Math.cos(a);
        const midY = (cut + JF) / 2, span = Math.max(4, (JF - cut) / 2 - 8);
        const oy = midY + span * Math.sin(t * (2.1 + i * .37) + c[4]);
        x = lerp(x, ox, amp); y = lerp(y, oy, amp); r += amp * (t * (5 + i) % TAU);
        front = Math.sin(a) > -.2;
      }
      if (pouring) {
        const held = clamp((rot - 1) / .6);
        x = lerp(x, (i % 3 - 1) * 10, held); y = lerp(y, JR + 14 + (i >> 1) * 11, held);
      }
      const part = cubePath(x, y, r, s * p, 0);
      if (front) chunksFront += part; else chunksBack += part;
      chunkGlint += cubePath(x, y, r, s * p, 2);
    }
  }

  // ---- blades: a cross turning in perspective, or a blurred disc when running ----
  let blades = '';
  const ba = amp > .05 ? 0 : .4;
  for (let i = 0; i < 4; i++) {
    const a = ba + i * PI / 2, L = i % 2 ? 11 : 13;
    const ex = L * Math.cos(a), ey = JF + 2 + L * Math.sin(a) * .2 - (i % 2 ? 1.5 : -.5);
    blades += `M0,${fx(JF + 2)}L${fx(ex)},${fx(ey - 1.1)}L${fx(ex * 1.04)},${fx(ey + 1.1)}Z`;
  }

  // ---- pour ----
  let stream = '', streamHi = '', splash = '', streamO = 0;
  if (pouring && flow > .004) {
    const S = BLENDER_SCALE;
    const lx = restX + S * (jarX + BLENDER_LIP[0] * cR - BLENDER_LIP[1] * sR), ly = SURFACE_Y + S * (jarY + BLENDER_LIP[0] * sR + BLENDER_LIP[1] * cR);
    const reach = clamp(flow * 5);
    const r = streamRibbon(lx, ly, targetX, targetY, 8, 4 + 8 * Math.sqrt(flow), reach, .28, reduced ? 0 : 1.4, t, reduced ? 0 : .14);
    stream = r.body; streamHi = r.hi; streamO = 1;
    if (reach >= 1) {
      // Thick drink doesn't splash: it piles and folds where it lands.
      const w = r.w * 1.2 + 3 + 3 * flow, hgt = 2.4 + 2 * flow;
      splash = `M${fx(r.x - w)},${fx(r.y + .4)}A${fx(w)},${fx(hgt)} 0 0,1 ${fx(r.x + w)},${fx(r.y + .4)}Q${fx(r.x)},${fx(r.y + 2)} ${fx(r.x - w)},${fx(r.y + .4)}Z`;
    }
  }
  return {
    m: mat(restX + jx, SURFACE_Y + jy, rock, BLENDER_SCALE), jarM: mat(jarX, jarY, rot), lidM: mat(0, -Math.pow(1 - lidP, 1.6) * 150, 0), lidO: clamp(lidP * 4),
    liquid, liquidO: want > 4 ? 1 : 0, slushO: smooth, surface, surfaceO, swirl, swirlO: amp * .4, crystals,
    chunksFront, chunksBack, chunkGlint, blades, blur: amp, led: energy > .02 ? 1 : 0,
    stream, streamHi, splash, streamO,
  };
}

function buildBlender() {
  // Motor base: a softly tapered block with a rounded top edge, a control panel and a dial.
  const bw0 = 36, bw1 = 30;
  const baseBody = `M${P(-bw0 + 3, 0)}L${P(bw0 - 3, 0)}Q${P(bw0, 0)} ${P(bw0, -3)}L${P(bw1 + 1, BB + 5)}Q${P(bw1, BB)} ${P(bw1 - 5, BB)}L${P(-bw1 + 5, BB)}Q${P(-bw1, BB)} ${P(-bw1 - 1, BB + 5)}L${P(-bw0, -3)}Q${P(-bw0, 0)} ${P(-bw0 + 3, 0)}Z`;
  const baseTop = `M${join(arc(0, BB, bw1 - 3, 0, TAU, 32))}Z`;
  const panel = `M${P(-21, -9)}L${P(21, -9)}Q${P(23, -9)} ${P(23, -11)}L${P(21, -34)}Q${P(21, -36)} ${P(19, -36)}L${P(-19, -36)}Q${P(-21, -36)} ${P(-21, -34)}L${P(-23, -11)}Q${P(-23, -9)} ${P(-21, -9)}Z`;
  const feet = `M${P(-31, 0)}L${P(-23, 0)}L${P(-24, 2)}L${P(-30, 2)}ZM${P(23, 0)}L${P(31, 0)}L${P(30, 2)}L${P(24, 2)}Z`;
  const baseShine = `M${P(-bw0 + 6, -5)}L${P(-bw1 + 2.5, BB + 7)}`;
  // Jar collar (part of the jar), jar, handle, spout, measuring marks.
  const collar = `M${P(-27, BB)}L${P(27, BB)}L${P(25.5, JB)}L${P(-25.5, JB)}Z`;
  const collarTop = `M${join(arc(0, JB, 25.5, PI, 0, 18))}`;
  const jarOuter = `M${join(wallPts(jOut, JR, JB, -1), arc(0, JB, jOut(JB) - .5, PI, 0, 18), wallPts(jOut, JB, JR + 2, 1), [P(jOut(JR) + 4, JR - 1.5)], arc(0, JR, jOut(JR), 0, -PI, 24))}Z`;
  const jarInner = `M${join(wallPts(jIn, JR, JF, -1), arc(0, JF, jIn(JF), PI, 0, 18), wallPts(jIn, JF, JR, 1), arc(0, JR, jIn(JR), 0, -PI, 24))}Z`;
  const jarRimFront = `M${join(arc(0, JR, jOut(JR) - .8, PI, 0, 24))}`;
  const jarRimBack = `M${join(arc(0, JR, jOut(JR) - 1, 0, -PI, 24))}`;
  const spout = `M${P(jOut(JR) - 6, JR - 2)}Q${P(jOut(JR) + 2, JR - 3.5)} ${P(jOut(JR) + 5, JR - 1.5)}Q${P(jOut(JR) + 2, JR + 1)} ${P(jOut(JR) - 4, JR + 3)}`;
  const floorFront = `M${join(arc(0, JF, jIn(JF) - 1, PI * .9, PI * .1, 14))}`;
  const handle = `M${P(-jOut(JR + 14) + 1, JR + 14)}C${P(-jOut(JR) - 26, JR + 10)} ${P(-jOut(JR) - 24, JB - 26)} ${P(-jOut(JB + -18) + 1, JB - 18)}L${P(-jOut(JB - 30) + 1, JB - 30)}C${P(-jOut(JR) - 14, JB - 36)} ${P(-jOut(JR) - 14, JR + 24)} ${P(-jOut(JR + 26) + 1, JR + 26)}Z`;
  const handleHi = `M${P(-jOut(JR) - 9, JR + 22)}C${P(-jOut(JR) - 17, JR + 40)} ${P(-jOut(JR) - 17, JB - 44)} ${P(-jOut(JR) - 11, JB - 30)}`;
  const ticks = Array.from({ length: 5 }, (_, i) => { const y = JF - 18 - i * 18; const x = jOut(y) * .62; return `M${P(x, y)}L${P(x + (i % 2 ? 4 : 7), y + .6)}`; }).join('');
  const streakL = `M${join(wallPts((y) => jOut(y) * .72, JR + 10, JF - 4, -1, 6))}`;
  const streakR = `M${join(wallPts((y) => jOut(y) * .84, JR + 14, JF - 12, 1, 6))}`;
  const hub = `M${join(arc(0, JF + 2, 4.5, 0, TAU, 16, 1.6))}Z`;
  const disc = `M${join(arc(0, JF + 2, 14, 0, TAU, 28, 3))}Z`;
  // Lid: a soft rubber cap with a clear filler cup in the middle.
  const lid = `M${P(-jOut(JR) - 1.5, JR + 1)}L${P(-jOut(JR) - .5, JR - 7)}Q${P(-jOut(JR) + 2, JR - 9.5)} ${P(-jOut(JR) + 6, JR - 9.5)}L${P(jOut(JR) - 6, JR - 9.5)}Q${P(jOut(JR) - 2, JR - 9.5)} ${P(jOut(JR) + .5, JR - 7)}L${P(jOut(JR) + 1.5, JR + 1)}Q${P(0, JR + 5)} ${P(-jOut(JR) - 1.5, JR + 1)}Z`;
  const lidTop = `M${join(arc(0, JR - 9.5, jOut(JR) - 5, 0, TAU, 32))}Z`;
  const cap = `M${P(-9, JR - 9)}L${P(-8, JR - 17)}L${P(8, JR - 17)}L${P(9, JR - 9)}Z`;
  const capTop = `M${join(arc(0, JR - 17, 8, 0, TAU, 20))}Z`;
  const beads = Array.from({ length: 16 }, (_, i) => {
    const y = JR + 10 + srand(i * 3 + 31) * (JF - JR - 16); const u = (srand(i * 7 + 32) * 2 - 1) * .8;
    return tear(u * jOut(y), y, (1 + srand(i * 11 + 35) * 1.3) * (1 - Math.abs(u) * .35));
  }).join('');
  return { baseBody, baseTop, panel, feet, baseShine, collar, collarTop, jarOuter, jarInner, jarRimFront, jarRimBack, spout, floorFront, handle, handleHi, ticks, streakL, streakR, hub, disc, lid, lidTop, cap, capTop, beads };
}

/** A countertop blender: the jar spins up a vortex, ice tumbles and shrinks, and the drink turns smooth and pours thick. */
export const Blender = memo(function Blender({ live, colour, target, rim = 92, rimHalf = 50 }: ToolProps) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '');
  const id = (name: string) => `bl${name}${raw}`;
  const url = (name: string) => `url(#${id(name)})`;
  const reduced = useReducedMotion();
  const art = useMemo(buildBlender, []);
  const c = useMemo(() => palette(colour), [colour]);
  const before = live.tint && live.tint.colours.length > 1 ? live.tint.colours[0] : null;
  const cb = useMemo(() => before ? palette(before) : null, [before]);
  const tintAt = live.tint?.at;
  const tx = target.x, ty = target.y;

  const frame = useDerivedValue(() => blenderFrame(
    live.fill.value, live.ice.value, live.frost.value, live.energy.value, live.tilt.value, live.lid.value, live.enter.value,
    live.clock.value, tx, ty.value, rim, reduced, rimHalf, live.slosh ? live.slosh.value[0] : 0, live.slosh ? live.slosh.value[2] : 0,
  ));
  const pose = useAnimatedProps(() => ({ matrix: frame.value.m }));
  const jar = useAnimatedProps(() => ({ matrix: frame.value.jarM }));
  const lid = useAnimatedProps(() => ({ matrix: frame.value.lidM, opacity: frame.value.lidO }));
  const liquid = useAnimatedProps(() => ({ d: frame.value.liquid || NOTHING, opacity: frame.value.liquidO }));
  const veil = useAnimatedProps(() => ({ d: frame.value.liquid || NOTHING, opacity: frame.value.liquidO }));
  const liquidBefore = useAnimatedProps(() => ({ d: frame.value.liquid || NOTHING, opacity: frame.value.liquidO * (tintAt ? clamp(1 - tintAt.value) : 0) }));
  const slush = useAnimatedProps(() => ({ d: frame.value.liquid || NOTHING, opacity: frame.value.liquidO * frame.value.slushO }));
  const crystals = useAnimatedProps(() => ({ d: frame.value.crystals || NOTHING, opacity: frame.value.slushO * .7 }));
  const surface = useAnimatedProps(() => ({ d: frame.value.surface || NOTHING, opacity: frame.value.surfaceO }));
  const swirl = useAnimatedProps(() => ({ d: frame.value.swirl || NOTHING, opacity: frame.value.swirlO }));
  const back = useAnimatedProps(() => ({ d: frame.value.chunksBack || NOTHING }));
  const front = useAnimatedProps(() => ({ d: frame.value.chunksFront || NOTHING }));
  const glint = useAnimatedProps(() => ({ d: frame.value.chunkGlint || NOTHING }));
  const blades = useAnimatedProps(() => ({ d: frame.value.blades, opacity: 1 - frame.value.blur * .8 }));
  const blur = useAnimatedProps(() => ({ opacity: frame.value.blur * .55 }));
  const led = useAnimatedProps(() => ({ opacity: frame.value.led }));
  const stream = useAnimatedProps(() => ({ d: frame.value.stream || NOTHING, opacity: frame.value.streamO }));
  const streamHi = useAnimatedProps(() => ({ d: frame.value.streamHi || NOTHING, opacity: frame.value.streamO * .4 }));
  const splash = useAnimatedProps(() => ({ d: frame.value.splash || NOTHING, opacity: frame.value.streamO }));
  const fog = useAnimatedProps(() => ({ opacity: clamp(live.frost.value) * .6 }));

  // Blended drinks pour thick and opaque.
  const pourFill = c.slush;
  return <G>
    <Defs>
      <Metal id={id} />
      <GlassDefs id={id} liquid={c.liquid} />
      {cb ? <GlassDefs id={(name) => id(`b${name}`)} liquid={cb.liquid} /> : null}
      <LinearGradient id={id('jar')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#E6ECEE" stopOpacity={.6} /><Stop offset="0.1" stopColor="#FFFFFF" stopOpacity={.4} /><Stop offset="0.35" stopColor="#FFFFFF" stopOpacity={.12} />
        <Stop offset="0.75" stopColor="#F4F8F9" stopOpacity={.08} /><Stop offset="0.93" stopColor="#FFFFFF" stopOpacity={.35} /><Stop offset="1" stopColor="#E6ECEE" stopOpacity={.6} />
      </LinearGradient>
      <LinearGradient id={id('rubber')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#24282C" /><Stop offset="0.25" stopColor="#4D545A" /><Stop offset="0.55" stopColor="#33393E" /><Stop offset="1" stopColor="#1E2226" />
      </LinearGradient>
      <ClipPath id={id('inside')}><Path d={art.jarInner} /></ClipPath>
    </Defs>

    <AnimatedPath animatedProps={stream} fill={pourFill} />
    <AnimatedPath animatedProps={streamHi} stroke="#FFFFFF" strokeWidth={1.4} strokeLinecap="round" fill="none" />
    <AnimatedPath animatedProps={splash} fill={pourFill} stroke={darken(pourFill, .08)} strokeWidth={.6} />

    <AnimatedG animatedProps={pose}>
      <Ellipse cx={2} cy={1} rx={44} ry={6} fill={url('shadow')} />
      {/* Motor base. */}
      <Path d={art.feet} fill="#2A2E32" />
      <Path d={art.baseBody} fill={url('steel')} />
      <Path d={art.baseBody} fill={url('steelShade')} />
      <Path d={art.baseBody} fill="none" stroke="#6F787E" strokeOpacity={.7} strokeWidth={.8} />
      <Path d={art.baseShine} stroke="#FFFFFF" strokeOpacity={.6} strokeWidth={2.4} strokeLinecap="round" />
      <Path d={art.panel} fill={url('rubber')} />
      <Ellipse cx={0} cy={-22.5} rx={7.5} ry={7.5} fill={url('steelTop')} stroke="#1E2226" strokeWidth={.8} />
      <Path d="M0,-22.5L3.6,-27.6" stroke="#2A2E32" strokeWidth={1.4} strokeLinecap="round" />
      <Ellipse cx={-14} cy={-22.5} rx={1.6} ry={1.6} fill="#4D545A" />
      <Ellipse cx={14} cy={-22.5} rx={1.8} ry={1.8} fill="#3A4045" />
      <AnimatedEllipse animatedProps={led} cx={14} cy={-22.5} rx={1.8} ry={1.8} fill="#8CF0B4" />
      <Path d={art.baseTop} fill="#2E3337" />

      {/* The jar: lifts off the base to pour. */}
      <AnimatedG animatedProps={jar}>
        <Path d={art.collar} fill={url('rubber')} />
        <Path d={art.collarTop} stroke="#6A7177" strokeWidth={.8} fill="none" />
        <Path d={art.handle} fill="#2C3135" />
        <Path d={art.handleHi} stroke="#6E767C" strokeWidth={1.6} strokeLinecap="round" fill="none" />
        <Path d={art.jarOuter} fill={url('jar')} />
        <Path d={art.jarRimBack} stroke="#C8CFCE" strokeOpacity={.8} strokeWidth={1} fill="none" />
        <G clipPath={url('inside')}>
          <Path d={art.hub} fill="#9AA3A9" />
          <AnimatedPath animatedProps={blades} fill={url('steel')} stroke="#6F787E" strokeWidth={.5} />
          <AnimatedG animatedProps={blur}><Path d={art.disc} fill="#C9D0D5" /></AnimatedG>
          <AnimatedPath animatedProps={back} fill={url('ice')} stroke="#FFFFFF" strokeOpacity={.7} strokeWidth={.8} />
          <AnimatedPath animatedProps={liquid} fill={url('liq')} fillOpacity={c.alpha} />
          <AnimatedPath animatedProps={front} fill={url('ice')} stroke="#FFFFFF" strokeOpacity={.95} strokeWidth={1} />
          <AnimatedPath animatedProps={glint} fill="none" stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
          <AnimatedPath animatedProps={veil} fill={c.liquid} fillOpacity={c.veil} />
          {cb ? <AnimatedPath animatedProps={liquidBefore} fill={url('bliq')} fillOpacity={cb.alpha} /> : null}
          <AnimatedPath animatedProps={slush} fill={c.slush} />
          <AnimatedPath animatedProps={crystals} fill="#FFFFFF" />
          <AnimatedPath animatedProps={swirl} stroke="#FFFFFF" strokeWidth={1.2} strokeLinecap="round" fill="none" />
          <AnimatedPath animatedProps={surface} fill={url('surf')} />
        </G>
        <Path d={art.floorFront} stroke="#FFFFFF" strokeOpacity={.55} strokeWidth={1.1} fill="none" />
        <Path d={art.jarOuter} fill={url('edge')} />
        <Path d={art.jarOuter} fill="none" stroke="#C3CAC9" strokeOpacity={.85} strokeWidth={1} />
        <AnimatedG animatedProps={fog}>
          <Path d={art.jarOuter} fill={url('haze')} />
          <Path d={art.beads} fill={c.edge} fillOpacity={.14} stroke="#FFFFFF" strokeOpacity={.9} strokeWidth={.6} />
        </AnimatedG>
        <Path d={art.ticks} stroke="#9AA6AB" strokeWidth={.9} strokeLinecap="round" />
        <Path d={art.streakL} stroke="#FFFFFF" strokeWidth={2.6} strokeOpacity={.6} strokeLinecap="round" fill="none" />
        <Path d={art.streakR} stroke="#FFFFFF" strokeWidth={1.2} strokeOpacity={.5} strokeLinecap="round" fill="none" />
        <Path d={art.spout} stroke="#FFFFFF" strokeWidth={1.4} strokeOpacity={.9} fill="none" strokeLinecap="round" />
        <Path d={art.jarRimFront} stroke="#FFFFFF" strokeWidth={1.8} strokeOpacity={.95} fill="none" strokeLinecap="round" />
        <AnimatedG animatedProps={lid}>
          <Path d={art.lid} fill={url('rubber')} />
          <Path d={art.lidTop} fill="#3A4045" />
          <Path d={art.cap} fill="#E9EEF0" fillOpacity={.75} stroke="#AEB8BD" strokeWidth={.6} />
          <Path d={art.capTop} fill="#F6F9FA" stroke="#AEB8BD" strokeWidth={.6} />
          <Path d={`M-5.5,${JR - 16}L-5,${JR - 10}`} stroke="#FFFFFF" strokeWidth={1.4} strokeLinecap="round" />
        </AnimatedG>
      </AnimatedG>
    </AnimatedG>
  </G>;
});

/** Where a pour into a tool should land at rest, in stage space: the mouth's centre x, its top y and half width. */
export function toolMouth(kind: 'shaker' | 'blender', tilt = 0) {
  void tilt;
  if (kind === 'blender') return { x: HOME_X, y: SURFACE_Y + JR * BLENDER_SCALE, halfWidth: (jIn(JR) - 3) * BLENDER_SCALE };
  return { x: HOME_X, y: SURFACE_Y + GM, halfWidth: gIn(GM) - 2 };
}
