import type { SharedValue } from 'react-native-reanimated';

/**
 * The guided "Let's make it" stage: the shared contract between the step reader, the glass, the tools and the
 * choreography. Everything visual is driven by SharedValues (0..1 unless noted) so the UI thread animates it, and so
 * a single frame can be rendered for previews by setting the values directly.
 *
 * Coordinates: one stage, viewBox 0 0 360 260. The serving glass is drawn in its own 200 x 260 space (see
 * CocktailGlass) placed at x + GLASS_X, so glass point (gx, gy) is stage point (gx + GLASS_X, gy). The surface the
 * glass stands on is y ≈ 248. Tools stand on the same surface to the left (x ≈ 20..130); bottles pour from the
 * upper right (x ≈ 250..350, y ≈ 0..90).
 */
export const STAGE_W = 360;
export const STAGE_H = 260;
export const GLASS_X = 80;
export const SURFACE_Y = 248;

/** What a step does. One per step; the choreography plays it, the glass and tools change state while it plays. */
export type Action =
  | 'idle'      // nothing visible changes (read, taste, set aside)
  | 'chill'     // chill or freeze the glass: frost forms
  | 'rim'       // salt/sugar rim
  | 'ice'       // ice goes into the glass (or tool, see Scene.into)
  | 'pour'      // measured pour of one or more ingredients
  | 'dash'      // dashes or drops (bitters, saline)
  | 'muddle'    // muddler presses fruit/herbs/sugar
  | 'shake'     // shake with ice
  | 'dryShake'  // shake without ice (egg white)
  | 'stir'      // stir with a bar spoon (in a mixing glass or the serving glass)
  | 'strain'    // strain or pour from a tool into the glass
  | 'blend'     // blender
  | 'top'       // top up with something fizzy or long (soda, prosecco, ginger beer)
  | 'float'     // float a layer on top over a spoon
  | 'layer'     // build distinct layers (shots, pousse-café), or sink a heavy syrup
  | 'garnish'   // garnish goes on
  | 'express'   // express a citrus peel over the drink (oil mist)
  | 'dust'      // grate or dust nutmeg, cinnamon, cocoa
  | 'flame'     // set alight (handled with care)
  | 'heat'      // warm or add hot water: steam
  | 'swizzle'   // swizzle stick spun between the palms in crushed ice
  | 'rinse'     // rinse the glass with a spirit and discard
  | 'cut'       // a strip of peel cut from the fruit and set ready
  | 'squeeze'   // a citrus half squeezed by hand (over the glass, or into a jigger on the side)
  | 'serve';    // the finished drink, presented

export type Tool = 'shaker' | 'mixingGlass' | 'blender' | null;

/** The serving glass's contents at the END of a step. All 0..1. */
export type GlassState = {
  fill: number;     // liquid level as a fraction of the finished drink's level
  ice: number;      // the drink's ice is in the glass (cubes / big cube / crushed, as the recipe serves it)
  rim: number;      // salt or sugar rim
  garnish: number;  // garnish placed
  foam: number;     // foam / crema / head risen on top
  under: number;    // a heavy layer settled at the bottom (grenadine, condensed milk)
  over: number;     // a floated layer on top (dark rum, red wine, espresso)
  fizz: number;     // bubbles rising
  frost: number;    // the glass is frosted from the freezer
  muddled: number;  // muddled fruit/herbs sit in the base
  heat: number;     // steaming hot
};
/** A tool's contents at the END of a step (tool shown beside the glass while in use). All 0..1. */
export type ToolState = { tool: Tool; fill: number; ice: number; muddled: number; frost: number };

/** One pour during a step: what colour flows, from where, into what, and how. */
export type Pour = {
  colour: string;               // hex of the stream
  into: 'glass' | 'tool';
  style: 'stream' | 'dash' | 'drops' | 'spoon' | 'fizz' | 'thick';
  share: number;                // fraction of the target vessel's final fill this pour adds (pours in a step add up to the change)
  label?: string;               // ingredient name, for accessibility
  squeeze?: boolean;            // squeezed straight from the fruit (shown as a squeeze, not a bottle)
};

/**
 * One beat of a step: a single thing the step does (one bottle poured, ice in, the tin sealed and shaken, the strain,
 * a garnish), in the order the method says it. A step plays its beats one after another; `from`/`to` are the glass and
 * tool before and after this beat, so the first beat starts at the step's `from` and the last ends at its `to`.
 */
