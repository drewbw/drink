import { useId, useMemo } from 'react';
import { Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import Reanimated, { useAnimatedProps, useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { useReducedMotion } from '../../lib/motionPreferences';
import type { Cocktail } from '../../lib/cocktails';
import { glassFrame } from '../CocktailGlass';
import type { ToolLive } from './contract';
import { clamp, easeInOut, easeOut, noise, rand, rimClearance, streamPoint, window01, NOTHING } from './physics';
import { dot, fx, kAt, mixHex, radiusAt, servingOf, type Target } from './Effects';

/**
 * A cut-crystal Yarai mixing glass for stirred drinks, and the twisted bar spoon that stirs (in the mixing glass, or
 * in the serving glass for built drinks). Stage coordinates (viewBox 0 0 360 260). Everything is a pure function of
 * the live values and the clock.
 */

const AnimatedPath = Reanimated.createAnimatedComponent(Path);
const AnimatedEllipse = Reanimated.createAnimatedComponent(Ellipse);
const PI = Math.PI, TAU = PI * 2;

/**
 * Stirring speed. The spoon always turns at this rate (a bartender's ~1.6 turns a second); `swirl` / STIR_RATE (0..1)
 * says how much stirring is happening, so ramping swirl 0 → STIR_RATE → 0 dips the spoon in, stirs, and lifts it out.
 */
export const STIR_RATE = 10;

// The glass, in its own frame: origin at the centre of its base on the bench, y up negative.
const MX = 70, MY = 248;
const OW = 37, IW = 32;           // outer and inner half-widths
const RIM = -116, FLOOR = -22;    // rim and inner floor heights
const LEVEL = -80;                // liquid level when full
const KR = kAt(MY + RIM), KB = kAt(MY - 4), KF = kAt(MY + FLOOR);
const SPOUT = { x: OW + 3.5, y: RIM - 1 };
const FULL_AREA = 2 * IW * (FLOOR - LEVEL);
/** The glass's outline corners (and the spout), for keeping it clear of the serving glass. */
const CLEAR_POLY = [-OW, RIM, OW + 3.5, RIM, OW, -6, -OW, -6, -OW, (RIM - 6) / 2, OW, (RIM - 6) / 2];

/** The mixing glass's mouth at rest, for pours into it (matches the shaker's toolMouth). */
export function mixingGlassMouth() { return { x: MX, top: MY + RIM, halfWidth: IW }; }
/** The mixing glass as a Target, for Muddle (muddling in the mixing glass). */
export function mixingGlassTarget(): Target { return { x: MX, rim: MY + RIM, floor: MY + FLOOR, halfWidth: IW, floorHalf: IW }; }

type Pose = { ox: number; oy: number; c: number; s: number; angle: number };
const toWorld = (x: number, y: number, p: Pose) => { 'worklet'; return { x: p.ox + x * p.c - y * p.s, y: p.oy + x * p.s + y * p.c }; };
const W = (x: number, y: number, p: Pose) => { 'worklet'; const q = toWorld(x, y, p); return `${fx(q.x)},${fx(q.y)}`; };
const poly = (pts: number[], p: Pose, close: boolean) => {
  'worklet';
  let d = '';
  for (let i = 0; i < pts.length; i += 2) d += `${i ? 'L' : 'M'}${W(pts[i], pts[i + 1], p)}`;
  return close ? `${d}Z` : d;
};
const segs = (list: number[], p: Pose, dx = 0, dy = 0) => {
  'worklet';
  let d = '';
  for (let i = 0; i < list.length; i += 4) d += `M${W(list[i] + dx, list[i + 1] + dy, p)}L${W(list[i + 2] + dx, list[i + 3] + dy, p)}`;
  return d;
};
/** Ellipse arc (local), as a flat list of points. */
function arcPts(cy: number, rx: number, ry: number, a0: number, a1: number, n = 24) {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push(rx * Math.cos(a), cy + ry * Math.sin(a)); }
  return out;
}

/** Where the glass is: slid in from the left with `enter`, lifted and tipped over the target with `tilt`. */
function poseFor(enter: number, tilt: number, tx: number, clearY: number, rimHalf: number): Pose {
  'worklet';
  const angle = 88 * PI / 180 * easeInOut(window01(tilt, .1, .8));
  // Over the mouth and tipped well over (about 60°) by the time it starts to pour, at tilt 0.5.
  const rise = easeInOut(window01(tilt, .02, .2)), across = easeInOut(window01(tilt, .14, .42));
  const c = Math.cos(angle), s = Math.sin(angle);
  // The spout leads: lifted straight up, then carried over the target as the glass turns about it, held higher
  // mid-turn (when the glass's lower wall reaches furthest down) so the glass never clips the serving glass.
  const homeX = MX + SPOUT.x, homeY = MY + SPOUT.y - 50 * rise;
  const goalX = tx - Math.max(16, rimHalf * .5), goalY = Math.max(22, clearY - 12 - 58 * Math.sin(2 * angle));
  const spoutX = homeX + (goalX - homeX) * across, spoutY = homeY + (goalY - homeY) * across;
  const ox = spoutX - (SPOUT.x * c - SPOUT.y * s) - (1 - enter) * 150;
  let oy = spoutY - (SPOUT.x * s + SPOUT.y * c);
  // Whatever the turn, keep the whole glass above the serving glass's rim.
  if (tilt > 0) oy -= rimClearance(CLEAR_POLY, 1, ox, oy, c, s, 1, tx, clearY, rimHalf);
  return { ox, oy, c, s, angle };
}

/**
 * Clip a convex polygon (local points) to below the world line y = line + slope·(x − ox) (the surface, tipped by a
 * slosh), returning the clipped polygon's local points and area.
 */
function clipBelow(pts: number[], p: Pose, line: number, slope = 0) {
  'worklet';
  const out: number[] = [];
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = pts[i * 2], ay = pts[i * 2 + 1], bx = pts[((i + 1) % n) * 2], by = pts[((i + 1) % n) * 2 + 1];
    const wa = p.oy + ax * p.s + ay * p.c - line - slope * (ax * p.c - ay * p.s), wb = p.oy + bx * p.s + by * p.c - line - slope * (bx * p.c - by * p.s);
    if (wa >= 0) out.push(ax, ay);
    if ((wa >= 0) !== (wb >= 0)) { const t = wa / (wa - wb); out.push(ax + (bx - ax) * t, ay + (by - ay) * t); }
  }
  let area = 0;
  for (let i = 0, m = out.length / 2; i < m; i++) { const j = (i + 1) % m; area += out[i * 2] * out[j * 2 + 1] - out[j * 2] * out[i * 2 + 1]; }
  return { pts: out, area: Math.abs(area) / 2 };
}

