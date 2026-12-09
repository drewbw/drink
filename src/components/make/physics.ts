/**
 * Small, deterministic physics for the make stage. Every function is a pure function of time (and is a worklet), so
 * the UI thread can call it each frame and a preview can render any single moment exactly. Units: stage units
 * (viewBox points) and seconds.
 */

/** Gravity in stage units per second squared. A 200-unit-tall glass is ~15 cm, so ~1300 u/s² reads as real gravity. */
/** Worklets can't see a module constant used only as a default parameter, so defaults below write 1300 out. Keep them equal. */
export const G = 1300;

/** Underdamped spring from `from` to `to`, released at t = 0 with velocity v0. ζ < 1 overshoots and settles. */
export function spring(t: number, from: number, to: number, { stiffness = 170, damping = 14, mass = 1, v0 = 0 } = {}) {
  'worklet';
  if (t <= 0) return from;
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  const x0 = from - to;
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const a = x0, b = (v0 + zeta * w0 * x0) / wd;
    return to + Math.exp(-zeta * w0 * t) * (a * Math.cos(wd * t) + b * Math.sin(wd * t));
  }
  const a = x0, b = v0 + w0 * x0;
  return to + Math.exp(-w0 * t) * (a + b * t);
}

/** A damped oscillation that starts at amplitude `amp` and dies away: for wobbles, sloshes and settling rocks. */
export function ring(t: number, amp: number, freq = 2.2, decay = 2.4, phase = 0) {
  'worklet';
  if (t <= 0) return 0;
  return amp * Math.exp(-decay * t) * Math.sin(2 * Math.PI * freq * t + phase);
}

/**
 * A body dropped from y0 (with downward velocity v0) onto a floor, bouncing with restitution e. Returns its y and
 * velocity at time t. Each bounce is solved exactly, so it's cheap and stable.
 */
export function drop(t: number, y0: number, floor: number, { v0 = 0, g = 1300, e = .35, minV = 40 } = {}) {
  'worklet';
  let y = y0, v = v0, time = t;
  for (let bounce = 0; bounce < 8; bounce++) {
    // Time to hit the floor: y + v t + g t²/2 = floor.
    const dist = floor - y;
    const hit = (-v + Math.sqrt(v * v + 2 * g * Math.max(0, dist))) / g;
    if (time < hit) return { y: y + v * time + .5 * g * time * time, v: v + g * time, landed: bounce > 0 };
    time -= hit;
    const impact = v + g * hit;
    v = -impact * e;
    y = floor;
    if (Math.abs(v) < minV) return { y: floor, v: 0, landed: true };
  }
  return { y: floor, v: 0, landed: true };
}

/**
 * Something falling into a liquid: free fall to the surface, a sharp slow-down on impact (drag), then it bobs to its
 * floating depth `rest` under buoyancy. Ice cubes, garnish, a big cube. Returns y.
 */
export function plunge(t: number, y0: number, surface: number, rest: number, { g = 1300, drag = 9, bob = 2.6 } = {}) {
  'worklet';
  const fallTime = Math.sqrt(2 * Math.max(0, surface - y0) / g);
  if (t < fallTime) return y0 + .5 * g * t * t;
  const s = t - fallTime;
  const vIn = g * fallTime;
  // Overshoot below the floating depth, then a damped bob back up to it.
  const depth = Math.min(80, vIn / drag);
  const target = rest;
  const peak = surface + depth;
  return target + (peak - target) * Math.exp(-bob * s) * Math.cos(Math.min(Math.PI * 6, s * 7.5)) * (s < .12 ? s / .12 : 1)
    + (surface - target) * (s < .12 ? 1 - s / .12 : 0);
}

/** A falling liquid stream from a spout: point on the parabola `u` (0..1) of the way down, given exit speed and angle. */
export function streamPoint(u: number, x0: number, y0: number, vx: number, vy: number, yEnd: number, g = 1300) {
  'worklet';
  // Solve for the time the stream reaches yEnd, then sample along it.
  const tEnd = (-vy + Math.sqrt(vy * vy + 2 * g * Math.max(0, yEnd - y0))) / g;
  const t = tEnd * u;
  return { x: x0 + vx * t, y: y0 + vy * t + .5 * g * t * t, t, tEnd };
}

/** A ballistic droplet / splash particle launched at t = 0. Returns position, or null once it has fallen past `kill`. */
export function particle(t: number, x0: number, y0: number, vx: number, vy: number, kill: number, g = 1300) {
  'worklet';
  const x = x0 + vx * t, y = y0 + vy * t + .5 * g * t * t;
  return y > kill ? null : { x, y };
}

