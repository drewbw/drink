import { Component, useEffect, useId, useMemo, type ErrorInfo, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { ClipPath, Defs, Ellipse, G, Path, Rect } from 'react-native-svg';
import Reanimated, {
  useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, type SharedValue,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import type { Cocktail } from '../../lib/cocktails';
import { doneState, scenesFor } from '../../lib/makeScenes';
import { useReducedMotion } from '../../lib/motionPreferences';
import { MY_BAR_ITEMS } from '../../lib/myBar';
import { CocktailGlass, garnishSpots, glassFrame, type GlassFrame } from '../CocktailGlass';
import { EggCrack, GarnishPrep, IceScoop, planGarnishPrep, SugarCube, type PrepPlan } from './Props';
import { GLASS_X, STAGE_H, STAGE_W, SURFACE_Y, type Action, type Beat, type GlassLive, type GlassState, type Pour, type Scene, type ToolLive, type ToolState } from './contract';
import { Chill, CutPeel, Dust, Express, Flame, glassTarget, Muddle, RimSalt, Rinse, rinsePose, Squeeze, Steam, Swizzle, type Target } from './Effects';
import { BarSpoonStir, MixingGlass, mixingGlassMouth, mixingGlassTarget, STIR_RATE } from './MixingGlass';
import { clamp, easeOut, kickStream, kickSum, noise, rand, ring, SL, sloshOmega, vortexAt, window01 } from './physics';
import { MIX_CREAM, MIX_HEAVY, MIX_LIGHT, MIX_MEDIUM } from './contract';
import { PourAction, planPours, pourFlow, tint, type PourTarget } from './Pour';
import { Blender, Shaker, toolMouth } from './Shaker';

/**
 * The guided "Let's make it" stage: the serving glass, the tool beside it (shaker, mixing glass, blender), the
 * bottles pouring and the one-off effects, choreographed step by step from the recipe's scenes (lib/makeScenes).
 *
 * Each step is planned once on the JS thread into a timeline (when the tool walks in, when each pour, ice drop,
 * shake, stir or strain plays, and how every glass and tool value moves). On the UI thread one step clock (ms since
 * the step started, animated linearly over the plan) drives everything: every frame is a pure function of that clock,
 * plus the stage clock for idle life (bubbles, slosh). Going back replays the step from its start; jumping snaps to
 * the step's end; tapping the stage replays the current step.
 */

type ToolKind = Exclude<ToolState['tool'], null>;
const PI = Math.PI, TAU = 2 * Math.PI;
type Fruit = 'orange' | 'lemon' | 'lime' | 'grapefruit';

const G_KEYS = ['fill', 'ice', 'rim', 'garnish', 'foam', 'under', 'over', 'fizz', 'frost', 'muddled', 'heat'] as const;
type GKey = typeof G_KEYS[number];
const T_KEYS = ['fill', 'ice', 'muddled', 'frost'] as const;
type TKey = typeof T_KEYS[number] | 'enter' | 'energy' | 'tilt' | 'lid' | 'swirl';

/**
 * A value over the step, as keyframes [x0, v0, x1, v1, ...] against a driver: 0 = the step clock (ms), 1 = how much of
 * the glass's pours (and strain) have landed (0..1), 2 = how much of the tool's pours have landed, 3 = how much of the
 * spoon-floated pours have landed, 4 = how much the tool has drained in a strain. Eased between keys unless `lin`.
 */
type Track = { by: 0 | 1 | 2 | 3 | 4; k: number[]; lin?: boolean };
/** One beat's pour (one bottle): `hidden` when it's squeezed from the fruit (the squeeze effect shows it), `layer` when it sinks as a layer. */
type PourPhase = { pours: Pour[]; s: number; len: number; total: number; spoon: number[] | null; hidden: boolean; layer: boolean };
type FxSpec =
  | { kind: 'chill' | 'swizzle' | 'steam'; s: number; len: number; strength?: number }
  | { kind: 'rim'; s: number; len: number; sugar: boolean; fruit: 'lime' | 'lemon' | 'orange' }
  | { kind: 'muddle'; s: number; len: number; inTool: ToolKind | null; juice: string; mash: string; muddle: 'herb' | 'fruit' | 'sugar' }
  | { kind: 'express'; s: number; len: number; fruit: Fruit; finish: 'drop' | 'perch' | 'discard' }
  | { kind: 'dust'; s: number; len: number; spice: 'nutmeg' | 'cinnamon' | 'cocoa' }
  | { kind: 'flame'; s: number; len: number; mode: 'peel' | 'surface'; fruit: Fruit }
  | { kind: 'rinse'; s: number; len: number; colour: string }
  | { kind: 'cut'; s: number; len: number; fruit: Fruit }
  /** `flow` [start, end] ms (within the effect) the juice runs; `at`: over the glass, the tool, or into a jigger on the side. */
  | { kind: 'squeeze'; s: number; len: number; flow: [number, number]; at: 'glass' | 'tool' | 'side'; fruit: Fruit }
  /** The garnish cut, slapped or speared on the bench and carried to the glass (see Props.planGarnishPrep). */
  | { kind: 'garnishPrep'; s: number; len: number; plan: PrepPlan }
  /** Ice scooped (or one big cube on tongs) into the glass or tool; `at` [start, end] ms (within the effect) the cubes leave. */
  | { kind: 'ice'; s: number; len: number; into: 'glass' | 'tool'; big: boolean; crushed: boolean; at: [number, number] }
  /** An egg cracked on the rim and its white let fall in; `flow` [start, end] ms within the effect. */
  | { kind: 'egg'; s: number; len: number; into: 'glass' | 'tool'; flow: [number, number] }
  /** A sugar cube dropped into the empty glass, then soaked by the bitters dashed on it (`soak` ms within the effect). */
  | { kind: 'cube'; s: number; len: number; soak: [number, number] };

export type StagePlan = {
  index: number; done: boolean; action: Action;
  /** What the stage shows, for VoiceOver / TalkBack. */
  label: string;
  /** Milliseconds the step takes to play; after that it idles in its end state. */
  D: number;
  from: Scene['from']; to: Scene['to'];
  kind: ToolKind | null;
  /** The colour of what's in the tool. */
  colour: string;
  /** The step's pours, one phase per beat (bottle), in the order they play. */
  glassPours: PourPhase[]; toolPours: PourPhase[];
  /** When the tool is both filled and strained in one step: its fill [before, full, after], driven by both. */
  toolFill: [number, number, number] | null;
  strain: { k: number[]; share: number; len: number } | null;
  g: Partial<Record<GKey, Track>>;
  t: Partial<Record<TKey, Track>>;
  /** Extra energy in the drink (ice dropping in, swizzling), on the step clock. */
  agitation: number[] | null;
  /** The bar spoon stirring in the serving glass (swirl, 0..STIR_RATE), on the step clock. */
  spoon: number[] | null;
  /** The ice dropping into a drink that already has liquid in it: impacts slosh it. */
  iceAg: number[] | null;
  fx: FxSpec[];
  rinse: { s: number; len: number } | null;
  /** The glass lifted out of the freezer and set down. */
  lift: { s: number; len: number } | null;
  celebrate: boolean;
  /** The drink's colour through the step: the mixes it passes through, keyed by how much has landed (see Tint). */
  gTint: { colours: string[]; k: number[] };
  /** The tool's colour: [before, after] its pours, keyed by how much of them has landed. */
  tTint: { colours: string[]; k: number[] };
  /** Pours landing in a drink that already has liquid in it: each drives a plume of its own colour into the body (see Mixing). */
  plumes: Plume[];
  /** The step's beats as played: what each does and when (step ms), for tests and the reader. */
  beats: { action: Action; s: number; e: number }[];
  /** What sets the drink (and the tool's contents) sloshing while the step is shown: see planSlosh. */
  slosh: SloshPlan;
  /** The moment (step ms) the step is shown at, as a still, and the beat it shows: see keyFrame. */
  key: number; keyAction: Action;
};
/** One incoming pour mixing into the drink: its colour and kind (contract MIX_*), when it lands (step ms) and how strongly. */
/** `base`: how full the glass was (fill units) when it started landing. */
type Plume = { colour: string; kind: number; alpha: number; s: number; e: number; str: number; base: number; fromTool?: boolean };

/**
 * The body of a drink only takes on the mixed colour as the incoming liquid disperses: its colour follows how much has
 * landed through this lag (step ms back, weights), so it converges a second or so after the flow stops, while the
 * plumes show the new liquid on its way in.
 */
const LAG_MS = [0, 200, 450, 800, 1200, 1650];
const LAG_W = [.08, .17, .25, .22, .17, .11];
/** How long after the last pour lands the lagged colour has fully caught up. */
const LAG_END = 1700;

// ---------- worklet helpers ----------

/** Keyframes [x0, v0, x1, v1, ...] at x. */
function evalK(k: number[], x: number, lin = false) {
  'worklet';
  if (x <= k[0]) return k[1];
  for (let i = 2; i < k.length; i += 2) {
    if (x <= k[i]) {
      const u = (x - k[i - 2]) / Math.max(1e-6, k[i] - k[i - 2]);
      const e = lin ? u : u * u * (3 - 2 * u);
      return k[i - 1] + (k[i + 1] - k[i - 1]) * e;
    }
  }
  return k[k.length - 1];
}

type StageState = {
  fill: number; ice: number; rim: number; garnish: number; foam: number; under: number; over: number; fizz: number; frost: number; muddled: number; heat: number;
  agitation: number; swirl: number; spoon: number; surf: number; pl: number[];
  tFill: number; tIce: number; tMuddled: number; tFrost: number; enter: number; energy: number; tilt: number; lid: number; tSwirl: number; tSurf: number;
  gTint: number; tTint: number;
};

/** The tool's liquid surface (stage y) when holding `fill`, for pours landing in it. */
function toolSurface(kind: ToolKind | null, fill: number, ice: number) {
  'worklet';
  const f = clamp(fill, 0, 1.2);
  if (kind === 'mixingGlass') return 226 - 58 * f;
  if (kind === 'blender') return 248 + .86 * (-60 - 68 * f * (1 + .25 * clamp(ice)));
  return 236 - 52 * Math.min(1.5, f * (1 + .3 * clamp(ice)));
}

/** How much of the glass's pours (and strain) [0] and the tool's pours [1] have landed at step time t: 0..1 each. */
/** One phase's pour at its own time tl: what's landed (share units) and the flow now. Cheap outside its window. */
function phaseFlow(ph: PourPhase, tl: number) {
  'worklet';
  if (tl <= 0) return { poured: 0, flow: 0 };
  if (tl > ph.len + 900) return { poured: ph.total, flow: 0 };
  return pourFlow(ph.pours, ph.len, tl);
}
/** How much of the tool's pours have landed at step time t: 0..1. */
function toolProgress(plan: StagePlan, t: number) {
  'worklet';
  let poured = 0, total = 0, win = 0;
  const n = plan.toolPours.length;
  for (let i = 0; i < n; i++) { const ph = plan.toolPours[i]; poured += phaseFlow(ph, t - ph.s).poured; total += ph.total; win += window01(t, ph.s, ph.s + ph.len); }
  return total > 0 ? clamp(poured / total) : n > 0 ? win / n : 0;
}
function progressAt(plan: StagePlan, t: number) {
  'worklet';
  let gPoured = 0, gTotal = 0, strainShare = 0, strainLag = 0;
  for (let i = 0; i < plan.glassPours.length; i++) { const ph = plan.glassPours[i]; gPoured += phaseFlow(ph, t - ph.s).poured; gTotal += ph.total; }
  const sn = plan.strain;
  if (sn) { strainShare = sn.share; strainLag = evalK(sn.k, t - 250, true); }
  const total = strainShare + gTotal;
  const g = total > 0 ? clamp((strainShare * strainLag + gPoured) / total) : 0;
  return [g, toolProgress(plan, t)];
}
/** The lagged progress (see LAG_MS) that the drink's colour follows. */
function lagged(plan: StagePlan, t: number) {
  'worklet';
  let g = 0, tool = 0;
  for (let i = 0; i < LAG_MS.length; i++) { const p = progressAt(plan, t - LAG_MS[i]); g += p[0] * LAG_W[i]; tool += p[1] * LAG_W[i]; }
  return [g, tool];
}

/** Everything on stage at step time t (ms): a pure function of the plan and t. */
function stateAt(plan: StagePlan, t: number, surfaceAt: (fill: number) => number): StageState {
  'worklet';
  // ----- how far the pours have got -----
  let gPoured = 0, gTotal = 0, flowAg = 0, spoonSum = 0, spoonN = 0;
  for (let i = 0; i < plan.glassPours.length; i++) {
    const gp = plan.glassPours[i];
    const tl = t - gp.s;
    const f = phaseFlow(gp, tl);
    gPoured += f.poured; gTotal += gp.total;
    // The drink keeps moving a while after each pour lands.
    if (tl > 0 && tl < gp.len + 1600) {
      const f2 = phaseFlow(gp, tl - 260).flow, f3 = phaseFlow(gp, tl - 620).flow;
      flowAg = Math.max(flowAg, f.flow, f2 * .7, f3 * .4);
    }
    if (gp.spoon) { spoonSum += window01(tl, gp.spoon[0] + 250, gp.spoon[1] + 250); spoonN++; }
  }
  let strainNow = 0, strainLag = 0, strainAg = 0, strainShare = 0;
  const sn = plan.strain;
  if (sn) {
    strainShare = sn.share;
    strainNow = evalK(sn.k, t, true);
    // The stream takes about a quarter of a second to fall into the glass.
    strainLag = evalK(sn.k, t - 250, true);
    strainAg = clamp((strainLag - evalK(sn.k, t - 450, true)) / 200 * sn.len * .9);
  }
  const total = strainShare + gTotal;
  const gProg = total > 0 ? clamp((strainShare * strainLag + gPoured) / total) : 0;
  const spoonP = spoonN > 0 ? spoonSum / spoonN : gProg;
  const tProg = toolProgress(plan, t);
  const drive = (tr: Track) => {
    'worklet';
    const x = tr.by === 0 ? t : tr.by === 1 ? gProg : tr.by === 2 ? tProg : tr.by === 3 ? spoonP : strainNow;
    return evalK(tr.k, x, tr.lin);
  };
  const gv = (key: GKey) => { 'worklet'; const tr = plan.g[key]; return tr ? drive(tr) : plan.to.glass[key]; };
  const tv = (key: TKey, rest: number) => { 'worklet'; const tr = plan.t[key]; return tr ? drive(tr) : rest; };

  const fill = gv('fill');
  // ----- energy in the drink -----
  let agitation = Math.max(flowAg * .95, strainAg);
  if (plan.agitation) agitation = Math.max(agitation, evalK(plan.agitation, t));
  if (plan.iceAg && fill > .02) {
    const [a, b] = plan.iceAg;
    agitation = Math.max(agitation, .75 * window01(t, a + 250, a + 450) * (1 - window01(t, b - 300, b + 900)));
  }
  const spoon = plan.spoon ? evalK(plan.spoon, t) : 0;
  if (spoon > 0) agitation = Math.max(agitation, .22 * spoon / STIR_RATE);
  if (plan.celebrate) agitation = Math.max(agitation, t > 560 ? .9 * Math.exp(-(t - 560) / 520) : 0);

  const kind = plan.kind;
  const tf = plan.toolFill;
  const tFill = tf ? clamp(tf[0] + (tf[1] - tf[0]) * tProg - (tf[1] - tf[2]) * strainNow, 0, 1.2) : tv('fill', plan.to.tool.fill), tIce = tv('ice', plan.to.tool.ice);
  const lag = lagged(plan, t);
  // When what's pouring in swamps what was there (coffee onto a spoon of syrup), the body simply is the new liquid:
  // the lag only holds back the colour while the drink already in the glass dominates.
  let base = plan.from.glass.fill;
  for (let i = 0; i < plan.plumes.length; i++) if (t >= plan.plumes[i].s) base = plan.plumes[i].base;
  const fresh = fill > .01 ? clamp((fill - base) / fill) : 0;
  const swamp = clamp((fresh - .6) / .32);
  const gLag = lag[0] + (gProg - lag[0]) * swamp * swamp * (3 - 2 * swamp);
  const pl: number[] = [];
  for (let i = 0; i < plan.plumes.length; i++) {
    const q = plan.plumes[i];
    pl.push((t - q.s) / 1000, t > q.e ? (t - q.e) / 1000 : -1, q.str);
  }
  return {
    fill, ice: gv('ice'), rim: gv('rim'), garnish: gv('garnish'), foam: gv('foam'), under: gv('under'), over: gv('over'),
    fizz: gv('fizz'), frost: gv('frost'), muddled: gv('muddled'), heat: gv('heat'),
    agitation: Math.min(1.5, agitation), swirl: spoon * .6, spoon, surf: surfaceAt(fill),
    tFill, tIce, tMuddled: tv('muddled', plan.to.tool.muddled), tFrost: tv('frost', plan.to.tool.frost),
    enter: tv('enter', plan.to.tool.tool ? 1 : 0), energy: tv('energy', 0), tilt: tv('tilt', 0), lid: tv('lid', 0),
    tSwirl: tv('swirl', 0),
    tSurf: toolSurface(kind, tFill, tIce),
    gTint: evalK(plan.gTint.k, gLag, true), tTint: evalK(plan.tTint.k, lag[1], true), pl,
  };
}

/** How the serving glass itself moves: rolled and tipped for a rinse; a little hop and settle when the drink is done. */
function glassPose(plan: StagePlan, t: number) {
  'worklet';
  if (plan.rinse && t > plan.rinse.s && t < plan.rinse.s + plan.rinse.len) {
    const p = rinsePose(t - plan.rinse.s, plan.rinse.len);
    return { dy: p.dy, angle: p.angle, scale: 1 };
  }
  const lf = plan.lift;
  if (lf && t > lf.s && t < lf.s + lf.len + 900) {
    // Out of the freezer: lifted in, set down with a soft squash, and a settling wobble.
    const u = (t - lf.s) / lf.len;
    if (u < 1) { const up = Math.sin(Math.PI * Math.min(1, u * 1.15)); return { dy: -16 * up * (1 - .15 * u), angle: 2.2 * Math.sin(Math.PI * u) * (1 - u), scale: 1 }; }
    const s = (t - lf.s - lf.len) / 1000;
    return { dy: ring(s, 1.2, 3.4, 7), angle: 0, scale: 1 - ring(s, .01, 3.4, 7) };
  }
  if (plan.celebrate) {
    // Lifted a touch, as if raised to say cheers, then set down: it lands with a soft squash and the drink sloshes.
    const up = 340, down = 220;
    let dy = 0, scale = 1, angle = 0;
    if (t < up) { const u = easeOut(t / up); dy = -11 * u; scale = 1 + .035 * u; angle = -1.6 * Math.sin(Math.PI * t / up); }
    else if (t < up + down) { const u = (t - up) / down; dy = -11 * (1 - u * u); scale = 1 + .035 * (1 - u * u); }
    else { const s = (t - up - down) / 1000; dy = ring(s, 1.6, 3.2, 7); scale = 1 - ring(s, .012, 3.2, 7); }
    return { dy, angle, scale };
  }
  return { dy: 0, angle: 0, scale: 1 };
}

// ---------- planning (JS thread, once per recipe) ----------

const plainText = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'").toLowerCase();
const channels = (hex: string) => { const v = hex.replace('#', '').padEnd(6, '0'); return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) || 0); };
function blend(parts: { colour: string; w: number }[], fallback: string) {
  const total = parts.reduce((a, p) => a + p.w, 0);
  if (total <= 0) return fallback;
  const rgb = [0, 0, 0];
  for (const p of parts) channels(p.colour).forEach((c, i) => { rgb[i] += c * p.w / total; });
  return `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
}
const fruitIn = (text: string, fallback: Fruit): Fruit => (text.match(/grapefruit|lemon|lime|orange/)?.[0] as Fruit | undefined) ?? fallback;
const TOOL_NAME: Record<ToolKind, string> = { shaker: 'the shaker', mixingGlass: 'the mixing glass', blender: 'the blender' };
const COMMON = /^(Fresh|Freshly|Sugar|Simple|Rich|Soda|Sparkling|Tonic|Ginger|White|Dark|Black|Gold|Golden|Aged|Spiced|Dry|Sweet|Spicy|Double|Single|Pouring|Whipping|Hot|Cold|Chilled|Egg|Orange|Lime|Lemon|Grapefruit|Pineapple|Cranberry|Apple|Tomato|Coconut|Cream|Coffee|Espresso|Milk|Honey|Agave|Maple|Demerara|Blanco|Reposado|Cask|Vodka|Gin|Rum|Tequila|Whisky|Whiskey|Bourbon|Rye|Brandy|Cognac|Prosecco|Champagne|Water|Boiling|Saline|Cream|Strong|Cold|Crushed|Mint|Fresh)\b/;
/** An ingredient as said in a sentence: "Fresh lime juice" → "fresh lime juice", but "Campari" stays a name. */
const nameOf = (pour: Pour) => {
  const name = (pour.label ?? '').replace(/\s*\(.*?\)/g, '').split(/,| or /)[0].trim();
  return COMMON.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name;
};
function listOf(names: string[]) {
  const unique = [...new Set(names.filter(Boolean))];
  return unique.length <= 1 ? unique[0] ?? '' : `${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`;
}
/** Milliseconds a list of pours takes to play: bottles swing in, pour and leave one after another. */
const pourTime = (pours: Pour[]) => pours.reduce((a, p) => a + (p.style === 'dash' || p.style === 'drops' ? 1150 : p.style === 'spoon' ? 2300 : p.squeeze ? 2300 : Math.max(1500, 1250 + 1500 * clamp(p.share))), 250);
const sumShare = (pours: Pour[]) => pours.reduce((a, p) => a + p.share, 0);
/** The pause between one beat and the next: a breath between bottles, a little longer between different actions. */
const gapAfter = (a: Action, b: Action | undefined) => !b ? 0 : (a === b && (a === 'pour' || a === 'dash')) ? 140 : 260;
const SHAKE_MS = 2600, DRY_SHAKE_MS = 2300;
const POUR_BEATS = new Set<Action>(['pour', 'top', 'dash', 'float', 'layer']);

type Span = { action: Action; s: number; e: number };

/** Every step's plan, plus the finished drink (at index method.length). */
export function planStage(cocktail: Cocktail): StagePlan[] {
  const scenes = scenesFor(cocktail);
  const frame = glassFrame(cocktail);
  const spots = garnishSpots(cocktail);
  const plans: StagePlan[] = [];
  let toolMix: { colour: string; w: number }[] = [];
  let mixed = false, blended = false, lidOn = 0;
  // A peel expressed and thrown away: the glass stays ungarnished from then on, as the step says.
  let discarded = false;
  // A tool whose contents went into the glass by another pour (cream whisked in a jar, then floated from a jug) has left.
  let retired = false;
  const strainColour = (from: number) => {
    for (let j = from; j < scenes.length; j++) {
      const p = scenes[j].pours.find((q) => q.into === 'glass' && (scenes[j].action === 'strain' || scenes[j].beats.some((b) => b.action === 'strain' && b.pours.includes(q))));
      if (p) return p.colour;
    }
    return cocktail.liquid;
  };

  scenes.forEach((scene, i) => {
    const text = plainText(cocktail.method[i] ?? '');
    const action = scene.action;
    const from = { glass: { ...scene.from.glass }, tool: { ...scene.from.tool } };
    const to = { glass: { ...scene.to.glass }, tool: { ...scene.to.tool } };
    let beats: Beat[] = scene.beats.length ? scene.beats : [{ action, into: scene.into, pours: scene.pours, from: scene.from, to: scene.to, duration: scene.duration }];
    beats = beats.map((b) => ({ ...b, from: { glass: { ...b.from.glass }, tool: { ...b.from.tool } }, to: { glass: { ...b.to.glass }, tool: { ...b.to.tool } } }));
    const allBeats = (fn: (s: { glass: GlassState; tool: ToolState }) => void) => { fn(from); fn(to); for (const b of beats) { fn(b.from); fn(b.to); } };
    if (retired && from.tool.tool && from.tool.fill <= .001 && to.tool.fill <= .001) allBeats((s) => { s.tool = { ...s.tool, tool: null }; });
    else retired = false;
    if (from.tool.tool && !beats.some((b) => b.action === 'strain') && to.tool.fill <= .001 && from.tool.fill > .01 && !scene.pours.some((p) => p.into === 'tool') && scene.pours.some((p) => p.into === 'glass')) {
      // Its contents are what's being poured into the glass now: it steps aside, and the pour comes from a jug.
      to.tool = { ...from.tool, tool: null };
      for (const b of beats) { b.from.tool = { ...b.from.tool, fill: from.tool.fill }; b.to.tool = { ...b.to.tool, fill: from.tool.fill }; }
      beats[beats.length - 1].to.tool = { ...to.tool };
      retired = true;
    }
    const kind = (to.tool.tool ?? from.tool.tool) as ToolKind | null;
    if (!from.tool.tool) { toolMix = []; mixed = false; lidOn = 0; }
    // A blender's `frost` is how smooth the drink is: once blended it stays smooth.
    if (kind === 'blender' && blended) allBeats((s) => { s.tool.frost = 1; });
    if (beats.some((b) => b.action === 'express') && /discard|throw|set (it )?aside/.test(text) && from.glass.garnish === 0) discarded = true;
    if (discarded) allBeats((s) => { s.glass.garnish = 0; });

    const g: StagePlan['g'] = {}, tk: StagePlan['t'] = {};
    const fx: FxSpec[] = [];
    let cur = 0;
    const take = (len: number) => { const s = cur; cur += len; return [s, s + len] as const; };
    let agitation: number[] | null = null, spoon: number[] | null = null, iceAg: number[] | null = null;
    let rinse: StagePlan['rinse'] = null, lift: StagePlan['lift'] = null;
    let strain: StagePlan['strain'] = null;
    let strainPour: Pour | null = null;
    const glassPours: PourPhase[] = [], toolPours: PourPhase[] = [];
    const spans: Span[] = [];

    /** A value moving from v0 to v1 between s and e (step ms), after whatever it did earlier in the step. */
    const seg = <K extends string>(rec: Partial<Record<K, Track>>, key: K, s: number, e: number, v0: number, v1: number, lin = false) => {
      if (v0 === v1) return;
      const tr = rec[key];
      if (tr && tr.by !== 0) return;
      const last = tr ? tr.k[tr.k.length - 2] : -Infinity;
      const a = Math.max(s, last + 1), b = Math.max(e, a + 1);
      if (tr) tr.k.push(a, v0, b, v1); else rec[key] = { by: 0, k: [a, v0, b, v1], lin };
    };
    const keys = (list: number[] | null, add: number[]) => [...(list ?? []), ...add];

    // ----- the tool walks on or off -----
    if (!from.tool.tool && to.tool.tool) { tk.enter = { by: 0, k: [0, 0, 720, 1], lin: true }; cur = 480; }
    else if (from.tool.tool && !to.tool.tool) { tk.enter = { by: 0, k: [0, 1, 650, 0], lin: true }; cur = 200; }

    const lidOff = () => {
      if (!lidOn || kind === 'mixingGlass' || !kind) return;
      tk.lid = { by: 0, k: keys(tk.lid?.k ?? null, [cur, 1, cur + 380, 0]) }; cur += 420; lidOn = 0;
    };
    // Many bottles in one step: each still pours in full, just a touch brisker.
    const nPours = beats.filter((b) => POUR_BEATS.has(b.action) || (b.action === 'squeeze' && b.pours.length)).length;
    const brisk = nPours > 4 ? Math.max(.72, 4 / nPours) : 1;
    const phase = (list: Pour[], into: 'glass' | 'tool', layer: boolean, squeeze: boolean) => {
      if (into === 'tool') lidOff();
      const len = Math.round(pourTime(list) * brisk);
      const [s] = take(len);
      const slots = planPours(list, len);
      const spoonAt = list.findIndex((p) => p.style === 'spoon');
      // An egg (or its white) is cracked in over the rim, not poured from a jug.
      const egg = !squeeze && list.length === 1 && /\begg|aquafaba/i.test(list[0].label ?? '') && !/nog|liqueur|advocaat/i.test(list[0].label ?? '');
      const ph: PourPhase = { pours: list, s, len, total: sumShare(list), spoon: spoonAt >= 0 ? [slots[spoonAt].fs, slots[list.length - 1].fe] : null, hidden: squeeze || egg, layer };
      if (egg) fx.push({ kind: 'egg', s, len: len + 700, into, flow: [slots[0].fs + 250, slots[0].fe] });
      (into === 'glass' ? glassPours : toolPours).push(ph);
      if (into === 'tool') for (const p of list) toolMix.push({ colour: p.colour, w: Math.max(.02, p.share) });
      if (squeeze) fx.push({ kind: 'squeeze', s, len, flow: [slots[0].fs, slots[slots.length - 1].fe], at: into, fruit: fruitIn(list[0].label?.toLowerCase() ?? text, 'lime') });
      return [s + slots[0].fs, s + slots[slots.length - 1].fe + 300] as [number, number];
    };
    const glassIce = (b: Beat) => {
      if (b.to.glass.ice <= b.from.glass.ice) return false;
      // The scoop (or the tongs with one big cube) swings in first; the cubes leave it as the glass's ice starts.
      const big = frame.ice === 'big', lead = big ? 700 : 480;
      const [s0, e] = take(2750 + lead);
      const s = s0 + lead;
      if (frame.ice !== 'none') fx.push({ kind: 'ice', s: s0, len: lead + (big ? 900 : 2000), into: 'glass', big, crushed: frame.ice === 'crushed', at: big ? [lead + 250, lead + 300] : [lead, lead + 1350] });
      seg(g, 'ice', s, s + 2600, b.from.glass.ice, b.to.glass.ice, true);
      if (!iceAg) iceAg = [s, e];
      return true;
    };
    const toolIce = (b: Beat) => {
      if (b.to.tool.ice <= b.from.tool.ice || !kind) return false;
      lidOff();
      const lead = 420;
      const [s0] = take(1350 + lead);
      const s = s0 + lead;
      if (kind !== 'blender') fx.push({ kind: 'ice', s: s0, len: lead + 1500, into: 'tool', big: false, crushed: false, at: [lead, lead + 900] });
      seg(tk, 'ice', s, s + 1250, b.from.tool.ice, b.to.tool.ice, true);
      return true;
    };

    const playBeat = (b: Beat, j: number) => {
      const s0 = cur;
      const bf = b.from, bt = b.to;
      const gl = b.pours.filter((p) => p.into === 'glass'), tl = b.pours.filter((p) => p.into === 'tool');
      // Keys this beat's own choreography moves; anything else it changes eases across the beat.
      const own = new Set<string>();
      let win: [number, number] | null = null;
      switch (b.action) {
        case 'pour': case 'top': case 'dash': case 'layer': case 'squeeze': {
          const squeeze = b.action === 'squeeze';
          // "Put a sugar cube in the glass and soak it with bitters": the cube drops in first and the dashes stain it.
          if (b.action === 'dash' && gl.length && /sugar cube/.test(text) && bf.glass.fill < .02 && !fx.some((f) => f.kind === 'cube')) {
            const s = cur; take(800);
            fx.push({ kind: 'cube', s, len: 60000, soak: [800 + 350, 800 + Math.round(pourTime(gl) * brisk)] });
          }
          if (tl.length) win = phase(tl, 'tool', false, squeeze);
          if (gl.length) win = phase(gl, 'glass', b.action === 'layer', squeeze);
          if (squeeze && !b.pours.length) {
            // Squeezed on the side, into a jigger, for later.
            const [s, e] = take(2300);
            // "Squeeze a wedge over the top and drop it in" goes straight over the drink; otherwise into a jigger.
            const over = /squeez[^.;]*\b(over|into) (the )?(top|drink|glass|it)\b/.test(text) && bf.glass.fill > .02;
            fx.push({ kind: 'squeeze', s, len: e - s, flow: [500, 1800], at: over ? 'glass' : 'side', fruit: fruitIn(text, 'lime') });
          }
          // A layer left to settle: the drink holds still while it sinks and spreads.
          if (!b.pours.length && !squeeze) take(b.action === 'layer' ? 1800 : 900);
          break;
        }
        case 'ice': {
          if (b.into === 'tool' && kind) { if (toolIce(b)) own.add('t.ice'); else take(900); }
          else if (glassIce(b)) own.add('g.ice'); else take(900);
          break;
        }
        case 'chill': {
          if (glassIce(b)) own.add('g.ice');
          const frosts = bt.glass.frost !== bf.glass.frost;
          const main = take(frosts && !own.has('g.ice') ? 2300 : 1500);
          const L = main[1] - main[0];
          fx.push({ kind: 'chill', s: main[0], len: L });
          // Out of the freezer: the glass is lifted out and set down, and frosts over as the cold air meets it.
          if (frosts && /freezer|fridge/.test(text) && !own.has('g.ice') && !lift) lift = { s: main[0], len: Math.min(1100, L * .5) };
          if (frosts) { seg(g, 'frost', main[0] + 200, main[1] - 300, bf.glass.frost, bt.glass.frost); own.add('g.frost'); }
          break;
        }
        case 'rim': {
          const main = take(3000);
          const L = main[1] - main[0];
          const rimIng = cocktail.ingredients.find((x) => /rim/i.test(x.amount + ' ' + x.name));
          fx.push({ kind: 'rim', s: main[0], len: L, sugar: /sugar/i.test((rimIng?.name ?? '') + ' ' + text) && !/salt/.test(text), fruit: (text.match(/lemon|orange|lime/)?.[0] as 'lime' | 'lemon' | 'orange' | undefined) ?? 'lime' });
          seg(g, 'rim', main[0] + .6 * L, main[0] + .95 * L, bf.glass.rim, bt.glass.rim); own.add('g.rim');
          break;
        }
        case 'muddle': {
          const inTool = b.into === 'tool' && kind ? kind : null;
          let s = cur;
          if (!inTool && bf.glass.muddled < .45) { s = cur + 1000; cur = s; }
          const main = take(2400);
          const L = main[1] - main[0];
          const herb = /mint|basil|leaves|leaf|herb|sage|rosemary|thyme|shiso|tarragon|coriander|cilantro/.test(text);
          const fruitIng = cocktail.ingredients.find((x) => x.key && text.includes(plainText(x.name).split(/[ ,(]/).filter((w) => w.length > 3)[0] ?? '\u0000') && !/juice|syrup/.test(plainText(x.name)));
          const sugar = !herb && /sugar/.test(text) && !fruitIng;
          const tint = fruitIng?.key ? MY_BAR_ITEMS.get(fruitIng.key)?.tint : undefined;
          const juice = /lime/.test(text) ? '#C9DE7A' : /lemon/.test(text) ? '#F3E48A' : tint ?? cocktail.liquid;
          fx.push({ kind: 'muddle', s: main[0], len: L, inTool, juice, mash: herb ? '#4F9A3C' : sugar ? '#F4EEDF' : tint ?? juice, muddle: herb ? 'herb' : sugar ? 'sugar' : 'fruit' });
          if (inTool) { seg(tk, 'muddled', main[0] + .14 * L, main[0] + .86 * L, bf.tool.muddled, bt.tool.muddled, true); own.add('t.muddled'); }
          else if (bt.glass.muddled > bf.glass.muddled) {
            // The pieces drop in first, then each press crushes them further.
            if (bf.glass.muddled < .45) seg(g, 'muddled', s - 1000, s, bf.glass.muddled, .45, true);
            seg(g, 'muddled', main[0] + .14 * L, main[0] + .86 * L, Math.max(.45, bf.glass.muddled), bt.glass.muddled, true);
            own.add('g.muddled');
          }
          break;
        }
        case 'shake': case 'dryShake': {
          if (toolIce(b)) own.add('t.ice');
          if (!lidOn && kind !== 'mixingGlass') {
            // The tin goes on and is seated with a firm tap.
            tk.lid = { by: 0, k: keys(tk.lid?.k ?? null, [cur, 0, cur + 360, .86, cur + 540, 1]) }; cur += 640;
          }
          const [a, e] = take(b.action === 'shake' ? SHAKE_MS : DRY_SHAKE_MS);
          tk.energy = { by: 0, k: keys(tk.energy?.k ?? null, [a, 0, a + 450, 1, e - 450, 1, e, 0]) };
          seg(tk, 'frost', a + 400, e - 300, bf.tool.frost, bt.tool.frost); own.add('t.frost');
          lidOn = 1; mixed = true;
          break;
        }
        case 'blend': {
          if (toolIce(b)) own.add('t.ice');
          if (!lidOn) { tk.lid = { by: 0, k: keys(tk.lid?.k ?? null, [cur, 0, cur + 420, 1]) }; cur += 480; }
          const [a, e] = take(3000);
          tk.energy = { by: 0, k: keys(tk.energy?.k ?? null, [a, 0, a + 500, 1, e - 500, 1, e, 0]) };
          seg(tk, 'ice', a + 300, e - 400, bf.tool.ice, bt.tool.ice); own.add('t.ice');
          if (kind === 'blender') { seg(tk, 'frost', a + 400, e - 300, bf.tool.frost, 1); bt.tool.frost = 1; to.tool.frost = 1; blended = true; own.add('t.frost'); }
          lidOn = 1; mixed = true;
          break;
        }
        case 'stir': {
          if (b.into === 'tool' && kind) {
            const iced = toolIce(b) || bt.tool.ice > 0;
            if (iced) own.add('t.ice');
            const [a, e] = take(iced ? 3000 : 1800);
            tk.swirl = { by: 0, k: keys(tk.swirl?.k ?? null, [a, 0, a + 500, STIR_RATE, e - 600, STIR_RATE, e, 0]) };
            seg(tk, 'frost', a + 300, e - 200, bf.tool.frost, bt.tool.frost); own.add('t.frost');
            mixed = true;
          } else {
            if (glassIce(b)) own.add('g.ice');
            const [a, e] = take(2600);
            spoon = keys(spoon, [a, 0, a + 500, STIR_RATE, e - 600, STIR_RATE, e, 0]);
          }
          break;
        }
        case 'strain': case 'float': {
          if (glassIce(b)) own.add('g.ice');
          const sp = gl[0];
          if (kind && sp && !strain && (b.action === 'strain' || bt.tool.fill < bf.tool.fill - .001)) {
            strainPour = sp;
            const share = sp.share;
            const s = cur;
            let drain0: number, drain1: number, tiltK: number[];
            if (kind === 'mixingGlass') {
              // The mixing glass pours as it tips: drain while tilt runs 0.5 → 1.
              const up = Math.max(2400, 1700 + 1300 * share);
              drain0 = s + up * .5; drain1 = s + up;
              tiltK = [s, 0, s + up, 1, drain1 + 250, 1, drain1 + 1050, 0];
            } else {
              // The shaker and blender lift and tip over the glass, then pour as they drain.
              drain0 = s + 1150; drain1 = drain0 + Math.max(kind === 'blender' ? 1300 : 900, (kind === 'blender' ? 1900 : 1500) * share);
              tiltK = [s, 0, s + 1150, 1, drain1 + 200, 1, drain1 + 1000, 0];
            }
            tk.tilt = { by: 0, k: keys(tk.tilt?.k ?? null, tiltK), lin: true };
            if (kind !== 'mixingGlass') tk.lid = { by: 0, k: keys(tk.lid?.k ?? null, [s, lidOn, drain1, lidOn, drain1 + 1, 0]), lin: true };
            lidOn = 0;
            strain = { k: [drain0, 0, drain1, 1], share, len: drain1 - drain0 };
            cur = tiltK[tiltK.length - 2];
            win = [drain0, drain1 + 300];
            if (gl.length > 1) win = phase(gl.slice(1), 'glass', false, false);
          } else if (gl.length) win = phase(gl, 'glass', b.action === 'float' && /\blayer/.test(text), false);
          else take(900);
          break;
        }
        case 'garnish': {
          // The garnish is prepared on the bench (cut, slapped, speared) and carried over; the glass takes it from there.
          const prep = bt.glass.garnish > bf.glass.garnish && !discarded ? planGarnishPrep(spots, text) : null;
          const main = take(prep ? Math.max(prep.total, prep.prepMs + 2000) : 2000);
          const at = main[0] + (prep ? prep.prepMs : 0);
          if (prep) fx.push({ kind: 'garnishPrep', s: main[0], len: prep.total, plan: prep });
          seg(g, 'garnish', at, at + 1800, bf.glass.garnish, bt.glass.garnish, true); own.add('g.garnish');
          break;
        }
        case 'express': case 'dust': case 'flame': case 'swizzle': {
          const act = b.action;
          const quiet = act === 'flame' && !/peel|zest|twist/.test(text) && bt.glass.fill <= .02;
          const [a, e] = take(quiet ? 1800 : act === 'flame' ? 3400 : act === 'swizzle' ? 3000 : 2800);
          const L = e - a;
          if (act === 'express') fx.push({ kind: 'express', s: a, len: L, fruit: fruitIn(text, 'orange'), finish: /discard|throw|set (it )?aside/.test(text) ? 'discard' : /\b(perch|hang|on the rim|over the rim|on the edge)\b/.test(text) && !/drop/.test(text) ? 'perch' : 'drop' });
          if (act === 'dust') fx.push({ kind: 'dust', s: a, len: L, spice: /cinnamon/.test(text) ? 'cinnamon' : /cocoa|chocolate/.test(text) ? 'cocoa' : 'nutmeg' });
          // A surface flame needs a drink to burn on: with the glass still empty, the fire is elsewhere (mugs, a pan).
          const peelFlame = /peel|zest|twist/.test(text);
          if (act === 'flame' && (peelFlame || bt.glass.fill > .02)) fx.push({ kind: 'flame', s: a, len: L, mode: peelFlame ? 'peel' : 'surface', fruit: fruitIn(text, 'orange') });
          if (act === 'swizzle') { fx.push({ kind: 'swizzle', s: a, len: L }); agitation = keys(agitation, [a, 0, a + .15 * L, .55, a + .85 * L, .55, e, 0]); }
          // The effect's own peel or dust fades out at its end as the glass's own garnish takes over.
          const snap = a + L * (act === 'dust' ? .92 : .94);
          if (act !== 'swizzle') { seg(g, 'garnish', snap - 1, snap, bf.glass.garnish, bt.glass.garnish, true); own.add('g.garnish'); }
          break;
        }
        case 'rinse': {
          const main = take(b.pours.length ? 3200 : 2600);
          const L = main[1] - main[0];
          if (b.pours.length) fx.push({ kind: 'rinse', s: main[0], len: L, colour: b.pours[0].colour });
          rinse = { s: main[0], len: L };
          // Tipping the chilling ice out: the cubes go as the glass tips.
          if (bt.glass.ice < bf.glass.ice) { seg(g, 'ice', main[0] + .45 * L, main[0] + .72 * L, bf.glass.ice, bt.glass.ice, true); own.add('g.ice'); }
          break;
        }
        case 'heat': {
          const main = take(2400);
          if (frame.hot || frame.kind === 'glassMug' || frame.kind === 'cup') fx.push({ kind: 'steam', s: main[0], len: main[1] - main[0], strength: Math.max(.45, bt.glass.heat) });
          break;
        }
        case 'cut': {
          const main = take(2200);
          fx.push({ kind: 'cut', s: main[0], len: main[1] - main[0], fruit: fruitIn(text, 'orange') });
          break;
        }
        default: if (beats.length === 1) take(900);
      }
      const [wa, wb] = win ?? [s0, Math.max(cur, s0 + 300)];
      for (const key of G_KEYS) {
        if (key === 'fill' || own.has('g.' + key) || bf.glass[key] === bt.glass[key]) continue;
        seg(g, key, wa, Math.max(wa + 300, wb), bf.glass[key], bt.glass[key], key === 'ice' || key === 'garnish');
      }
      if (kind && bt.tool.tool) for (const key of T_KEYS) {
        if (key === 'fill' || own.has('t.' + key) || bf.tool[key] === bt.tool[key]) continue;
        seg(tk, key, wa, Math.max(wa + 300, wb), bf.tool[key], bt.tool[key]);
      }
      if (cur > s0) spans.push({ action: b.action, s: s0, e: cur });
      if (cur > s0) cur += gapAfter(b.action, beats[j + 1]?.action);
    };
    beats.forEach(playBeat);
    if (!spans.length) take(900);

    // ----- what follows the pours: the drink's level, and the tool's -----
    const poured = glassPours.length > 0 || !!strain;
    if (poured && to.glass.fill !== from.glass.fill) g.fill = { by: 1, k: [0, from.glass.fill, 1, to.glass.fill], lin: true };
    else if (to.glass.fill !== from.glass.fill) seg(g, 'fill', 0, Math.max(300, cur), from.glass.fill, to.glass.fill);
    let toolFill: StagePlan['toolFill'] = null;
    if (toolPours.length && strain) { delete tk.fill; toolFill = [from.tool.fill, from.tool.fill + sumShare(toolPours.flatMap((p) => p.pours)), to.tool.fill]; }
    else if (toolPours.length) { if (to.tool.fill !== from.tool.fill) tk.fill = { by: 2, k: [0, from.tool.fill, 1, to.tool.fill], lin: true }; }
    else if (strain) tk.fill = { by: 4, k: [0, from.tool.fill, 1, to.tool.fill], lin: true };
    else if (to.tool.fill < from.tool.fill && glassPours.length) tk.fill = { by: 1, k: [0, from.tool.fill, 1, to.tool.fill], lin: true };
    else if (to.tool.fill !== from.tool.fill && kind) seg(tk, 'fill', 0, Math.max(300, cur), from.tool.fill, to.tool.fill);
    // ----- anything still unaccounted for eases across the step -----
    const end = Math.max(cur, 300);
    for (const key of G_KEYS) if (!g[key] && to.glass[key] !== from.glass[key]) seg(g, key, 0, end, from.glass[key], to.glass[key]);
    if (kind) for (const key of T_KEYS) if (!tk[key] && to.tool[key] !== from.tool[key] && !(key === 'fill' && toolFill)) seg(tk, key, 0, end, from.tool[key], to.tool[key]);

    // ----- the tool's colour: what's been poured in, then the mixed drink -----
    if (strainPour && !mixed) mixed = true;
    const colour = mixed ? strainColour(i) : blend(toolMix, cocktail.liquid);
    if (!to.tool.tool) { toolMix = []; mixed = false; lidOn = 0; }

    // "Slam it down": the glass is lifted and brought down hard, and the drink jumps.
    const slam = action === 'idle' && /\bslam|\bbang (it )?down/.test(text) && to.glass.fill > .02;
    const D = Math.round(Math.max(cur, slam ? 1900 : 600) + 150);
    plans.push({
      index: i, done: false, action, label: labelFor(beats, kind, text, cocktail, strainPour), D,
      from, to, kind, colour, glassPours, toolPours, toolFill, strain, g, t: tk, agitation, spoon, iceAg, fx, rinse, lift, celebrate: slam,
      gTint: { colours: [frame.liquid], k: [0, 0] }, tTint: { colours: [colour], k: [0, 0] }, plumes: [], beats: spans, slosh: NO_SLOSH, key: 0, keyAction: 'idle',
    });
  });

  // ----- the finished drink -----
  const last = scenes[scenes.length - 1];
  const final: GlassState = last ? { ...last.to.glass, garnish: discarded ? 0 : last.to.glass.garnish } : doneState();
  const empty: ToolState = { tool: null, fill: 0, ice: 0, muddled: 0, frost: 0 };
  plans.push({
    index: scenes.length, done: true, action: 'serve', label: `The finished ${cocktail.name}`, D: 2200,
    from: { glass: final, tool: empty }, to: { glass: final, tool: empty }, kind: null, colour: cocktail.liquid,
    glassPours: [], toolPours: [], toolFill: null, strain: null, g: {}, t: {}, agitation: null, spoon: null, iceAg: null, fx: [], rinse: null, lift: null, celebrate: true,
    gTint: { colours: [frame.liquid], k: [0, 0] }, tTint: { colours: [cocktail.liquid], k: [0, 0] }, plumes: [], beats: [], slosh: NO_SLOSH, key: 0, keyAction: 'idle',
  });
  paint(plans, frame);
  for (const plan of plans) plan.key = keyFrame(plan);
  planSlosh(plans, frame);
  return plans;
}

// ---------- each step as a still, and the liquid that never stops moving ----------

/** How strongly each kind of beat claims the step's still: the most telling action wins. */
const BEAT_RANK: Partial<Record<Action, number>> = {
  shake: 9, dryShake: 9, blend: 9, strain: 8, stir: 7, swizzle: 7, muddle: 6, flame: 6, express: 5, squeeze: 5,
  pour: 4, top: 4, float: 4, layer: 4, dash: 3, ice: 3, garnish: 2, dust: 2, cut: 2, rim: 2, rinse: 2, chill: 1, heat: 1,
};
/**
 * The moment (step ms) a step is shown at: the dominant beat at its most legible instant (the bottle mid-pour with its
 * stream, the shaker mid-shake, the strain mid-flow, the peel mid-twist). The done step shows the finished drink.
 */
function keyFrame(plan: StagePlan) {
  plan.keyAction = 'idle';
  if (plan.done || !plan.beats.length) return plan.D;
  let best = plan.beats[0], rank = -1;
  for (const b of plan.beats) { const r = BEAT_RANK[b.action] ?? 0; if (r >= rank) { rank = r; best = b; } }
  const { s, e, action } = best;
  plan.keyAction = action;
  if (action === 'strain' && plan.strain) return Math.round((plan.strain.k[0] + plan.strain.k[2]) / 2);
  if (POUR_BEATS.has(action) || action === 'squeeze') {
    const phases = [...plan.glassPours, ...plan.toolPours].filter((ph) => ph.s < e && ph.s + ph.len > s && !ph.hidden);
    const ph = phases[phases.length - 1];
    if (ph) {
      // The moment its stream flows hardest.
      let at = ph.s + ph.len * .5, top = -1;
      for (let tl = ph.len * .2; tl < ph.len * .85; tl += 60) { const f = pourFlow(ph.pours, ph.len, tl).flow; if (f > top + .02) { top = f; at = ph.s + tl; } }
      return Math.round(at);
    }
  }
  const frac = action === 'ice' ? .4 : action === 'garnish' ? .6 : action === 'rim' ? .7 : action === 'muddle' ? .42 : .5;
  return Math.round(s + (e - s) * frac);
}

/**
 * The sloshing for a step's still (see physics kickSum, kickStream): kicks on the time since the still arrived (the
 * new level, ice and garnish settling in), and what keeps going while it's shown: a stream landing, a swizzle, a stir.
 * w1 / w2: the drink's mode frequencies by fill (21 samples, 0..1); zeta its damping ratio.
 */
type SloshPlan = {
  kicks: number[]; toolKicks: number[]; stirs: number[]; w1: number[]; w2: number[]; zeta: number; toolW: number; done: boolean;
  /** Steady excitation while the still shows: a stream into the glass (0..1), into the tool, swizzling. */
  flowG: number; flowT: number; swizzle: number; fromLeft: boolean;
};
const NO_SLOSH: SloshPlan = { kicks: [], stirs: [], toolKicks: [], w1: [10, 10], w2: [16, 16], zeta: .05, toolW: 20, done: false, flowG: 0, flowT: 0, swizzle: 0, fromLeft: false };

function planSlosh(plans: StagePlan[], frame: GlassFrame) {
  // The drink's own sloshing frequencies as it fills: shallow and wide is slow, narrow and deep is quick.
  const w1: number[] = [], w2: number[] = [];
  for (let i = 0; i <= 20; i++) {
    const y = frame.surfaceAt(i / 20), R = Math.max(8, frame.radiusAt(y) - .3), h = Math.max(2, frame.floor - y);
    w1.push(sloshOmega(R, h, 1.841)); w2.push(sloshOmega(R, h, 3.054));
  }
  // Foam and cream damp a slosh hard; a thin spirit barely at all.
  const zeta = .045 + (frame.foam ? .05 : 0) + (frame.over ? .02 : 0);
  plans.forEach((plan, idx) => {
    const key = plan.key, from = plan.from, to = plan.to;
    const K: number[][] = [], TK: number[][] = [];
    const r = (n: number) => rand(idx * 31 + n);
    const kick = (t: number, p: number, ang: number, rip = 0) => K.push([t, p * Math.cos(ang), p * Math.sin(ang), p * .45 * Math.cos(2 * ang), p * .45 * Math.sin(2 * ang), rip]);
    // The new still settling in: the level rising to it rocks the drink, new ice splashes, a garnish plops.
    if (to.glass.fill > .02) {
      const dFill = Math.abs(to.glass.fill - from.glass.fill);
      kick(140, Math.min(.15, .022 + dFill * .22), r(1) * TAU, .4 + dFill);
      if (to.glass.ice > from.glass.ice + .05) { kick(260, .11, r(2) < .5 ? 0 : PI, 1); kick(520, .07, r(3) * TAU, .7); }
      if (to.glass.garnish > from.glass.garnish + .05) kick(420, .035, r(4) * TAU, .4);
      if (plan.done) kick(200, .06, r(5) * TAU, .3);
    }
    let toolW = 22;
    if (plan.kind) {
      toolW = plan.kind === 'shaker' ? 25 : plan.kind === 'mixingGlass' ? 19 : 18;
      const dT = Math.abs(to.tool.fill - from.tool.fill) + Math.abs(to.tool.ice - from.tool.ice) * .5;
      TK.push([120, (r(6) < .5 ? -1 : 1) * Math.min(.14, .03 + dT * .2), 0, 0, 0, .5]);
      // A tool set back down on the bench at the end of a shake or a pour: its contents surge.
      if (plan.t.energy || plan.t.tilt) TK.push([320, -.12, 0, 0, 0, .6]);
    }
    // What keeps moving the drink while the still is shown.
    let flowG = 0, flowT = 0;
    for (const ph of plan.glassPours) if (!ph.hidden || ph.pours.some((p) => p.style === 'stream')) flowG = Math.max(flowG, pourFlow(ph.pours, ph.len, key - ph.s).flow);
    for (const ph of plan.toolPours) flowT = Math.max(flowT, pourFlow(ph.pours, ph.len, key - ph.s).flow);
    const sn = plan.strain;
    let fromLeft = false;
    if (sn && key > sn.k[0] && key < sn.k[2] + 250) { flowG = Math.max(flowG, .9); fromLeft = true; }
    const swizzle = plan.agitation ? evalK(plan.agitation, key) : 0;
    const spoon = plan.spoon ? evalK(plan.spoon, key) : 0;
    const stirs = spoon > .5 ? [0, 1e12, spoon * .6] : [];
    const sortK = (list: number[][]) => list.sort((a, b) => a[0] - b[0]).flat();
    plan.slosh = { kicks: sortK(K), toolKicks: sortK(TK), stirs, w1, w2, zeta, toolW, done: plan.done, flowG, flowT, swizzle, fromLeft };
  });
}

/** The drink's sloshing, tMs after the still arrived: its kicks, what keeps it going, the vortex, the hand holding it. */
function glassSlosh(sp: SloshPlan, tMs: number, fill: number) {
  'worklet';
  const out: number[] = [];
  for (let i = 0; i < SL.N; i++) out.push(0);
  const x = clamp(fill) * 20, i0 = Math.min(19, Math.floor(x)), u = x - i0;
  const w1 = sp.w1[i0] + (sp.w1[i0 + 1] - sp.w1[i0]) * u, w2 = sp.w2[i0] + (sp.w2[i0 + 1] - sp.w2[i0]) * u;
  const z1 = sp.zeta, z2 = sp.zeta * 1.5;
  kickSum(sp.kicks, tMs, w1, z1, w2, z2, out);
  // A stream landing just right of centre and running left (or, strained from the tool, from the left).
  if (sp.flowG > .03) kickStream(tMs, 90, .03 * sp.flowG, .7 * sp.flowG, sp.fromLeft ? PI : 0, 1.1, 3, w1, z1, w2, z2, out);
  if (sp.swizzle > .03) kickStream(tMs, 110, .07 * sp.swizzle, sp.swizzle, 0, PI, 7, w1, z1, w2, z2, out);
  const tc = tMs / 1000;
  // Never quite still: a slow, lazy swirl, as if the glass were held. When it's done, now and then a proper swirl.
  const amb = .034 + .012 * noise(tc * .23, 7);
  const psi = TAU * .36 * tc + 1.3 * noise(tc * .11, 3);
  let ax = amb * Math.cos(psi), az = amb * Math.sin(psi) * .8;
  let avx = -amb * TAU * .36 * Math.sin(psi), avz = amb * TAU * .36 * Math.cos(psi) * .8;
  let ae = amb;
  if (sp.done) {
    const cyc = (tc + 2.2) % 7.5, g = cyc < 3.2 ? Math.pow(Math.sin(PI * cyc / 3.2), 2) : 0;
    const ga = .17 * g, ph = w1 * .92 * tc;
    ax += ga * Math.cos(ph); az += ga * Math.sin(ph) * .85;
    avx -= ga * w1 * .92 * Math.sin(ph); avz += ga * w1 * .92 * Math.cos(ph) * .85;
    ae += ga;
    out[SL.FILM] += .25 * g * g;
  }
  out[SL.C2] += .006 * Math.sin(tc * 1.7 + 1); out[SL.S2] += .006 * Math.cos(tc * 1.3);
  // The vortex: the spoon drags a wave round with it.
  const vw = vortexAt(sp.stirs, tMs);
  const sw = vw[0], sth = vw[1];
  const sa = .05 * Math.min(1, sw / 6);
  ax += sa * Math.cos(sth); az += sa * Math.sin(sth);
  avx -= sa * sw * Math.sin(sth); avz += sa * sw * Math.cos(sth);
  out[SL.X] += ax; out[SL.Z] += az; out[SL.VX] += avx; out[SL.VZ] += avz; out[SL.E] += ae + sa;
  out[SL.W] = w1; out[SL.DECAY] = z1 * w1; out[SL.SPIN_W] = sw; out[SL.SPIN] = sth;
  return out;
}

/** The tool's contents, tMs after the still arrived: [tilt (radians), rate, ripple]. */
function toolSlosh(sp: SloshPlan, tMs: number) {
  'worklet';
  const out: number[] = [];
  for (let i = 0; i < SL.N; i++) out.push(0);
  kickSum(sp.toolKicks, tMs, sp.toolW, .07, sp.toolW * 1.6, .1, out);
  if (sp.flowT > .03) kickStream(tMs, 90, .04 * sp.flowT, .7 * sp.flowT, 0, .3, 5, sp.toolW, .07, sp.toolW * 1.6, .1, out);
  const tc = tMs / 1000;
  const amb = .014 * Math.sin(TAU * .4 * tc + 1.5 * noise(tc * .2, 11));
  return [Math.max(-.6, Math.min(.6, out[SL.X] + amb)), out[SL.VX], Math.min(1.2, out[SL.RIPPLE])];
}

// ---------- colour: the drink as it builds ----------

type RGB = [number, number, number];
const rgbOf = (hex: string): RGB => { const c = channels(hex); return [c[0], c[1], c[2]]; };
const hexOf = (c: RGB) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
/** A vessel's contents: the volume-weighted sum of the colours poured in. */
type Mixture = { sum: RGB; w: number };
const mixOf = (m: Mixture): RGB | null => m.w > 1e-6 ? [m.sum[0] / m.w, m.sum[1] / m.w, m.sum[2] / m.w] : null;
const add = (m: Mixture, c: RGB, w: number) => { for (let i = 0; i < 3; i++) m.sum[i] += c[i] * w; m.w += w; };
const dist = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** How a pour behaves as it meets the drink: spirits streak and mix fast; syrups and liqueurs sink and curl; cream clouds. */
function mixKind(pour: Pour) {
  const label = (pour.label ?? '').toLowerCase();
  if (/cream|milk|egg|coconut|yogh?urt|baileys|half and half/.test(label)) return MIX_CREAM;
  if (pour.style === 'thick' || /syrup|honey|agave|grenadine|liqueur|cr[eè]me de|kahl|amaretto|cassis|chocolate|caramel|molasses|treacle|cordial|orgeat|falernum|triple sec|cointreau|cura[cç]ao|maraschino|chambord|frangelico|galliano|drambuie|b[ée]n[ée]dictine|chartreuse|campari|aperol|port\b|sherry|condensed|\bcola\b|\bcoke\b|coca-cola/.test(label)) return MIX_HEAVY;
  if (/vodka|\bgin\b|\brum\b|whisk|bourbon|\brye\b|scotch|tequila|mezcal|brandy|cognac|armagnac|pisco|cacha|aquavit|absinthe|grappa|soju|bitters|spirit/.test(label)) return MIX_LIGHT;
  return MIX_MEDIUM;
}
/** At most `n` colours, keeping the first and the last. */
function thin<T>(list: T[], n: number) {
  if (list.length <= n) return list;
  return Array.from({ length: n }, (_, i) => list[Math.round(i * (list.length - 1) / (n - 1))]);
}

/**
 * Colours every step: the glass shows the volume-weighted mix of what's been poured into it (a strain pours in the tool's
 * mix), and the tool its own mix. Ingredient colours never quite add up to the drink's drawn colour, so the difference
 * is fed in in proportion to how much of the drink is in: the last pour lands exactly on the finished colour.
 * Floated and sunk layers, and layered drinks' bands, are drawn as layers, so they stay out of the mix.
 */
function paint(plans: StagePlan[], frame: GlassFrame) {
  const final = rgbOf(frame.liquid);
  const layered = !!frame.layers;
  const glass: Mixture = { sum: [0, 0, 0], w: 0 };
  let tool: Mixture = { sum: [0, 0, 0], w: 0 };
  let session = -1;
  const sessions: { total: number; strained: number }[] = [];
  type GKey = { p: number; raw: RGB | null; w: number };
  type TKey = { raw: RGB | null; w: number; session: number };
  // `first`: a tool that starts the step empty shows its first pour's own colour before the rest mix into it.
  const rec: { g: GKey[]; t: [TKey, TKey]; first?: { k: TKey; at: number } }[] = [];
  const skip = (plan: StagePlan, ph: PourPhase, pour: Pour) => (pour.style === 'spoon' && (layered || !!frame.over))
    || (ph.layer && plan.to.glass.under > plan.from.glass.under && pour.style !== 'spoon');
  for (const plan of plans) {
    if (plan.done) { rec.push({ g: [{ p: 0, raw: mixOf(glass), w: glass.w }], t: [{ raw: null, w: 0, session: -1 }, { raw: null, w: 0, session: -1 }] }); continue; }
    if (plan.kind && (!plan.from.tool.tool || session < 0)) { session = sessions.length; sessions.push({ total: 0, strained: 0 }); tool = { sum: [0, 0, 0], w: 0 }; }
    const t0: TKey = { raw: mixOf(tool), w: tool.w, session };
    const tps = plan.toolPours.flatMap((ph) => ph.pours);
    let first: { k: TKey; at: number } | undefined;
    tps.forEach((p, j) => {
      add(tool, rgbOf(tint(p)), Math.max(0, p.share));
      if (j === 0 && t0.w < 1e-6 && tps.length > 1) {
        const total = tps.reduce((a, q) => a + q.share, 0);
        first = { k: { raw: mixOf(tool), w: tool.w, session }, at: total > 0 ? p.share / total : 0 };
      }
    });
    if (session >= 0) sessions[session].total = Math.max(sessions[session].total, tool.w);
    const t1: TKey = { raw: mixOf(tool), w: tool.w, session };
    const strainShare = plan.strain?.share ?? 0;
    const T = strainShare + plan.glassPours.reduce((a, ph) => a + ph.total, 0);
    const keys: GKey[] = [{ p: 0, raw: mixOf(glass), w: glass.w }];
    let at = 0;
    // A pour landing in liquid of another colour drives a plume of its own colour into it.
    const plumes: Plume[] = [];
    const plumeFor = (colour: RGB, kind: number, s0: number, e0: number, str: number, label = '') => {
      const body = mixOf(glass);
      if (layered || !body || glass.w < .03 || dist(body, colour) < 22 || plumes.length >= 3) return;
      // Clear liquids show as a paler, diluted region; cloudy juices, coffee and cream as a bold cloud.
      const lum = (.299 * colour[0] + .587 * colour[1] + .114 * colour[2]) / 255;
      const cloudy = /orange|pineapple|mango|peach|tomato|guava|passion|espresso|coffee|chocolate|cocoa|pur[eé]e|nectar/i.test(label);
      const alpha = Math.min(.92, [.42, .62, .8, .88][kind] * (kind !== MIX_CREAM && lum > .78 ? .42 : 1) * (cloudy ? 1.4 : 1));
      plumes.push({ colour: hexOf(colour), kind, alpha, s: s0, e: Math.max(s0 + 120, e0), str, base: glass.w });
    };
    // Everything landing in the glass, in the order it lands: the strain and each bottle.
    type Landing = { s: number; strain?: boolean; p?: Pour; ph?: PourPhase; fs?: number; fe?: number };
    const landings: Landing[] = [];
    if (plan.strain && strainShare > 0) landings.push({ s: plan.strain.k[0], strain: true });
    let land = 0;
    for (const ph of plan.glassPours) {
      const slots = planPours(ph.pours, ph.len);
      ph.pours.forEach((p, j) => landings.push({ s: ph.s + slots[j].fs, p, ph, fs: ph.s + slots[j].fs, fe: ph.s + slots[j].fe }));
      land = Math.max(land, ph.s + Math.max(...slots.map((sl) => sl.fe)) + 400);
    }
    landings.sort((x, y) => x.s - y.s);
    for (const l of landings) {
      if (l.strain) {
        const sn = plan.strain!;
        if (session >= 0) sessions[session].strained += strainShare;
        // Strained from a tool: shaken or stirred, it's one liquid, and mixes in like a juice.
        plumeFor(mixOf(tool) ?? final, MIX_MEDIUM, sn.k[0] + 250, sn.k[2] + 250, .9);
        if (plumes.length) plumes[plumes.length - 1].fromTool = true;
        add(glass, mixOf(tool) ?? final, strainShare);
        at += strainShare;
      } else {
        const p = l.p!, ph = l.ph!, dash = p.style === 'dash' || p.style === 'drops';
        if (!skip(plan, ph, p) && p.style !== 'spoon') plumeFor(rgbOf(tint(p)), mixKind(p), l.fs! + (dash ? 350 : 250), l.fe! + (dash ? 350 : 250), dash ? .35 : Math.min(1, .55 + p.share * 2), p.label);
        if (!skip(plan, ph, p)) add(glass, rgbOf(tint(p)), Math.max(0, p.share));
        at += p.share;
      }
      keys.push({ p: T > 0 ? at / T : 1, raw: mixOf(glass), w: glass.w });
    }
    plan.plumes = plumes;
    // The colour follows the pours through a lag: let it catch up before the step counts as played.
    land = Math.max(land, plumes.reduce((a, q) => Math.max(a, q.e), 0));
    for (const ph of plan.toolPours) land = Math.max(land, ph.s + Math.max(...planPours(ph.pours, ph.len).map((sl) => sl.fe)) + 400);
    if (plan.strain) land = Math.max(land, plan.strain.k[2] + 250);
    if (land > 0) plan.D = Math.max(plan.D, Math.round(land + LAG_END));
    rec.push({ g: keys, t: [t0, t1], first });
    if (!plan.to.tool.tool) session = -1;
  }
  const W = glass.w, rawFinal = mixOf(glass);
  const delta: RGB = rawFinal ? [final[0] - rawFinal[0], final[1] - rawFinal[1], final[2] - rawFinal[2]] : [0, 0, 0];
  const shown = (raw: RGB | null, frac: number) => raw && W > 0 ? hexOf([raw[0] + delta[0] * frac, raw[1] + delta[1] * frac, raw[2] + delta[2] * frac]) : null;
  const toolShown = (k: TKey) => {
    const s = sessions[k.session];
    return shown(k.raw, s && s.total > 0 ? Math.min(1, k.w / s.total) * Math.min(1, s.strained / W) : 0);
  };
  plans.forEach((plan, i) => {
    const r = rec[i];
    if (plan.done || layered) { plan.gTint = { colours: [frame.liquid], k: [0, 0] }; }
    else {
      // An empty glass takes the colour of the first thing poured in.
      const list = r.g.map((k) => ({ p: k.p, c: shown(k.raw, k.w / W) }));
      const firstColour = list.find((k) => k.c)?.c ?? frame.liquid;
      let pts = list.map((k) => ({ p: k.p, c: k.c ?? firstColour }));
      pts = pts.filter((k, j) => j === 0 || k.c !== pts[j - 1].c);
      pts = thin(pts, 4);
      plan.gTint = { colours: pts.map((k) => k.c), k: pts.flatMap((k, j) => [k.p, j]) };
    }
    if (plan.kind) {
      const end = toolShown(r.t[1]) ?? frame.liquid;
      const firstC = r.first ? toolShown(r.first.k) : null;
      const start = firstC ?? toolShown(r.t[0]) ?? end;
      plan.colour = end;
      for (const q of plan.plumes) if (q.fromTool) q.colour = end;
      plan.tTint = start === end ? { colours: [end], k: [0, 0] } : { colours: [start, end], k: [r.first ? r.first.at : 0, 0, 1, 1] };
    }
  });
}

/** What the step shows, beat by beat, for VoiceOver / TalkBack: "Pouring lime juice and Cointreau into the shaker, then ice into the shaker, then sealing it and shaking hard". */
function labelFor(beats: Beat[], kind: ToolKind | null, text: string, cocktail: Cocktail, strainPour: Pour | null) {
  const where = (into: 'glass' | 'tool') => into === 'tool' && kind ? TOOL_NAME[kind] : 'the glass';
  const phrases: string[] = [];
  let run: { verb: string; into: 'glass' | 'tool'; names: string[] } | null = null;
  const flush = () => { if (run) phrases.push(`${run.verb} ${listOf(run.names)} ${run.verb === 'adding' ? 'to' : 'into'} ${where(run.into)}`); run = null; };
  for (const b of beats) {
    if ((b.action === 'pour' || b.action === 'dash') && b.pours.length) {
      const verb = b.action === 'dash' ? 'adding' : 'pouring';
      const into = b.pours[0].into;
      if (run && run.verb === verb && run.into === into) run.names.push(...b.pours.map(nameOf));
      else { flush(); run = { verb, into, names: b.pours.map(nameOf) }; }
      continue;
    }
    flush();
    const inTool = b.into === 'tool' && !!kind;
    const names = listOf(b.pours.filter((p) => p !== strainPour).map(nameOf));
    const phrase = (() => {
      switch (b.action) {
        case 'chill': return b.to.glass.ice > b.from.glass.ice ? 'ice chilling the glass' : b.to.glass.frost === b.from.glass.frost ? 'the glass back in the freezer, staying frosted' : /freezer|fridge/.test(text) ? 'the glass coming out of the freezer, frosting over' : 'the glass chilling, frost forming on it';
        case 'rim': return `running a wedge round the rim and coating it with ${/sugar/.test(text) ? 'sugar' : 'salt'}`;
        case 'ice': return `ice dropping into ${inTool ? TOOL_NAME[kind!] : 'the glass'}`;
        case 'muddle': return `muddling in ${inTool ? TOOL_NAME[kind!] : 'the glass'}`;
        case 'shake': return kind === 'shaker' ? 'sealing the tin with a tap and shaking hard' : 'shaking hard with ice';
        case 'dryShake': return 'sealing the tin and dry shaking, without ice, to whip up a foam';
        case 'blend': return 'blending until smooth';
        case 'stir': return inTool ? `stirring ${b.to.tool.ice > 0 ? 'with ice ' : ''}in ${TOOL_NAME[kind!]}` : 'stirring the drink with a bar spoon';
        case 'strain': return b.pours.some((p) => p === strainPour) && kind ? `${kind === 'blender' ? 'pouring' : 'straining'} the drink from ${TOOL_NAME[kind]} into the glass` : names ? `pouring ${names} into the glass` : 'straining into the glass';
        case 'top': return names ? `topping up with ${names}` : 'topping up the drink';
        case 'float': return names ? `floating ${names} over the back of a spoon` : 'floating a layer on top';
        case 'layer': return names ? `layering ${names} into the glass` : 'the layer settling to the bottom';
        case 'dash': return 'adding a few dashes';
        case 'squeeze': return b.pours.length ? `squeezing ${fruitIn(text, 'lime')} into ${where(b.pours[0].into)}` : /squeez[^.;]*\b(over|into) (the )?(top|drink|glass|it)\b/.test(text) ? `squeezing ${fruitIn(text, 'lime')} over the drink` : `squeezing ${fruitIn(text, 'lime')} juice into a jigger`;
        case 'cut': return `cutting a strip of ${fruitIn(text, 'orange')} peel`;
        case 'garnish': return 'adding the garnish';
        case 'express': return `expressing ${fruitIn(text, 'orange')} peel over the drink`;
        case 'dust': return `dusting ${/cinnamon/.test(text) ? 'cinnamon' : /cocoa|chocolate/.test(text) ? 'cocoa' : 'nutmeg'} over the top`;
        case 'flame': return /peel|zest|twist/.test(text) ? `flaming ${fruitIn(text, 'orange')} peel over the drink` : b.to.glass.fill > .02 ? 'a blue flame dancing over the drink' : 'the glass, waiting while the spirit is lit';
        case 'heat': return 'the glass warming, steam rising';
        case 'swizzle': return 'swizzling the crushed ice';
        case 'rinse': return b.pours.length ? 'rinsing the glass and tipping out the excess' : 'tipping the ice out of the glass';
        default: return '';
      }
    })();
    if (phrase) phrases.push(phrase);
  }
  flush();
  const said = phrases.join(', then ');
  if (said) return said.charAt(0).toUpperCase() + said.slice(1);
  const fill = beats[beats.length - 1]?.to.glass.fill ?? 0;
  return fill > 0 ? `The ${cocktail.name}, so far` : 'The glass, ready for the next step';
}

// ---------- the stage ----------

/**
 * Bottles over a tall glass, a lifted shaker and the muddler's handle reach above the stage: the tool and effect
 * layers draw this far (stage units) above it, over whatever sits above the stage (they don't take touches).
 */
export const HEADROOM = 110;

/** One effect, on its own clock (ms since it started). */
function Effect({ spec, t, frame, surfaceY, kind }: { spec: FxSpec; t: SharedValue<number>; frame: GlassFrame; surfaceY: number; kind?: ToolKind | null }) {
  const s = spec.s;
  const local = useDerivedValue(() => t.value - s);
  const target = useMemo<Target>(() => {
    if (spec.kind !== 'muddle' || !spec.inTool) return glassTarget(frame);
    if (spec.inTool === 'mixingGlass') return mixingGlassTarget();
    // The shaker's glass half (and, roughly, the blender jar): mouth, floor and their half widths.
    const m = toolMouth(spec.inTool);
    return spec.inTool === 'blender' ? { x: m.x, rim: m.y, floor: 248 - 52, halfWidth: m.halfWidth, floorHalf: 18 } : { x: m.x, rim: m.y, floor: 236, halfWidth: m.halfWidth, floorHalf: 16 };
  }, [spec, frame]);
  // Where a squeezed fruit drips: the glass's drink, the tool's mouth, or a jigger on the bench beside the glass.
  const squeezeAt = useMemo(() => {
    if (spec.kind !== 'squeeze') return { x: 0, y: 0, top: 0, jigger: false };
    if (spec.at === 'glass') return { x: GLASS_X + 100, y: surfaceY, top: frame.rim, jigger: false };
    if (spec.at === 'tool' && kind) {
      const m = kind === 'mixingGlass' ? mixingGlassMouth() : (() => { const q = toolMouth(kind); return { x: q.x, top: q.y }; })();
      return { x: m.x, y: m.top + 30, top: m.top, jigger: false };
    }
    return { x: 46, y: SURFACE_Y - 22, top: SURFACE_Y - 34, jigger: true };
  }, [spec, frame, surfaceY, kind]);
  switch (spec.kind) {
    case 'chill': return <Chill t={local} duration={spec.len} frame={frame} />;
    case 'rim': return <RimSalt t={local} duration={spec.len} frame={frame} sugar={spec.sugar} fruit={spec.fruit} />;
    case 'muddle': return <Muddle t={local} duration={spec.len} target={target} juice={spec.juice} mash={spec.mash} kind={spec.muddle} />;
    case 'express': return <Express t={local} duration={spec.len} frame={frame} fruit={spec.fruit} finish={spec.finish} surfaceY={surfaceY} />;
    case 'dust': return <Dust t={local} duration={spec.len} frame={frame} spice={spec.spice} surfaceY={surfaceY} />;
    case 'flame': return <Flame t={local} duration={spec.len} frame={frame} mode={spec.mode} fruit={spec.fruit} surfaceY={surfaceY} />;
    case 'swizzle': return <Swizzle t={local} duration={spec.len} frame={frame} surfaceY={surfaceY} />;
    case 'rinse': return <Rinse t={local} duration={spec.len} frame={frame} colour={spec.colour} />;
    case 'steam': return <Steam t={local} duration={spec.len} frame={frame} surfaceY={surfaceY} strength={spec.strength} />;
    case 'cut': return <CutPeel t={local} duration={spec.len} fruit={spec.fruit} />;
    case 'squeeze': return <Squeeze t={local} duration={spec.len} flow={spec.flow} fruit={spec.fruit} target={squeezeAt} />;
    case 'garnishPrep': return <GarnishPrep t={local} plan={spec.plan} sizes={{ wheel: frame.kind === 'coupe' ? 17 : 15 }} />;
    case 'cube': return <SugarCube t={local} x={GLASS_X + 100} rim={frame.rim} floor={frame.floor} soak={spec.soak} />;
    case 'ice': case 'egg': {
      const m = spec.into === 'glass' || !kind ? { x: GLASS_X + 100, top: frame.rim } : kind === 'mixingGlass' ? mixingGlassMouth() : (() => { const q = toolMouth(kind); return { x: q.x, top: q.y }; })();
      if (spec.kind === 'egg') return <EggCrack t={local} duration={spec.len} x={m.x} top={m.top} flow={spec.flow} />;
      return <IceScoop t={local} duration={spec.len} x={m.x} top={m.top} big={spec.big} crushed={spec.crushed} at={spec.at} side={spec.into === 'tool' && kind ? -1 : 1} />;
    }
  }
}

/** A step's pours, on their own clock. */
function Pours({ phase, t, target }: { phase: PourPhase; t: SharedValue<number>; target: PourTarget }) {
  const s = phase.s;
  const local = useDerivedValue(() => t.value - s);
  return <PourAction pours={phase.pours} t={local} duration={phase.len} target={target} />;
}

/**
 * One frame of the stage for a plan at step time `t`: the layers (tools and effects behind, the glass, pours and
 * effects in front). Exported so previews can render any moment by passing { value } clocks.
 */
/** For previews and tests. */
export const sloshForPreview = { glassSlosh, toolSlosh };

/** How long (ms) a new still takes to settle in: the drink's level and colour easing to it. */
const ARRIVE_MS = 900;
/**
 * A step's still: everything at its key frame (the props' poses, the stream, the shaker mid-shake), except what builds
 * up, which shows the step's result: the level, colour, ice and the rest at the step's end, unless the shown beat is the
 * one putting it there (the garnish arriving, the rim being salted). `start` is where the level and colour
 * settle in from.
 */
function stillOf(plan: StagePlan, surfaceAt: (fill: number) => number) {
  const k = stateAt(plan, plan.key, surfaceAt), e = stateAt(plan, plan.D, surfaceAt), s0 = stateAt(plan, 0, surfaceAt);
  const a = plan.keyAction;
  const pick = (own: boolean, key: keyof StageState) => (own ? k[key] : e[key]) as number;
  const base: StageState = {
    ...k,
    // The ice is shown in (and riding the drink), the scoop over the glass tells where it came from.
    ice: e.ice,
    garnish: pick(a === 'garnish' || a === 'express' || a === 'dust' || a === 'flame' || a === 'cut', 'garnish'),
    rim: pick(a === 'rim', 'rim'), muddled: pick(a === 'muddle', 'muddled'), frost: pick(a === 'chill', 'frost'),
    foam: e.foam, under: e.under, over: e.over, fizz: e.fizz, heat: e.heat,
    tFill: pick(a === 'strain', 'tFill'), tIce: pick(a === 'ice' && plan.to.tool.ice > plan.from.tool.ice, 'tIce'),
    tMuddled: pick(a === 'muddle', 'tMuddled'), tFrost: pick(a === 'shake' || a === 'blend', 'tFrost'), tTint: pick(a === 'strain', 'tTint'),
  };
  base.tSurf = toolSurface(plan.kind, base.tFill, base.tIce);
  return { base, fill0: s0.fill, fill1: e.fill, tint0: s0.gTint, tint1: e.gTint };
}
type Still = ReturnType<typeof stillOf>;
/** The still, sinceMs after it arrived: the level and colour easing in from where the last step left them. */
function stillAt(still: Still, sinceMs: number, surfaceAt: (fill: number) => number): StageState {
  'worklet';
  const u = clamp(sinceMs / ARRIVE_MS), a = 1 - (1 - u) * (1 - u) * (1 - u);
  const fill = still.fill0 + (still.fill1 - still.fill0) * a;
  return { ...still.base, fill, gTint: still.tint0 + (still.tint1 - still.tint0) * a, surf: surfaceAt(fill) };
}

export function StageFrame({ cocktail, plan, clock, height }: { cocktail: Cocktail; plan: StagePlan; clock: SharedValue<number>; height: number; t?: SharedValue<number> }) {
  const frame = useMemo(() => glassFrame(cocktail), [cocktail]);
  const reduced = useReducedMotion();
  // Where the drink's surface is drawn (foreshortened in an opaque mug or cup): pours land on it, effects play on it.
  const surfaceAt = frame.seenAt;
  // The step is a still at its key frame: the props hold their pose; only the liquid moves (on `clock`, ms since the
  // still arrived), and its level and colour settle in.
  const still = useMemo(() => stillOf(plan, surfaceAt), [plan, surfaceAt]);
  const key = plan.key;
  const t = useDerivedValue(() => key);
  const frozen = useDerivedValue(() => key + 4000);
  const st = useDerivedValue(() => stillAt(still, reduced ? 1e7 : clock.value, surfaceAt));
  const glass: GlassLive = {
    fill: useDerivedValue(() => st.value.fill), ice: useDerivedValue(() => st.value.ice), rim: useDerivedValue(() => st.value.rim),
    garnish: useDerivedValue(() => st.value.garnish), foam: useDerivedValue(() => st.value.foam), under: useDerivedValue(() => st.value.under),
    over: useDerivedValue(() => st.value.over), fizz: useDerivedValue(() => st.value.fizz), frost: useDerivedValue(() => st.value.frost),
    muddled: useDerivedValue(() => st.value.muddled), heat: useDerivedValue(() => st.value.heat),
    agitation: useDerivedValue(() => st.value.agitation), swirl: useDerivedValue(() => st.value.swirl), clock,
    tint: { colours: plan.gTint.colours, at: useDerivedValue(() => st.value.gTint) },
    mix: { colours: plan.plumes.map((q) => q.colour), kinds: plan.plumes.map((q) => q.kind), alpha: plan.plumes.map((q) => q.alpha), at: useDerivedValue(() => st.value.pl) },
    // The sloshing physics, once per frame for everything that rides the surface.
    slosh: useDerivedValue(() => glassSlosh(plan.slosh, clock.value, st.value.fill)),
  };
  const tool: ToolLive = {
    fill: useDerivedValue(() => st.value.tFill), ice: useDerivedValue(() => st.value.tIce), muddled: useDerivedValue(() => st.value.tMuddled),
    frost: useDerivedValue(() => st.value.tFrost), enter: useDerivedValue(() => st.value.enter), energy: useDerivedValue(() => st.value.energy),
    tilt: useDerivedValue(() => st.value.tilt), lid: useDerivedValue(() => st.value.lid), swirl: useDerivedValue(() => st.value.tSwirl), clock: frozen,
    tint: { colours: plan.tTint.colours, at: useDerivedValue(() => st.value.tTint) },
    slosh: useDerivedValue(() => toolSlosh(plan.slosh, clock.value)),
  };
  const spoon = useDerivedValue(() => st.value.spoon);
  const surfaceY = useDerivedValue(() => st.value.surf);
  const toolSurfaceY = useDerivedValue(() => st.value.tSurf);

  const scale = height / STAGE_H, width = STAGE_W * scale;
  const glassPour = useMemo(() => ({ x: GLASS_X + 100, top: frame.rim, surfaceY, halfWidth: frame.radiusAt(frame.rim), floor: frame.seenAt(0) }), [frame, surfaceY]);
  const kind = plan.kind;
  const toolPour = useMemo(() => {
    if (!kind) return null;
    const m = kind === 'mixingGlass' ? mixingGlassMouth() : (() => { const q = toolMouth(kind); return { x: q.x, top: q.y, halfWidth: q.halfWidth }; })();
    return { ...m, surfaceY: toolSurfaceY, mirror: true };
  }, [kind, toolSurfaceY]);
  const toolTarget = useMemo(() => ({ x: GLASS_X + 100, y: surfaceY }), [surfaceY]);
  // A still surface for the effects that play over a settled drink (an empty, warmed glass steams from its rim).
  const restSurface = plan.to.glass.fill > .02 ? frame.seenAt(plan.to.glass.fill) : frame.rim + 4;

  const pose = useAnimatedStyle(() => {
    const p = glassPose(plan, t.value);
    return { transform: [{ translateY: p.dy * scale }, { rotate: `${p.angle}deg` }, { scale: p.scale }] };
  });

  // The serving glass's outer half width at its rim (its walls are a few units thick).
  const rimHalf = frame.radiusAt(frame.rim) + 4;
  const behind = plan.fx.filter((f) => f.kind === 'chill');
  // Things that go into the drink: in an opaque vessel they're seen only through its mouth, behind its front rim.
  const intoDrink = (f: FxSpec) => f.kind === 'swizzle' || f.kind === 'express' || f.kind === 'dust' || (f.kind === 'muddle' && !f.inTool) || (f.kind === 'squeeze' && f.at === 'glass');
  const front = plan.fx.filter((f) => f.kind !== 'chill' && !(frame.opaque && intoDrink(f)));
  const inside = frame.opaque ? plan.fx.filter(intoDrink) : [];
  const stirring = !!plan.spoon;
  const mouthId = `makeMouth${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const lipD = `M${(GLASS_X + 100 + frame.lip.rx).toFixed(1)},${frame.rim}A${frame.lip.rx.toFixed(1)},${frame.lip.ry.toFixed(2)} 0 0,1 ${(GLASS_X + 100 - frame.lip.rx).toFixed(1)},${frame.rim}`;
  const contents = <>
    {stirring ? <BarSpoonStir cocktail={cocktail} swirl={spoon} clock={frozen} surfaceY={surfaceY} /> : null}
    {inside.map((spec, i) => <Effect key={`${plan.index}i${i}`} spec={spec} t={t} frame={frame} surfaceY={restSurface} />)}
    {plan.glassPours.map((ph, i) => ph.hidden ? null : <Pours key={`${plan.index}gp${i}`} phase={ph} t={t} target={glassPour} />)}
  </>;
  return <View style={{ width, height }} pointerEvents="none">
    <Svg width={width} height={height + HEADROOM * scale} viewBox={`0 ${-HEADROOM} ${STAGE_W} ${STAGE_H + HEADROOM}`} style={{ position: 'absolute', left: 0, top: -HEADROOM * scale }}>
      {kind === 'shaker' ? <Shaker live={tool} colour={plan.colour} target={toolTarget} rim={frame.rim} rimHalf={rimHalf} /> : null}
      {kind === 'blender' ? <Blender live={tool} colour={plan.colour} target={toolTarget} rim={frame.rim} rimHalf={rimHalf} /> : null}
      {kind === 'mixingGlass' ? <MixingGlass live={tool} colour={plan.colour} target={toolTarget} clearY={frame.rim} rimHalf={rimHalf} /> : null}
      {behind.map((spec, i) => <Effect key={`${plan.index}b${i}`} spec={spec} t={t} frame={frame} surfaceY={restSurface} />)}
      {/* Bottles pouring into the tool pass behind the serving glass, not across it. */}
      {toolPour ? plan.toolPours.map((ph, i) => ph.hidden ? null : <Pours key={`${plan.index}tp${i}`} phase={ph} t={t} target={toolPour} />) : null}
    </Svg>
    <Reanimated.View nativeID="makeGlass" style={[{ position: 'absolute', left: GLASS_X * scale, top: 0, width: 200 * scale, height, transformOrigin: [100 * scale, 244 * scale, 0] }, pose]}>
      <CocktailGlass cocktail={cocktail} height={height} stage={glass} />
    </Reanimated.View>
    <Svg width={width} height={height + HEADROOM * scale} viewBox={`0 ${-HEADROOM} ${STAGE_W} ${STAGE_H + HEADROOM}`} style={{ position: 'absolute', left: 0, top: -HEADROOM * scale }}>
      {frame.opaque ? <>
        <Defs><ClipPath id={mouthId}>
          <Ellipse cx={GLASS_X + 100} cy={frame.rim} rx={frame.mouth.rx} ry={frame.mouth.ry} />
          <Rect x={0} y={-HEADROOM} width={STAGE_W} height={HEADROOM + frame.rim} />
        </ClipPath></Defs>
        <G clipPath={`url(#${mouthId})`}>{contents}</G>
        {/* The front of the rim, over the stream and spoon going in behind it. */}
        <Path d={lipD} stroke={frame.lip.stroke} strokeWidth={frame.lip.width} fill="none" />
      </> : contents}
      {front.map((spec, i) => <Effect key={`${plan.index}f${i}`} spec={spec} t={t} frame={frame} surfaceY={restSurface} kind={kind} />)}
    </Svg>
  </View>;
}

/**
 * The animated stage for the guided "Let's make it" mode. `step` runs 0..method.length (method.length = done). Moving
 * on a step plays it from where the last one ended; going back replays the earlier step; jumping snaps to the end of
 * the step; tapping the stage replays the current step. `active` pauses the stage while it's off screen.
 */
export function MakeStage({ cocktail, step, height, active = true }: { cocktail: Cocktail; step: number; height: number; active?: boolean }) {
  const reduced = useReducedMotion();
  const plans = useMemo(() => planStage(cocktail), [cocktail]);
  const index = Math.max(0, Math.min(plans.length - 1, Math.round(step)));
  const plan = plans[index] ?? plans[plans.length - 1];

  // Each step is a still; the liquid in it keeps moving on the stage clock, counted from when the still arrived.
  const clock = useSharedValue(0);
  const arrived = useSharedValue(0);
  const gen = useSharedValue(-1);
  // Until the new still's arrival has been recorded, read it as just arrived, so a frame never mixes two steps.
  const since = useDerivedValue(() => (gen.value === index ? Math.max(0, clock.value - arrived.value) : 0));
  useEffect(() => {
    arrived.value = clock.value;
    gen.value = index;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, plans]);

  const ticker = useFrameCallback((info) => { clock.value = info.timeSinceFirstFrame; }, false);
  useEffect(() => { ticker.setActive(active && !reduced); }, [ticker, active, reduced]);

  const tap = () => { void Haptics.selectionAsync().catch(() => undefined); };
  const scale = height / STAGE_H;
  return <Pressable onPress={tap} accessible accessibilityRole="image" accessibilityLabel={plan.label}
    style={{ width: STAGE_W * scale, height }}>
    <StageFrame cocktail={cocktail} plan={plan} clock={since} height={height} />
  </Pressable>;
}

/** If the animated stage ever fails, the guided mode carries on with the still drink instead of taking the screen down. */
export class SafeMakeStage extends Component<{ cocktail: Cocktail; step: number; height: number; active?: boolean }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.warn('Make stage failed, showing the still drink instead', error, info.componentStack); }
  render(): ReactNode {
    const { cocktail, step, height, active } = this.props;
    if (this.state.failed) return <View style={{ height, alignItems: 'center', justifyContent: 'flex-end' }}><CocktailGlass cocktail={cocktail} height={height} live={active} /></View>;
    return <MakeStage cocktail={cocktail} step={step} height={height} active={active} />;
  }
}