/** A bar spoon at (bowl) and (hand) screen points, split at the surface: returns the shaft parts and bowl. */
function spoonGeometry(bx: number, by: number, hx: number, hy: number, surface: number, phase: number, bend: number) {
  'worklet';
  // Where the shaft crosses the surface (screen y) — the part below is seen through the drink, displaced by refraction.
  const t = clamp((surface - hy) / Math.max(1, by - hy));
  const sx = hx + (bx - hx) * t, sy = surface;
  const lowerTop = { x: sx + bend, y: sy };
  const ang = Math.atan2(by - hy, bx - hx);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const bw = 1.4 + 3.4 * Math.abs(Math.sin(phase)), bl = 7;
  const bcx = bx + bend + ca * 3, bcy = by + sa * 3;
  let bowl = '';
  for (let i = 0; i <= 16; i++) {
    const a = TAU * i / 16, u = Math.cos(a) * bl * (Math.cos(a) > 0 ? 1 : .8), v = Math.sin(a) * bw;
    bowl += `${i ? 'L' : 'M'}${fx(bcx + u * ca - v * sa)},${fx(bcy + u * sa + v * ca)}`;
  }
  return {
    upper: `M${fx(hx)},${fx(hy)}L${fx(sx)},${fx(sy)}`,
    lower: t < 1 ? `M${fx(lowerTop.x)},${fx(lowerTop.y)}L${fx(bx + bend)},${fx(by)}` : NOTHING,
    upperOnly: t >= 1,
    bowl: `${bowl}Z`,
    knob: dot(hx - ca * 5, hy - sa * 5, 3.3),
  };
}

type Stir = { bx: number; by: number; hx: number; hy: number; phase: number; amount: number };
/** The spoon's motion: its back rides round the inside wall (with a slow precession) while the top circles gently. */
function stirPose(cx: number, floorY: number, wallR: (y: number) => number, k: number, handY: number, swirl: number, clockMs: number, reduced: boolean): Stir {
  'worklet';
  const amount = clamp(Math.abs(swirl) / STIR_RATE);
  const phase = reduced ? 1.2 : clockMs / 1000 * STIR_RATE * (swirl < 0 ? -1 : 1);
  const dip = easeOut(clamp(amount / .35));
  const by = floorY - 7 - (1 - dip) * (floorY - handY) * .85 + 1.5 * Math.sin(phase * 2);
  const R = (wallR(by) - 4.5) * clamp((amount - .15) / .3) * (1 + .05 * Math.sin(phase * .37));
  const prec = .25 * Math.sin(phase * .13);
  const bx = cx + R * Math.cos(phase + prec) + 1.5 * Math.sin(phase * .37), bz = R * Math.sin(phase + prec);
  const hr = 5 * clamp((amount - .15) / .3);
  const hx = cx + hr * Math.cos(phase - .4), hz = hr * Math.sin(phase - .4);
  return { bx, by: by + bz * k, hx, hy: handY - (1 - dip) * 40 + hz * k * .5, phase, amount };
}

function useIds() { const raw = useId().replace(/[^a-zA-Z0-9]/g, ''); return (name: string) => `${name}${raw}`; }