/** Stable pseudo-random in 0..1 from a seed: the same seed always gives the same "random" layout. */
export function rand(seed: number) {
  'worklet';
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Smooth, cheap 1D noise in -1..1 for organic wobble (hand tremor, flame flicker, stream jitter). */
export function noise(x: number, seed = 0) {
  'worklet';
  const i = Math.floor(x), f = x - i;
  const a = rand(i + seed * 57.3) * 2 - 1, b = rand(i + 1 + seed * 57.3) * 2 - 1;
  const u = f * f * (3 - 2 * f);
  return a + (b - a) * u;
}

export const clamp = (x: number, a = 0, b = 1) => { 'worklet'; return Math.min(b, Math.max(a, x)); };
/** 0..1 progress of t through the window [start, end]. */
export const window01 = (t: number, start: number, end: number) => { 'worklet'; return clamp((t - start) / Math.max(1e-6, end - start)); };
export const easeInOut = (x: number) => { 'worklet'; return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
export const easeOut = (x: number) => { 'worklet'; return 1 - Math.pow(1 - x, 3); };

/**
 * How far to lift a tipped tool so none of its outline (local points, widened by `widen`, placed at (ox, oy) turned by
 * cos c / sin s and scaled by `sc`) dips below the serving glass's rim anywhere over its mouth.
 */
export function rimClearance(poly: number[], widen: number, ox: number, oy: number, c: number, s: number, sc: number, targetX: number, rim: number, rimHalf: number) {
  'worklet';
  let lift = 0;
  const n = poly.length / 2;
  // Corners and points along each edge, so an edge can't cut across the mouth between two corners clear of it.
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    for (let q = 0; q < 4; q++) {
      const u = q / 4;
      const x = (poly[i * 2] + (poly[j * 2] - poly[i * 2]) * u) * widen * sc, y = (poly[i * 2 + 1] + (poly[j * 2 + 1] - poly[i * 2 + 1]) * u) * sc;
      const wx = ox + x * c - y * s, wy = oy + x * s + y * c;
      if (wx > targetX - rimHalf - 10 && wx < targetX + rimHalf + 10) lift = Math.max(lift, wy - (rim - 14));
    }
  }
  return lift;
}

/**
 * The path to draw when there's nothing to draw. Never use 'M0,0' or '' for that: a shape with no size has an empty
 * bounding box, and Android's SVG renderer builds a radial gradient over it with radius 0, which throws and crashes the
 * app. This is a 1-unit square far outside every viewBox: it has a size, and it's never seen.
 */
export const NOTHING = 'M-999,-999h1v1h-1Z';

// ---------- sloshing ----------
//
// A drink's surface is modelled as the damped sloshing modes of a liquid in an upright vessel: the first
// antisymmetric mode (the whole surface tilting, two components: side to side and front to back) and the second
// (a saddle, high at two opposite walls). Each event that disturbs the drink (a pour's momentum, ice or garnish
// landing, the glass being knocked or lifted, a stir) is an impulse; the surface is the sum of the decaying responses,
// in closed form, so any frame is a pure function of time.

/** Kick record layout: [step ms, mode-1 x, mode-1 z, mode-2 cos, mode-2 sin, ripple]; amplitudes are peak surface slopes. */
export const KICK = 6;
/** Indices into a slosh state (see sloshState). */
export const SL = {
  /** Mode 1 slope (rim rise / radius) side to side (+: the right side drops) and front to back (+: the front drops). */
  X: 0, Z: 1,
  /** Their rates (1/s). */
  VX: 2, VZ: 3,
  /** Mode 2 (cos 2a and sin 2a parts). */
  C2: 4, S2: 5,
  /** Envelope of the motion (slope units), the wet film left on the wall above the surface, ripple energy 0..~1.5. */
  E: 6, FILM: 7, RIPPLE: 8,
  /** Mode 1's angular frequency (rad/s) and decay rate (1/s), for lagging things that ride the surface. */
  W: 9, DECAY: 10,
  /** The stirring vortex: its angular speed (rad/s) and the angle it has turned through (rad). */
  SPIN_W: 11, SPIN: 12,
  /** The last big impact: its age (s, < 0 none), strength, and where across the surface (-1..1). */
  HIT_AGE: 13, HIT_P: 14, HIT_X: 15,
  N: 16,
} as const;

/**
 * First-mode angular frequency (rad/s) of liquid in an upright vessel of radius R and depth h (stage units; one unit is
 * about .75 mm): ω² = g ξ / R · tanh(ξ h / R). ξ = 1.841 for the first mode, 3.054 for the second. Slowed a touch to read.
 */
export function sloshOmega(R: number, h: number, xi: number) {
  'worklet';
  const Rm = Math.max(6, R) * .00075, hm = Math.max(1.5, h) * .00075;
  return Math.sqrt(9.81 * xi / Rm * Math.tanh(xi * hm / Rm)) * .72;
}

/**
 * The sum of kicks at step time tMs, for modes with angular frequencies w1, w2 and damping ratios z1, z2, written into
 * out (SL layout: X, Z, VX, VZ, C2, S2, E, FILM, RIPPLE, HIT_*). Each kick's mode-1 response is p·e^(−σs)·sin(ω_d s).
 */
export function kickSum(kicks: number[], tMs: number, w1: number, z1: number, w2: number, z2: number, out: number[]) {
  'worklet';
  const s1 = z1 * w1, d1 = w1 * Math.sqrt(1 - z1 * z1), s2 = z2 * w2, d2 = w2 * Math.sqrt(1 - z2 * z2);
  let x = 0, z = 0, vx = 0, vz = 0, c2 = 0, sn2 = 0, e = 0, film = 0, rip = 0;
  let hitAge = -1, hitP = 0, hitX = 0;
  for (let i = 0; i < kicks.length; i += KICK) {
    const s = (tMs - kicks[i]) / 1000;
    if (s <= 0) break;
    if (s * s1 > 7 && s > 4) continue;
    const px = kicks[i + 1], pz = kicks[i + 2], mag = Math.sqrt(px * px + pz * pz);
    const ex = Math.exp(-s1 * s), sn = Math.sin(d1 * s), cs = Math.cos(d1 * s);
    x += px * ex * sn; z += pz * ex * sn;
    const dv = ex * (d1 * cs - s1 * sn);
    vx += px * dv; vz += pz * dv;
    const ex2 = Math.exp(-s2 * s) * Math.sin(d2 * s);
    c2 += kicks[i + 3] * ex2; sn2 += kicks[i + 4] * ex2;
    e += mag * ex;
    // Liquid thrown up the wall drains back far slower than the slosh dies.
    film += mag * (1 - Math.exp(-s / .1)) * Math.exp(-s / 1.5);
    rip += kicks[i + 5] * Math.exp(-s / .55);
    if (mag > .085 && s < .9) { hitAge = s; hitP = mag; hitX = mag > 0 ? -px / mag : 0; }
  }
  out[SL.X] = x; out[SL.Z] = z; out[SL.VX] = vx; out[SL.VZ] = vz; out[SL.C2] = c2; out[SL.S2] = sn2;
  out[SL.E] = e; out[SL.FILM] = film; out[SL.RIPPLE] = rip; out[SL.HIT_AGE] = hitAge; out[SL.HIT_P] = hitP; out[SL.HIT_X] = hitX;
  return out;
}

/**
 * A stirring vortex from stir segments [start ms, end ms, rate (rad/s), ...]: the spoon spins the drink up over ~.45 s,
 * and once it stops the spin decays with the drink's angular momentum (~1.7 s). Returns [ω, angle].
 */
export function vortexAt(stirs: number[], tMs: number) {
  'worklet';
  let w = 0, th = 0;
  const up = .45, down = 1.7;
  for (let i = 0; i < stirs.length; i += 3) {
    const t0 = stirs[i] / 1000, t1 = stirs[i + 1] / 1000, R = stirs[i + 2], t = tMs / 1000;
    if (t <= t0) continue;
    const sOn = Math.min(t, t1) - t0;
    const wOn = R * (1 - Math.exp(-sOn / up));
    const thOn = R * (sOn - up * (1 - Math.exp(-sOn / up)));
    if (t <= t1) { w += wOn; th += thOn; continue; }
    const s = t - t1, k = Math.exp(-s / down);
    w += wOn * k; th += thOn + wOn * down * (1 - k);
  }
  return [w, th];
}

/**
 * A steady stream of kicks (a pour landing, a swizzle) running since t = 0: one every dtMs, each of strength amp in a
 * pseudo-random direction (biased towards angle `bias` with spread), added into out (SL layout) for modes w1 / w2.
 * Only the last few seconds matter, so it stays cheap however long it has run.
 */
export function kickStream(tMs: number, dtMs: number, amp: number, rip: number, bias: number, spread: number, seed: number, w1: number, z1: number, w2: number, z2: number, out: number[]) {
  'worklet';
  if (amp <= 0 || tMs <= 0) return out;
  const s1 = z1 * w1, d1 = w1 * Math.sqrt(1 - z1 * z1), s2 = z2 * w2, d2 = w2 * Math.sqrt(1 - z2 * z2);
  const span = Math.min(tMs, Math.max(1500, 5000 / Math.max(.3, s1)));
  const j0 = Math.max(0, Math.ceil((tMs - span) / dtMs)), j1 = Math.floor(tMs / dtMs);
  for (let j = j0; j <= j1; j++) {
    const s = (tMs - j * dtMs) / 1000;
    if (s <= 0) continue;
    const ang = bias + (rand(j * 7.13 + seed) - .5) * 2 * spread, p = amp * (.6 + .8 * rand(j * 3.7 + seed + 1));
    const ex = Math.exp(-s1 * s), sn = Math.sin(d1 * s), cs = Math.cos(d1 * s);
    const px = p * Math.cos(ang), pz = p * Math.sin(ang);
    out[SL.X] += px * ex * sn; out[SL.Z] += pz * ex * sn;
    const dv = ex * (d1 * cs - s1 * sn);
    out[SL.VX] += px * dv; out[SL.VZ] += pz * dv;
    const ex2 = Math.exp(-s2 * s) * Math.sin(d2 * s) * .6;
    out[SL.C2] += p * Math.cos(2 * ang) * ex2; out[SL.S2] += p * Math.sin(2 * ang) * ex2;
    out[SL.E] += p * ex;
    out[SL.FILM] += p * .5 * (1 - Math.exp(-s / .1)) * Math.exp(-s / 1.5);
    out[SL.RIPPLE] += rip * Math.exp(-s / .55) * dtMs / 550;
  }
  return out;
}