export type Beat = {
  action: Action;
  into: 'glass' | 'tool';
  pours: Pour[];                // at most the pours this beat makes (one bottle each for pours; the strain's own pour)
  from: { glass: GlassState; tool: ToolState };
  to: { glass: GlassState; tool: ToolState };
  /** Natural length (ms) of this beat on its own; the choreography may lengthen it to fit its parts. */
  duration: number;
};

export type Scene = {
  action: Action;
  into: 'glass' | 'tool';       // where the action happens
  from: { glass: GlassState; tool: ToolState };
  to: { glass: GlassState; tool: ToolState };
  pours: Pour[];
  /** Milliseconds the action takes to play once (the stage then settles and idles). */
  duration: number;
  /** Everything the step does, in the order its text says it, one beat each (empty when nothing visible happens). */
  beats: Beat[];
};

/**
 * The liquid's colour as it builds: `colours` are the mixes the step passes through (first = at the step's start, last
 * = at its end), and `at` runs 0..colours.length - 1 between them (fractional = cross-fading). Optional: without it the
 * drink is drawn in its finished colour.
 */
export type Tint = { colours: string[]; at: SharedValue<number> };

/** Live values the choreography animates and the glass renders. All 0..1 except agitation (0..1.5) and swirl (radians/s). */
export type GlassLive = {
  fill: SharedValue<number>; ice: SharedValue<number>; rim: SharedValue<number>; garnish: SharedValue<number>;
  foam: SharedValue<number>; under: SharedValue<number>; over: SharedValue<number>; fizz: SharedValue<number>;
  frost: SharedValue<number>; muddled: SharedValue<number>; heat: SharedValue<number>;
  /** Energy put into the liquid (a pour landing, a stir, ice dropping): drives slosh and ripples, decays to 0. */
  agitation: SharedValue<number>;
  /** Stirring: angular speed of the vortex in radians per second (0 = still). */
  swirl: SharedValue<number>;
  /** Milliseconds since the stage opened, for anything that needs a clock (bubbles, ripples, physics). */
  clock: SharedValue<number>;
  /** What colour the drink is right now (the mix of what's been poured so far). */
  tint?: Tint;
  /** Liquids mixing in: each incoming pour's plume of its own colour, billowing down into the drink and dissolving. */
  mix?: Mixing;
  /**
   * The drink's sloshing right now (physics SL layout): its modes, their rates, the film on the wall, the stirring
   * vortex and the last big impact. Computed once per frame by the stage; without it the surface uses `agitation`.
   */
  slosh?: SharedValue<number[]>;
};

/**
 * Pours mixing into a drink that already has liquid in it. Per plume j: `colours[j]` its colour and `kinds[j]` how it
 * behaves (MIX_LIGHT spirits streak and mix fast, MIX_MEDIUM juices and sodas, MIX_HEAVY syrups and liqueurs sink and
 * curl, MIX_CREAM clouds), `alpha[j]` how strongly it shows (a clear spirit barely, orange juice boldly). `at` holds per plume [seconds since it started landing (< 0: not yet), seconds since it
 * stopped (< 0: still flowing), strength 0..1].
 */
export type Mixing = { colours: string[]; kinds: number[]; alpha: number[]; at: SharedValue<number[]> };
export const MIX_LIGHT = 0, MIX_MEDIUM = 1, MIX_HEAVY = 2, MIX_CREAM = 3;

/** Live values for a tool (shaker, mixing glass, blender). */
export type ToolLive = {
  fill: SharedValue<number>; ice: SharedValue<number>; muddled: SharedValue<number>; frost: SharedValue<number>;
  /** 0 = off stage left, 1 = standing in place. */
  enter: SharedValue<number>;
  /** Shaking / blending energy 0..1 (0 = still). */
  energy: SharedValue<number>;
  /** 0 = upright, 1 = fully tilted over the glass pouring (strain). */
  tilt: SharedValue<number>;
  /** Shaker lid / blender lid on (1) or off (0). */
  lid: SharedValue<number>;
  swirl: SharedValue<number>;
  clock: SharedValue<number>;
  /** What colour the tool's contents are right now: colours [before, after] this step's pours. */
  tint?: Tint;
  /** The contents sloshing as the tool moves: [surface tilt (radians, + = right side drops), its rate (1/s), ripple 0..1]. */
  slosh?: SharedValue<number[]>;
};