/**
 * The mixing glass. `live.enter` slides it in from the left; `live.fill`, `live.ice`, `live.frost` fill, ice and bead
 * it; `live.swirl` stirs it with the bar spoon (see STIR_RATE); `live.tilt` puts the julep strainer on (by tilt 0.12)
 * and lifts and tips it over `target` to pour, the liquid level staying flat in the world and spilling from the
 * spout as a ballistic stream that lands at target.y (the serving glass's surface). Drain `live.fill` 1 → 0 while
 * tilt runs 0.5 → 1. `clearY` is the highest point the glass must clear (the serving glass's rim, stage y).
 */
export function MixingGlass({ live, colour, target, clearY = 92, rimHalf = 50 }: { live: ToolLive; colour: string; target: { x: number; y: SharedValue<number> }; clearY?: number; rimHalf?: number }) {
  const reduced = useReducedMotion();
  const id = useIds();
  const geo = useMemo(() => {
    // Outline: left wall down, base front arc, right wall up (with the spout), rim back arc.
    const outline = [-OW, RIM, ...arcPts(-6, OW, OW * KB, PI, 0).slice(0), OW, RIM, SPOUT.x, SPOUT.y - .5, ...arcPts(RIM, OW, OW * KR, -.08, -PI + .02, 20)];
    const interior = [-IW, RIM + 1, ...arcPts(FLOOR, IW, IW * KF, PI, 0, 16), IW, RIM + 1];
    const rimFront = arcPts(RIM, OW, OW * KR, PI, 0, 28);
    const rimInner = arcPts(RIM + 1.2, IW + .5, (IW + .5) * KR, 0, TAU, 40);
    const baseFront = arcPts(-6, OW, OW * KB, PI * .96, PI * .04, 24);
    const floorFront = arcPts(FLOOR, IW, IW * KF, PI, 0, 20);
    // Yarai: a basket weave of diagonal cuts in cells round the cylinder, wrapped so rows curve with the glass.
    const cuts: number[] = [], cutsLight: number[] = [];
    const cols = 16, rows = 6, top = RIM + 14, bottom = FLOOR - 4, h = (bottom - top) / rows;
    for (let i = 0; i < rows; i++) {
      for (let j = -1; j < cols / 2 + 1; j++) {
        // Alternate cells cut in opposite diagonals, each row shifted half a cell: the woven arrow-feather look.
        const a0 = -PI / 2 + (j + (i % 2) * .5) * TAU / cols, a1 = a0 + TAU / cols;
        if (a0 < -PI / 2 - 1e-6 || a1 > PI / 2 + 1e-6) continue;
        const y0 = top + h * i, flip = (j + 8) % 2 === 0;
        for (const sline of [.34, .67, 1, 1.33, 1.66]) {
          const p1 = sline <= 1 ? [sline, 0] : [1, sline - 1], p2 = sline <= 1 ? [0, sline] : [sline - 1, 1];
          const at = (u: number, v: number) => {
            const a = a0 + (a1 - a0) * (flip ? 1 - u : u), x = OW * Math.sin(a) * .985, z = OW * Math.cos(a);
            return [x, y0 + h * v + z * KB * .55 - OW * KB * .55];
          };
          const A = at(p1[0], p1[1]), B = at(p2[0], p2[1]);
          cuts.push(A[0], A[1], B[0], B[1]);
          cutsLight.push(A[0] - .5, A[1] - .4, B[0] - .5, B[1] - .4);
        }
      }
    }
    // Condensation beads on the front, in three waves.
    const beads = [0, 1, 2].map((wave) => Array.from({ length: 9 }, (_, i) => {
      const seed = wave * 40 + i, y = RIM + 18 + (FLOOR - RIM - 14) * rand(seed + 1), u = (rand(seed + 2) * 2 - 1) * .85;
      return [u * OW, y, .6 + .9 * rand(seed + 3)];
    }));
    const facetsBase: number[] = [];
    for (let i = -5; i <= 5; i++) { const u = i / 6; facetsBase.push(u * OW, FLOOR + 2 + Math.sqrt(1 - u * u) * IW * KF, u * OW * .96, -4 + Math.sqrt(1 - u * u) * OW * KB * .9); }
    // Ice: (x, z) in the round, height, size and turn.
    const ice = [[-13, 5, -33, 23, -10], [14, -6, -34, 22, 12], [2, 12, -50, 22, 25], [-12, -9, -57, 21, -18], [15, 3, -64, 22, 8], [-6, 6, -78, 21, -6], [12, -10, -90, 20, 20]];
    return { outline, interior, rimFront, rimInner, baseFront, floorFront, cuts, cutsLight, beads, facetsBase, ice };
  }, []);
  const strainer = useMemo(() => {
    const disc = arcPts(0, IW - 1, (IW - 1) * KR * 1.3, 0, TAU, 32);
    const holes: number[][] = [];
    for (let i = 0; i < 26; i++) { const r = Math.sqrt(rand(i + 300)) * (IW - 5), a = rand(i + 301) * TAU; holes.push([r * Math.cos(a), r * Math.sin(a) * KR * 1.3]); }
    return { disc, holes };
  }, []);

  const pose = useDerivedValue(() => poseFor(live.enter.value, live.tilt.value, target.x, clearY, rimHalf));
  /** The level line (world y) that holds the liquid's area, found by bisection: the surface stays flat as it tips. */
  const liquid = useDerivedValue(() => {
    const p = pose.value;
    const want = clamp(live.fill.value) * FULL_AREA;
    // Standing upright, the contents slosh: the surface tips (it can't while the glass is tipped to pour).
    const slope = live.slosh && Math.abs(p.angle) < .05 && !reduced ? Math.tan(live.slosh.value[0]) : 0;
    if (want < 1) return { line: 1e4, pts: [] as number[], pour: 0, slope };
    let lo = -200, hi = 400;
    let pts: number[] = [];
    for (let k = 0; k < 18; k++) {
      const mid = (lo + hi) / 2, c = clipBelow(geo.interior, p, mid, slope);
      if (c.area > want) lo = mid; else hi = mid;
      pts = c.pts;
    }
    const line = (lo + hi) / 2;
    const spout = toWorld(SPOUT.x, SPOUT.y, p);
    // Pouring once the level reaches the spout (or as soon as the glass is well tipped and still has liquid in it).
    const head = spout.y - line;
    const pour = clamp(Math.max(head / 4, (live.tilt.value - .45) / .1)) * clamp(live.fill.value / .04) * clamp((live.tilt.value - .25) / .1);
    return { line, pts, pour, slope };
  });

  const outline = useAnimatedProps(() => ({ d: poly(geo.outline, pose.value, true) }));
  const interiorBack = useAnimatedProps(() => ({ d: poly(geo.rimInner, pose.value, true) }));
  const rimFront = useAnimatedProps(() => ({ d: poly(geo.rimFront, pose.value, false) }));
  const baseFront = useAnimatedProps(() => ({ d: poly(geo.baseFront, pose.value, false) }));
  const floorFront = useAnimatedProps(() => ({ d: poly(geo.floorFront, pose.value, false) }));
  const cuts = useAnimatedProps(() => ({ d: segs(geo.cuts, pose.value) }));
  const cutsLight = useAnimatedProps(() => ({ d: segs(geo.cutsLight, pose.value) }));
  const baseCuts = useAnimatedProps(() => ({ d: segs(geo.facetsBase, pose.value) }));
  const streakL = useAnimatedProps(() => ({ d: `M${W(-OW * .74, RIM + 8, pose.value)}L${W(-OW * .74, -8, pose.value)}` }));
  const streakR = useAnimatedProps(() => ({ d: `M${W(OW * .82, RIM + 10, pose.value)}L${W(OW * .82, -12, pose.value)}` }));
  const fog = useAnimatedProps(() => ({ d: poly(geo.outline, pose.value, true), opacity: .14 * clamp(live.frost.value) }));
  const beadWave = (w: number) => {
    'worklet';
    return () => {
      'worklet';
      const f = clamp((live.frost.value - w * .28) / .3);
      let d = '';
      if (f > 0) for (const [x, y, r] of geo.beads[w]) { const q = toWorld(x, y, pose.value); d += dot(q.x, q.y, r * (.5 + .5 * f)); }
      return { d, opacity: f };
    };
  };
  const b0 = beadWave(0), b1 = beadWave(1), b2 = beadWave(2);
  const beads0 = useAnimatedProps(() => b0());
  const beads1 = useAnimatedProps(() => b1());
  const beads2 = useAnimatedProps(() => b2());

  const stirAmount = (sw: number) => { 'worklet'; return clamp(Math.abs(sw) / STIR_RATE); };
  // The surface: flat when still, a shallow vortex (higher at the wall, dipped in the middle) while stirring.
  const surfaceInfo = () => {
    'worklet';
    const p = pose.value, L = liquid.value;
    if (L.pts.length === 0) return null;
    // The surface's two wall points, from the clipped polygon's points that lie on the line.
    let minX = 1e4, maxX = -1e4;
    for (let i = 0; i < L.pts.length; i += 2) {
      const q = toWorld(L.pts[i], L.pts[i + 1], p);
      if (Math.abs(q.y - L.line - L.slope * (q.x - p.ox)) < .5) { minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); }
    }
    if (maxX < minX) return null;
    const vortex = 7 * stirAmount(live.swirl.value) * (Math.abs(p.angle) < .05 ? 1 : 0);
    const rx = (maxX - minX) / 2;
    const cx = (minX + maxX) / 2;
    return { cx, cy: L.line + L.slope * (cx - p.ox) - vortex * .5, rx, ry: IW * KR * 1.1, vortex, slope: L.slope };
  };
  const body = useAnimatedProps(() => {
    const L = liquid.value, p = pose.value;
    if (L.pts.length === 0) return { d: NOTHING };
    let d = '';
    for (let i = 0; i < L.pts.length; i += 2) d += `${i ? 'L' : 'M'}${W(L.pts[i], L.pts[i + 1], p)}`;
    return { d: `${d}Z` };
  });
  // What was in the glass before this step's pours: drawn over the new mix and faded out as they land.
  const tintAt = live.tint?.at;
  const before = live.tint && live.tint.colours.length > 1 ? live.tint.colours[0] : null;
  const bodyBefore = useAnimatedProps(() => {
    const L = liquid.value, p = pose.value, u = tintAt ? Math.max(0, Math.min(1, 1 - tintAt.value)) : 0;
    if (L.pts.length === 0 || u <= 0) return { d: NOTHING, opacity: 0 };
    let d = '';
    for (let i = 0; i < L.pts.length; i += 2) d += `${i ? 'L' : 'M'}${W(L.pts[i], L.pts[i + 1], p)}`;
    return { d: `${d}Z`, opacity: u };
  });
  // The surface seen from above, tipped with the slosh.
  const surface = useAnimatedProps(() => {
    const s = surfaceInfo();
    if (!s || s.rx < .5) return { d: NOTHING, opacity: 0 };
    let d = '';
    for (let i = 0; i <= 28; i++) { const a = (i / 28) * Math.PI * 2, c = Math.cos(a); d += `${i ? 'L' : 'M'}${fx(s.cx + s.rx * c)},${fx(s.cy + s.ry * Math.sin(a) + s.slope * s.rx * c)}`; }
    return { d: `${d}Z`, opacity: 1 };
  });
  const dip = useAnimatedProps(() => {
    const s = surfaceInfo();
    if (!s || s.vortex < .3) return { cx: -999, cy: -999, rx: .5, ry: .5, opacity: 0 };
    return { cx: s.cx, cy: s.cy + s.vortex * .45, rx: s.rx * .55, ry: s.ry * .55, opacity: .55 * clamp(s.vortex / 5) };
  });
  const swirlLines = useAnimatedProps(() => {
    const s = surfaceInfo();
    if (!s || s.vortex < .3) return { d: NOTHING, opacity: 0 };
    const ph = reduced ? 0 : live.clock.value / 1000 * STIR_RATE * .6;
    let d = '';
    for (let r = 0; r < 2; r++) {
      const rr = r ? .45 : .78, a0 = ph + r * 2.4;
      for (let i = 0; i <= 10; i++) {
        const a = a0 + 1.6 * i / 10, rad = rr * (1 - .12 * i / 10);
        d += `${i ? 'L' : 'M'}${fx(s.cx + s.rx * rad * Math.cos(a))},${fx(s.cy + s.ry * rad * Math.sin(a) + s.vortex * .45 * (1 - rad))}`;
      }
    }
    return { d, opacity: .55 * clamp(s.vortex / 4) };
  });
  const glint = useAnimatedProps(() => {
    const s = surfaceInfo();
    return s ? { cx: s.cx - s.rx * .35 - s.slope * s.rx * .6, cy: s.cy - s.ry * .3 - s.slope * s.rx * .35, rx: s.rx * .28, ry: s.ry * .3, opacity: .35 } : { cx: -999, cy: -999, rx: .5, ry: .5, opacity: 0 };
  });

  // Ice: drops in as live.ice rises, turns as a mass when stirred, slides to the low wall when tipped.
  const icePart = (part: 0 | 1 | 2) => {
    'worklet';
    return () => {
      'worklet';
      const p = pose.value, L = liquid.value, n = geo.ice.length;
      const ice = clamp(live.ice.value), stir = stirAmount(live.swirl.value);
      const ph = reduced ? 0 : live.clock.value / 1000 * STIR_RATE * .3;
      const tip = Math.sin(p.angle);
      let d = '';
      for (let i = 0; i < n; i++) {
        const [x0, z0, y0, size, rot0] = geo.ice[i];
        const drop = clamp((ice - i / (n + 2)) * (n + 2) / 3);
        if (drop <= 0) continue;
        const rho = Math.hypot(x0, z0), a = Math.atan2(z0, x0) + ph;
        let x = x0 + (rho * Math.cos(a) - x0) * stir, z = z0 + (rho * Math.sin(a) - z0) * stir;
        const restY = y0;
        // Falls in from above the rim, lands with a little bounce.
        const tt = drop * .42, fall = RIM - 40 - restY;
        let y = restY;
        if (drop < 1) { const g = 1300, hit = Math.sqrt(2 * Math.abs(fall) / g); y = tt < hit ? RIM - 40 + .5 * g * tt * tt : restY - 6 * Math.exp(-(tt - hit) * 12) * Math.abs(Math.sin((tt - hit) * 30)); }
        x += (IW - size / 2 - 2 - x) * clamp(tip * 1.1) * .8;
        const sx = x, sy = y + z * KF;
        const rot = (rot0 + 18 * stir * Math.sin(ph + i)) * PI / 180 + p.angle;
        const q = toWorld(sx, sy, p);
        const wet = q.y > L.line + size * .3;
        if ((part === 0 && wet) || (part === 1 && !wet)) continue;
        const c = Math.cos(rot), sn = Math.sin(rot), h = size / 2, r = size * .22;
        const at = (u: number, v: number) => `${fx(q.x + u * c - v * sn)},${fx(q.y + u * sn + v * c)}`;
        if (part === 2) { d += `M${at(-h + size * .16, -h + size * .38)}Q${at(-h + size * .17, -h + size * .17)} ${at(-h + size * .4, -h + size * .15)}`; continue; }
        const qd = h - r;
        d += `M${at(-qd, -h)}L${at(qd, -h)}Q${at(h, -h)} ${at(h, -qd)}L${at(h, qd)}Q${at(h, h)} ${at(qd, h)}L${at(-qd, h)}Q${at(-h, h)} ${at(-h, qd)}L${at(-h, -qd)}Q${at(-h, -h)} ${at(-qd, -h)}Z`;
      }
      return { d };
    };
  };
  const iceDryFn = icePart(0), iceWetFn = icePart(1), iceGlintFn = icePart(2);
  const iceDry = useAnimatedProps(() => iceDryFn());
  const iceWet = useAnimatedProps(() => iceWetFn());
  const iceGlint = useAnimatedProps(() => iceGlintFn());

  // The spoon, only while upright.
  const spoon = () => {
    'worklet';
    const p = pose.value;
    const st = stirPose(p.ox, p.oy + FLOOR, () => IW, KF, MY - 205, live.swirl.value, live.clock.value, reduced);
    const s = surfaceInfo();
    const surf = s ? s.cy + s.ry * Math.sin(st.phase) * .6 : 1e4;
    return { g: spoonGeometry(st.bx, st.by, st.hx, st.hy, surf, st.phase, 1.6), st, show: st.amount > .01 && Math.abs(p.angle) < .05 };
  };
  const spoonUpper = useAnimatedProps(() => { const s = spoon(); return { d: s.show ? s.g.upper : NOTHING }; });
  const spoonTwist = useAnimatedProps(() => { const s = spoon(); return { d: s.show ? s.g.upper : NOTHING, strokeDashoffset: -s.st.phase * 1.6 }; });
  const spoonLower = useAnimatedProps(() => { const s = spoon(); return { d: s.show ? s.g.lower : NOTHING }; });
  const spoonBowl = useAnimatedProps(() => { const s = spoon(); return { d: s.show ? s.g.bowl : NOTHING }; });
  const spoonKnob = useAnimatedProps(() => { const s = spoon(); return { d: s.show ? s.g.knob : NOTHING }; });

  // The julep strainer: seated in the mouth, handle back over the rim, from tilt 0 to 0.12.
  const strainerOn = () => { 'worklet'; return easeOut(clamp(Math.max(live.lid.value, live.tilt.value / .12))); };
  const strainerDisc = useAnimatedProps(() => {
    const on = strainerOn(), p = pose.value, lift = (1 - on) * -46;
    let d = '';
    for (let i = 0; i < strainer.disc.length; i += 2) d += `${i ? 'L' : 'M'}${W(strainer.disc[i], RIM + 4 + strainer.disc[i + 1] + lift, p)}`;
    return { d: on > .01 ? `${d}Z` : NOTHING, opacity: clamp(on * 3) };
  });
  const strainerHoles = useAnimatedProps(() => {
    const on = strainerOn(), p = pose.value, lift = (1 - on) * -46;
    let d = '';
    if (on > .01) for (const [x, y] of strainer.holes) { const q = toWorld(x, RIM + 4 + y + lift, p); d += dot(q.x, q.y, .9); }
    return { d, opacity: clamp(on * 3) };
  });
  const strainerHandle = useAnimatedProps(() => {
    const on = strainerOn(), p = pose.value, lift = (1 - on) * -46;
    return { d: on > .01 ? `M${W(-IW + 3, RIM + 3 + lift, p)}L${W(-IW - 10, RIM - 8 + lift, p)}L${W(-IW - 34, RIM - 30 + lift, p)}` : NOTHING, opacity: clamp(on * 3) };
  });

  // The stream: leaves the spout along the lip's direction and falls under gravity to the target's surface.
  const stream = useAnimatedProps(() => {
    const L = liquid.value, p = pose.value;
    if (L.pour < .02) return { d: NOTHING };
    const sp = toWorld(SPOUT.x + 1, SPOUT.y, p);
    const dirx = p.s, diry = -p.c, v0 = 45 + 30 * L.pour;
    const yEnd = target.y.value;
    const n = 14, sec = reduced ? 0 : live.clock.value / 1000;
    let left = '', right = '';
    for (let i = 0; i <= n; i++) {
      const u = i / n, q = streamPoint(u, sp.x, sp.y, dirx * v0, diry * v0, yEnd);
      const vy = diry * v0 + 1300 * q.t, vx = dirx * v0, speed = Math.hypot(vx, vy);
      // Continuity: the stream thins as it speeds up; a little wobble from the pour.
      const w = (1.2 + 2.6 * L.pour) * Math.sqrt(v0 / Math.max(v0, speed)) + .25 * noise(sec * 12 + u * 6, 3);
      const nx = -vy / speed, ny = vx / speed;
      const wob = .6 * noise(sec * 7 + u * 3, 4) * u;
      left += `${i ? 'L' : 'M'}${fx(q.x + nx * w + wob)},${fx(q.y + ny * w)}`;
      right = `L${fx(q.x - nx * w + wob)},${fx(q.y - ny * w)}` + right;
    }
    return { d: `${left}${right}Z` };
  });
  const shadow = useAnimatedProps(() => {
    const p = pose.value, lifted = clamp((MY - p.oy) / 60);
    return { cx: p.ox, rx: OW * (1.15 + .3 * lifted), opacity: .9 * (1 - lifted) * clamp(live.enter.value * 2) };
  });

  const liquidFill = colour;
  return <G>
    <Defs>
      <RadialGradient id={id('shadow')} cx="50%" cy="50%" rx="50%" ry="50%"><Stop offset="0" stopColor="#1B1A16" stopOpacity={.28} /><Stop offset="1" stopColor="#1B1A16" stopOpacity={0} /></RadialGradient>
      <LinearGradient id={id('body')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#E6EDEE" stopOpacity={.62} /><Stop offset=".1" stopColor="#FFFFFF" stopOpacity={.5} /><Stop offset=".32" stopColor="#FFFFFF" stopOpacity={.16} />
        <Stop offset=".7" stopColor="#FFFFFF" stopOpacity={.08} /><Stop offset=".9" stopColor="#FFFFFF" stopOpacity={.36} /><Stop offset="1" stopColor="#E6EDEE" stopOpacity={.62} />
      </LinearGradient>
      <LinearGradient id={id('liq')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor={mixHex(liquidFill, '#000000', .16)} /><Stop offset=".35" stopColor={mixHex(liquidFill, '#FFFFFF', .14)} /><Stop offset=".7" stopColor={liquidFill} /><Stop offset="1" stopColor={mixHex(liquidFill, '#000000', .18)} />
      </LinearGradient>
      <LinearGradient id={id('steel')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#9AA3A9" /><Stop offset=".45" stopColor="#F3F5F6" /><Stop offset="1" stopColor="#A9B1B6" />
      </LinearGradient>
      <LinearGradient id={id('ice')} x1="0" y1="0" x2="1" y2="1">
        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.95} /><Stop offset=".55" stopColor="#EEF5F7" stopOpacity={.6} /><Stop offset="1" stopColor="#CFE0E6" stopOpacity={.75} />
      </LinearGradient>
    </Defs>
    <AnimatedEllipse animatedProps={shadow} cy={MY - 1} ry={6} fill={`url(#${id('shadow')})`} />
    {/* Back of the glass and its interior. */}
    <AnimatedPath animatedProps={outline} fill={`url(#${id('body')})`} />
    <AnimatedPath animatedProps={interiorBack} fill="#F4F8F9" fillOpacity={.5} stroke="#C9D5D9" strokeWidth={.8} />
    <AnimatedPath animatedProps={spoonLower} stroke={mixHex('#C9CFD3', liquidFill, .45)} strokeWidth={3} strokeLinecap="round" />
    <AnimatedPath animatedProps={spoonBowl} fill={mixHex('#C9CFD3', liquidFill, .45)} stroke={mixHex('#8E979D', liquidFill, .4)} strokeWidth={.5} />
    <AnimatedPath animatedProps={body} fill={`url(#${id('liq')})`} fillOpacity={.82} />
    {before ? <AnimatedPath animatedProps={bodyBefore} fill={before} fillOpacity={.8} /> : null}
    <AnimatedPath animatedProps={floorFront} stroke="#FFFFFF" strokeOpacity={.5} strokeWidth={1.2} fill="none" />
    <AnimatedPath animatedProps={iceWet} fill="#FFFFFF" fillOpacity={.14} stroke="#FFFFFF" strokeOpacity={.4} strokeWidth={.8} />
    <AnimatedPath animatedProps={surface} fill={mixHex(liquidFill, '#FFFFFF', .28)} stroke={mixHex(liquidFill, '#FFFFFF', .5)} strokeWidth={.6} />
    <AnimatedEllipse animatedProps={dip} fill={mixHex(liquidFill, '#000000', .2)} />
    <AnimatedPath animatedProps={swirlLines} stroke="#FFFFFF" strokeWidth={1.2} fill="none" strokeLinecap="round" />
    <AnimatedEllipse animatedProps={glint} fill="#FFFFFF" />
    <AnimatedPath animatedProps={iceDry} fill={`url(#${id('ice')})`} stroke="#FFFFFF" strokeWidth={1} />
    <AnimatedPath animatedProps={iceGlint} stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" fill="none" />
    {/* Front of the glass: frost, cuts, base, streaks, rim. */}
    <AnimatedPath animatedProps={fog} fill="#FFFFFF" />
    <AnimatedPath animatedProps={cuts} stroke="#8EA3AB" strokeOpacity={.32} strokeWidth={.6} />
    <AnimatedPath animatedProps={cutsLight} stroke="#FFFFFF" strokeOpacity={.55} strokeWidth={.6} />
    <AnimatedPath animatedProps={baseCuts} stroke="#FFFFFF" strokeOpacity={.7} strokeWidth={1} />
    <AnimatedPath animatedProps={baseFront} stroke="#FFFFFF" strokeOpacity={.9} strokeWidth={1.6} fill="none" />
    <AnimatedPath animatedProps={streakL} stroke="#FFFFFF" strokeOpacity={.45} strokeWidth={5} strokeLinecap="round" />
    <AnimatedPath animatedProps={streakR} stroke="#FFFFFF" strokeOpacity={.3} strokeWidth={2} strokeLinecap="round" />
    <AnimatedPath animatedProps={beads0} fill="#FFFFFF" fillOpacity={.6} stroke="#C7D7DC" strokeWidth={.4} />
    <AnimatedPath animatedProps={beads1} fill="#FFFFFF" fillOpacity={.75} stroke="#C7D7DC" strokeWidth={.4} />
    <AnimatedPath animatedProps={beads2} fill="#FFFFFF" fillOpacity={.75} stroke="#C7D7DC" strokeWidth={.4} />
    <AnimatedPath animatedProps={outline} fill="none" stroke="#C3CFD3" strokeWidth={.9} />
    <AnimatedPath animatedProps={rimFront} stroke="#FFFFFF" strokeWidth={1.8} fill="none" strokeLinecap="round" />
    {/* The spoon above the surface, the strainer, the stream. */}
    <AnimatedPath animatedProps={spoonUpper} stroke={`url(#${id('steel')})`} strokeWidth={3} strokeLinecap="round" />
    <AnimatedPath animatedProps={spoonTwist} stroke="#8C959B" strokeWidth={3} strokeDasharray="1.2 1.6" strokeOpacity={.7} />
    <AnimatedPath animatedProps={spoonKnob} fill={`url(#${id('steel')})`} stroke="#8C959B" strokeWidth={.5} />
    <AnimatedPath animatedProps={strainerHandle} stroke={`url(#${id('steel')})`} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    <AnimatedPath animatedProps={strainerDisc} fill="#DDE2E5" stroke="#9AA3A9" strokeWidth={.8} />
    <AnimatedPath animatedProps={strainerHoles} fill="#8E979D" />
    <AnimatedPath animatedProps={stream} fill={liquidFill} fillOpacity={.92} />
  </G>;
}

/**
 * A bar spoon stirring a drink built in the serving glass: it dips in and its back rides round the inside of the
 * glass. Ramp `swirl` 0 → STIR_RATE → 0 (the glass's own vortex follows swirl). surfaceY: the drink's surface (stage y).
 */
export function BarSpoonStir({ cocktail, swirl, clock, surfaceY }: { cocktail: Cocktail; swirl: SharedValue<number>; clock: SharedValue<number>; surfaceY: SharedValue<number> }) {
  const reduced = useReducedMotion();
  const id = useIds();
  const s = useMemo(() => servingOf(glassFrame(cocktail)), [cocktail]);
  const handY = Math.max(16, s.rim - 72);
  const spoon = () => {
    'worklet';
    const st = stirPose(s.cx, s.floor, (y: number) => radiusAt(s, y), kAt(s.floor, s.view), handY, swirl.value, clock.value, reduced);
    const r = radiusAt(s, surfaceY.value);
    const surf = surfaceY.value + r * kAt(surfaceY.value, s.view) * Math.sin(st.phase) * .6;
    return { g: spoonGeometry(st.bx, st.by, st.hx, st.hy, surf, st.phase, 1.4), st, show: st.amount > .01 };
  };
  const upper = useAnimatedProps(() => { const p = spoon(); return { d: p.show ? p.g.upper : NOTHING }; });
  const twist = useAnimatedProps(() => { const p = spoon(); return { d: p.show ? p.g.upper : NOTHING, strokeDashoffset: -p.st.phase * 1.6 }; });
  const lower = useAnimatedProps(() => { const p = spoon(); return { d: p.show ? p.g.lower : NOTHING }; });
  const bowl = useAnimatedProps(() => { const p = spoon(); return { d: p.show ? p.g.bowl : NOTHING, opacity: Math.sin(p.st.phase) < 0 ? .55 : .8 }; });
  const knob = useAnimatedProps(() => { const p = spoon(); return { d: p.show ? p.g.knob : NOTHING }; });
  const sunk = mixHex('#B9C0C5', s.liquid, .35);
  return <G>
    <Defs>
      <LinearGradient id={id('steel')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#9AA3A9" /><Stop offset=".45" stopColor="#F3F5F6" /><Stop offset="1" stopColor="#A9B1B6" />
      </LinearGradient>
    </Defs>
    <AnimatedPath animatedProps={lower} stroke={sunk} strokeOpacity={.9} strokeWidth={3} strokeLinecap="round" />
    <AnimatedPath animatedProps={bowl} fill={sunk} />
    <AnimatedPath animatedProps={upper} stroke={`url(#${id('steel')})`} strokeWidth={3} strokeLinecap="round" />
    <AnimatedPath animatedProps={twist} stroke="#8C959B" strokeWidth={3} strokeDasharray="1.2 1.6" strokeOpacity={.7} />
    <AnimatedPath animatedProps={knob} fill={`url(#${id('steel')})`} stroke="#8C959B" strokeWidth={.5} />
  </G>;
}

