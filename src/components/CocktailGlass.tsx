import { memo, useId, useMemo } from 'react';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Line, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import Reanimated, { useAnimatedProps, useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { useAmbientMotion } from '../lib/motionActivity';
import { useLoopClock } from '../lib/motionClock';
import { useReducedMotion } from '../lib/motionPreferences';
import type { Cocktail, DrinkLook } from '../lib/cocktails';
import { scenesFor } from '../lib/makeScenes';
import type { GlassLive } from './make/contract';
import { drop, G as GRAVITY, noise, particle, plunge, ring, SL, spring, NOTHING } from './make/physics';
import { stillComponent, useStillProps, useStillValue } from './make/still';

const AnimatedCircle = Reanimated.createAnimatedComponent(Circle);
const AnimatedPath = Reanimated.createAnimatedComponent(Path);
const AnimatedEllipse = Reanimated.createAnimatedComponent(Ellipse);

// Drawing space: 200 x 260, glass centred on x = 100, standing on a surface at y ≈ 248.
const W = 200, H = 260, CX = 100, PI = Math.PI, TAU = PI * 2;
/** How open an ellipse looks at a given height: we look down on the glass, so lower circles open up more. */
const k = (y: number) => .12 + .0004 * (y - 40);
const f = (n: number) => n.toFixed(1);
const P = (x: number, y: number) => `${f(x)},${f(y)}`;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Stable pseudo-random numbers, so every render of a drink looks identical. */
const rand = (n: number) => { 'worklet'; const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

const channels = (hex: string) => { const v = hex.replace('#', ''); return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)); };
const mix = (a: string, b: string, t: number) => {
  const from = channels(a), to = channels(b);
  return `#${from.map((c, i) => Math.round(c + (to[i] - c) * t).toString(16).padStart(2, '0')).join('')}`;
};
const darken = (hex: string, t: number) => mix(hex, '#000000', t);
const lighten = (hex: string, t: number) => mix(hex, '#FFFFFF', t);
const luminance = (hex: string) => { const [r, g, b] = channels(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

type Radius = (y: number) => number;
type Kind = 'rocks' | 'highball' | 'coupe' | 'wine' | 'glassMug' | 'copper' | 'cup';
type Fruit = 'lime' | 'lemon' | 'orange' | 'grapefruit' | 'pineapple' | 'cucumber' | 'banana' | 'kiwi' | 'watermelon';
type Geo = { rim: number; floor: number; base: number; r: Radius; ro: Radius; level: number; stem?: { foot: number; footR: number } };

const linear = (y0: number, r0: number, y1: number, r1: number): Radius => (y) => r0 + (r1 - r0) * (y - y0) / (y1 - y0);
/** A coupe: a shallow slice of a sphere, so the walls meet the rim at an angle. */
const bowl = (rim: number, depth: number, rx: number, c = .3): Radius => (y) => {
  const t = (y - rim) / depth;
  if (t >= 1) return 0;
  const u = c + (1 - c) * Math.max(0, t);
  return rx * Math.sqrt(1 - u * u) / Math.sqrt(1 - c * c);
};
/** A wine glass: narrower at the rim, widest a third of the way down, round at the bottom. */
const tulip = (rim: number, depth: number, top: number, widest: number): Radius => (y) => {
  const t = Math.max(0, (y - rim) / depth);
  if (t >= 1) return 0;
  if (t <= .42) return top + (widest - top) * Math.sin(t / .42 * PI / 2);
  const v = (t - .42) / .58;
  return widest * Math.sqrt(1 - v * v);
};

const GEO: Record<Kind, Geo> = {
  rocks: { rim: 92, floor: 212, base: 232, r: linear(92, 55, 212, 50), ro: linear(92, 59.5, 212, 54.5), level: 130 },
  highball: { rim: 42, floor: 216, base: 232, r: linear(42, 40, 216, 37), ro: linear(42, 43.6, 216, 40.6), level: 60 },
  coupe: { rim: 92, floor: 136, base: 139.3, r: bowl(92, 44, 72), ro: bowl(92, 47.5, 74.6), level: 101, stem: { foot: 232, footR: 44 } },
  wine: { rim: 38, floor: 146, base: 148.8, r: tulip(38, 108, 37, 50), ro: tulip(38, 111, 39.2, 52.4), level: 92, stem: { foot: 232, footR: 42 } },
  glassMug: { rim: 64, floor: 210, base: 224, r: linear(64, 44, 210, 41), ro: linear(64, 47.8, 210, 44.8), level: 78 },
  copper: { rim: 80, floor: 226, base: 230, r: linear(80, 51.5, 230, 46.5), ro: linear(80, 54.7, 230, 49.7), level: 90 },
  // A ceramic cup on its saucer, seen from a little higher so you can see into it (and the latte art).
  cup: { rim: 100, floor: 190, base: 196, r: linear(100, 50, 196, 34), ro: linear(100, 54, 196, 37), level: 107 },
};
/** Cups are drawn as if seen from higher up: their circles open up this much more. */
const CUP_VIEW = 2.1;

const FRUIT: Record<Fruit, { rind: string; zest: string; pith: string; flesh: string; juice: string }> = {
  lime: { rind: '#3F7F22', zest: '#78B443', pith: '#EEF5D2', flesh: '#B5D457', juice: '#E2EEA6' },
  lemon: { rind: '#DDA60B', zest: '#F7D746', pith: '#FFF9DC', flesh: '#F5DB62', juice: '#FFF3B3' },
  orange: { rind: '#D9670C', zest: '#F8A139', pith: '#FFEBD0', flesh: '#F59C33', juice: '#FFD495' },
  grapefruit: { rind: '#E58A42', zest: '#F7B77A', pith: '#FFEDE2', flesh: '#EC6A5E', juice: '#FFB6AA' },
  pineapple: { rind: '#94702A', zest: '#C9A245', pith: '#FFF1B8', flesh: '#F2C73C', juice: '#FFE78F' },
  cucumber: { rind: '#3E7A2E', zest: '#6FA34E', pith: '#E6F2CE', flesh: '#CFE6A6', juice: '#EEF7DA' },
  banana: { rind: '#E2C24A', zest: '#F2D86A', pith: '#FFF7D6', flesh: '#FAEFC4', juice: '#FFF8E0' },
  kiwi: { rind: '#7A5A32', zest: '#9A7A4A', pith: '#B9D86A', flesh: '#8DBB3E', juice: '#F4F7DA' },
  watermelon: { rind: '#2E7A3A', zest: '#5FA04A', pith: '#F2F6DA', flesh: '#EF5566', juice: '#F78A96' },
};

type GarnishKind = 'wheel' | 'wedge' | 'twist' | 'ribbon' | 'slices' | 'cherry' | 'olive' | 'onion' | 'beans' | 'mint' | 'herb' | 'berries' | 'dust' | 'rim' | 'celery' | 'stick';
type Berry = 'strawberry' | 'raspberry' | 'blackberry' | 'blueberry';
type Garnish = { kind: GarnishKind; fruit: Fruit; berry?: Berry; herb?: 'basil' | 'rosemary'; colour?: string };
type Spec = {
  kind: Kind; geo: Geo; level: number; liquid: string; alpha: number; veil: number; clear: boolean;
  ice: 'none' | 'cubes' | 'big' | 'crushed'; fizzy: boolean; hot: boolean;
  foam: null | { top: string; bottom: string; surface: string; thick: number; dots: string };
  under: string | null; over: string | null;
  /** A layered drink (B-52, pousse-café): its bands, bottom first, each a share of the drink. */
  layers: Layer[] | null;
  bitters: boolean; salt: boolean; chunks: boolean; muddledMint: boolean;
  garnish: Garnish[];
  look: DrinkLook;
};

type Layer = { colour: string; share: number };
const LAYERS = new Map<string, Layer[] | null>();
/** An ingredient's colour as it shows in a glass: clear spirits get a cool glassy tint, creamy things stay creamy. */
const shown = (colour: string, label = '') => /cream|milk|egg|coconut|yogh?urt/i.test(label) || luminance(colour) <= .88 ? colour : mix(colour, '#BFDCE3', .55);
/**
 * A layered drink's bands, read from its method: poured one on another over a spoon (pousse-café, B-52, black and tan),
 * each sits as its own band, bottom first. Null for everything else (a single float or sink is drawn as over / under).
 */
function layersOf(cocktail: Cocktail, iced: boolean): Layer[] | null {
  if (iced || !cocktail.method.some((step) => /spoon|layer/i.test(step))) return null;
  const known = LAYERS.get(cocktail.key);
  if (known !== undefined) return known;
  let out: Layer[] | null = null;
  try {
    const scenes = scenesFor(cocktail);
    const pours = scenes.flatMap((scene) => scene.pours.filter((p) => p.into === 'glass' && p.style !== 'dash' && p.style !== 'drops' && p.share > 0).map((p) => ({ p, action: scene.action })));
    const spooned = scenes.some((scene) => scene.action === 'layer' && scene.pours.some((p) => p.into === 'glass' && p.style === 'spoon'));
    const builtUp = pours[0]?.action === 'layer' && pours.some((x) => x.p.style === 'spoon');
    if ((spooned || builtUp) && pours.length >= 2) {
      const bands: Layer[] = [];
      for (const { p } of pours) {
        const colour = shown(p.colour, p.label);
        const last = bands[bands.length - 1];
        if (last && last.colour === colour) last.share += p.share; else bands.push({ colour, share: p.share });
      }
      const total = bands.reduce((a, b) => a + b.share, 0);
      out = bands.length >= 2 && total > 0 ? bands.map((b) => ({ colour: b.colour, share: b.share / total })) : null;
    }
  } catch { out = null; }
  LAYERS.set(cocktail.key, out);
  return out;
}
/** Grenadine settles in a layer only when it goes into the glass last: not when it's shaken, blended or stirred in, then or later. */
function grenadineSinks(cocktail: Cocktail) {
  const steps = cocktail.method;
  return steps.some((step, i) => /grenadine/i.test(step) && !/shake|blend|stir/i.test(step)
    && !steps.slice(i + 1).some((later) => /\bshaker\b|\btins?\b|\bblender\b|\bshake\b[^.]*\b(ice|seconds|hard)\b/i.test(later)));
}

const FIZZ = ['soda-water', 'sparkling-water', 'tonic-water', 'ginger-beer', 'ginger-ale', 'coke', 'diet-coke', 'lemonade', 'lemon-lime-soda', 'champagne', 'prosecco', 'grapefruit-soda', 'beer', 'cider', 'red-bull'];
const OPAQUE = ['cream', 'milk', 'coconut-cream', 'irish-cream', 'tomato-juice', 'orange-juice', 'pineapple-juice', 'mango-juice', 'peach-juice', 'espresso'];
/** Drinks with something floated on top (a dark rum, a red wine) that sits as a darker layer. */
/** Milk foam, a thick cappuccino cap, a smoothie's froth, or a cloud of whipped coffee. */
const FOAMS: Record<NonNullable<DrinkLook['foam']>, (liquid: string) => NonNullable<Spec['foam']>> = {
  milk: () => ({ top: '#FFFCF5', bottom: '#EFE4D2', surface: '#FBF6EC', thick: 10, dots: '#E8DCC8' }),
  thick: () => ({ top: '#FFFDF8', bottom: '#F1E8D8', surface: '#FCF8F0', thick: 20, dots: '#E6D9C4' }),
  froth: (liquid) => ({ top: lighten(liquid, .35), bottom: lighten(liquid, .12), surface: lighten(liquid, .3), thick: 7, dots: darken(liquid, .08) }),
  'whipped-coffee': () => ({ top: '#DDA86C', bottom: '#B97B43', surface: '#D59D60', thick: 26, dots: '#B07A45' }),
};
const FLOATS: Record<string, string> = { 'dark-and-stormy': '#4B2A17', 'new-york-sour': '#6E1A2A', 'black-velvet': '#2A1A12' };

/** Reads the garnish line ("Orange slice and cocktail cherry", "Lemon twist or an olive") into things to draw. */
function garnishFor(text: string | undefined, kind: Kind): Garnish[] {
  if (!text) return [];
  const options = text.split(/\s+or\s+/i);
  const chosen = options.find((option) => /olive|onion/i.test(option)) ?? options[0];
  const out: Garnish[] = [];
  for (const raw of chosen.split(/\s+and\s+|,\s*/i)) {
    const g = raw.toLowerCase();
    const fruit: Fruit = /banana/.test(g) ? 'banana' : /kiwi/.test(g) ? 'kiwi' : /watermelon/.test(g) ? 'watermelon' : /pineapple/.test(g) ? 'pineapple' : /grapefruit/.test(g) ? 'grapefruit' : /orange/.test(g) ? 'orange' : /lime/.test(g) ? 'lime' : /cucumber/.test(g) ? 'cucumber' : 'lemon';
    const add = (what: GarnishKind, extra: Partial<Garnish> = {}) => out.push({ kind: what, fruit, ...extra });
    if (/whipped cream|sprinkles|marshmallow/.test(g)) continue;
    if (/cinnamon stick/.test(g)) add('stick');
    else if (/olive/.test(g)) add('olive');
    else if (/onion/.test(g)) add('onion');
    else if (/cherry/.test(g)) add('cherry');
    else if (/coffee/.test(g)) add('beans');
    else if (/celery/.test(g)) add('celery');
    else if (/mint/.test(g)) add('mint');
    else if (/basil/.test(g)) add('herb', { herb: 'basil' });
    else if (/rosemary|thyme/.test(g)) add('herb', { herb: 'rosemary' });
    else if (/strawberr/.test(g)) add('berries', { berry: 'strawberry' });
    else if (/raspberr/.test(g)) add('berries', { berry: 'raspberry' });
    else if (/blackberr/.test(g)) add('berries', { berry: 'blackberry' });
    else if (/blueberr/.test(g)) add('berries', { berry: 'blueberry' });
    else if (/nutmeg|cinnamon|cocoa|chocolate/.test(g)) add('dust', { colour: /cocoa|chocolate/.test(g) ? '#4A2C1C' : /cinnamon/.test(g) ? '#9A5B2E' : '#8A5A34' });
    else if (/(salt|sugar) rim/.test(g)) add('rim');
    else if (/wheel|slice/.test(g)) add(kind === 'wine' ? 'slices' : 'wheel');
    else if (/wedge/.test(g)) add('wedge');
    else if (/peel|twist|ribbon/.test(g)) add(fruit === 'cucumber' ? 'ribbon' : 'twist');
  }
  return out;
}

/** Everything the drawing needs to know, read from the recipe: glass, ice, fizz, foam, layers and garnish. */
function specFor(cocktail: Cocktail): Spec {
  const keys = new Set(cocktail.ingredients.flatMap((item) => item.key ? [item.key, ...(item.alt ?? [])] : []));
  // Ice used only to shake or stir, or blended into the drink, never shows as cubes in the glass (a recipe may list
  // ice twice: for the shaker, and crushed for the glass).
  const inGlass = cocktail.ingredients.find((item) => item.key === null && /^ice$/i.test(item.name) && !/^for (shaking|stirring)$/i.test(item.amount));
  const blended = !!inGlass && /blend/i.test(inGlass.amount);
  const look = cocktail.look ?? {};
  const hot = (cocktail.shape === 'mug' || cocktail.shape === 'cup') && !inGlass;
  const kind: Kind = cocktail.shape === 'cup' ? 'cup' : cocktail.shape === 'mug' ? hot ? 'glassMug' : 'copper' : cocktail.shape === 'beer' ? 'highball' : cocktail.shape;
  const geo = GEO[kind];
  const ice = !inGlass || blended || kind === 'coupe' || hot ? 'none'
    : /crushed/i.test(inGlass.amount) ? 'crushed' : /large cube/i.test(inGlass.amount) ? 'big' : 'cubes';
  const clear = luminance(cocktail.liquid) > .91;
  const opaque = !!look.opaque || blended || OPAQUE.some((key) => keys.has(key));
  const liquid = clear ? mix(cocktail.liquid, '#D6ECF0', .5) : cocktail.liquid;
  const crema = keys.has('espresso') && kind === 'coupe';
  const creamTop = keys.has('cream') && kind === 'glassMug';
  const beerHead = keys.has('beer') && (kind === 'highball' || kind === 'rocks');
  const foam = look.foam ? FOAMS[look.foam](cocktail.liquid) : keys.has('eggs') ? { top: '#FFFDF6', bottom: '#F1E7CF', surface: '#FCF8EE', thick: 15, dots: '#DCCCA6' }
    : beerHead ? { top: '#FFFDF6', bottom: '#F4EBD2', surface: '#FFFBF1', thick: 12, dots: '#E6DCC0' }
    : crema ? { top: '#D7A472', bottom: '#9C6439', surface: '#CF9B67', thick: 6, dots: '#A86F42' }
      : creamTop ? { top: '#FBF6EA', bottom: '#E9DDC4', surface: '#F7F0E2', thick: 18, dots: '#E2D3B5' } : null;
  const level = kind === 'cup' ? geo.level : ice === 'crushed' ? geo.rim + 12 : ice === 'big' && kind === 'rocks' ? 132 : hot ? geo.rim + 14 : look.whip ? geo.rim + 16 : geo.level;
  const layers = layersOf(cocktail, ice !== 'none');
  return {
    kind, geo, level, liquid, ice, hot, foam, layers,
    alpha: opaque ? 1 : clear ? .45 : .9,
    veil: opaque ? .35 : clear ? .1 : .2, clear,
    fizzy: FIZZ.some((key) => keys.has(key)),
    // Grenadine only settles in a layer when it's poured in last, not when it's shaken or blended into the drink.
    under: layers ? null : look.sink ? look.sink : keys.has('grenadine') && grenadineSinks(cocktail) ? '#B81D34'
      : cocktail.key === 'white-russian' ? '#4A2B17' : null,
    over: layers ? null : look.float ?? FLOATS[cocktail.key] ?? null,
    bitters: keys.has('eggs') && keys.has('bitters'),
    salt: cocktail.ingredients.some((item) => item.key === null && /salt|sugar/i.test(item.name) && /rim/i.test(item.amount)) || /(salt|sugar) rim/i.test(cocktail.garnish ?? ''),
    chunks: ice === 'crushed' && keys.has('lime'),
    muddledMint: ice === 'crushed' && keys.has('mint') && kind === 'highball',
    garnish: garnishFor(cocktail.garnish, kind),
    look,
  };
}

/** A layered drink's bands as a vertical gradient from the surface (offset 0) to the floor (1): crisp bands, soft seams. */
function layerStops(s: Spec, surfaceAt: (fill: number) => number) {
  if (!s.layers) return [];
  const { level, geo: { floor } } = s;
  const span = floor - level, soft = 1.8 / span;
  const out: { offset: number; colour: string }[] = [];
  let below = 0;
  const seams: number[] = [];
  for (let i = 0; i < s.layers.length - 1; i++) { below += s.layers[i].share; seams.push((surfaceAt(below) - level) / span); }
  // Top band first.
  const bands = s.layers.slice().reverse(), cuts = seams.slice().reverse();
  bands.forEach((band, i) => {
    const from = i === 0 ? 0 : cuts[i - 1] + soft, to = i === bands.length - 1 ? 1 : cuts[i] - soft;
    out.push({ offset: Math.max(0, Math.min(1, from)), colour: band.colour }, { offset: Math.max(0, Math.min(1, to)), colour: band.colour });
  });
  return out;
}
/** The liquid's side-lit shading on its own (dark edges, a lit band left of centre), to lay over a flat colour. */
const SHADE: [number, string, number][] = [[0, '#000000', .14], [.14, '#000000', .03], [.38, '#FFFFFF', .16], [.62, '#FFFFFF', 0], [.88, '#000000', .05], [1, '#000000', .16]];
/** Stops are read straight off the gradient's children, so this returns the elements rather than a component. */
const shadeStops = () => SHADE.map(([offset, colour, opacity]) => <Stop key={offset} offset={offset} stopColor={colour} stopOpacity={opacity} />);

export type GlassFrame = {
  kind: Kind; stemmed: boolean;
  /** Glass space (200 x 260): rim and inner floor heights, the finished drink's surface, and the base. */
  rim: number; floor: number; base: number; level: number;
  /** Inner radius at a height. */
  radiusAt: (y: number) => number;
  /** Where the surface sits when the glass holds `fill` (0..1) of the finished drink, by volume (a coupe fills fast at the bottom, slow at the top). */
  surfaceAt: (fill: number) => number;
  /** How the drink is served: ice in the glass, and whether it has foam, fizz, layers, a rim, a garnish, steam. */
  ice: Spec['ice']; foam: boolean; fizzy: boolean; under: string | null; over: string | null; salt: boolean; garnish: boolean; hot: boolean;
  liquid: string;
  /** A layered drink's bands, bottom first (see layersOf), or null. */
  layers: { colour: string; share: number }[] | null;
  /**
   * Opaque vessels (copper mug, ceramic cup): their contents show only through the mouth, from above. `mouth` is the
   * inner rim ellipse (glass space) and `lip` the outer rim ring, for drawing things that go into the vessel behind it.
   */
  opaque: boolean;
  mouth: { rx: number; ry: number };
  lip: { rx: number; ry: number; stroke: string; width: number };
  /** Where the surface is drawn for `fill`: as surfaceAt, but foreshortened in an opaque vessel seen from above. */
  seenAt: (fill: number) => number;
  /**
   * The ice as the live glass drops it, for the stage's sloshing: per piece [ice progress (0..1) at which it is let go,
   * size, x offset from the centre]; crushed ice comes as three scoops.
   */
  drops: number[];
};
/** The glass's geometry and features for a recipe, for the make stage: tools, pours and garnish line up with it. */
const FRAMES = new WeakMap<Cocktail, GlassFrame>();
export function glassFrame(cocktail: Cocktail): GlassFrame {
  let frame = FRAMES.get(cocktail);
  if (!frame) { frame = frameFor(specFor(cocktail)); FRAMES.set(cocktail, frame); }
  return frame;
}

/** A garnish piece as the live glass starts to show it, so the make stage can carry the real thing to that spot. */
export type GarnishSpot = {
  kind: GarnishKind; fruit: Fruit; berry?: Berry; herb?: 'basil' | 'rosemary';
  /** Glass space: where the piece first appears (its arrival start) and where it comes to rest. */
  x: number; y: number; restX: number; restY: number;
  /** Seconds into the garnish's arrival (GARNISH_TIME of physics) at which this piece appears. */
  delay: number;
};
/**
 * Every garnish piece the live glass drops, lowers or floats in, in the order (and with the stagger) it plays them:
 * mirrors the stage drawing in buildStage, so keep the two in step.
 */
export function garnishSpots(cocktail: Cocktail): GarnishSpot[] {
  const s = specFor(cocktail);
  const { geo, kind, level, look } = s;
  const { rim, floor, r, ro } = geo;
  const stemmed = !!geo.stem, crushed = s.ice === 'crushed', rimX = CX + ro(rim), dome = kind === 'highball' ? 13 : 15;
  const out: GarnishSpot[] = [];
  let order = 0;
  const next = () => (order++) * .22;
  const add = (g: Garnish, restX: number, restY: number, dx: number, dy: number, delay: number) => out.push({ kind: g.kind, fruit: g.fruit, berry: g.berry, herb: g.herb, x: restX + dx, y: restY + dy, restX, restY, delay });
  const find = (pred: (g: Garnish) => boolean) => s.garnish.find(pred);
  const cherryOnWhip = !!look.whip && s.garnish.some((item) => item.kind === 'cherry');
  const fruitDrink = find((g) => g.kind === 'slices');
  if (fruitDrink) { add(fruitDrink, CX - 18, level + 24, 0, -70, next()); add(fruitDrink, CX + 21, level + 34, 0, -80, next()); }
  const celery = find((g) => g.kind === 'celery');
  if (celery) add(celery, CX + 30, rim - 14, 0, -60, next());
  const twist = stemmed ? undefined : find((g) => g.kind === 'twist');
  if (twist) {
    const tx = CX + r(rim) * .2, ty = level + 26, l = Math.hypot(tx - rimX - 3, ty - rim + 24) || 1;
    add(twist, rimX - 4, level - 6, -(tx - rimX - 3) / l * 46, -(ty - rim + 24) / l * 46, next());
  }
  const ribbon = find((g) => g.kind === 'ribbon');
  if (ribbon && kind !== 'coupe' && kind !== 'copper') add(ribbon, CX - r(rim) * .5, rim - 16, 0, -60, next());
  const stick = find((g) => g.kind === 'stick');
  if (stick) add(stick, CX + r(rim) * .42, rim - 40, 0, -60, next());
  if (look.straw) next();
  const pick = find((g) => (g.kind === 'cherry' && !cherryOnWhip) || g.kind === 'olive' || g.kind === 'onion');
  if (pick) {
    const side = s.garnish.some((g) => g.kind === 'wheel' || g.kind === 'wedge' || (g.kind === 'twist' && stemmed)) ? -1 : 1;
    const from = { x: CX + side * r(rim) * .72, y: Math.max(10, rim - 34) }, to = { x: CX - side * r(level) * .22, y: Math.min(floor - 8, level + 34) };
    const l = Math.hypot(to.x - from.x, to.y - from.y) || 1, ux = (to.x - from.x) / l, uy = (to.y - from.y) / l;
    // The piece (cherry, olive) sits near the pick's tip; it slides in along the pick.
    add(pick, from.x + (to.x - from.x) * .88, from.y + (to.y - from.y) * .88, -ux * 60, -uy * 60, next());
  }
  if (look.marshmallows) next();
  if (look.scoop) next();
  if (s.bitters) next();
  const beans = find((g) => g.kind === 'beans');
  if (beans) [[-11, 1.5], [1, -1.5], [12, 1]].forEach(([dx, dy], i) => add(beans, CX + dx, level + dy, 0, -(46 + i * 8), next()));
  for (const g of s.garnish) {
    if (g.kind === 'wheel') { const rr = kind === 'coupe' ? 17 : 15; add(g, rimX - 3, rim - rr * .45, 0, -64, next()); }
    else if (g.kind === 'wedge') add(g, rimX - 2, rim - 1, 0, -64, next());
    else if (g.kind === 'twist' && stemmed) add(g, rimX + 2, rim - 10, 0, -56, next());
    else if (g.kind === 'mint' || g.kind === 'herb') {
      const x = crushed ? CX - 14 : CX - 12, y = crushed ? rim - dome + 6 : kind === 'wine' ? level + 2 : rim + 2;
      add(g, x, y - 14, 0, -54, next());
    } else if (g.kind === 'berries') {
      const side = s.garnish.some((o) => o.kind === 'wheel' || o.kind === 'wedge' || (o.kind === 'twist' && stemmed)) ? -1 : 1;
      const bx = side === -1 || s.garnish.some((o) => o.kind === 'twist' && !geo.stem) ? CX - ro(rim) + 6 : rimX - 4;
      add(g, bx, rim - 7, 0, -60, next());
    }
  }
  return out;
}
function frameFor(s: Spec): GlassFrame {
  const { rim, floor, base, r } = s.geo;
  // Volume below each height, integrated in 1-unit slices from the floor up.
  const top = Math.floor(floor - rim);
  const volume: number[] = [0];
  for (let i = 1; i <= top; i++) { const rr = r(floor - i + .5); volume.push(volume[i - 1] + rr * rr); }
  const below = (y: number) => { const h = Math.max(0, Math.min(top, floor - y)); const i = Math.floor(h); return volume[i] + (volume[Math.min(top, i + 1)] - volume[i]) * (h - i); };
  const full = below(s.level);
  const levels = Array.from({ length: 101 }, (_, n) => {
    const want = full * n / 100;
    let lo = s.level, hi = floor;
    for (let k2 = 0; k2 < 24; k2++) { const mid = (lo + hi) / 2; if (below(mid) > want) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  });
  const surfaceAt = (fill: number) => {
    'worklet';
    const x = Math.max(0, Math.min(1, fill)) * 100, i = Math.floor(x);
    return i >= 100 ? levels[100] : levels[i] + (levels[i + 1] - levels[i]) * (x - i);
  };
  const opaque = s.kind === 'copper' || s.kind === 'cup';
  const view = s.kind === 'cup' ? CUP_VIEW : 1;
  // Opaque vessels are seen into from above: depth below the finished level is foreshortened (as the live glass draws it).
  const sink = opaque ? Math.max(.05, (rim + 1.7 * r(rim) * k(rim) * view - s.level) / (floor - s.level)) : 1;
  const lvl = s.level;
  const seenAt = (fill: number) => {
    'worklet';
    const y = surfaceAt(fill);
    return y > lvl ? lvl + (y - lvl) * sink : y;
  };
  const ro = s.geo.ro(rim);
  const lip = s.kind === 'cup' ? { rx: ro - 2, ry: (ro - 2) * k(rim) * view, stroke: '#FFFFFF', width: 3.6 } : { rx: ro - 1.6, ry: (ro - 1.6) * k(rim), stroke: '#F3B988', width: 3.4 };
  // The same cubes, in the same order, as buildStage drops them.
  const finals = cubesFor(s).sort((a, b) => b.y - a.y);
  const drops = s.ice === 'crushed' ? [0, 9, 0, .19, 9, 0, .38, 9, 0]
    : finals.flatMap((c, n) => [finals.length > 1 ? .5 * n / (finals.length - 1) : .1, c.s, c.x - CX]);
  return {
    opaque, mouth: { rx: r(rim), ry: r(rim) * k(rim) * view }, lip, seenAt, drops,
    kind: s.kind, stemmed: !!s.geo.stem, rim, floor, base, level: s.level, radiusAt: r, surfaceAt,
    ice: s.ice, foam: !!s.foam, fizzy: s.fizzy, under: s.under, over: s.over, salt: s.salt, garnish: s.garnish.length > 0, hot: s.hot, liquid: s.liquid, layers: s.layers,
  };
}

// ---------- geometry ----------
function wall(r: Radius, from: number, to: number, side: -1 | 1) {
  const steps = Math.max(2, Math.ceil(Math.abs(to - from) / 3));
  return Array.from({ length: steps + 1 }, (_, i) => { const y = from + (to - from) * i / steps; return P(CX + side * r(y), y); });
}
/** Set while building a cup, which is seen from higher up. */
let VIEW = 1;
function arc(cy: number, rx: number, a0: number, a1: number, n = 28) {
  const ry = rx * k(cy) * VIEW;
  return Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return P(CX + rx * Math.cos(a), cy + ry * Math.sin(a)); });
}
const closed = (...parts: string[][]) => `M${parts.flat().join('L')}Z`;
const open = (...parts: string[][]) => `M${parts.flat().join('L')}`;
const circle = (x: number, y: number, r: number) => `M${f(x - r)},${f(y)}a${f(r)},${f(r)} 0 1,0 ${f(r * 2)},0a${f(r)},${f(r)} 0 1,0 ${f(-r * 2)},0`;
const oval = (x: number, y: number, rx: number, ry: number) => `M${f(x - rx)},${f(y)}a${f(rx)},${f(ry)} 0 1,0 ${f(rx * 2)},0a${f(rx)},${f(ry)} 0 1,0 ${f(-rx * 2)},0`;
const streak = (r: Radius, from: number, to: number, fac: number, side: -1 | 1) =>
  open(Array.from({ length: 13 }, (_, i) => { const y = from + (to - from) * i / 12; return P(CX + side * r(y) * fac, y); }));
function pebble(x: number, y: number, size: number, seed: number) {
  const points = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * TAU + rand(seed + i) * .7;
    const rr = size * (.72 + rand(seed + i * 3.1) * .4);
    return P(x + Math.cos(a) * rr, y + Math.sin(a) * rr * .82);
  });
  return `M${points.join('L')}Z`;
}
/** A strip of citrus peel along a curve: tapered ends, a sheen down the middle, the white pith showing on one cut edge. */
function peel(ax: number, ay: number, cx: number, cy: number, bx: number, by: number, width: number) {
  const n = 26;
  const at = (t: number) => ({
    x: (1 - t) ** 2 * ax + 2 * (1 - t) * t * cx + t * t * bx, y: (1 - t) ** 2 * ay + 2 * (1 - t) * t * cy + t * t * by,
    dx: 2 * (1 - t) * (cx - ax) + 2 * t * (bx - cx), dy: 2 * (1 - t) * (cy - ay) + 2 * t * (by - cy),
  });
  const band = (scale: number, shift: number) => {
    const left: string[] = [], right: string[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, q = at(t), length = Math.hypot(q.dx, q.dy) || 1;
      const nx = -q.dy / length, ny = q.dx / length;
      const w = (width * Math.pow(Math.sin(PI * t), .5) + .5) * scale / 2, o = width * shift;
      left.push(P(q.x + nx * (w + o), q.y + ny * (w + o)));
      right.push(P(q.x - nx * (w - o), q.y - ny * (w - o)));
    }
    return { shape: `M${left.join('L')}L${right.reverse().join('L')}Z`, edge: `M${left.join('L')}` };
  };
  const outer = band(1, 0);
  const pores = Array.from({ length: 16 }, (_, i) => {
    const t = .12 + .76 * rand(i * 3 + 150), q = at(t), length = Math.hypot(q.dx, q.dy) || 1;
    const spread = (rand(i * 5 + 151) - .5) * width * .7 * Math.sin(PI * t);
    return circle(q.x - q.dy / length * spread, q.y + q.dx / length * spread, .45);
  }).join('');
  return { shape: outer.shape, pith: outer.edge, sheen: band(.32, -.14).shape, pores };
}

function Peel({ fruit, from, via, to, width, flesh = false }: { fruit: Fruit; from: [number, number]; via: [number, number]; to: [number, number]; width: number; flesh?: boolean }) {
  const c = FRUIT[fruit];
  const p = peel(from[0], from[1], via[0], via[1], to[0], to[1], width);
  // A cucumber ribbon is all flesh with a thin dark green skin along one edge.
  if (flesh) return <G>
    <Path d={p.shape} fill={c.flesh} fillOpacity={.92} stroke={c.zest} strokeWidth={.6} />
    <Path d={p.pith} stroke={c.rind} strokeWidth={1.8} fill="none" strokeLinecap="round" />
    <Path d={p.sheen} fill={c.juice} opacity={.8} />
  </G>;
  return <G>
    <Path d={p.shape} fill={c.rind} stroke={darken(c.rind, .2)} strokeWidth={.6} />
    <Path d={p.pith} stroke={c.pith} strokeWidth={1.5} fill="none" strokeLinecap="round" />
    <Path d={p.sheen} fill={c.zest} opacity={.85} />
    <Path d={p.pores} fill={darken(c.rind, .25)} opacity={.5} />
  </G>;
}

function sector(x: number, y: number, r0: number, r1: number, a0: number, a1: number) {
  const at = (r: number, a: number) => P(x + Math.cos(a) * r, y + Math.sin(a) * r);
  return `M${at(r0, a0)}L${at(r1, a0)}A${f(r1)},${f(r1)} 0 0,1 ${at(r1, a1)}L${at(r0, a1)}Z`;
}

function build(s: Spec) {
  VIEW = s.kind === 'cup' ? CUP_VIEW : 1;
  try { return buildShapes(s); } finally { VIEW = 1; }
}
function buildShapes(s: Spec) {
  const { geo, level, kind } = s;
  const { rim, floor, base, r, ro } = geo;
  const rxL = r(level);
  const tumbler = kind === 'rocks' || kind === 'highball' || kind === 'glassMug';
  const cold = s.ice !== 'none' && (kind === 'rocks' || kind === 'highball' || kind === 'copper');
  const drops = cold ? Array.from({ length: kind === 'rocks' ? 9 : 16 }, (_, i) => {
    const y = lerp(Math.max(level + 14, rim + 16), kind === 'copper' ? base - 18 : floor - 4, rand(i * 3 + 1));
    const u = (rand(i * 7 + 2) * 2 - 1) * .8;
    return { x: CX + u * ro(y), y, size: (1.1 + rand(i * 11 + 5) * 1.7) * (1 - Math.abs(u) * .35) };
  }) : [];
  const tear = (x: number, y: number, rr: number) => `M${P(x, y - rr * 1.7)}C${P(x + rr * .55, y - rr * .95)} ${P(x + rr, y - rr * .45)} ${P(x + rr, y + rr * .05)}A${f(rr)},${f(rr)} 0 0,1 ${P(x - rr, y + rr * .05)}C${P(x - rr, y - rr * .45)} ${P(x - rr * .55, y - rr * .95)} ${P(x, y - rr * 1.7)}Z`;
  const wetPebbles: string[] = [];
  let mound: { x: number; y: number; size: number; seed: number }[] = [];
  if (s.ice === 'crushed') {
    let seed = 1;
    for (let y = level + 6; y < floor - 4; y += 9) {
      for (let x = CX - r(y) + 7; x < CX + r(y) - 6; x += 11) {
        wetPebbles.push(pebble(x + (rand(seed) - .5) * 5, y + (rand(seed + 1) - .5) * 4, 4.4 + rand(seed + 2) * 2.2, seed * 7));
        seed++;
      }
    }
    const dome = kind === 'highball' ? 13 : 15;
    mound = Array.from({ length: 46 }, (_, i) => {
      const u = rand(i * 5 + 3) * 2 - 1;
      return { x: CX + u * r(rim) * .92, y: lerp(rim - dome * (1 - u * u), level - 2, rand(i * 9 + 4)), size: 4.6 + rand(i * 13 + 7) * 2.6, seed: i * 17 + 3 };
    });
  }
  const bubbles = s.fizzy ? Array.from({ length: 18 }, (_, i) => {
    const y = lerp(level + 8, floor - 6, rand(i * 4 + 9));
    const side = i % 3 - 1;
    const x = side === 0 ? CX + (rand(i * 6 + 2) - .5) * r(y) : CX + side * Math.max(0, r(y) - 2.5 - rand(i * 8 + 1) * 5);
    return circle(x, y, .8 + rand(i * 2 + 5) * 1.1);
  }).join('') : '';
  const dimples: { x: number; y: number; rx: number; ry: number }[] = [];
  if (kind === 'copper') {
    for (let row = 0; row < 9; row++) {
      const y = rim + 18 + row * 15.5;
      for (let col = 0; col < 10; col++) {
        const u = -.88 + col * (1.76 / 9) + (row % 2) * .09;
        if (Math.abs(u) > .92) continue;
        const seed = row * 8 + col;
        dimples.push({ x: CX + u * ro(y) + (rand(seed + 200) - .5) * 6, y: y + (rand(seed + 300) - .5) * 6, rx: (3.8 + rand(seed + 400) * 2.8) * Math.sqrt(1 - u * u), ry: 3 + rand(seed + 500) * 1.6 });
      }
    }
  }
  const ryL = rxL * k(level) * VIEW;
  const tilt = kind === 'cup' ? 1.6 : Math.min(3.8 + ryL * .25, Math.max(3, (level - rim) * .55)), ripple = kind === 'cup' ? .8 : 1.3, pad = tilt + ripple + .6;
  return {
    rxL, ryL, tumbler, wave: { level, rx: rxL, ry: ryL, tilt, ripple },
    belowClip: closed(wall(r, level - pad, floor, -1), arc(floor, r(floor), PI, 0), wall(r, floor, level - pad, 1), arc(level - pad, r(level - pad), 0, PI)),
    bodyBottom: `M${[...wall(r, level, floor, -1), ...arc(floor, r(floor), PI, 0), ...wall(r, floor, level, 1)].join('L')}`,
    outer: closed(wall(ro, rim, base, -1), arc(base, ro(base), PI, 0), wall(ro, base, rim, 1), arc(rim, ro(rim), 0, -PI)),
    above: closed(wall(r, rim, level, -1), arc(level, rxL, PI, 0), wall(r, level, rim, 1), arc(rim, r(rim), 0, -PI)),
    baseBlock: closed(wall(ro, floor, base, -1), arc(base, ro(base), PI, 0), wall(ro, base, floor, 1), arc(floor, r(floor), 0, PI)),
    floorFront: open(arc(floor, r(floor), PI, 0)),
    baseFront: open(arc(base, ro(base), PI * .92, PI * .08)),
    baseShine: open(arc(lerp(floor, base, .55), ro(base) * .72, PI * .86, PI * .62, 10)),
    rimFront: open(arc(rim, ro(rim), PI, 0)),
    rimInnerFront: open(arc(rim, r(rim), PI, 0)),
    rimBack: open(arc(rim, r(rim), 0, -PI)),
    salt: s.salt ? (['shade', 'grain'] as const).map((layer) => Array.from({ length: 90 }, (_, i) => {
      const a = lerp(PI * 1.03, PI * .4, rand(i * 3 + 90));
      const size = .5 + rand(i * 11 + 93) * .95;
      const x = CX + ro(rim) * Math.cos(a) + (rand(i * 5 + 91) - .5) * 1.6 + (layer === 'shade' ? .4 : 0);
      const y = rim + ro(rim) * k(rim) * Math.sin(a) + (rand(i * 7 + 92) - .35) * 3.6 + (layer === 'shade' ? .5 : 0);
      const turn = rand(i * 13 + 94) * PI;
      return `M${[0, 1, 2, 3].map((corner) => P(x + Math.cos(turn + corner * PI / 2) * size, y + Math.sin(turn + corner * PI / 2) * size)).join('L')}Z`;
    }).join('')) : null,
    facets: kind === 'rocks' ? [-.8, -.54, -.27, 0, .27, .54, .8].map((u) => `M${P(CX + u * ro(floor + 4), floor + 4 + Math.sqrt(1 - u * u) * r(floor) * k(floor))}L${P(CX + u * ro(base - 2), base - 2 + Math.sqrt(1 - u * u) * ro(base) * k(base) * .9)}`).join('') : '',
    streaks: kind === 'coupe' ? [{ d: streak(r, rim + 5, rim + 28, .82, -1), w: 4.5, o: .55 }, { d: streak(r, rim + 6, rim + 20, .86, 1), w: 2, o: .35 }]
      : kind === 'wine' ? [{ d: streak(r, rim + 16, rim + 78, .78, -1), w: 6, o: .45 }, { d: streak(r, rim + 22, rim + 60, .6, -1), w: 1.6, o: .3 }, { d: streak(r, rim + 20, rim + 62, .86, 1), w: 2.5, o: .3 }]
        : kind === 'copper' || kind === 'cup' ? [{ d: streak(ro, rim + 12, base - 14, .56, -1), w: 6, o: .32 }, { d: streak(ro, rim + 16, base - 20, .74, 1), w: 2, o: .2 }]
          : [{ d: streak(r, rim + 10, floor - 6, .74, -1), w: 7, o: .38 }, { d: streak(r, rim + 14, floor - 14, .56, -1), w: 2, o: .3 }, { d: streak(r, rim + 16, floor - 20, .86, 1), w: 3, o: .3 }],
    dropBody: drops.map((d) => tear(d.x, d.y, d.size)).join(''),
    dropShine: drops.map((d) => circle(d.x - d.size * .38, d.y - d.size * .2, d.size * .28)).join(''),
    dropGlow: drops.map((d) => `M${P(d.x - d.size * .6, d.y + d.size * .55)}Q${P(d.x, d.y + d.size * .95)} ${P(d.x + d.size * .6, d.y + d.size * .55)}`).join(''),
    cold,
    wetPebbles: wetPebbles.join(''),
    moundShade: mound.map((p) => pebble(p.x + 1, p.y + 1.4, p.size, p.seed)).join(''),
    moundBody: mound.map((p) => pebble(p.x, p.y, p.size, p.seed)).join(''),
    moundShine: mound.map((p) => circle(p.x - p.size * .3, p.y - p.size * .32, p.size * .22)).join(''),
    bubbles,
    dimpleLight: dimples.map((d) => oval(d.x - .8, d.y - 1, d.rx, d.ry)).join(''),
    dimpleDark: dimples.map((d) => oval(d.x + .9, d.y + 1.2, d.rx * .85, d.ry * .85)).join(''),
  };
}

type Cube = { x: number; y: number; s: number; rot: number };
function cubesFor(s: Spec): Cube[] {
  const L = s.level;
  if (s.ice === 'big') return [{ x: 100, y: L + 14, s: 50, rot: -5 }];
  if (s.ice !== 'cubes') return [];
  switch (s.kind) {
    case 'rocks': return [{ x: 80, y: L - 2, s: 30, rot: -14 }, { x: 118, y: L + 3, s: 29, rot: 12 }, { x: 98, y: L + 28, s: 28, rot: 5 }, { x: 121, y: L + 46, s: 26, rot: -8 }];
    case 'highball': return [{ x: 86, y: L - 1, s: 28, rot: -12 }, { x: 113, y: L + 9, s: 27, rot: 14 }, { x: 97, y: L + 37, s: 26, rot: 27 }, { x: 115, y: L + 63, s: 24, rot: -8 }, { x: 87, y: L + 84, s: 27, rot: 9 }, { x: 109, y: L + 117, s: 23, rot: -21 }];
    case 'wine': return [{ x: 86, y: L + 1, s: 24, rot: -12 }, { x: 113, y: L + 7, s: 23, rot: 16 }, { x: 99, y: L + 30, s: 22, rot: 4 }];
    case 'copper': return [{ x: 82, y: L - 5, s: 27, rot: -16 }, { x: 115, y: L - 3, s: 26, rot: 13 }, { x: 99, y: L + 4, s: 24, rot: 4 }];
    default: return [];
  }
}

// ---------- pieces ----------
type Wave = { level: number; rx: number; ry: number; tilt: number; ripple: number };

/** The side-to-side slosh: a slow sway with a quicker wobble on top. Loops seamlessly with the 0..1 motion clock. */
function slosh(ph: number) {
  'worklet';
  return Math.sin(ph) * .75 + Math.sin(2 * ph + 1) * .25;
}
type Paint = Omit<React.ComponentProps<typeof Path>, 'd'>;

/** Where a cube is right now: near the surface it rides the slosh, deeper down it only drifts. */
function cubePose(cube: Cube, wave: Wave, ph: number) {
  'worklet';
  const near = Math.max(0, Math.min(1, 1 - (cube.y - wave.level) / 46));
  const ride = wave.tilt * ((cube.x - CX) / wave.rx) * slosh(ph) + wave.ripple * Math.sin(2 * ph + cube.x * .07);
  return {
    x: cube.x + Math.sin(ph + cube.y * .1) * 1.3,
    y: cube.y + ride * near + Math.sin(2 * ph + cube.x) * .9,
    rot: (cube.rot + Math.sin(ph + cube.x * .05) * 5 * (.4 + near * .6)) * Math.PI / 180,
  };
}

/** One part of a cube (its outline, inner bevel, or a highlight), drawn at the cube's current pose. */
function cubePath(px: number, py: number, rot: number, s: number, part: 'outer' | 'inner' | 'glint' | 'wetGlint' | 'shade') {
  'worklet';
  const c = Math.cos(rot), sn = Math.sin(rot), h = s / 2;
  const at = (u: number, v: number) => `${(px + u * c - v * sn).toFixed(1)},${(py + u * sn + v * c).toFixed(1)}`;
  if (part === 'outer' || part === 'inner') {
    const half = part === 'outer' ? h : h * .6, q = half - (part === 'outer' ? s * .24 : s * .14);
    return `M${at(-q, -half)}L${at(q, -half)}Q${at(half, -half)} ${at(half, -q)}L${at(half, q)}Q${at(half, half)} ${at(q, half)}L${at(-q, half)}Q${at(-half, half)} ${at(-half, q)}L${at(-half, -q)}Q${at(-half, -half)} ${at(-q, -half)}Z`;
  }
  if (part === 'glint') return `M${at(-h + s * .16, -h + s * .36)}Q${at(-h + s * .18, -h + s * .18)} ${at(-h + s * .38, -h + s * .15)}`;
  if (part === 'wetGlint') return `M${at(-h + s * .14, -h + s * .5)}Q${at(-h + s * .12, -h + s * .12)} ${at(-h + s * .5, -h + s * .14)}`;
  return `M${at(h - s * .14, h - s * .4)}L${at(h - s * .14, h - s * .2)}`;
}

/**
 * The 0..1 clock a live glass's moving parts follow, or null for a still glass. A still glass (every card in a feed)
 * draws those parts once as plain shapes, where they sit at the clock's start: no animated node is made for them.
 */
type Motion = SharedValue<number> | null;
type Moving<P> = { motion: Motion; at: (m: number) => P };
function LivePathPart({ motion, at, ...paint }: { motion: SharedValue<number>; at: (m: number) => { d: string } } & Paint) {
  const props = useAnimatedProps(() => at(motion.value));
  return <AnimatedPath animatedProps={props} {...paint} />;
}
function MovingPath({ motion, at, ...paint }: Moving<{ d: string }> & Paint) {
  return motion ? <LivePathPart motion={motion} at={at} {...paint} /> : <Path {...at(0)} {...paint} />;
}
type CirclePaint = Omit<React.ComponentProps<typeof Circle>, 'cx' | 'cy' | 'opacity'>;
type CircleAt = { cx: number; cy: number; opacity: number };
function LiveCirclePart({ motion, at, ...paint }: { motion: SharedValue<number>; at: (m: number) => CircleAt } & CirclePaint) {
  const props = useAnimatedProps(() => at(motion.value));
  return <AnimatedCircle animatedProps={props} {...paint} />;
}
function MovingCircle({ motion, at, ...paint }: Moving<CircleAt> & CirclePaint) {
  return motion ? <LiveCirclePart motion={motion} at={at} {...paint} /> : <Circle {...at(0)} {...paint} />;
}
type EllipsePaint = Omit<React.ComponentProps<typeof Ellipse>, 'cx' | 'cy' | 'rx' | 'opacity'>;
type EllipseAt = { cx: number; cy: number; rx: number; opacity: number };
function LiveEllipsePart({ motion, at, ...paint }: { motion: SharedValue<number>; at: (m: number) => EllipseAt } & EllipsePaint) {
  const props = useAnimatedProps(() => at(motion.value));
  return <AnimatedEllipse animatedProps={props} {...paint} />;
}
function MovingEllipse({ motion, at, ...paint }: Moving<EllipseAt> & EllipsePaint) {
  return motion ? <LiveEllipsePart motion={motion} at={at} {...paint} /> : <Ellipse {...at(0)} {...paint} />;
}

function CubePart({ motion, wave, cube, part, ...paint }: { motion: Motion; wave: Wave; cube: Cube; part: 'outer' | 'inner' | 'glint' | 'wetGlint' | 'shade' } & Paint) {
  const at = (m: number) => {
    'worklet';
    const pose = cubePose(cube, wave, m * Math.PI * 2);
    return { d: cubePath(pose.x, pose.y, pose.rot, cube.s, part) };
  };
  return <MovingPath motion={motion} at={at} {...paint} />;
}

/** A floating ice cube: crisp above the surface, faint where it's under the drink. */
function IceCube({ motion, wave, cube, wet, fill, faint }: { motion: Motion; wave: Wave; cube: Cube; wet: boolean; fill: string; faint?: boolean }) {
  const at = { motion, wave, cube };
  if (wet) return <G>
    <CubePart {...at} part="outer" fill="#FFFFFF" fillOpacity={faint ? .07 : .13} stroke="#FFFFFF" strokeOpacity={faint ? .16 : .3} strokeWidth={.8} />
    <CubePart {...at} part="wetGlint" stroke="#FFFFFF" strokeOpacity={faint ? .18 : .38} strokeWidth={1.6} strokeLinecap="round" fill="none" />
  </G>;
  return <G>
    <CubePart {...at} part="outer" fill={fill} stroke="#FFFFFF" strokeOpacity={.95} strokeWidth={1.1} />
    <CubePart {...at} part="inner" fill="none" stroke="#FFFFFF" strokeOpacity={.6} strokeWidth={.9} />
    <CubePart {...at} part="glint" stroke="#FFFFFF" strokeWidth={2.2} strokeLinecap="round" fill="none" />
    <CubePart {...at} part="shade" stroke="#C7D5DA" strokeOpacity={.6} strokeWidth={1.4} strokeLinecap="round" />
  </G>;
}

function Citrus({ x, y, r, fruit, rot = 0, half = false }: { x: number; y: number; r: number; fruit: Fruit; rot?: number; half?: boolean }) {
  const c = FRUIT[fruit];
  const pine = fruit === 'pineapple';
  const seeded = { cucumber: { seed: '#B9D58C', ring: .32, core: .5, count: 8 }, banana: { seed: '#8A6A3A', ring: .12, core: .22, count: 5 },
    kiwi: { seed: '#1E1A14', ring: .4, core: .22, count: 12 }, watermelon: { seed: '#2A1C16', ring: .5, core: 0, count: 6 } }[fruit as string] as { seed: string; ring: number; core: number; count: number } | undefined;
  if (seeded) {
    const disc = (radius: number) => half ? `M${P(x + radius, y)}A${f(radius)},${f(radius)} 0 0,1 ${P(x - radius, y)}Z` : circle(x, y, radius);
    const n = half ? Math.ceil(seeded.count / 2) : seeded.count;
    const seeds = Array.from({ length: n }, (_, i) => { const a = (half ? PI : TAU) * (i + .5) / n; return oval(x + Math.cos(a) * r * seeded.ring, y + Math.sin(a) * r * seeded.ring, r * .07, r * .045); }).join('');
    return <G transform={`rotate(${rot} ${f(x)} ${f(y)})`}>
      <Path d={disc(r)} fill={c.rind} />
      <Path d={disc(r * (fruit === 'watermelon' ? .88 : .92))} fill={c.pith} />
      <Path d={disc(r * (fruit === 'watermelon' ? .8 : .9))} fill={c.flesh} />
      {seeded.core ? <Path d={disc(r * seeded.core)} fill={c.juice} /> : null}
      <Path d={seeds} fill={seeded.seed} />
    </G>;
  }
  const span = half ? PI : TAU;
  const count = pine ? 2 : half ? 5 : 10;
  const gap = pine ? 0 : .07;
  const segments = Array.from({ length: count }, (_, i) => sector(x, y, pine ? 0 : r * .1, r * .79, span * i / count + gap, span * (i + 1) / count - gap)).join('');
  const juice = pine ? '' : Array.from({ length: count }, (_, i) => { const a = span * (i + .5) / count; return circle(x + Math.cos(a) * r * .52, y + Math.sin(a) * r * .52, r * .075); }).join('');
  const disc = (radius: number) => half ? `M${P(x + radius, y)}A${f(radius)},${f(radius)} 0 0,1 ${P(x - radius, y)}Z` : circle(x, y, radius);
  const shineFrom = half ? .25 : 3.5, shineTo = half ? .9 : 4.3;
  const fibres = pine ? Array.from({ length: 6 }, (_, i) => { const a = PI * (i + 1) / 7; return `M${P(x + Math.cos(a) * r * .28, y + Math.sin(a) * r * .28)}L${P(x + Math.cos(a) * r * .74, y + Math.sin(a) * r * .74)}`; }).join('') : '';
  return <G transform={`rotate(${rot} ${f(x)} ${f(y)})`}>
    <Path d={disc(r)} fill={c.rind} />
    <Path d={disc(r * .9)} fill={c.pith} />
    <Path d={segments} fill={c.flesh} />
    {juice ? <Path d={juice} fill={c.juice} opacity={.65} /> : null}
    {pine ? <><Path d={fibres} stroke="#DDA826" strokeWidth={.9} opacity={.7} /><Path d={disc(r * .24)} fill={c.pith} /></> : <Path d={circle(x, y, r * .1)} fill={c.pith} />}
    <Path d={`M${P(x + Math.cos(shineFrom) * r * .95, y + Math.sin(shineFrom) * r * .95)}A${f(r * .95)},${f(r * .95)} 0 0,1 ${P(x + Math.cos(shineTo) * r * .95, y + Math.sin(shineTo) * r * .95)}`}
      stroke={c.zest} strokeWidth={r * .07} strokeLinecap="round" fill="none" />
  </G>;
}

function Leaf({ x, y, len, angle, fill, vein, wide = false }: { x: number; y: number; len: number; angle: number; fill: string; vein: string; wide?: boolean }) {
  const L = len, w = wide ? .55 : .38;
  return <G transform={`translate(${f(x)} ${f(y)}) rotate(${angle})`}>
    <Path d={`M0,0C${f(L * .25)},${f(-L * w)} ${f(L * .72)},${f(-L * (w - .02))} ${f(L)},0C${f(L * .72)},${f(L * (w - .02))} ${f(L * .25)},${f(L * w)} 0,0Z`} fill={fill} />
    {wide ? <Path d={`M${f(L * .2)},${f(-L * .18)}Q${f(L * .5)},${f(-L * .3)} ${f(L * .78)},${f(-L * .12)}`} stroke="#FFFFFF" strokeOpacity={.25} strokeWidth={1.2} fill="none" /> : null}
    <Path d={`M${f(L * .05)},0L${f(L * .88)},0`} stroke={vein} strokeWidth={.8} opacity={.6} />
  </G>;
}

function MintSprig({ x, y, scale = 1, fill }: { x: number; y: number; scale?: number; fill: string }) {
  const leaves: [number, number, number, number][] = [[-2, -30, 13, -100], [-1, -27, 14, -150], [0, -26, 14, -45], [0, -15, 17, -165], [1, -14, 16, -15], [0, -2, 18, -190], [1, -1, 17, 12]];
  return <G>
    <Path d={`M${P(x, y + 4)}Q${P(x + 2 * scale, y - 14 * scale)} ${P(x - 2 * scale, y - 30 * scale)}`} stroke="#4E7F2E" strokeWidth={1.6} fill="none" strokeLinecap="round" />
    {leaves.map(([dx, dy, len, angle], i) => <Leaf key={i} x={x + dx * scale} y={y + dy * scale} len={len * scale} angle={angle} fill={fill} vein="#2C6424" />)}
  </G>;
}

function Berries({ kind, x, y, fill }: { kind: Berry; x: number; y: number; fill: string }) {
  if (kind === 'blueberry') return <G>
    {[[x - 5, y + 2], [x + 4, y - 1], [x - 1, y - 6]].map(([bx, by], i) => <G key={i}>
      <Circle cx={bx} cy={by} r={5.4} fill={i === 1 ? '#3F4F9A' : '#4A5BA8'} />
      <Path d={`M${P(bx - 1.8, by - 3.2)}L${P(bx, by - 4.6)}L${P(bx + 1.8, by - 3.2)}`} stroke="#2A3366" strokeWidth={.9} fill="none" />
      <Circle cx={bx - 2} cy={by - 1.6} r={1.4} fill="#FFFFFF" opacity={.3} />
    </G>)}
  </G>;
  if (kind === 'strawberry') {
    const seeds = Array.from({ length: 12 }, (_, i) => circle(x - 5 + rand(i * 3 + 500) * 10, y - 4 + rand(i * 5 + 501) * 13 * (1 - Math.abs(rand(i * 3 + 500) - .5)), .55)).join('');
    return <G transform={`rotate(-22 ${f(x)} ${f(y)})`}>
      <Path d={`M${P(x, y - 7)}C${P(x + 10, y - 9)} ${P(x + 11, y + 3)} ${P(x, y + 13)}C${P(x - 11, y + 3)} ${P(x - 10, y - 9)} ${P(x, y - 7)}Z`} fill={fill} />
      <Path d={seeds} fill="#F7D46A" />
      <Ellipse cx={x - 3.5} cy={y - 2} rx={2} ry={3.4} fill="#FFFFFF" opacity={.35} />
      {[-40, 0, 40, -80, 80].map((angle, i) => <Leaf key={i} x={x} y={y - 7} len={7} angle={angle - 90} fill="#4F9A3C" vein="#2C6424" />)}
    </G>;
  }
  const dark = kind === 'blackberry';
  const body = dark ? '#2B1530' : '#C42D52', bead = dark ? '#4A2650' : '#E24B6E', shine = dark ? '#9C7AA8' : '#FFC2CF';
  const one = (bx: number, by: number) => Array.from({ length: 11 }, (_, i) => {
    const row = Math.floor(i / 4), col = i % 4;
    return { x: bx - 4.5 + col * 3 + (row % 2) * 1.5, y: by - 4 + row * 3.4 };
  });
  return <G>
    {[[x - 4, y + 1], [x + 5, y - 2]].map(([bx, by], j) => <G key={j}>
      <Ellipse cx={bx} cy={by} rx={6.6} ry={7.2} fill={body} />
      <Path d={one(bx, by).map((d) => circle(d.x, d.y, 1.8)).join('')} fill={bead} />
      <Path d={one(bx, by).map((d) => circle(d.x - .6, d.y - .6, .5)).join('')} fill={shine} opacity={.8} />
    </G>)}
  </G>;
}

function RosemarySprig({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  const top = { x: x - 18 * scale, y: y - 46 * scale };
  const needles = Array.from({ length: 15 }, (_, i) => {
    const t = (i + 1) / 16, px = lerp(x, top.x, t), py = lerp(y, top.y, t), side = i % 2 ? 1 : -1;
    return `M${P(px, py)}l${f(side * 5.5 - 1.5)},${f(-3.5)}`;
  }).join('');
  return <G>
    <Path d={`M${P(x, y)}L${P(top.x, top.y)}`} stroke="#5D5236" strokeWidth={1.4} strokeLinecap="round" />
    <Path d={needles} stroke="#4E7A48" strokeWidth={1.8} strokeLinecap="round" />
    <Path d={needles} stroke="#8DB487" strokeWidth={.5} strokeLinecap="round" transform="translate(-.4 -.4)" />
  </G>;
}

/** A dusting of spice (nutmeg, cinnamon, cocoa) floating on the drink and riding its slosh. */
function SurfaceDust({ motion, wave, colour }: { motion: Motion; wave: Wave; colour: string }) {
  const specks = useMemo(() => Array.from({ length: 40 }, (_, i) => {
    const a = rand(i * 3 + 300) * TAU, d = Math.sqrt(rand(i * 5 + 301)) * .62;
    return [Math.cos(a) * d, Math.sin(a) * d, .45 + rand(i * 7 + 302) * .7];
  }), []);
  const at = (m: number) => {
    'worklet';
    const ph = m * Math.PI * 2;
    let d = '';
    for (let i = 0; i < specks.length; i++) {
      const [u, v, size] = specks[i];
      const x = CX + u * wave.rx;
      const y = wave.level + v * wave.ry + wave.tilt * u * slosh(ph) + wave.ripple * .4 * Math.sin(2 * ph + u * 3);
      d += `M${(x - size).toFixed(1)},${y.toFixed(1)}a${size.toFixed(2)},${(size * .7).toFixed(2)} 0 1,0 ${(size * 2).toFixed(2)},0a${size.toFixed(2)},${(size * .7).toFixed(2)} 0 1,0 ${(-size * 2).toFixed(2)},0`;
    }
    return { d };
  };
  return <MovingPath motion={motion} at={at} fill={colour} opacity={.85} />;
}

/** Whipped cream piled up out of the glass: soft swirls and a peak, with sauce, sprinkles or a cherry if it has them. */
function Whip({ cx, y, w, drizzle, sprinkles, cherry }: { cx: number; y: number; w: number; drizzle?: string; sprinkles?: boolean; cherry?: string }) {
  const lobes: [number, number, number][] = [[0, w, 13], [-13, w * .74, 11], [-24, w * .5, 9], [-33, w * .28, 7]];
  const zig = Array.from({ length: 9 }, (_, i) => P(cx - w * .78 + w * 1.56 * i / 8, y - 2 - (i % 2 ? 11 : 0) - i * 2.6)).join('L');
  const colours = ['#E94B5B', '#F2C14E', '#4FB3D9', '#7BC96F', '#B072C9', '#FFFFFF'];
  return <G>
    {lobes.map(([dy, rx, ry], i) => <G key={i}>
      <Ellipse cx={cx + 1.2} cy={y + dy + 2.2} rx={rx} ry={ry} fill="#E4D8C4" />
      <Ellipse cx={cx} cy={y + dy} rx={rx} ry={ry} fill="#FFFDF8" />
      <Path d={`M${P(cx - rx * .9, y + dy + ry * .35)}Q${P(cx, y + dy + ry * 1.05)} ${P(cx + rx * .9, y + dy + ry * .35)}`} stroke="#EADFCC" strokeWidth={1.4} fill="none" />
      <Path d={`M${P(cx - rx * .65, y + dy - ry * .25)}Q${P(cx - rx * .1, y + dy - ry * .9)} ${P(cx + rx * .45, y + dy - ry * .4)}`} stroke="#FFFFFF" strokeWidth={2} fill="none" strokeLinecap="round" />
    </G>)}
    <Path d={`M${P(cx - 5, y - 36)}Q${P(cx + 2, y - 50)} ${P(cx + 7, y - 42)}`} stroke="#FFFDF8" strokeWidth={6} strokeLinecap="round" fill="none" />
    {drizzle ? <Path d={`M${zig}`} stroke={drizzle} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" /> : null}
    {sprinkles ? Array.from({ length: 22 }, (_, i) => {
      const t = rand(i * 3 + 600), sx = cx + (rand(i * 5 + 601) - .5) * w * 1.5 * (1 - t * .6), sy = y + 6 - t * 38;
      const a = rand(i * 7 + 602) * PI;
      return <Line key={i} x1={sx - Math.cos(a) * 2} y1={sy - Math.sin(a) * 2} x2={sx + Math.cos(a) * 2} y2={sy + Math.sin(a) * 2} stroke={colours[i % colours.length]} strokeWidth={2.2} strokeLinecap="round" />;
    }) : null}
    {cherry ? <G>
      <Path d={`M${P(cx + 2, y - 52)}Q${P(cx + 6, y - 66)} ${P(cx + 14, y - 70)}`} stroke="#4E6B2A" strokeWidth={1.6} fill="none" strokeLinecap="round" />
      <Circle cx={cx + 2} cy={y - 47} r={7.5} fill={cherry} />
      <Ellipse cx={cx - 0.5} cy={y - 50} rx={2.2} ry={1.4} fill="#FFFFFF" opacity={.6} />
    </G> : null}
  </G>;
}

function Straw({ from, to, colour, width = 6 }: { from: [number, number]; to: [number, number]; colour: string; width?: number }) {
  const d = `M${P(from[0], from[1])}L${P(to[0], to[1])}`;
  return <G>
    <Path d={d} stroke={darken(colour, .18)} strokeWidth={width + 1.2} strokeLinecap="round" />
    <Path d={d} stroke={colour} strokeWidth={width} strokeLinecap="round" />
    {width < 8 ? <Path d={d} stroke="#FFFFFF" strokeWidth={width} strokeDasharray="5 6" strokeOpacity={.85} /> : null}
    <Path d={d} stroke="#FFFFFF" strokeWidth={1.2} strokeOpacity={.6} transform="translate(-1.6 0)" />
  </G>;
}

/** Ice cream: a round scoop with a soft, melting skirt where it meets the drink. */
function Scoop({ cx, cy, r, colour }: { cx: number; cy: number; r: number; colour: string }) {
  const skirt = Array.from({ length: 9 }, (_, i) => { const t = i / 8; return P(cx - r * 1.05 + r * 2.1 * t, cy + r * .45 + (i % 2 ? r * .22 : 0)); }).join('L');
  return <G>
    <Path d={`M${P(cx - r, cy)}L${skirt}L${P(cx + r, cy)}Z`} fill={darken(colour, .04)} />
    <Circle cx={cx} cy={cy} r={r} fill={colour} />
    <Path d={`M${P(cx - r * .7, cy + r * .5)}Q${P(cx, cy + r * .95)} ${P(cx + r * .75, cy + r * .45)}`} stroke={darken(colour, .12)} strokeWidth={1.6} fill="none" />
    <Ellipse cx={cx - r * .35} cy={cy - r * .4} rx={r * .32} ry={r * .2} fill="#FFFFFF" opacity={.55} />
  </G>;
}

/** Latte art, drawn flat onto the crema: a heart, a rosetta, or a macchiato's dot. */
function LatteArt({ cx, cy, rx, ry, kind }: { cx: number; cy: number; rx: number; ry: number; kind: NonNullable<DrinkLook['art']> }) {
  const sx = rx * .5, sy = ry * .85;
  const pt = (u: number, v: number) => P(cx + u * sx, cy + v * sy);
  if (kind === 'dot') return <Ellipse cx={cx} cy={cy} rx={rx * .2} ry={ry * .35} fill="#FFF8EC" />;
  if (kind === 'heart') return <Path d={`M${pt(0, .75)}C${pt(-1.15, .1)} ${pt(-.95, -.95)} ${pt(-.22, -.78)}C${pt(-.06, -.72)} ${pt(0, -.58)} ${pt(0, -.46)}C${pt(0, -.58)} ${pt(.06, -.72)} ${pt(.22, -.78)}C${pt(.95, -.95)} ${pt(1.15, .1)} ${pt(0, .75)}Z`} fill="#FFF8EC" />;
  const leaves = Array.from({ length: 6 }, (_, i) => { const t = i / 5, w = 1 - t * .65, v = .7 - t * 1.35; return `M${pt(-w, v)}Q${pt(0, v + .55)} ${pt(w, v)}`; }).join('');
  return <G>
    <Path d={leaves} stroke="#FFF8EC" strokeWidth={2.6} fill="none" strokeLinecap="round" />
    <Path d={`M${pt(0, -.85)}L${pt(0, .95)}`} stroke="#FFF8EC" strokeWidth={1.4} />
  </G>;
}

function Marshmallows({ cx, cy, rx, ry }: { cx: number; cy: number; rx: number; ry: number }) {
  const spots: [number, number, string][] = [[-.34, -.2, '#FFFFFF'], [.15, -.38, '#F7D6E2'], [.38, .08, '#FFFFFF'], [-.08, .3, '#F7D6E2'], [.06, -.02, '#FFFFFF'], [-.45, .2, '#FFFFFF']];
  return <G>{spots.map(([u, v, colour], i) => { const x = cx + u * rx, y = cy + v * ry; return <G key={i}>
    <Rect x={x - 5.5} y={y - 4.5} width={11} height={8.5} rx={3} fill={colour} stroke="#E6D9DF" strokeWidth={.6} />
    <Ellipse cx={x} cy={y - 3} rx={4.6} ry={1.6} fill="#FFFFFF" />
  </G>; })}</G>;
}

function Pick({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  return <G>
    <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#B98F52" strokeWidth={2.4} strokeLinecap="round" />
    <Line x1={x1 - .5} y1={y1 - .5} x2={x2 - .5} y2={y2 - .5} stroke="#F1DDB0" strokeWidth={.7} strokeLinecap="round" />
  </G>;
}

function Bean({ x, y, rot }: { x: number; y: number; rot: number }) {
  return <G transform={`rotate(${rot} ${f(x)} ${f(y)})`}>
    <Ellipse cx={x} cy={y + .8} rx={5.6} ry={3} fill="#000000" opacity={.18} />
    <Ellipse cx={x} cy={y} rx={5.4} ry={3.1} fill="#3D2416" />
    <Path d={`M${P(x - 4.2, y)}Q${P(x, y + 1.5)} ${P(x + 4.2, y)}`} stroke="#160C05" strokeWidth={1.1} fill="none" />
    <Ellipse cx={x - 1.6} cy={y - 1.4} rx={2} ry={.8} fill="#8B5E3C" opacity={.7} />
  </G>;
}

function Bubble({ motion, x, top, bottom, size, offset, speed }: { motion: Motion; x: number; top: number; bottom: number; size: number; offset: number; speed: number }) {
  const at = (m: number) => {
    'worklet';
    const p = (m * speed + offset) % 1;
    return { cy: bottom - p * (bottom - top), cx: x + Math.sin(p * 14 + offset * 9) * 1.1, opacity: p < .1 ? p * 8 : p > .9 ? (1 - p) * 8 : .8 };
  };
  return <MovingCircle motion={motion} at={at} r={size} fill="#FFFFFF" fillOpacity={.35} stroke="#FFFFFF" strokeWidth={.6} />;
}


/** The body of the drink, its top edge following the moving surface. */
function LiquidBody({ motion, wave, bottom, ...paint }: { motion: Motion; wave: Wave; bottom: string } & Paint) {
  const at = (m: number) => {
    'worklet';
    const ph = m * Math.PI * 2;
    let d = bottom;
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI;
      const y = wave.level + wave.ry * Math.sin(a) + wave.tilt * Math.cos(a) * slosh(ph) + wave.ripple * Math.sin(3 * a + 2 * ph);
      d += `L${(CX + wave.rx * Math.cos(a)).toFixed(1)},${y.toFixed(1)}`;
    }
    return { d: `${d}Z` };
  };
  return <MovingPath motion={motion} at={at} {...paint} />;
}

/** The top of the drink: a gentle side-to-side slosh with a ripple running round it. */
function LiquidSurface({ motion, wave, ...paint }: { motion: Motion; wave: Wave } & Paint) {
  const at = (m: number) => {
    'worklet';
    const ph = m * Math.PI * 2;
    let d = '';
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const y = wave.level + wave.ry * Math.sin(a) + wave.tilt * Math.cos(a) * slosh(ph) + wave.ripple * Math.sin(3 * a + 2 * ph);
      d += `${i ? 'L' : 'M'}${(CX + wave.rx * Math.cos(a)).toFixed(1)},${y.toFixed(1)}`;
    }
    return { d: `${d}Z` };
  };
  return <MovingPath motion={motion} at={at} {...paint} />;
}

/** Light bending through the moving drink: soft bright ribbons that sway as the surface moves. */
function Caustics({ motion, wave, floor, width, opacity }: { motion: Motion; wave: Wave; floor: number; width: number; opacity: number }) {
  const at = (m: number) => {
    'worklet';
    const ph = m * Math.PI * 2;
    let d = '';
    for (let line = 0; line < 3; line++) {
      const x0 = CX + wave.rx * (-.52 + line * .5) + Math.sin(ph + line * 2.1) * wave.rx * .13;
      for (let j = 0; j <= 14; j++) {
        const t = j / 14;
        const x = x0 + Math.sin(t * 4 + ph * 2 + line * 1.7) * wave.rx * .055;
        d += `${j ? 'L' : 'M'}${x.toFixed(1)},${(wave.level + 4 + t * (floor - wave.level - 6)).toFixed(1)}`;
      }
    }
    return { d };
  };
  return <MovingPath motion={motion} at={at} stroke="#FFFFFF" strokeWidth={width} strokeOpacity={opacity} strokeLinecap="round" strokeLinejoin="round" fill="none" />;
}

/** The window reflection on the surface, drifting and shimmering with the slosh. */
function SurfaceGlint({ motion, wave }: { motion: Motion; wave: Wave }) {
  const at = (m: number) => {
    'worklet';
    const ph = m * Math.PI * 2;
    return {
      cx: CX - wave.rx * .35 + slosh(ph) * wave.rx * .14,
      cy: wave.level - wave.ry * .3 - wave.tilt * .35 * slosh(ph),
      rx: wave.rx * (.28 + .06 * Math.sin(ph * 2)),
      opacity: .3 + .15 * Math.sin(ph * 2 + 1),
    };
  };
  return <MovingEllipse motion={motion} at={at} ry={wave.ry * .28} fill="#FFFFFF" />;
}

function Steam({ motion, x, top, seed, stroke }: { motion: Motion; x: number; top: number; seed: number; stroke: string }) {
  const at = (m: number) => {
    'worklet';
    const phase = m * Math.PI * 2;
    let d = '';
    for (let j = 0; j <= 12; j++) {
      const t = j / 12;
      const px = x + Math.sin(t * 5 + phase + seed) * (2 + t * 5);
      d += `${j === 0 ? 'M' : 'L'}${px.toFixed(1)},${(top - t * 48).toFixed(1)}`;
    }
    return { d };
  };
  return <MovingPath motion={motion} at={at} stroke={stroke} strokeWidth={5} strokeLinecap="round" fill="none" opacity={.75} />;
}

/** A recipe's glass: its spec, its shapes and its layer bands. Recipes are fixed, so each is worked out once. */
const DRAWINGS = new WeakMap<Cocktail, { s: Spec; g: ReturnType<typeof build>; bands: ReturnType<typeof layerStops> }>();
function drawingOf(cocktail: Cocktail) {
  let drawing = DRAWINGS.get(cocktail);
  if (!drawing) {
    const s = specFor(cocktail);
    drawing = { s, g: build(s), bands: layerStops(s, frameFor(s).surfaceAt) };
    DRAWINGS.set(cocktail, drawing);
  }
  return drawing;
}

/**
 * A glass whose liquid moves. It repaints its whole drawing on the main thread for every frame the liquid moves, so
 * the liquid only moves while the glass has the screen to itself: not behind a sheet or another page, not with the
 * app in the background, not `paused`, and not while a finger is scrolling or swiping. Stopped, it holds where it is
 * (its moving parts stay as they are, nothing is rebuilt) and carries on from there.
 */
const LIVE_MS = 4000;
const LIVE_STEPS = LIVE_MS / 1000 * 30;
function LiveGlass({ cocktail, height, paused }: { cocktail: Cocktail; height?: number; paused: boolean }) {
  const reduced = useReducedMotion();
  const ambient = useAmbientMotion({ yieldToTouch: true });
  const clock = useLoopClock(ambient && !paused && !reduced, LIVE_MS);
  // The liquid moves slowly, and every step repaints the whole glass, so it steps thirty times a second (evenly),
  // not once per screen refresh: the same drift to the eye, and the main thread is free in between.
  const motion = useDerivedValue(() => Math.round(clock.value * LIVE_STEPS) / LIVE_STEPS);
  return <StillGlass cocktail={cocktail} height={height} moving={reduced ? null : motion} />;
}

/** The finished drink. Still (every card in a feed: no hooks beyond its ids, nothing subscribed), or moving with `moving`'s clock. */
function StillGlass({ cocktail, height = 240, moving = null }: { cocktail: Cocktail; height?: number; moving?: Motion }) {
  const raw = useId().replace(/:/g, '');
  // Worked out once per recipe and kept: a feed mounts the same glasses again and again as it scrolls.
  const { s, g, bands } = drawingOf(cocktail);
  const animate = moving !== null;

  const id = (name: string) => `${name}${raw}`;
  const url = (name: string) => `url(#${id(name)})`;
  const { kind, geo, level, liquid } = s;
  const { rim, floor, base, r, ro } = geo;
  // The top of the drink: a floated layer, a layered drink's top band, or the drink.
  const topColour = s.over ?? s.layers?.[s.layers.length - 1].colour ?? liquid;
  const glass = kind !== 'copper' && kind !== 'cup';
  const look = s.look;
  const ky = (y: number) => k(y) * (kind === 'cup' ? CUP_VIEW : 1);
  const footR = kind === 'cup' ? 74 : geo.stem?.footR ?? ro(base);
  const rimX = CX + ro(rim);
  const cubes = cubesFor(s);
  const fruitDrink = s.garnish.find((item) => item.kind === 'slices');
  // A cherry on whipped cream sits on the cream, not on a pick.
  const cherryOnWhip = !!look.whip && s.garnish.some((item) => item.kind === 'cherry');
  const pick = s.garnish.find((item) => (item.kind === 'cherry' && !cherryOnWhip) || item.kind === 'olive' || item.kind === 'onion');
  const stick = s.garnish.some((item) => item.kind === 'stick');
  const stickPath = `M${P(CX + r(level) * .3, Math.min(floor - 10, level + 34))}L${P(CX + r(rim) * .42, rim - 40)}`;
  const strawFrom: [number, number] = [CX + r(level) * .25, Math.min(floor - 12, level + 70)], strawTo: [number, number] = [CX + r(rim) * .62 + 12, rim - (look.whip ? 58 : 44)];
  const pearls = look.pearls ? Array.from({ length: 34 }, (_, i) => { const y = floor - 5 - (i % 3) * 7 - rand(i + 700) * 3; const x = CX + (rand(i * 3 + 701) - .5) * 2 * (r(y) - 6); return circle(x, y, 4.2); }).join('') : '';
  const celery = s.garnish.some((item) => item.kind === 'celery');
  // The right-hand rim is the main garnish spot; a pick or berries move to the left when it's taken.
  const rightTaken = s.garnish.some((item) => item.kind === 'wheel' || item.kind === 'wedge' || (item.kind === 'twist' && !!geo.stem));
  const side = rightTaken ? -1 : 1;
  const pickFrom = { x: CX + side * r(rim) * .72, y: Math.max(10, rim - 34) }, pickTo = { x: CX - side * r(level) * .22, y: Math.min(floor - 8, level + 34) };
  const ribbon = s.garnish.find((item) => item.kind === 'ribbon');
  const ribbonPeel = ribbon && kind !== 'coupe' && kind !== 'copper' ? <Peel fruit="cucumber" flesh from={[CX - r(level) * .55, Math.min(floor - 10, level + 70)]} via={[CX - r(level) * 1.05, level + 20]} to={[CX - r(rim) * .5, rim - 16]} width={13} /> : null;
  const along = (t: number) => ({ x: lerp(pickFrom.x, pickTo.x, t), y: lerp(pickFrom.y, pickTo.y, t) });
  const celeryPath = `M${P(CX + 8, floor - 14)}Q${P(CX + 28, (floor + rim) / 2)} ${P(CX + 30, rim - 14)}`;
  const stemmed = !!geo.stem;
  const twist = stemmed ? undefined : s.garnish.find((item) => item.kind === 'twist');
  const leaning = twist ? <Peel fruit={twist.fruit} from={[CX + r(rim) * .2, level + 26]} via={[rimX - 4, level - 6]} to={[rimX + 3, rim - 24]} width={11} /> : null;
  const dome = kind === 'highball' ? 13 : 15;
  const liveBubbles = animate && s.fizzy ? Array.from({ length: 8 }, (_, i) => ({
    x: CX + (rand(i * 3 + 40) - .5) * g.rxL * 1.1, size: 1.1 + rand(i * 7 + 2) * 1.1, offset: rand(i * 5 + 41), speed: i % 3 === 0 ? 2 : 1,
  })) : [];

  const submerged = <>
    {cubes.map((cube, i) => <IceCube key={i} motion={moving} wave={g.wave} cube={cube} wet fill={url('ice')} faint={s.alpha >= 1} />)}
    {g.wetPebbles ? <Path d={g.wetPebbles} fill="#FFFFFF" fillOpacity={.16} stroke="#FFFFFF" strokeOpacity={.3} strokeWidth={.6} /> : null}
    {s.chunks ? <>
      <Citrus x={CX - 20} y={floor - 14} r={11} fruit="lime" rot={30} half />
      <Citrus x={CX + 18} y={floor - 24} r={11} fruit="lime" rot={-40} half />
      <Citrus x={CX - 2} y={floor - 42} r={10} fruit="lime" rot={160} half />
    </> : null}
    {s.muddledMint ? <>
      <Leaf x={CX + 10} y={floor - 60} len={14} angle={-30} fill="#4F9A3C" vein="#2C6424" />
      <Leaf x={CX - 16} y={floor - 82} len={13} angle={200} fill="#4F9A3C" vein="#2C6424" />
      <Leaf x={CX + 6} y={floor - 110} len={12} angle={60} fill="#4F9A3C" vein="#2C6424" />
    </> : null}
    {fruitDrink ? <>
      <Citrus x={CX - 18} y={level + 24} r={16} fruit={fruitDrink.fruit} rot={20} />
      <Citrus x={CX + 21} y={level + 34} r={14} fruit={fruitDrink.fruit} rot={-12} />
    </> : null}
    {celery ? <G opacity={s.alpha >= 1 ? .45 : 1}><Path d={celeryPath} stroke="#86B04B" strokeWidth={13} strokeLinecap="round" fill="none" /><Path d={celeryPath} stroke="#B7D77C" strokeWidth={10} strokeLinecap="round" fill="none" /></G> : null}
    {leaning}
    {ribbonPeel}
    {pearls ? <><Path d={pearls} fill="#2B1D17" /><Path d={pearls} fill="none" stroke="#5A4034" strokeWidth={.8} /></> : null}
    {stick ? <G><Path d={stickPath} stroke="#7A3F1C" strokeWidth={7} strokeLinecap="round" /><Path d={stickPath} stroke="#A8622F" strokeWidth={3} strokeLinecap="round" transform="translate(-1.2 0)" /></G> : null}
    {look.straw ? <Straw from={strawFrom} to={strawTo} colour={look.straw} width={look.pearls ? 10 : 6} /> : null}
    {pick ? <>
      <Pick x1={pickFrom.x} y1={pickFrom.y} x2={pickTo.x} y2={pickTo.y} />
      {pick.kind === 'cherry' ? <Circle cx={along(.9).x} cy={along(.9).y} r={8.5} fill={url('cherry')} />
        : pick.kind === 'onion' ? <>{[.8, .93].map((t) => <G key={t}>
          <Circle cx={along(t).x} cy={along(t).y} r={6.4} fill={url('onion')} />
          <Path d={`M${P(along(t).x - 3, along(t).y - 4)}Q${P(along(t).x - 4.6, along(t).y)} ${P(along(t).x - 3, along(t).y + 4)}`} stroke="#D9D3BC" strokeWidth={.8} fill="none" />
        </G>)}</>
        : <>{[.78, .92].map((t) => <G key={t}>
          <Ellipse cx={along(t).x} cy={along(t).y} rx={8.6} ry={6.8} fill={url('olive')} transform={`rotate(-50 ${f(along(t).x)} ${f(along(t).y)})`} />
          <Circle cx={along(t).x - 3.6} cy={along(t).y - 4.2} r={2.6} fill="#D2442F" />
        </G>)}</>}
    </> : null}
  </>;

  const dry = <>
    {s.foam ? null : cubes.map((cube, i) => <IceCube key={i} motion={moving} wave={g.wave} cube={cube} wet={false} fill={url('ice')} />)}
    {celery ? <G>
      <Path d={celeryPath} stroke="#86B04B" strokeWidth={13} strokeLinecap="round" fill="none" />
      <Path d={celeryPath} stroke="#B7D77C" strokeWidth={10} strokeLinecap="round" fill="none" />
      <Path d={celeryPath} stroke="#E2F1C2" strokeWidth={1.3} fill="none" transform="translate(-2.4 0)" />
      <Path d={celeryPath} stroke="#E2F1C2" strokeWidth={1} fill="none" transform="translate(2.2 .5)" />
    </G> : null}
    {leaning}
    {ribbonPeel}
    {stick ? <G><Path d={stickPath} stroke="#7A3F1C" strokeWidth={7} strokeLinecap="round" /><Path d={stickPath} stroke="#A8622F" strokeWidth={3} strokeLinecap="round" transform="translate(-1.2 0)" /></G> : null}
    {look.straw ? <Straw from={strawFrom} to={strawTo} colour={look.straw} width={look.pearls ? 10 : 6} /> : null}
    {pick ? <Pick x1={pickFrom.x} y1={pickFrom.y} x2={pickTo.x} y2={pickTo.y} /> : null}
  </>;

  return <Svg width={height * W / H} height={height} viewBox={`0 0 ${W} ${H}`} accessible={false}>
    <Defs>
      <RadialGradient id={id('shadow')} cx="50%" cy="50%" rx="50%" ry="50%"><Stop offset="0" stopColor="#1B1A16" stopOpacity={.3} /><Stop offset="1" stopColor="#1B1A16" stopOpacity={0} /></RadialGradient>
      <RadialGradient id={id('caustic')} cx="50%" cy="50%" rx="50%" ry="50%">
        <Stop offset="0" stopColor={lighten(liquid, .1)} stopOpacity={s.alpha >= 1 ? .3 : .55} /><Stop offset="0.55" stopColor={liquid} stopOpacity={.2} /><Stop offset="1" stopColor={liquid} stopOpacity={0} />
      </RadialGradient>
      <LinearGradient id={id('body')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#EEF1F1" stopOpacity={.5} /><Stop offset="0.08" stopColor="#FFFFFF" stopOpacity={.42} /><Stop offset="0.3" stopColor="#FFFFFF" stopOpacity={.14} />
        <Stop offset="0.7" stopColor="#FFFFFF" stopOpacity={.06} /><Stop offset="0.92" stopColor="#FFFFFF" stopOpacity={.32} /><Stop offset="1" stopColor="#EEF1F1" stopOpacity={.5} />
      </LinearGradient>
      <LinearGradient id={id('edge')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.6} /><Stop offset="0.045" stopColor="#FFFFFF" stopOpacity={.2} /><Stop offset="0.1" stopColor="#FFFFFF" stopOpacity={0} />
        <Stop offset="0.9" stopColor="#FFFFFF" stopOpacity={0} /><Stop offset="0.955" stopColor="#FFFFFF" stopOpacity={.2} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={.55} />
      </LinearGradient>
      <LinearGradient id={id('stem')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#DCE1E0" stopOpacity={.9} /><Stop offset="0.35" stopColor="#FFFFFF" stopOpacity={.95} /><Stop offset="0.65" stopColor="#F1F3F3" stopOpacity={.8} /><Stop offset="1" stopColor="#D6DBDA" stopOpacity={.9} />
      </LinearGradient>
      <LinearGradient id={id('liq')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor={darken(liquid, .14)} /><Stop offset="0.14" stopColor={darken(liquid, .03)} /><Stop offset="0.38" stopColor={lighten(liquid, .16)} />
        <Stop offset="0.62" stopColor={liquid} /><Stop offset="0.88" stopColor={darken(liquid, .05)} /><Stop offset="1" stopColor={darken(liquid, .16)} />
      </LinearGradient>
      <LinearGradient id={id('depth')} x1="0" y1={level} x2="0" y2={floor} gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor="#000000" stopOpacity={0} /><Stop offset="1" stopColor="#000000" stopOpacity={s.clear ? .04 : .1} />
      </LinearGradient>
      {s.under ? <LinearGradient id={id('under')} x1="0" y1={level} x2="0" y2={floor} gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor={s.under} stopOpacity={0} /><Stop offset="0.42" stopColor={s.under} stopOpacity={0} /><Stop offset="1" stopColor={s.under} stopOpacity={.95} />
      </LinearGradient> : null}
      {s.over ? <LinearGradient id={id('over')} x1="0" y1={level} x2="0" y2={floor} gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor={s.over} stopOpacity={.95} /><Stop offset="0.4" stopColor={s.over} stopOpacity={0} />
      </LinearGradient> : null}
      {s.layers ? <>
        <LinearGradient id={id('layers')} x1="0" y1={level} x2="0" y2={floor} gradientUnits="userSpaceOnUse">
          {bands.map((b, i) => <Stop key={i} offset={b.offset} stopColor={b.colour} />)}
        </LinearGradient>
        <LinearGradient id={id('shadeH')} x1="0" y1="0" x2="1" y2="0">{shadeStops()}</LinearGradient>
      </> : null}
      <LinearGradient id={id('surf')} x1="0" y1="0" x2="1" y2="0.4">
        <Stop offset="0" stopColor={lighten(topColour, .12)} /><Stop offset="0.4" stopColor={lighten(topColour, .4)} /><Stop offset="1" stopColor={lighten(topColour, .15)} />
      </LinearGradient>
      {s.foam ? <LinearGradient id={id('foam')} x1="0" y1={level} x2="0" y2={level + s.foam.thick} gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor={s.foam.top} /><Stop offset="0.85" stopColor={s.foam.bottom} /><Stop offset="1" stopColor={s.foam.bottom} stopOpacity={.2} />
      </LinearGradient> : null}
      <LinearGradient id={id('ice')} x1="0" y1="0" x2="1" y2="1">
        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.95} /><Stop offset="0.55" stopColor="#EEF5F7" stopOpacity={.6} /><Stop offset="1" stopColor="#CFE0E6" stopOpacity={.75} />
      </LinearGradient>
      <LinearGradient id={id('haze')} x1="0" y1={level} x2="0" y2={base} gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} /><Stop offset="0.2" stopColor="#FFFFFF" stopOpacity={.1} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={.16} />
      </LinearGradient>
      <LinearGradient id={id('mint')} x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#82C860" /><Stop offset="1" stopColor="#3B8731" /></LinearGradient>
      <RadialGradient id={id('cherry')} cx="50%" cy="50%" rx="50%" ry="50%" fx="35%" fy="30%">
        <Stop offset="0" stopColor="#F36B74" /><Stop offset="0.45" stopColor="#B8132B" /><Stop offset="1" stopColor="#5A0512" />
      </RadialGradient>
      <RadialGradient id={id('onion')} cx="50%" cy="50%" rx="50%" ry="50%" fx="35%" fy="30%">
        <Stop offset="0" stopColor="#FFFFFF" /><Stop offset="0.6" stopColor="#F1EDDC" /><Stop offset="1" stopColor="#CFC8AE" />
      </RadialGradient>
      <RadialGradient id={id('berry')} cx="50%" cy="50%" rx="50%" ry="50%" fx="35%" fy="30%">
        <Stop offset="0" stopColor="#FF7A7E" /><Stop offset="0.5" stopColor="#E0313C" /><Stop offset="1" stopColor="#8E1220" />
      </RadialGradient>
      <RadialGradient id={id('olive')} cx="50%" cy="50%" rx="50%" ry="50%" fx="35%" fy="30%">
        <Stop offset="0" stopColor="#C2D477" /><Stop offset="0.5" stopColor="#7E9833" /><Stop offset="1" stopColor="#4A5F1C" />
      </RadialGradient>
      {kind === 'cup' ? <LinearGradient id={id('ceramic')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#D6D3CB" /><Stop offset="0.22" stopColor="#FFFFFF" /><Stop offset="0.55" stopColor="#F6F4EF" /><Stop offset="0.85" stopColor="#E4E1DA" /><Stop offset="1" stopColor="#C9C5BC" />
      </LinearGradient> : null}
      {kind === 'copper' || kind === 'cup' ? <>
        <LinearGradient id={id('copper')} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#5A230C" /><Stop offset="0.1" stopColor="#9C4B22" /><Stop offset="0.24" stopColor="#E0915A" /><Stop offset="0.32" stopColor="#FCD3A6" />
          <Stop offset="0.4" stopColor="#E79A62" /><Stop offset="0.62" stopColor="#B0592A" /><Stop offset="0.84" stopColor="#7F3616" /><Stop offset="0.94" stopColor="#B46B3C" /><Stop offset="1" stopColor="#4E1E09" />
        </LinearGradient>
        <LinearGradient id={id('shade')} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.12} /><Stop offset="0.35" stopColor="#FFFFFF" stopOpacity={0} /><Stop offset="1" stopColor="#000000" stopOpacity={.28} />
        </LinearGradient>
        <ClipPath id={id('mouth')}><Ellipse cx={CX} cy={rim} rx={r(rim)} ry={r(rim) * ky(rim)} /></ClipPath>
        <ClipPath id={id('mouthTall')}><Ellipse cx={CX} cy={rim} rx={r(rim)} ry={r(rim) * ky(rim)} /><Rect x={0} y={0} width={W} height={rim} /></ClipPath>
      </> : null}
      {s.hot ? <LinearGradient id={id('steam')} x1="0" y1={rim} x2="0" y2={rim - 56} gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.85} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
      </LinearGradient> : null}
      <ClipPath id={id('below')}><Path d={g.belowClip} /></ClipPath>
      <ClipPath id={id('above')}><Path d={g.above} /><Rect x={0} y={0} width={W} height={rim} /></ClipPath>
    </Defs>

    {/* The surface it stands on: a soft shadow, and the drink's colour thrown through the glass. */}
    <Ellipse cx={CX} cy={249} rx={footR * 1.2} ry={7} fill={url('shadow')} />
    {glass ? <Ellipse cx={CX + 18} cy={250} rx={footR * 1.12} ry={9} fill={url('caustic')} /> : null}

    {geo.stem ? <G>
      <Ellipse cx={CX} cy={geo.stem.foot + 2.4} rx={geo.stem.footR} ry={geo.stem.footR * k(geo.stem.foot)} fill="#DDE2E1" opacity={.9} />
      <Ellipse cx={CX} cy={geo.stem.foot} rx={geo.stem.footR} ry={geo.stem.footR * k(geo.stem.foot)} fill="#FAFBFB" fillOpacity={.9} stroke="#CDD3D2" strokeWidth={.8} />
      <Path d={open(arc(geo.stem.foot, geo.stem.footR * .96, PI * .95, PI * .55, 14))} stroke="#FFFFFF" strokeWidth={1.4} fill="none" strokeLinecap="round" />
      <Path d={`M${P(CX - 6, base - 2)}C${P(CX - 3.2, base + 4)} ${P(CX - 3, base + 8)} ${P(CX - 3, base + 16)}L${P(CX - 3.4, geo.stem.foot - 14)}C${P(CX - 3.6, geo.stem.foot - 6)} ${P(CX - 12, geo.stem.foot - 2.5)} ${P(CX - 24, geo.stem.foot - 1)}L${P(CX + 24, geo.stem.foot - 1)}C${P(CX + 12, geo.stem.foot - 2.5)} ${P(CX + 3.6, geo.stem.foot - 6)} ${P(CX + 3.4, geo.stem.foot - 14)}L${P(CX + 3, base + 16)}C${P(CX + 3, base + 8)} ${P(CX + 3.2, base + 4)} ${P(CX + 6, base - 2)}Z`}
        fill={url('stem')} stroke="#C8CFCE" strokeWidth={.6} strokeOpacity={.8} />
      <Line x1={CX - 1.3} y1={base + 14} x2={CX - 1.5} y2={geo.stem.foot - 16} stroke="#FFFFFF" strokeWidth={1.1} opacity={.85} />
      <Ellipse cx={CX} cy={base + 1} rx={4.5} ry={2.4} fill={liquid} opacity={.35} />
    </G> : null}

    {kind === 'glassMug' ? <G>
      <Path d={`M${P(CX + ro(rim + 18) - 2, rim + 18)}C${P(CX + ro(rim) + 30, rim + 14)} ${P(CX + ro(rim) + 34, rim + 92)} ${P(CX + ro(rim + 96) - 2, rim + 96)}`} stroke="#D3D9D8" strokeOpacity={.6} strokeWidth={12} fill="none" strokeLinecap="round" />
      <Path d={`M${P(CX + ro(rim + 18) - 2, rim + 18)}C${P(CX + ro(rim) + 30, rim + 14)} ${P(CX + ro(rim) + 34, rim + 92)} ${P(CX + ro(rim + 96) - 2, rim + 96)}`} stroke="#FFFFFF" strokeOpacity={.6} strokeWidth={3.5} fill="none" strokeLinecap="round" transform="translate(-1.5 -1)" />
    </G> : null}

    {kind === 'cup' ? <G>
      {/* A ceramic cup on its saucer; you see the drink (and its latte art) from above. */}
      <Ellipse cx={CX} cy={210} rx={74} ry={74 * ky(210)} fill="#D9D6CE" />
      <Ellipse cx={CX} cy={206} rx={74} ry={74 * ky(206)} fill={url('ceramic')} stroke="#D2CFC7" strokeWidth={.8} />
      <Ellipse cx={CX} cy={205} rx={44} ry={44 * ky(205)} fill="none" stroke="#E6E3DC" strokeWidth={1.4} />
      <Path d={`M${P(CX + ro(rim + 16) - 2, rim + 16)}C${P(CX + ro(rim) + 30, rim + 8)} ${P(CX + ro(rim) + 30, rim + 70)} ${P(CX + ro(rim + 64) - 2, rim + 64)}`} stroke="#CFCBC2" strokeWidth={11} fill="none" strokeLinecap="round" />
      <Path d={`M${P(CX + ro(rim + 16) - 2, rim + 16)}C${P(CX + ro(rim) + 30, rim + 8)} ${P(CX + ro(rim) + 30, rim + 70)} ${P(CX + ro(rim + 64) - 2, rim + 64)}`} stroke="#FFFFFF" strokeWidth={6} fill="none" strokeLinecap="round" />
      <Path d={g.outer} fill={url('ceramic')} />
      <Path d={g.outer} fill={url('shade')} />
      <Path d={g.outer} fill="none" stroke="#CFCBC2" strokeWidth={.8} />
      <Ellipse cx={CX} cy={rim} rx={r(rim)} ry={r(rim) * ky(rim)} fill="#E8E5DE" />
      <G clipPath={url('mouth')}>
        <LiquidSurface motion={moving} wave={g.wave} fill={s.foam && !look.art ? s.foam.surface : url('surf')} />
        {look.art ? <LatteArt cx={CX} cy={level} rx={g.rxL} ry={g.ryL} kind={look.art} /> : <SurfaceGlint motion={moving} wave={g.wave} />}
        {look.marshmallows ? <Marshmallows cx={CX} cy={level} rx={g.rxL} ry={g.ryL} /> : null}
        {s.garnish.filter((item) => item.kind === 'dust').map((item, i) => <SurfaceDust key={i} motion={moving} wave={g.wave} colour={item.colour ?? '#8A5A34'} />)}
      </G>
      <Ellipse cx={CX} cy={rim} rx={ro(rim) - 2} ry={(ro(rim) - 2) * ky(rim)} fill="none" stroke="#FFFFFF" strokeWidth={3.6} />
      <Path d={g.rimFront} stroke="#E1DED6" strokeWidth={1} fill="none" />
      {g.streaks.map((item, i) => <Path key={i} d={item.d} stroke="#FFFFFF" strokeWidth={item.w} strokeOpacity={item.o * 1.2} strokeLinecap="round" fill="none" />)}
    </G> : kind === 'copper' ? <G>
      {/* Hammered copper mug, frosty from the ice. */}
      <Path d={`M${P(CX + ro(rim + 22) - 3, rim + 22)}C${P(rimX + 30, rim + 18)} ${P(rimX + 34, rim + 96)} ${P(CX + ro(rim + 100) - 3, rim + 100)}`} stroke="#6E2D12" strokeWidth={11} fill="none" strokeLinecap="round" />
      <Path d={`M${P(CX + ro(rim + 22) - 3, rim + 22)}C${P(rimX + 30, rim + 18)} ${P(rimX + 34, rim + 96)} ${P(CX + ro(rim + 100) - 3, rim + 100)}`} stroke="#D2814B" strokeWidth={7.5} fill="none" strokeLinecap="round" />
      <Path d={`M${P(CX + ro(rim + 22) - 3, rim + 20)}C${P(rimX + 28, rim + 16)} ${P(rimX + 32, rim + 94)} ${P(CX + ro(rim + 100) - 3, rim + 98)}`} stroke="#FCD3A6" strokeWidth={1.8} fill="none" strokeOpacity={.7} />
      <Path d={g.outer} fill={url('copper')} />
      <Path d={g.outer} fill={url('shade')} />
      <Path d={g.dimpleLight} fill="#FFE3C4" opacity={.1} />
      <Path d={g.dimpleDark} fill="#3B1405" opacity={.09} />
      <Circle cx={CX + ro(rim + 22) - 5} cy={rim + 22} r={2.6} fill="#E9A570" stroke="#7F3616" strokeWidth={.8} />
      <Circle cx={CX + ro(rim + 100) - 5} cy={rim + 100} r={2.6} fill="#E9A570" stroke="#7F3616" strokeWidth={.8} />
      <Path d={g.outer} fill={url('haze')} />
      {g.dropBody ? <>
        <Path d={g.dropBody} fill="#5A230C" fillOpacity={.22} stroke="#4A1A06" strokeOpacity={.35} strokeWidth={.45} />
        <Path d={g.dropGlow} stroke="#FFE3C4" strokeOpacity={.9} strokeWidth={.7} fill="none" strokeLinecap="round" />
        <Path d={g.dropShine} fill="#FFFFFF" />
      </> : null}
      <Ellipse cx={CX} cy={rim} rx={r(rim)} ry={r(rim) * k(rim)} fill="#4A1E0B" />
      <G clipPath={url('mouth')}>
        <LiquidSurface motion={moving} wave={g.wave} fill={url('surf')} />
        <SurfaceGlint motion={moving} wave={g.wave} />
      </G>
      <G clipPath={url('mouthTall')}>{cubes.map((cube, i) => <IceCube key={i} motion={moving} wave={g.wave} cube={cube} wet={false} fill={url('ice')} />)}</G>
      <Ellipse cx={CX} cy={rim} rx={ro(rim) - 1.6} ry={(ro(rim) - 1.6) * k(rim)} fill="none" stroke="#F3B988" strokeWidth={3.4} />
      <Path d={g.rimFront} stroke="#FFE7CC" strokeWidth={1.2} strokeOpacity={.9} fill="none" />
      {g.streaks.map((item, i) => <Path key={i} d={item.d} stroke="#FFFFFF" strokeWidth={item.w} strokeOpacity={item.o} strokeLinecap="round" fill="none" />)}
    </G> : <G>
      {/* Back of the glass. */}
      <Path d={g.outer} fill={url('body')} />
      <Path d={g.rimBack} stroke="#C8CFCE" strokeOpacity={.8} strokeWidth={1} fill="none" />

      {/* The drink, seen through the glass: shaded body, depth, layers, and everything in it. */}
      <G clipPath={url('below')}>
        <LiquidBody motion={moving} wave={g.wave} bottom={g.bodyBottom} fill={url(s.layers ? 'layers' : 'liq')} opacity={s.alpha} />
        {s.layers ? <LiquidBody motion={moving} wave={g.wave} bottom={g.bodyBottom} fill={url('shadeH')} opacity={s.alpha} /> : null}
        <LiquidBody motion={moving} wave={g.wave} bottom={g.bodyBottom} fill={url('depth')} />
        {s.under ? <LiquidBody motion={moving} wave={g.wave} bottom={g.bodyBottom} fill={url('under')} /> : null}
        {s.over ? <LiquidBody motion={moving} wave={g.wave} bottom={g.bodyBottom} fill={url('over')} /> : null}
        {submerged}
        <LiquidBody motion={moving} wave={g.wave} bottom={g.bodyBottom} fill={s.layers ? url('layers') : liquid} opacity={s.veil} />
        {s.foam ? null : <>
          <Caustics motion={moving} wave={g.wave} floor={floor} width={10} opacity={s.alpha >= 1 ? .07 : .12} />
          <Caustics motion={moving} wave={g.wave} floor={floor} width={2.2} opacity={s.alpha >= 1 ? .12 : .18} />
        </>}
        {g.bubbles ? <Path d={g.bubbles} fill="#FFFFFF" fillOpacity={.3} stroke="#FFFFFF" strokeOpacity={.85} strokeWidth={.5} /> : null}
        {liveBubbles.map((bubble, i) => <Bubble key={i} motion={moving} x={bubble.x} top={level + 3} bottom={floor - 4} size={bubble.size} offset={bubble.offset} speed={bubble.speed} />)}
        {s.foam ? <Rect x={0} y={level - 30} width={W} height={30 + s.foam.thick} fill={url('foam')} /> : null}
      </G>
      <LiquidBody motion={moving} wave={g.wave} bottom={g.bodyBottom} fill="none" stroke={darken(liquid, .15)} strokeOpacity={.22} strokeWidth={1} />
      {g.tumbler ? <>
        <Path d={g.baseBlock} fill={liquid} opacity={.12} />
        <Path d={g.baseBlock} fill="#FFFFFF" opacity={.28} />
        <Path d={g.floorFront} stroke="#FFFFFF" strokeOpacity={.55} strokeWidth={1.2} fill="none" />
      </> : null}

      {/* The top of the drink. */}
      <LiquidSurface motion={moving} wave={g.wave} fill={s.foam && !look.art ? s.foam.surface : url('surf')} />
      {s.foam && !look.art ? <Path d={Array.from({ length: 14 }, (_, i) => circle(CX + (rand(i * 3 + 70) - .5) * g.rxL * 1.6, level + (rand(i * 5 + 71) - .5) * g.ryL * 1.4, .6 + rand(i + 72) * .9)).join('')} fill={s.foam.dots} opacity={.6} />
        : <SurfaceGlint motion={moving} wave={g.wave} />}
      <LiquidSurface motion={moving} wave={g.wave} fill="none" stroke={s.foam ? '#FFFFFF' : lighten(liquid, .55)} strokeOpacity={.75} strokeWidth={1.1} />
      {look.art ? <LatteArt cx={CX} cy={level} rx={g.rxL} ry={g.ryL} kind={look.art} /> : null}
      {look.marshmallows ? <Marshmallows cx={CX} cy={level} rx={g.rxL} ry={g.ryL} /> : null}
      {s.garnish.filter((item) => item.kind === 'dust').map((item, i) => <SurfaceDust key={i} motion={moving} wave={g.wave} colour={item.colour ?? '#8A5A34'} />)}
      {look.scoop ? <Scoop cx={CX - 4} cy={level - 6} r={Math.min(22, g.rxL * .5)} colour={look.scoop} /> : null}
      {s.bitters ? [[-12, .5], [0, -1], [12, .8]].map(([dx, dy], i) => <Ellipse key={i} cx={CX + dx} cy={level + dy} rx={2.8} ry={1.4} fill="#7A2E16" opacity={.85} />) : null}
      {s.garnish.some((item) => item.kind === 'beans') ? <>
        <Bean x={CX - 11} y={level + 1.5} rot={-20} /><Bean x={CX + 1} y={level - 1.5} rot={10} /><Bean x={CX + 12} y={level + 1} rot={30} />
      </> : null}

      {/* Ice and anything standing up out of the drink. */}
      <G clipPath={url('above')}>{dry}</G>
      {pick ? <Circle cx={pickFrom.x} cy={pickFrom.y} r={3.2} fill={pick.kind === 'cherry' ? '#C9A54E' : '#C9343A'} /> : null}
      {g.moundBody ? <>
        <Path d={g.moundShade} fill="#BCC8CC" opacity={.35} />
        <Path d={g.moundBody} fill={url('ice')} stroke="#FFFFFF" strokeWidth={.8} />
        <Path d={g.moundShine} fill="#FFFFFF" />
      </> : null}

      {/* Front of the glass: thick edges, outline, condensation, a heavy base. */}
      <Path d={g.outer} fill={url('edge')} />
      <Path d={g.outer} fill="none" stroke="#C3CAC9" strokeOpacity={.75} strokeWidth={1} />
      {g.facets ? <Path d={g.facets} stroke="#FFFFFF" strokeOpacity={.35} strokeWidth={1.4} strokeLinecap="round" /> : null}
      {g.cold ? <Path d={g.outer} fill={url('haze')} /> : null}
      {g.dropBody ? <>
        <Path d={g.dropBody} fill={darken(liquid, .15)} fillOpacity={.18} stroke={darken(liquid, .2)} strokeOpacity={.3} strokeWidth={.45} />
        <Path d={g.dropGlow} stroke="#FFFFFF" strokeOpacity={.85} strokeWidth={.7} fill="none" strokeLinecap="round" />
        <Path d={g.dropShine} fill="#FFFFFF" />
      </> : null}
      {g.tumbler ? <>
        <Path d={g.baseFront} stroke="#FFFFFF" strokeOpacity={.8} strokeWidth={1.5} fill="none" strokeLinecap="round" />
        <Path d={g.baseShine} stroke="#FFFFFF" strokeOpacity={.7} strokeWidth={2} fill="none" strokeLinecap="round" />
      </> : null}
    </G>}

    {look.whip ? <Whip cx={CX} y={rim - 4} w={r(rim) * .86} drizzle={look.drizzle} sprinkles={look.sprinkles} cherry={cherryOnWhip ? url('cherry') : undefined} /> : null}
    {look.tag ? <G>
      <Path d={`M${P(CX + r(rim) * .45, level + 8)}Q${P(rimX - 8, rim - 12)} ${P(rimX - 1, rim - 1)}L${P(rimX + 3, rim + 32)}`} stroke="#E4DECD" strokeWidth={1} fill="none" />
      <Rect x={rimX - 4} y={rim + 32} width={15} height={18} rx={1.6} fill={look.tag} />
      <Rect x={rimX - 1} y={rim + 36} width={9} height={9} rx={1} fill="#FFFFFF" opacity={.8} />
    </G> : null}

    {/* Garnish, sitting on the rim. */}
    {s.garnish.map((item, i) => {
      switch (item.kind) {
        case 'wheel': { const rr = kind === 'coupe' ? 17 : 15; return <Citrus key={i} x={rimX - 3} y={rim - rr * .45} r={rr} fruit={item.fruit} rot={10} />; }
        case 'wedge': return <G key={i}>
          {item.fruit === 'pineapple' ? <>
            <Leaf x={rimX + 10} y={rim - 12} len={22} angle={-78} fill="#4C8C3A" vein="#2E5F22" />
            <Leaf x={rimX + 8} y={rim - 10} len={18} angle={-112} fill="#5DA046" vein="#2E5F22" />
            <Leaf x={rimX + 12} y={rim - 10} len={17} angle={-48} fill="#3F7B30" vein="#2E5F22" />
          </> : null}
          <Citrus x={rimX - 2} y={rim - 1} r={item.fruit === 'pineapple' ? 19 : 15} fruit={item.fruit} rot={-32} half />
        </G>;
        // Stemmed glasses: the peel drapes over the rim. Tumblers: it leans in the drink (drawn with the drink, above).
        case 'twist': return stemmed ? <Peel key={i} fruit={item.fruit} from={[rimX - 30, rim - 2]} via={[rimX + 2, rim - 14]} to={[rimX + 6, rim + 26]} width={10} /> : null;
        case 'mint': {
          const x = s.ice === 'crushed' ? CX - 14 : CX - 12;
          const y = s.ice === 'crushed' ? rim - dome + 6 : kind === 'wine' ? level + 2 : rim + 2;
          return <MintSprig key={i} x={x} y={y} scale={kind === 'highball' ? .9 : 1.05} fill={url('mint')} />;
        }
        case 'herb': {
          const x = s.ice === 'crushed' ? CX - 14 : CX - 12;
          const y = s.ice === 'crushed' ? rim - dome + 6 : kind === 'wine' ? level + 2 : rim + 2;
          return item.herb === 'basil' ? <G key={i}>
            <Path d={`M${P(x, y + 4)}Q${P(x + 1, y - 8)} ${P(x - 1, y - 18)}`} stroke="#3F7A2E" strokeWidth={1.4} fill="none" strokeLinecap="round" />
            <Leaf x={x - 1} y={y - 16} len={17} angle={-105} fill="#3E8E36" vein="#24601F" wide />
            <Leaf x={x} y={y - 8} len={20} angle={-160} fill="#4A9A3E" vein="#24601F" wide />
            <Leaf x={x} y={y - 6} len={19} angle={-25} fill="#438F38" vein="#24601F" wide />
          </G> : <RosemarySprig key={i} x={x + 2} y={y + 2} scale={Math.min(1, (y - 6) / 46)} />;
        }
        case 'berries': {
          const bx = side === -1 || s.garnish.some((other) => other.kind === 'twist' && !geo.stem) ? CX - ro(rim) + 6 : rimX - 4;
          return <Berries key={i} kind={item.berry ?? 'raspberry'} x={bx} y={rim - 7} fill={url('berry')} />;
        }
        case 'celery': return <G key={i}>
          {[[-70, 20], [-110, 18], [-35, 16], [-140, 14], [-90, 22]].map(([angle, len], j) => <Leaf key={j} x={CX + 30} y={rim - 16} len={len} angle={angle} fill={j % 2 ? '#7DB352' : '#5E9A3E'} vein="#3D6E26" />)}
        </G>;
        default: return null;
      }
    })}

    {/* The rim, catching the light. */}
    {glass ? <>
      <Path d={g.rimFront} stroke="#FFFFFF" strokeWidth={1.8} strokeOpacity={.95} fill="none" strokeLinecap="round" />
      {g.tumbler ? <Path d={g.rimInnerFront} stroke="#FFFFFF" strokeOpacity={.5} strokeWidth={1} fill="none" /> : null}
      {g.salt ? <>
        <Path d={g.salt[0]} fill="#AEB4AA" opacity={.7} />
        <Path d={g.salt[1]} fill="#FFFFFF" />
      </> : null}
      {g.streaks.map((item, i) => <Path key={i} d={item.d} stroke="#FFFFFF" strokeWidth={item.w} strokeOpacity={item.o} strokeLinecap="round" fill="none" />)}
      <Path d={`M${P(CX - r(rim) * .72, rim - 1)}m0,-5q0,5 5,5q-5,0 -5,5q0,-5 -5,-5q5,0 5,-5z`} fill="#FFFFFF" />
    </> : null}

    {s.hot ? [[-18, 0], [0, 2.1], [17, 4.2]].map(([dx, seed], i) => <Steam key={i} motion={moving} x={CX + dx} top={rim - 6} seed={seed} stroke={url('steam')} />) : null}
  </Svg>;
}

// ---------- the make stage: the glass, live ----------
//
// With a `stage`, the glass shows the drink as it is right now: every frame is a pure function of the shared values
// and the stage clock, so the UI thread can animate it and a preview can render any single moment.
// Progress values (ice, garnish, muddled) are played as physical time: see ICE_TIME and GARNISH_TIME.

// The staged glass is drawn as a still (see make/still): worked out once per step, with no animated nodes.
const AnimatedG = stillComponent(G);
const StagePath = stillComponent(Path);
/** Seconds of physics that the ice going in (0..1) plays; drive `ice` linearly over about this long. */
const ICE_TIME = 2.6;
/** Seconds of physics that the garnish going on (0..1) plays. */
const GARNISH_TIME = 1.8;
/** Seconds of physics that muddling (0..1) plays: pieces drop in, then get pressed. */
const MUDDLE_TIME = 2.2;

const fx = (n: number) => { 'worklet'; return n.toFixed(1); };
const smooth = (x: number) => { 'worklet'; const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const kOf = (y: number, view: number) => { 'worklet'; return (.12 + .0004 * (y - 40)) * view; };
function radiusAt(R: number[], y: number) {
  'worklet';
  const i = Math.max(0, Math.min(R.length - 2, Math.floor(y))), t = Math.max(0, Math.min(1, y - i));
  return R[i] + (R[i + 1] - R[i]) * t;
}
function ovalD(x: number, y: number, rx: number, ry: number) {
  'worklet';
  const a = Math.max(.01, rx), b = Math.max(.01, ry);
  return `M${fx(x - a)},${fx(y)}a${fx(a)},${fx(b)} 0 1,0 ${fx(a * 2)},0a${fx(a)},${fx(b)} 0 1,0 ${fx(-a * 2)},0`;
}
/**
 * How each kind of liquid (contract MIX_*: light spirit, medium, heavy syrup or liqueur, cream) mixes in when poured
 * into a drink: [how deep its plume reaches (fraction of the depth), time constant of the plunge (s), how fast the
 * plume widens with depth, how long it takes to dissolve once the flow stops (s), (unused: opacity comes with the
 * plume, see Mixing.alpha), how fast its head curls].
 * Spirits punch in shallow and vanish into streaks; syrups and liqueurs dive to the floor, pool and curl; cream clouds.
 */
const MIX_PARAMS = [
  [.55, .2, .3, .55, 0, 2.6],
  [.78, .3, .24, .8, 0, 1.9],
  [1, .42, .16, 1.25, 0, 1.3],
  [.66, .5, .34, 1.4, 0, 1.1],
];
/** The rest of a progress-driven motion: 1 while it plays, easing to exactly 0 as progress reaches 1, so the end state is always at rest. */
const restEnvelope = (p: number) => { 'worklet'; return 1 - smooth((p - .84) / .16); };

type Pose = { x: number; y: number; rot: number; sx: number; sy: number; ox: number; oy: number; op: number };
type StageCube = Cube & { at: number; spin: number; big: boolean };
type StagePebble = { x: number; y: number; size: number; at: number; from: number; drift: number; pts: number[] };
type Muddle = { kind: 'citrus' | 'leaf' | 'pulp'; x: number; y: number; lift: number; size: number; rot: number; at: number; colour: string; fruit: Fruit };
type SG = {
  R: number[]; view: number; rim: number; floor: number; level: number; base: number;
  surfaceAt: (fill: number) => number; freq: number; reduced: boolean;
  /** Opaque vessels (copper, cup) are seen into from above: depth below the finished level is foreshortened by this. */
  sink: number;
  cubes: StageCube[];
};
/**
 * The surface right now. tilt / tz: the first sloshing mode's rise at the right wall and at the front (+: drops; glass
 * units), c2 / s2: the second mode; vx / vz their rates (units/s); tiltF / tzF and tiltB / tzB the same mode a moment
 * ago, for the foam (which lags the liquid) and for floating things (which lag more); climbR / climbL: liquid running
 * up the wall where the surface is rising fast; film: the wet film draining back down the wall after a big slosh.
 */
type Surf = {
  on: number; L: number; rx: number; ry: number; tilt: number; tz: number; c2: number; s2: number; lim: number;
  vx: number; vz: number; tiltF: number; tzF: number; tiltB: number; tzB: number; climbR: number; climbL: number; film: number;
  ripple: number; t: number; a: number; w: number; spin: number; dip: number; depth: number;
  hitAge: number; hitP: number; hitX: number;
};

/** The first mode's rise a moment ago (lag s), from its value and rate now: exact for a freely ringing mode. */
function lagMode(x: number, v: number, w: number, decay: number, lag: number) {
  'worklet';
  const wd = Math.max(.5, Math.sqrt(Math.max(.25, w * w - decay * decay)));
  return Math.exp(decay * lag) * (Math.cos(wd * lag) * x - Math.sin(wd * lag) / wd * (v + decay * x));
}

/** The drink's surface right now: its height for the fill, its sloshing modes, ripples, the stirring vortex. */
function surfaceNow(v: GlassLive, sg: SG): Surf {
  'worklet';
  const fill = Math.max(0, Math.min(1, v.fill.value));
  const t = sg.reduced ? 0 : v.clock.value / 1000;
  const sl = sg.reduced || !v.slosh ? null : v.slosh.value;
  const trueL = sg.surfaceAt(fill);
  const L = trueL > sg.level ? sg.level + (trueL - sg.level) * sg.sink : trueL;
  const rx = Math.max(.4, radiusAt(sg.R, trueL) - .3);
  const ry = rx * kOf(L, sg.view);
  const depth = sg.floor - trueL;
  const room = Math.max(0, L - sg.rim);
  const shallow = Math.min(1, depth / 6);
  // How far the wall rise can go: a shallow drink has little to slosh, and it never leaves the glass.
  const lim = Math.max(.3, Math.min(rx * .3, 15, depth * .6 + .5, room * .8 + 1.5)) * shallow;
  const soft = (u: number) => { 'worklet'; return lim * Math.tanh(u / lim); };
  const out: Surf = {
    on: fill > .002 ? 1 : 0, L, rx, ry, tilt: 0, tz: 0, c2: 0, s2: 0, lim, vx: 0, vz: 0, tiltF: 0, tzF: 0, tiltB: 0, tzB: 0,
    climbR: 0, climbL: 0, film: 0, ripple: 0, t, a: 0, w: 0, spin: 0, dip: 0, depth, hitAge: -1, hitP: 0, hitX: 0,
  };
  if (sg.reduced) { out.ripple = .45 * shallow; return out; }
  if (!sl) {
    // Without the stage's physics: the old agitation-driven slosh.
    const a = Math.max(0, Math.min(1.5, v.agitation.value)), w = Math.abs(v.swirl.value);
    const amp = Math.min(rx * .2, 11, depth * .5 + .5, room * .7 + 1.5);
    out.tilt = (Math.min(1.6, amp * .3) * slosh(TAU * t / 4) + amp * a * .62 * (Math.sin(TAU * sg.freq * t) + .3 * Math.sin(TAU * sg.freq * 2.13 * t + 1.3))) * shallow;
    out.tiltF = out.tilt; out.tiltB = out.tilt;
    out.ripple = (.45 + a * 1.5) * shallow; out.a = a * shallow; out.w = w; out.spin = t * 2.4 * Math.min(1, w / 5);
    out.dip = Math.min(rx * .26, depth * .4, 15) * Math.min(1, w * w / 30);
    return out;
  }
  const W1 = sl[SL.W], dec = sl[SL.DECAY];
  out.tilt = soft(sl[SL.X] * rx); out.tz = soft(sl[SL.Z] * rx) * .8;
  out.c2 = soft(sl[SL.C2] * rx) * .7; out.s2 = soft(sl[SL.S2] * rx) * .5;
  out.vx = sl[SL.VX] * rx * shallow; out.vz = sl[SL.VZ] * rx * shallow;
  out.tiltF = soft(lagMode(sl[SL.X], sl[SL.VX], W1, dec, .06) * rx); out.tzF = soft(lagMode(sl[SL.Z], sl[SL.VZ], W1, dec, .06) * rx) * .8;
  out.tiltB = soft(lagMode(sl[SL.X], sl[SL.VX], W1, dec, .13) * rx) * .9; out.tzB = soft(lagMode(sl[SL.Z], sl[SL.VZ], W1, dec, .13) * rx) * .7;
  // A wall whose side is rising fast throws a thin sheet of liquid up the glass beyond the crest.
  const cl = Math.min(lim * .9, 9);
  out.climbR = Math.min(cl, Math.max(0, -out.vx) * .028);
  out.climbL = Math.min(cl, Math.max(0, out.vx) * .028);
  out.film = Math.min(Math.max(0, L - sg.rim - 2), sl[SL.FILM] * rx * .55) * shallow;
  const a = Math.min(1.5, Math.max(v.agitation.value, sl[SL.RIPPLE] * .85));
  out.a = a * shallow; out.ripple = (.4 + a * 1.4 + sl[SL.E] * 4) * shallow;
  const w = Math.abs(sl[SL.SPIN_W]);
  out.w = w; out.spin = sl[SL.SPIN];
  // Stirring: a vortex whose depth grows with the square of the spin (Ω²r²/2g).
  out.dip = Math.min(rx * .26, depth * .4, 15) * Math.min(1, w * w / 30);
  out.hitAge = sl[SL.HIT_AGE]; out.hitP = sl[SL.HIT_P]; out.hitX = sl[SL.HIT_X];
  return out;
}
/** The surface's height (screen y) at angle ang round its rim, for the modes (tilt, tz) given. */
function surfYWith(sf: Surf, ang: number, tilt: number, tz: number) {
  'worklet';
  const c = Math.cos(ang), s = Math.sin(ang);
  let dev = tilt * c + tz * s + sf.c2 * Math.cos(2 * ang) + sf.s2 * Math.sin(2 * ang);
  // Crests are sharper and troughs flatter than a sine (finite amplitude), and the sheet climbing the wall peaks at it.
  dev -= dev * Math.abs(dev) * .32 / Math.max(4, sf.lim);
  if (c > 0) dev -= sf.climbR * Math.pow(c, 10); else dev -= sf.climbL * Math.pow(-c, 10);
  return sf.L + sf.ry * s + dev + sf.ripple * Math.sin(3 * ang + sf.t * PI * .5)
    + sf.a * .75 * Math.sin(5 * ang - sf.t * 17) - sf.dip * .3 + sf.dip * .12 * Math.sin(2 * ang - sf.spin * 1.1);
}
function surfY(sf: Surf, ang: number) {
  'worklet';
  return surfYWith(sf, ang, sf.tilt, sf.tz);
}
function frontCurve(sf: Surf, n: number) {
  'worklet';
  let d = '';
  for (let i = 0; i <= n; i++) { const ang = (i / n) * PI; d += `L${fx(CX + sf.rx * Math.cos(ang))},${fx(surfY(sf, ang))}`; }
  return d;
}
/** Everything below the front edge of the surface, run out sideways: clipped to the inside of the glass it is the drink. */
function bodyD(sf: Surf) {
  'worklet';
  if (!sf.on) return NOTHING;
  // Run out sideways from the surface's ends without the sheet climbing the wall, so that sheet shows as a thin tongue
  // up the glass rather than a slab.
  return `M${W},${fx(surfY(sf, 0) + sf.climbR)}${frontCurve(sf, 24)}L0,${fx(surfY(sf, PI) + sf.climbL)}L0,${H}L${W},${H}Z`;
}
function surfaceD(sf: Surf) {
  'worklet';
  if (!sf.on) return NOTHING;
  let d = '';
  for (let i = 0; i <= 48; i++) { const ang = (i / 48) * TAU; d += `${i ? 'L' : 'M'}${fx(CX + sf.rx * Math.cos(ang))},${fx(surfY(sf, ang))}`; }
  return `${d}Z`;
}
/** The surface as the foam on it sits: a moment behind the liquid. */
function foamSurfaceD(sf: Surf) {
  'worklet';
  if (!sf.on) return NOTHING;
  let d = '';
  for (let i = 0; i <= 40; i++) { const ang = (i / 40) * TAU; d += `${i ? 'L' : 'M'}${fx(CX + sf.rx * Math.cos(ang))},${fx(Math.min(surfYWith(sf, ang, sf.tiltF, sf.tzF), surfY(sf, ang) - (Math.sin(ang) < 0 ? .6 : 0)))}`; }
  return `${d}Z`;
}
/**
 * Liquid thrown up the walls by a slosh, draining back: a thin film on each side wall above the surface, thickest at the
 * bottom, with a bead or two gathering at its top edge and sliding down.
 */
function filmD(sf: Surf, sg: SG) {
  'worklet';
  if (!sf.on || sf.film < .8) return NOTHING;
  let d = '';
  for (let side = -1; side <= 1; side += 2) {
    const y0 = surfY(sf, side > 0 ? 0 : PI) + 1, top = y0 - sf.film * (side > 0 ? 1 : .85);
    let left = '', right = '';
    for (let i = 0; i <= 8; i++) {
      const q = i / 8, y = y0 + (top - y0) * q, wall = CX + side * (radiusAt(sg.R, y) - .2);
      const wdt = (2.6 * (1 - q) + .5) * (1 + .3 * Math.sin(q * 9 + sf.t * 3 + side));
      left += `${i ? 'L' : 'M'}${fx(wall)},${fx(y)}`;
      right = `L${fx(wall - side * wdt)},${fx(y)}` + right;
    }
    d += `${left}${right}Z`;
    // Beads at the top of the film, sliding back down.
    for (let j = 0; j < 2; j++) {
      const q = (sf.t * (.35 + j * .2) + j * .5 + (side > 0 ? 0 : .3)) % 1, y = top + (y0 - top) * q * q;
      const rr = 1 + .5 * j;
      d += ovalD(CX + side * (radiusAt(sg.R, y) - rr - .4), y, rr * .8, rr);
    }
  }
  return d;
}
/** The drink's outline: the front of the surface, down the wall, round the floor and back up. */
function edgeD(sf: Surf, sg: SG) {
  'worklet';
  if (!sf.on) return NOTHING;
  let d = `M${fx(CX + sf.rx)},${fx(surfY(sf, 0))}${frontCurve(sf, 24)}`;
  const top = surfY(sf, PI);
  for (let y = top; y < sg.floor; y += 5) d += `L${fx(CX - radiusAt(sg.R, y))},${fx(y)}`;
  const rf = radiusAt(sg.R, sg.floor), kf = kOf(sg.floor, sg.view);
  for (let i = 0; i <= 16; i++) { const ang = PI - (i / 16) * PI; d += `L${fx(CX + rf * Math.cos(ang))},${fx(sg.floor + rf * kf * Math.sin(ang))}`; }
  for (let y = sg.floor; y > surfY(sf, 0); y -= 5) d += `L${fx(CX + radiusAt(sg.R, y))},${fx(y)}`;
  return d;
}
/** A band hanging under the surface: foam, crema, a head. */
function bandD(sf: Surf, thick: number) {
  'worklet';
  if (!sf.on || thick < .2) return NOTHING;
  let d = '', back = '';
  for (let i = 0; i <= 20; i++) {
    // Foam is dragged along by the liquid under it: it follows a moment behind.
    const ang = (i / 20) * PI, x = fx(CX + sf.rx * 1.02 * Math.cos(ang)), y = Math.min(surfYWith(sf, ang, sf.tiltF, sf.tzF), surfY(sf, ang));
    d += `${i ? 'L' : 'M'}${x},${fx(y - sf.ry * .4)}`;
    back = `L${x},${fx(y + thick)}` + back;
  }
  return `${d}${back}Z`;
}

/** Where every ice cube is now: dropped in one by one, falling, hitting the drink (or the floor), bobbing and settling. */
function cubesNow(v: GlassLive, sg: SG, sf: Surf) {
  'worklet';
  const p = v.ice.value;
  const env = sg.reduced ? 0 : restEnvelope(p);
  const floatShift = sf.on ? sf.L - sg.level : 1e9;
  const spinBlend = Math.min(1, sf.w / 5);
  const out: { x: number; y: number; rot: number; s: number; vis: number; hit: number; hy: number }[] = [];
  const rests: number[] = [];
  for (let i = 0; i < sg.cubes.length; i++) {
    const c = sg.cubes[i];
    // Cubes come in deepest first. Each rests on the floor or on the cubes under it, unless the drink floats it higher,
    // keeping the finished drink's arrangement relative to the surface.
    let support = sg.floor - c.s * .5 * (1 + .35 * Math.abs(Math.sin(c.rot * PI / 180))) - 1.5;
    for (let j = 0; j < i; j++) {
      const o = sg.cubes[j], reach = (c.s + o.s) * .5;
      if (Math.abs(o.x - c.x) < reach * .9) support = Math.min(support, rests[j] - reach * .9 * Math.sqrt(1 - Math.pow(Math.abs(o.x - c.x) / reach, 2) * .5));
    }
    const floatY = c.y + floatShift;
    const floating = floatY < support;
    rests.push(Math.min(support, floatY));
    let x = c.x, rest = rests[i];
    // Stirred: cubes are carried round the centre by the vortex (slower than the liquid: drag on a floating block),
    // still orbiting as the spin dies away after the spoon comes out.
    if (spinBlend > 0) {
      const rho = Math.max(Math.abs(c.x - CX), sf.rx * .3), phi = Math.acos(Math.max(-1, Math.min(1, (c.x - CX) / rho))) + sf.spin * .42 + i;
      x += (CX + rho * Math.cos(phi) - x) * spinBlend;
      rest += rho * kOf(rest, sg.view) * Math.sin(phi) * .7 * spinBlend;
    }
    // Riding the surface: lifted and tipped with the slope under it a moment late (it has mass), carried sideways with
    // the liquid sloshing to and fro, and bobbing on the ripples. Deeper cubes only drift.
    const near = sf.on ? Math.max(0, Math.min(1, 1 - (rest - sf.L) / 46)) : 0;
    const u = (x - CX) / Math.max(1, sf.rx);
    const bob = sf.ripple * .5 * Math.sin(sf.t * (2.3 + c.s * .03) + c.x * .07) + sf.a * 1.4 * Math.sin(sf.t * 9 + i * 2);
    rest += (sf.tiltB * u * .9 + bob) * near;
    x -= sf.tiltB * .45 * near;
    let rot = c.rot + (Math.atan(sf.tiltB / Math.max(4, sf.rx)) * 57 * .9 + Math.sin(sf.t * 1.3 + c.x * .05) * 3) * near;
    if (p <= c.at) { out.push({ x, y: -99, rot: 0, s: c.s, vis: 0, hit: -1, hy: 0 }); continue; }
    const tau = sg.reduced ? 60 : (p - c.at) * ICE_TIME;
    const y0 = Math.min(sg.rim - c.s - 18, rest - 80);
    let y: number, hitT: number, hit = -1;
    if (floating) {
      // Drag stops a cube within about its own size (a big cube, heavier and blunter, a little less), then buoyancy bobs it back.
      const vIn = Math.sqrt(2 * GRAVITY * Math.max(0, sf.L - y0));
      y = plunge(tau, y0, sf.L, rest, { drag: Math.max(6, vIn / (c.s * (c.big ? .45 : .8))), bob: c.big ? 2.2 : 2.8 });
      hitT = Math.sqrt(2 * Math.max(0, sf.L - y0) / GRAVITY);
      hit = tau - hitT;
    } else {
      y = drop(tau, y0, rest, { e: c.big ? .1 : .26 }).y;
      hitT = Math.sqrt(2 * Math.max(0, rest - y0) / GRAVITY);
      if (sf.on && sf.L < rest) hit = tau - Math.sqrt(2 * Math.max(0, sf.L - y0) / GRAVITY);
    }
    y = Math.min(y, sg.floor - c.s * .45);
    rot = tau < hitT ? rot - c.spin * (hitT - tau) : rot + ring(tau - hitT, c.big ? 6 : 15, c.big ? 1.4 : 2.6, c.big ? 2.2 : 3.4);
    y = rest + (y - rest) * env;
    rot = c.rot + (rot - c.rot) * env;
    out.push({ x, y, rot: rot * PI / 180, s: c.s, vis: 1, hit: env > 0 ? hit : -1, hy: sf.L });
  }
  return out;
}

/** Crushed ice: three scoops tumble in, each piece falling and coming to rest on the heap. */
function pebblesNow(v: GlassLive, pebbles: StagePebble[], reduced: boolean) {
  'worklet';
  const p = v.ice.value;
  const env = reduced ? 0 : restEnvelope(p);
  const out: number[] = [];
  for (let i = 0; i < pebbles.length; i++) {
    const q = pebbles[i];
    if (p <= q.at) { out.push(-99, -99); continue; }
    const tau = reduced ? 60 : (p - q.at) * ICE_TIME;
    const fall = drop(tau, q.from, q.y, { e: .18 });
    const hitT = Math.sqrt(2 * Math.max(0, q.y - q.from) / GRAVITY);
    const x = q.x + q.drift * Math.max(0, 1 - tau / hitT) * env;
    out.push(x, q.y + (fall.y - q.y) * env);
  }
  return out;
}

/** Matrix for a pose: scale and turn about (ox, oy), then move by (x, y). */
function poseProps(p: Pose) {
  'worklet';
  const c = Math.cos(p.rot * PI / 180), s = Math.sin(p.rot * PI / 180);
  const a = c * p.sx, b = s * p.sx, cc = -s * p.sy, d = c * p.sy;
  const e = p.ox + p.x - (a * p.ox + cc * p.oy), f2 = p.oy + p.y - (b * p.ox + d * p.oy);
  const m = [a, b, cc, d, e, f2];
  return { opacity: p.op, matrix: m };
}
function Move({ pose, children }: { pose: () => Pose; children: React.ReactNode }) {
  const props = useStillProps(() => poseProps(pose()));
  return <AnimatedG animatedProps={props}>{children}</AnimatedG>;
}
function LivePath({ d, op, ...paint }: { d: string | (() => string); op?: () => number } & Paint) {
  const props = useStillProps(() => {
    const path = typeof d === 'string' ? d : d();
    return op ? { d: path, opacity: Math.max(0, Math.min(1, op())) } : { d: path };
  });
  return <StagePath animatedProps={props} {...paint} />;
}

/**
 * A garnish arriving: 'drop' falls onto the rim and wobbles to rest, 'lower' slides in along (dx, dy) and sways,
 * 'float' drops onto the drink and bobs, 'pipe' grows up from its base. Delay staggers several pieces.
 */
function garnishPose(g: number, reduced: boolean, mode: 'drop' | 'lower' | 'float' | 'pipe', o: { h: number; dx?: number; dy?: number; ox: number; oy: number; delay?: number; surface?: number }): Pose {
  'worklet';
  const pose: Pose = { x: 0, y: 0, rot: 0, sx: 1, sy: 1, ox: o.ox, oy: o.oy, op: 0 };
  const tau = reduced ? 60 : g * GARNISH_TIME - (o.delay ?? 0);
  if (g <= 0 || tau <= 0) return pose;
  const env = reduced ? 0 : restEnvelope(g);
  pose.op = reduced ? 1 : Math.min(1, tau / .07);
  if (mode === 'drop') {
    const hitT = Math.sqrt(2 * o.h / GRAVITY);
    pose.y = drop(tau, -o.h, 0, { e: .3 }).y * env;
    pose.rot = (tau < hitT ? 14 * (1 - tau / hitT) : ring(tau - hitT, 9, 2.3, 3.4)) * env;
  } else if (mode === 'lower') {
    const k2 = 1 - spring(tau, 0, 1, { stiffness: 110, damping: 13 });
    pose.x = -(o.dx ?? 0) * o.h * k2 * env;
    pose.y = -(o.dy ?? 1) * o.h * k2 * env;
    pose.rot = ring(tau, 4.5, 1.7, 2.8) * env;
  } else if (mode === 'float') {
    pose.y = plunge(tau, -o.h, o.surface ?? 0, 0, { drag: 40, bob: 3 }) * env;
    pose.rot = ring(tau, 7, 1.8, 3) * env;
  } else {
    const sc = spring(tau, .12, 1, { stiffness: 150, damping: 15 });
    pose.sx = 1 + (sc - 1) * env; pose.sy = pose.sx;
  }
  return pose;
}

function tearD(x: number, y: number, rr: number) {
  return `M${P(x, y - rr * 1.7)}C${P(x + rr * .55, y - rr * .95)} ${P(x + rr, y - rr * .45)} ${P(x + rr, y + rr * .05)}A${f(rr)},${f(rr)} 0 0,1 ${P(x - rr, y + rr * .05)}C${P(x - rr, y - rr * .45)} ${P(x - rr * .55, y - rr * .95)} ${P(x, y - rr * 1.7)}Z`;
}

/** Everything static the live glass needs, worked out once per drink. */
function buildStage(s: Spec, cocktail: Cocktail, reduced: boolean) {
  const { geo, kind, level } = s;
  const { rim, floor, base, r, ro } = geo;
  const view = kind === 'cup' ? CUP_VIEW : 1;
  VIEW = view;
  try {
    const R = Array.from({ length: H + 2 }, (_, y) => Math.max(0, y < rim ? r(rim) : y > floor ? r(floor) : r(y)));
    let rmax = 0;
    for (let y = Math.floor(level); y <= floor; y++) rmax = Math.max(rmax, R[y]);
    const frame = frameFor(s);
    // The glass's own sloshing frequency (first mode in a cylinder; 1 unit ≈ .75 mm), slowed a little to read well.
    const Rm = Math.max(10, r(level)) * .00075, depth = Math.max(4, floor - level) * .00075;
    const freq = Math.sqrt(9.81 * 1.84 / Rm * Math.tanh(1.84 * depth / Rm)) / TAU * .72;
    // Ice: the finished drink's cubes, dropped deepest first. Stacked on the floor until the drink lifts them.
    const finals = cubesFor(s);
    const order = finals.map((c, i) => ({ c, i })).sort((a, b) => b.c.y - a.c.y);
    const cubes: StageCube[] = order.map(({ c, i }, n) => ({ ...c, at: order.length > 1 ? .5 * n / (order.length - 1) : .1, spin: (rand(i * 9 + 31) > .5 ? 1 : -1) * (150 + rand(i * 5 + 33) * 120) * (s.ice === 'big' ? .1 : 1), big: s.ice === 'big' }));
    // Crushed ice: the same pieces as the finished drink, falling in three scoops, bottom first.
    const pieces: { x: number; y: number; size: number; seed: number }[] = [];
    if (s.ice === 'crushed') {
      let seed = 1;
      for (let y = level + 6; y < floor - 4; y += 9) {
        for (let x = CX - r(y) + 7; x < CX + r(y) - 6; x += 11) {
          pieces.push({ x: x + (rand(seed) - .5) * 5, y: y + (rand(seed + 1) - .5) * 4, size: 4.4 + rand(seed + 2) * 2.2, seed: seed * 7 });
          seed++;
        }
      }
      const dome = kind === 'highball' ? 13 : 15;
      for (let i = 0; i < 46; i++) {
        const u = rand(i * 5 + 3) * 2 - 1;
        pieces.push({ x: CX + u * r(rim) * .92, y: lerp(rim - dome * (1 - u * u), level - 2, rand(i * 9 + 4)), size: 4.6 + rand(i * 13 + 7) * 2.6, seed: i * 17 + 3 });
      }
      pieces.sort((a, b) => b.y - a.y);
    }
    const scoopTop = [0, 1, 2].map((j) => Math.max(0, ...pieces.filter((_, n) => Math.floor(n / pieces.length * 3) === j).map((q) => q.y)));
    const pebbles: StagePebble[] = pieces.map((q, n) => {
      const scoop = Math.floor(n / pieces.length * 3);
      const lift = scoopTop[scoop] - rim + 30;
      const pts: number[] = [];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + rand(q.seed + i) * .7, rr = q.size * (.72 + rand(q.seed + i * 3.1) * .4);
        pts.push(Math.cos(a) * rr, Math.sin(a) * rr * .82);
      }
      return { x: q.x, y: q.y, size: q.size, pts, at: scoop * .19 + rand(n * 3 + 11) * .05, from: q.y - lift - rand(n * 7 + 12) * 34, drift: (rand(n * 5 + 13) - .5) * 22 };
    });
    // Bubbles: some cling to the glass, some stream up from the floor.
    const cling: number[] = [];
    for (let i = 0; i < 18; i++) {
      const y = lerp(level + 8, floor - 6, rand(i * 4 + 9)), side = i % 3 - 1;
      const x = side === 0 ? CX + (rand(i * 6 + 2) - .5) * r(y) : CX + side * Math.max(0, r(y) - 2.5 - rand(i * 8 + 1) * 5);
      cling.push(x, y, .8 + rand(i * 2 + 5) * 1.1);
    }
    const rise: number[] = [];
    for (let i = 0; i < 14; i++) rise.push((rand(i * 3 + 40) - .5) * 1.7, .55 + rand(i * 7 + 41) * .7, rand(i * 5 + 42), 1 + rand(i * 7 + 2) * 1.1);
    // The salt or sugar crust, grain by grain round the rim, in the order it's dipped.
    const grains: { a: number; shade: string; grain: string }[] = Array.from({ length: 90 }, (_, i) => {
      const a = lerp(PI * 1.03, PI * .4, rand(i * 3 + 90));
      const size = .5 + rand(i * 11 + 93) * .95;
      const one = (dx: number) => {
        const x = CX + ro(rim) * Math.cos(a) + (rand(i * 5 + 91) - .5) * 1.6 + dx;
        const y = rim + ro(rim) * k(rim) * Math.sin(a) + (rand(i * 7 + 92) - .35) * 3.6 + dx * 1.25;
        const turn = rand(i * 13 + 94) * PI;
        return `M${[0, 1, 2, 3].map((corner) => P(x + Math.cos(turn + corner * PI / 2) * size, y + Math.sin(turn + corner * PI / 2) * size)).join('L')}Z`;
      };
      return { a, shade: one(.4), grain: one(0) };
    }).sort((x, y) => y.a - x.a);
    // Frost: a fine bloom of crystals over the outside of the glass, and beads of condensation.
    const bottom = geo.stem ? floor : base - 2;
    const frost = Array.from({ length: 260 }, (_, i) => {
      const y = lerp(rim + 2, bottom, Math.sqrt(rand(i * 3 + 800)));
      return circle(CX + (rand(i * 5 + 801) * 2 - 1) * ro(y) * .95, y, .3 + rand(i * 7 + 802) * .55);
    }).join('');
    const beads = Array.from({ length: kind === 'rocks' ? 10 : geo.stem ? 7 : 15 }, (_, i) => {
      const y = lerp(rim + (geo.stem ? 8 : 16), kind === 'copper' ? base - 18 : floor - 4, rand(i * 3 + 1));
      const u = (rand(i * 7 + 2) * 2 - 1) * .8;
      return { x: CX + u * ro(y), y, size: (1.1 + rand(i * 11 + 5) * 1.7) * (1 - Math.abs(u) * .35) };
    });
    // Muddled fruit and herbs at the base.
    const keys = new Set(cocktail.ingredients.flatMap((item) => item.key ? [item.key, ...(item.alt ?? [])] : []));
    const muddle: Muddle[] = [];
    const fruit = (['lime', 'lemon', 'orange', 'grapefruit'] as Fruit[]).find((x) => keys.has(x)) ?? null;
    if (s.chunks || (fruit && kind !== 'coupe')) {
      const fr: Fruit = s.chunks ? 'lime' : fruit ?? 'lime';
      const spots: [number, number, number][] = s.chunks ? [[-20, -14, 30], [18, -24, -40], [-2, -42, 160]] : [[-17, -9, 30], [16, -10, -40], [0, -17, 170]];
      spots.forEach(([dx, dy, rot], j) => {
        const size = s.chunks ? 11 - (j === 2 ? 1 : 0) : 10;
        muddle.push({ kind: 'citrus', x: CX + dx, y: floor - 5 - (j === 2 ? 4 : 0), lift: floor + dy, size, rot, at: j * .07, colour: '', fruit: fr });
      });
    }
    if (s.muddledMint || keys.has('mint') || keys.has('basil')) {
      const spots: [number, number, number, number][] = s.muddledMint ? [[10, -60, -30, 14], [-16, -82, 200, 13], [6, -110, 60, 12]] : [[8, -8, -30, 13], [-14, -12, 200, 12], [4, -20, 60, 11]];
      spots.forEach(([dx, dy, rot, len], j) => {
        const restY = floor + dy, baseY = floor - 6 - j * 6;
        muddle.push({ kind: 'leaf', x: CX + dx, y: baseY, lift: restY, size: len, rot, at: .1 + j * .07, colour: '', fruit: 'lime' });
      });
    }
    if (!muddle.length) for (let j = 0; j < 5; j++) muddle.push({ kind: 'pulp', x: CX + (j - 2) * 9 + (rand(j + 900) - .5) * 5, y: floor - 4 - rand(j + 901) * 6, lift: floor - 4, size: 4 + rand(j + 902) * 2.5, rot: 0, at: j * .05, colour: darken(cocktail.liquid, .25), fruit: 'lime' });
    return {
      pebbles, cling, rise, grains: grains.map((g2) => g2.grain), shades: grains.map((g2) => g2.shade),
      sg: { R, view, rim, floor, level, base, surfaceAt: frame.surfaceAt, freq, reduced,
        sink: kind === 'cup' || kind === 'copper' ? Math.max(.05, (rim + 1.7 * r(rim) * k(rim) * view - level) / (floor - level)) : 1, cubes } as SG,
      rmax,
      interior: closed(wall(r, rim, floor, -1), arc(floor, r(floor), PI, 0), wall(r, floor, rim, 1), arc(rim, r(rim), 0, -PI)),
      frost,
      beadBody: beads.map((d) => tearD(d.x, d.y, d.size)).join(''),
      beadShine: beads.map((d) => circle(d.x - d.size * .38, d.y - d.size * .2, d.size * .28)).join(''),
      beadGlow: beads.map((d) => `M${P(d.x - d.size * .6, d.y + d.size * .55)}Q${P(d.x, d.y + d.size * .95)} ${P(d.x + d.size * .6, d.y + d.size * .55)}`).join(''),
      muddle,
    };
  } finally { VIEW = 1; }
}

function StagedGlass({ cocktail, height = 240, stage }: { cocktail: Cocktail; height?: number; stage: GlassLive }) {
  const raw = useId().replace(/:/g, '');
  const reduced = useReducedMotion();
  const s = useMemo(() => specFor(cocktail), [cocktail]);
  const g = useMemo(() => build(s), [s]);
  const st = useMemo(() => buildStage(s, cocktail, reduced), [s, cocktail, reduced]);
  const sg = st.sg;
  const v = stage;
  const surf = useStillValue(() => surfaceNow(v, sg));
  const cubesLive = useStillValue(() => cubesNow(v, sg, surf.value));
  const { pebbles, cling: clingAt, rise: riseAt, grains: grainAt, shades: shadeAt } = st;
  const pebblesLive = useStillValue(() => pebblesNow(v, pebbles, reduced));

  const id = (name: string) => `${name}${raw}`;
  const url = (name: string) => `url(#${id(name)})`;
  const { kind, geo, level } = s;
  const { rim, floor, base, r, ro } = geo;
  // The drink's colour as it builds: the mixes this step passes through, cross-faded by tint.at (see make/contract).
  const tintCols = v.tint && v.tint.colours.length ? v.tint.colours : [s.liquid];
  const tintAt = v.tint?.at;
  const nT = tintCols.length;
  // Details (edges, droplets, the stirring vortex) take the colour the step ends on.
  const liquid = tintCols[nT - 1];
  /**
   * How opaque colour j's copy of a layer is, so cross-fading A → B keeps the layer's own opacity `alphaX` exactly:
   * A at 1 - (1 - α)/(1 - αu) under B at αu composites to α((1 - u)A + uB) over whatever is behind.
   */
  const tintOp = (j: number, alphaX: number) => () => {
    'worklet';
    if (nT === 1) return alphaX;
    const m = Math.max(0, Math.min(nT - 1, tintAt ? tintAt.value : nT - 1));
    const i = Math.min(nT - 2, Math.floor(m)), u = m - i;
    if (j === i) { const den = 1 - alphaX * u; return den < 1e-4 ? 0 : 1 - (1 - alphaX) / den; }
    if (j === i + 1) return alphaX * u;
    return 0;
  };
  // A layered drink: each band, bottom first, between the fill fractions F[i] and F[i + 1].
  const layers = s.layers;
  const nL = layers ? layers.length : 0;
  const F: number[] = [0];
  for (let i = 0; i < nL; i++) F.push(i === nL - 1 ? 1 : F[i] + layers![i].share);
  const glass = kind !== 'copper' && kind !== 'cup';
  const look = s.look;
  const ky = (y: number) => k(y) * (kind === 'cup' ? CUP_VIEW : 1);
  const footR = kind === 'cup' ? 74 : geo.stem?.footR ?? ro(base);
  const rimX = CX + ro(rim);
  const stemmed = !!geo.stem;
  const dome = kind === 'highball' ? 13 : 15;
  const alpha = s.alpha, foam = s.foam;
  const cubes = sg.cubes;
  const crushed = s.ice === 'crushed';

  // ----- worklets read by the paths -----
  const on = () => { 'worklet'; return surf.value.on; };
  const bodyNow = useStillValue(() => bodyD(surf.value));
  const body = () => { 'worklet'; return bodyNow.value; };
  // The front half of a flat interface between two bands, at height y.
  const seamArc = (y: number, rightToLeft: boolean) => {
    'worklet';
    const rr = radiusAt(sg.R, y), kk = kOf(y, sg.view);
    let d = '';
    for (let q = 0; q <= 16; q++) { const a = (rightToLeft ? q : 16 - q) / 16 * PI; d += `L${fx(CX + rr * Math.cos(a))},${fx(y + rr * kk * Math.sin(a))}`; }
    return d;
  };
  /** Band i of a layered drink as it is now: up to the live surface while it's the top one, else to its seam. */
  const stripe = (i: number) => () => {
    'worklet';
    const sf = surf.value, fill = Math.max(0, Math.min(1, v.fill.value));
    const lo = F[i], hi = F[i + 1];
    if (!sf.on || fill <= lo + 1e-4) return NOTHING;
    let d: string;
    if (fill < hi - 1e-4 || i === nL - 1) d = `M${W},${fx(surfY(sf, 0))}${frontCurve(sf, 24)}L0,${fx(surfY(sf, PI))}`;
    else { const y = sg.surfaceAt(hi); d = `M${W},${fx(y)}${seamArc(y, true)}L0,${fx(y)}`; }
    if (i === 0) return `${d}L0,${H}L${W},${H}Z`;
    const yb = sg.surfaceAt(lo);
    return `${d}L0,${fx(yb)}${seamArc(yb, false)}L${W},${fx(yb)}Z`;
  };
  const seam = (i: number) => () => {
    'worklet';
    const fill = Math.max(0, Math.min(1, v.fill.value));
    if (!surf.value.on || fill <= F[i] + .015) return NOTHING;
    const y = sg.surfaceAt(F[i]);
    return `M${seamArc(y, false).slice(1)}`;
  };
  const topBand = (i: number) => () => {
    'worklet';
    const fill = Math.max(0, Math.min(1, v.fill.value));
    return fill > F[i] + 1e-4 && (fill <= F[i + 1] + 1e-4 || i === nL - 1) ? 1 : 0;
  };
  /** The drink's body at opacity alphaX: its bands, or its colour cross-fading as it builds; `flat` leaves out the shading. */
  const drinkBody = (alphaX: number, flat = false) => layers ? <>
    {layers.map((band, i) => <LivePath key={i} d={stripe(i)} fill={band.colour} opacity={alphaX} />)}
    {flat ? null : <LivePath d={body} fill={url('shadeH')} opacity={alphaX} />}
    {flat ? null : layers.slice(1).map((band, i) => <LivePath key={`s${i}`} d={seam(i + 1)} stroke={mix(layers[i].colour, band.colour, .5)} strokeWidth={2.6} strokeOpacity={.55} fill="none" />)}
  </> : <>{tintCols.map((c, j) => <LivePath key={j} d={body} fill={flat ? c : url(`liq${j}`)} op={tintOp(j, alphaX)} />)}</>;
  const surface = () => { 'worklet'; return surfaceD(surf.value); };
  const foamSurface = () => { 'worklet'; return foamSurfaceD(surf.value); };
  const film = () => { 'worklet'; return filmD(surf.value, sg); };
  const filmOp = () => { 'worklet'; return Math.min(.6, surf.value.film / 8); };
  const foamNow = () => { 'worklet'; return reduced ? (v.foam.value > 0 ? 1 : 0) : spring(v.foam.value * 1.6, 0, 1, { stiffness: 60, damping: 9 }) * restEnvelope(v.foam.value) + (1 - restEnvelope(v.foam.value)); };
  const glint = () => {
    'worklet';
    const sf = surf.value;
    if (!sf.on) return NOTHING;
    const sw = Math.sin(sf.t * PI / 2);
    // The window's reflection slides across as the surface tips (it follows the surface's normal) and stretches.
    const tip = (sf.tilt * 1.6 + sf.c2 * .6) / Math.max(4, sf.rx);
    return ovalD(CX - sf.rx * .35 - tip * sf.rx * .9 + sw * sf.rx * .05, surfY(sf, -PI / 2) + sf.ry * .7 - sf.tz * .4, sf.rx * (.28 + .05 * sw + Math.abs(tip) * .1), sf.ry * (.28 - Math.min(.1, Math.abs(tip) * .1)));
  };
  const glintOp = () => { 'worklet'; const sf = surf.value; return sf.on * (.3 + .12 * Math.sin(sf.t * 1.3 + 1)) * Math.min(1, sf.rx / 20) * (1 - foamNow()); };
  // Rings spreading from where the pour lands, while the drink is agitated.
  const rings = (j: number) => () => {
    'worklet';
    const sf = surf.value;
    if (!sf.on || sf.a < .02) return NOTHING;
    const q = (sf.t * 1.25 + j / 3) % 1, rr = .12 * sf.rx + q * sf.rx * .78;
    return ovalD(CX + sf.rx * .12 * (1 - q), sf.L - sf.dip * .3 + sf.tilt * .15, rr, rr * kOf(sf.L, sg.view));
  };
  const ringOp = (j: number) => () => { 'worklet'; const sf = surf.value; const q = (sf.t * 1.25 + j / 3) % 1; return Math.min(1, sf.a) * .55 * (1 - q) * Math.min(1, q * 6); };
  // Where each cube hit the drink: a ring and a crown of droplets.
  const impactRings = () => {
    'worklet';
    let d = '';
    const list = cubesLive.value;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.hit < 0 || c.hit > .8) continue;
      const rr = 4 + c.hit * 60;
      d += ovalD(c.x, c.hy, rr, rr * kOf(c.hy, sg.view));
    }
    return d || NOTHING;
  };
  const droplets = () => {
    'worklet';
    let d = '';
    const list = cubesLive.value;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.hit < 0 || c.hit > .6) continue;
      for (let j = 0; j < 6; j++) {
        const vx = (rand(i * 13 + j * 3) - .5) * 240, vy = -(150 + rand(i * 7 + j * 5 + 1) * 190) * Math.min(1.3, c.s / 26);
        const q = particle(c.hit, c.x + (j - 2.5) * c.s * .12, c.hy - 1, vx, vy, c.hy + 1);
        if (!q) continue;
        const size = (1.1 + rand(i + j * 11) * 1.2) * (1 - c.hit);
        d += ovalD(q.x, q.y, size, size * 1.15);
      }
    }
    // A big impact (the glass set down hard, a heavy cube) throws a crown of drops up off the surface.
    const sf = surf.value;
    if (sf.on && sf.hitAge >= 0 && sf.hitAge < .8 && sf.depth > 6) {
      const hx = CX + sf.hitX * sf.rx * .45, hy = surfY(sf, PI / 2) - sf.ry;
      const n = Math.min(8, Math.round(sf.hitP * 45));
      for (let j = 0; j < n; j++) {
        const vx = (rand(j * 5 + 401) - .5) * 110 + sf.hitX * 25, vy = -(110 + rand(j * 3 + 402) * 170) * Math.min(1.4, sf.hitP * 7);
        const q = particle(sf.hitAge, hx + (rand(j + 403) - .5) * sf.rx * .5, hy, vx, vy, hy + 1);
        if (!q) continue;
        const size = (.8 + rand(j * 7 + 404) * 1.1) * (1 - sf.hitAge * .6);
        d += ovalD(q.x, q.y, size, size * 1.2);
      }
    }
    return d || NOTHING;
  };
  // The stirring vortex: a funnel in the middle and streaks carried round.
  const vortex = () => {
    'worklet';
    const sf = surf.value;
    if (!sf.on || sf.dip < .3) return NOTHING;
    return ovalD(CX + sf.tilt * .3, sf.L + sf.dip * .3, sf.rx * .62, sf.ry * .62 + sf.dip * .55);
  };
  const vortexOp = () => { 'worklet'; return Math.min(1, surf.value.dip / 5); };
  // The far wall of the funnel catching the light.
  const vortexLip = () => {
    'worklet';
    const sf = surf.value;
    if (!sf.on || sf.dip < .3) return NOTHING;
    const rx = sf.rx * .36, ry = sf.ry * .36 + sf.dip * .3, cy = sf.L + sf.dip * .32;
    let d = '';
    for (let i = 0; i <= 12; i++) { const a = PI * 1.15 + (i / 12) * PI * .7; d += `${i ? 'L' : 'M'}${fx(CX + sf.tilt * .3 + rx * Math.cos(a))},${fx(cy + ry * Math.sin(a))}`; }
    return d;
  };
  const streaks = () => {
    'worklet';
    const sf = surf.value;
    if (!sf.on || sf.dip < .3) return NOTHING;
    let d = '';
    // Spiral arms drawn in towards the eye of the vortex, carried round with the flow.
    for (let j = 0; j < 3; j++) {
      const a0 = sf.spin * .9 + j * TAU / 3;
      for (let i = 0; i <= 14; i++) {
        const q = i / 14, a = a0 + q * 2.4, rad = sf.rx * (.86 - q * .5);
        const sink = Math.pow(1 - rad / sf.rx, 1.6) * sf.dip * 1.25;
        d += `${i ? 'L' : 'M'}${fx(CX + sf.tilt * .3 * q + rad * Math.cos(a))},${fx(sf.L - sf.dip * .3 + rad * kOf(sf.L, sg.view) * Math.sin(a) + sink)}`;
      }
    }
    return d;
  };
  const streakOp = () => { 'worklet'; return Math.min(1, surf.value.dip / 5) * .55; };
  const caustics = () => {
    'worklet';
    const sf = surf.value;
    if (!sf.on || sf.depth < 12) return NOTHING;
    const ph = sf.t * PI / 2;
    let d = '';
    for (let line = 0; line < 3; line++) {
      const x0 = CX + sf.rx * (-.52 + line * .5) + Math.sin(ph + line * 2.1) * sf.rx * .13 + sf.tilt * .6;
      for (let j = 0; j <= 14; j++) {
        const t = j / 14, y = sf.L + 4 + t * (sg.floor - sf.L - 6);
        const x = x0 + Math.sin(t * 4 + ph * 2 + line * 1.7 + sf.a * sf.t * 4) * (sf.rx * .055 + sf.a * 2);
        d += `${j ? 'L' : 'M'}${fx(Math.max(CX - radiusAt(sg.R, y) + 3, Math.min(CX + radiusAt(sg.R, y) - 3, x)))},${fx(y)}`;
      }
    }
    return d;
  };
  const causticOp = () => { 'worklet'; return Math.min(1, surf.value.depth / 40) * (1 - foamNow() * .8); };
  const fizzNow = () => { 'worklet'; return Math.max(0, Math.min(1, v.fizz.value)); };
  const cling = () => {
    'worklet';
    const sf = surf.value;
    if (!sf.on) return NOTHING;
    let d = '';
    for (let i = 0; i < clingAt.length; i += 3) if (clingAt[i + 1] > sf.L + 5) d += ovalD(clingAt[i], clingAt[i + 1], clingAt[i + 2], clingAt[i + 2]);
    return d || NOTHING;
  };
  // Rising bubbles: they speed up and grow as they climb, and pop at the surface.
  const rising = () => {
    'worklet';
    const sf = surf.value, fz = fizzNow();
    if (!sf.on || fz <= 0 || sf.depth < 8) return NOTHING;
    let d = '';
    const n = Math.ceil(fz * riseAt.length / 4);
    for (let i = 0; i < n; i++) {
      const u = riseAt[i * 4], speed = riseAt[i * 4 + 1], off = riseAt[i * 4 + 2], size = riseAt[i * 4 + 3];
      const q = (sf.t * speed * .55 * (110 / Math.max(40, sf.depth)) + off) % 1;
      const y = sg.floor - 4 - q * q * (sg.floor - 6 - sf.L);
      const rr = Math.max(1, radiusAt(sg.R, y) - 4);
      const x = CX + u * rr * .5 + Math.sin(q * 14 + off * 9) * 1.1;
      const sz = size * (.6 + .5 * q) * Math.min(1, fz * 2);
      d += ovalD(x, y, sz, sz);
    }
    // Pops at the top.
    for (let i = 0; i < Math.ceil(fz * 6); i++) {
      const q = (sf.t * 1.7 + rand(i + 60)) % 1, a = rand(i + 61) * TAU;
      d += ovalD(CX + Math.cos(a) * sf.rx * .7 * rand(i + 62), sf.L + Math.sin(a) * sf.ry * .6, .5 + q * 1.4, .3 + q * .8);
    }
    return d;
  };
  const foamBand = () => { 'worklet'; return foam ? bandD(surf.value, foam.thick * foamNow()) : NOTHING; };
  const foamDots = () => {
    'worklet';
    const sf = surf.value;
    if (!sf.on) return NOTHING;
    let d = '';
    for (let i = 0; i < 14; i++) {
      const u = rand(i * 3 + 70) - .5, w = rand(i * 5 + 71) - .5;
      d += ovalD(CX + u * sf.rx * 1.6 - sf.tiltF * .3, sf.L + w * sf.ry * 1.4 + sf.tiltF * u * 1.6 + sf.tzF * w * 1.4, .6 + rand(i + 72) * .9, .6 + rand(i + 72) * .9);
    }
    return d;
  };
  // A heavy layer sinking: plumes fall from the surface, slow as they near the floor, and pool there.
  const underOp = () => { 'worklet'; return surf.value.on * smooth((v.under.value - .25) / .75); };
  const plumes = () => {
    'worklet';
    const sf = surf.value, u = v.under.value;
    if (!sf.on || u <= 0 || u >= 1) return NOTHING;
    let d = '';
    for (let j = 0; j < 4; j++) {
      const q = Math.max(0, Math.min(1, (u - j * .08) / .62));
      if (q <= 0) continue;
      // Heavy syrup falls fast at first, then slows (drag) and spreads as it nears the floor.
      const fall = 1 - Math.pow(1 - q, 2.4);
      const top = sf.L + 2, headY = top + 4 + fall * (sg.floor - 8 - top);
      const x0 = CX + (j - 1.5) * sf.rx * .34 + (j % 2 ? 4 : -3);
      const land = smooth((fall - .8) / .2);
      const headW = 3 + fall * 7 + land * 8, headH = (3 + fall * 5) * (1 - land * .45);
      // A thin wavering tendril from the surface down to the head.
      let left = '', right = '';
      for (let i = 0; i <= 10; i++) {
        const t = i / 10, y = top + (headY - top) * t;
        const x = x0 + Math.sin(t * 5 + j * 1.7 + sf.t * 1.1) * 2.5 * t + (t * t) * (j - 1.5) * 4 * fall;
        const w = .5 + t * t * t * headW * .3;
        left += `${i ? 'L' : 'M'}${fx(x - w)},${fx(y)}`;
        right = `L${fx(x + w)},${fx(y)}` + right;
      }
      d += `${left}${right}Z`;
      // The billowing head: overlapping puffs that open out as it slows.
      const hx = x0 + (j - 1.5) * 4 * fall;
      d += ovalD(hx, headY, headW, headH) + ovalD(hx - headW * .55, headY - headH * .5, headW * .55, headH * .7) + ovalD(hx + headW * .5, headY - headH * .35, headW * .5, headH * .65);
    }
    return d || NOTHING;
  };
  const plumeOp = () => { 'worklet'; return .85 * (1 - smooth((v.under.value - .7) / .3)); };
  // ----- liquids mixing in -----
  // Each pour landing in the drink drives a plume of its own colour down from where the stream goes in: a turbulent
  // column widening with depth, its head rolling up into a mushroom of curling lobes. Heavy liquids reach the floor and
  // spread along it before they're stirred up; once the flow stops the column lets go of the surface, billows out and
  // dissolves as the body takes on the mixed colour (MakeStage lags the body's tint to match).
  const mixAt = v.mix?.at;
  const mixColours = v.mix ? v.mix.colours : [];
  const mixKinds = v.mix ? v.mix.kinds : [];
  // A clear liquid (water, a white spirit) doesn't cloud the drink: it shows as a paler, diluted region and shimmer.
  const mixClear = mixColours.map((c, j) => mixKinds[j] !== 3 && luminance(c) > .78 ? 1 : 0);
  const impactX = CX + sg.R[Math.round(rim)] * .12;
  const mixLife = (j: number) => {
    'worklet';
    if (!mixAt || reduced) return 0;
    const a = mixAt.value, age = a[j * 3], since = a[j * 3 + 1];
    if (!(age > 0)) return 0;
    const P = MIX_PARAMS[mixKinds[j]] ?? MIX_PARAMS[1];
    return Math.min(1, age / .14) * (since < 0 ? 1 : Math.exp(-since / P[3]) * (1 - smooth((since - P[3] * 2.4) / (P[3] * .8))));
  };
  const mixD = (j: number, halo = 1) => () => {
    'worklet';
    const sf = surf.value;
    if (!mixAt || !sf.on || sf.depth < 8 || mixLife(j) <= .004) return NOTHING;
    const a = mixAt.value, age = a[j * 3], since = a[j * 3 + 1], str = Math.max(.2, a[j * 3 + 2]);
    const kind = mixKinds[j] ?? 1, P = MIX_PARAMS[kind] ?? MIX_PARAMS[1];
    const top = sf.L + sf.ry * .5, room = sg.floor - top;
    const reach = P[0] * room * Math.sqrt(str);
    // The head plunges and slows as it entrains the drink around it (and keeps going a little after the flow stops).
    const zh = Math.max(2, reach * (1 - Math.exp(-age / P[1])));
    // After the flow stops the column lets go of the surface, and everything billows out as it dissolves.
    const detach = since < 0 ? 0 : Math.min(.9, since / .7);
    const bloom = 1 + (since < 0 ? 0 : since * (kind === 2 ? .5 : .9));
    const seed = j * 3.7 + kind;
    let d = '';
    let hx = impactX, hr = 2;
    const N = 10;
    for (let i = 0; i < N; i++) {
      const u = detach + (1 - detach) * i / (N - 1);
      const z = zh * Math.pow(u, .85);
      const y = top + z;
      // Turbulent spreading (about 12° each side), breathing with the eddies; `halo` is the soft, thinner fringe.
      let r = halo * (1.1 + P[2] * z) * (.8 + .35 * str) * bloom * (1 + .2 * noise(sf.t * 1.4 + i * 1.9, seed));
      // The column meanders as eddies shed off it; heavy ones lean towards the middle as they sink.
      let x = impactX + noise(u * 2.3 - age * .8, seed + 3) * (2 + .22 * z) + (kind === 2 ? (CX - impactX) * u * .6 : 0);
      const wall = radiusAt(sg.R, y) - 1;
      r = Math.min(r, wall * .7);
      x = Math.max(CX - wall + r * .6, Math.min(CX + wall - r * .6, x));
      d += ovalD(x, y, r, r * .82);
      hx = x; hr = r;
    }
    // The head: a vortex ring seen side on, two lobes rolling outwards and up.
    const yh = top + zh, phi = age * P[5] + seed;
    const H = hr * 1.45 + 1.5 * (halo - 1) * 4;
    d += ovalD(hx, yh, H, H * .6);
    for (let sgn = -1; sgn <= 1; sgn += 2) {
      const lx = hx + sgn * H * (.82 + .16 * Math.cos(phi)), ly = yh - H * (.22 + .24 * Math.sin(phi * sgn + 1));
      d += ovalD(lx, ly, H * .55, H * .46);
    }
    // Reaching the floor, a heavy plume spreads along it as a dense pool, curling up where it meets the walls.
    const fl = sg.floor - 3;
    const pool = Math.max(0, Math.min(1, (yh + H * .6 - fl + 10) / 10));
    if (pool > 0) {
      const rf = radiusAt(sg.R, fl) - 2, w = rf * Math.min(1, .35 + .65 * pool) * Math.min(1.05, .4 + age * .5);
      const h = halo * (3 + 5 * str) * pool * (since < 0 ? 1 : 1 + since * .8);
      d += ovalD(CX + (hx - CX) * .3, fl - h * .5, w, h);
      for (let sgn = -1; sgn <= 1; sgn += 2) d += ovalD(CX + sgn * (w - h * .6), fl - h * (1.1 + .25 * Math.sin(phi + sgn)), h * .9, h * .8);
    }
    return d;
  };
  const mixAlpha = v.mix ? v.mix.alpha : [];
  const mixOp = (j: number) => () => { 'worklet'; return (mixAlpha[j] ?? .6) * mixLife(j); };
  // Schlieren: where liquids of different density meet, light bends into shimmering streaks round the plume.
  const schlieren = () => {
    'worklet';
    const sf = surf.value;
    if (!mixAt || !sf.on || sf.depth < 10) return NOTHING;
    let d = '';
    for (let j = 0; j < mixColours.length; j++) {
      if (mixLife(j) <= .02 || mixKinds[j] === 3) continue;
      const a = mixAt.value, age = a[j * 3];
      const P = MIX_PARAMS[mixKinds[j]] ?? MIX_PARAMS[1];
      const top = sf.L + sf.ry * .5, zh = P[0] * (sg.floor - top) * (1 - Math.exp(-age / P[1])) * 1.1;
      for (let k2 = 0; k2 < 4; k2++) {
        const side = k2 % 2 ? 1 : -1, off = (4 + k2 * 3.5) * side;
        for (let i = 0; i <= 9; i++) {
          const u = i / 9, y = top + 2 + zh * u;
          const x = impactX + off * (.5 + u) + Math.sin(u * 7 + sf.t * (2.2 + k2 * .4) + k2 * 1.7 + j) * (1.5 + 2.5 * u);
          const wall = radiusAt(sg.R, y) - 2;
          d += `${i ? 'L' : 'M'}${fx(Math.max(CX - wall, Math.min(CX + wall, x)))},${fx(y)}`;
        }
      }
    }
    return d || NOTHING;
  };
  const schlierenOp = () => {
    'worklet';
    let o = 0;
    for (let j = 0; j < mixColours.length; j++) o = Math.max(o, mixLife(j) * (mixKinds[j] === 3 ? 0 : mixKinds[j] === 0 || mixClear[j] ? .42 : .22));
    return o;
  };
  // Seen from above (an opaque mug or cup): the new liquid blooms out over the surface where it goes in and swirls away.
  const mixTopD = (j: number) => () => {
    'worklet';
    const sf = surf.value;
    if (!mixAt || !sf.on || mixLife(j) <= .004) return NOTHING;
    const a = mixAt.value, age = a[j * 3], since = a[j * 3 + 1], str = Math.max(.2, a[j * 3 + 2]);
    const kk = kOf(sf.L, sg.view), seed = j * 3.7;
    const rs = Math.min(sf.rx * .75, (4 + 14 * Math.min(1, age * .7)) * (.7 + .4 * str) * (1 + (since < 0 ? 0 : since * .9)));
    let d = '';
    for (let i = 0; i < 5; i++) {
      const th = i * TAU / 5 + age * (1.2 + .3 * noise(i, seed)) + seed, dd = rs * (.25 + .35 * (i % 2));
      const x = impactX + (CX - impactX) * Math.min(1, age * .3) + Math.cos(th) * dd, y = surfY(sf, -PI / 2) + sf.ry + Math.sin(th) * dd * kk + sf.tilt * (x - CX) / Math.max(1, sf.rx);
      const r = rs * (.42 + .1 * noise(sf.t + i, seed));
      d += ovalD(x, y, r, r * kk * 1.1);
    }
    return d;
  };
  // A floated layer: it spreads across the top from where the spoon is, then shows as a dark band under the surface.
  const overNow = () => { 'worklet'; return reduced ? (v.over.value > 0 ? 1 : 0) : Math.max(0, spring(v.over.value * 1.4, 0, 1, { stiffness: 50, damping: 11 }) * restEnvelope(v.over.value) + (1 - restEnvelope(v.over.value))); };
  const overSpot = () => {
    'worklet';
    const sf = surf.value, o = overNow();
    if (!sf.on || o <= .01) return NOTHING;
    const sp = Math.min(1, o);
    return ovalD(CX + sf.rx * .22 * (1 - sp) + sf.tilt * .2, surfY(sf, -PI / 2) + sf.ry * (1 - .02), sf.rx * sp, sf.ry * sp);
  };

  // ----- ice -----
  const cubeD = (i: number, part: 'outer' | 'inner' | 'glint' | 'wetGlint' | 'shade') => () => {
    'worklet';
    const c = cubesLive.value[i];
    return c && c.vis ? cubePath(c.x, c.y, c.rot, c.s, part) : NOTHING;
  };
  const allCubes = (part: 'outer' | 'inner' | 'glint' | 'wetGlint' | 'shade', wetOnly: boolean) => () => {
    'worklet';
    let d = '';
    const list = cubesLive.value, sf = surf.value;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c.vis || (wetOnly && (!sf.on || c.y + c.s * .5 < sf.L))) continue;
      d += cubePath(c.x, c.y, c.rot, c.s, part);
    }
    return d || NOTHING;
  };
  const pebbleD = (layer: 'shade' | 'body' | 'shine' | 'wet') => () => {
    'worklet';
    const at = pebblesLive.value, sf = surf.value;
    let d = '';
    for (let i = 0; i < pebbles.length; i++) {
      const x = at[i * 2], y = at[i * 2 + 1];
      if (y < -90) continue;
      const q = pebbles[i];
      if (layer === 'wet' && (!sf.on || y < sf.L + 3)) continue;
      if (layer === 'shine') { d += ovalD(x - q.size * .3, y - q.size * .32, q.size * .22, q.size * .22); continue; }
      const ox = layer === 'shade' ? 1 : 0, oy = layer === 'shade' ? 1.4 : 0;
      for (let j = 0; j < 6; j++) d += `${j ? 'L' : 'M'}${fx(x + ox + q.pts[j * 2])},${fx(y + oy + q.pts[j * 2 + 1])}`;
      d += 'Z';
    }
    return d || NOTHING;
  };
  const cold = g.cold;
  const coldOp = () => { 'worklet'; const fr = v.frost.value, ice = v.ice.value; return Math.max(fr, cold ? ice * Math.min(1, v.fill.value * 2) * .9 : 0); };
  const frostOp = () => { 'worklet'; return smooth(v.frost.value) * (1 - .4 * Math.min(1, v.fill.value * 1.5)); };
  const crystalOp = () => { 'worklet'; return smooth(v.frost.value) * (1 - .7 * Math.min(1, v.fill.value * 1.5)); };

  // ----- muddled fruit and herbs, garnish -----
  const muddlePose = (m: Muddle) => () => {
    'worklet';
    const mv = v.muddled.value;
    const pose: Pose = { x: 0, y: 0, rot: 0, sx: 1, sy: 1, ox: m.x, oy: Math.max(m.y, m.lift) + m.size * .5, op: 0 };
    if (mv <= m.at) return pose;
    const env = reduced ? 0 : restEnvelope(mv);
    const tau = reduced ? 60 : (mv - m.at) * MUDDLE_TIME;
    pose.op = 1;
    const h = sg.floor - sg.rim + 40;
    pose.y = drop(tau, -h, 0, { e: .25 }).y * env;
    // Pressed by the muddler a few times: squashed, springing part of the way back each time.
    const press = Math.max(0, Math.min(1, (mv - .45) / .55));
    pose.sy = 1 - (.24 * Math.abs(Math.sin(press * 3 * PI)) * (1 - press * .4) + .12 * press) * (m.kind === 'leaf' ? .4 : 1);
    pose.sx = 1 + (1 - pose.sy) * .5;
    // Herbs float up as the drink comes in.
    pose.y += (m.lift - m.y) * Math.min(1, v.fill.value * 1.3);
    pose.rot = (tau < .3 ? (1 - tau / .3) * 30 : 0) * env;
    return pose;
  };
  const juiceOp = () => { 'worklet'; return .28 * Math.max(0, Math.min(1, (v.muddled.value - .45) / .55)) * (1 - Math.min(1, v.fill.value * 4)); };
  const G0 = (mode: 'drop' | 'lower' | 'float' | 'pipe', o: { h: number; dx?: number; dy?: number; ox: number; oy: number; delay?: number; surface?: number }, ride = false) => () => {
    'worklet';
    const p = garnishPose(v.garnish.value, reduced, mode, o);
    if (ride) {
      // Floating on the drink: lifted and tipped by the slope under it a moment late, carried to and fro, bobbing.
      const sf = surf.value, u = (o.ox - CX) / Math.max(1, sf.rx), sub = o.oy > sg.level + 8 ? .5 : 1;
      p.y += sf.L - sg.level + (sf.tiltB * u + sf.tzB * .3 + sf.ripple * .35 * Math.sin(sf.t * 2.6 + o.ox * .1)) * sub;
      p.x -= sf.tiltB * .4 * sub;
      p.rot += Math.atan(sf.tiltB / Math.max(4, sf.rx)) * 57 * .8 * sub;
    }
    return p;
  };

  const cherryOnWhip = !!look.whip && s.garnish.some((item) => item.kind === 'cherry');
  const pick = s.garnish.find((item) => (item.kind === 'cherry' && !cherryOnWhip) || item.kind === 'olive' || item.kind === 'onion');
  const stick = s.garnish.some((item) => item.kind === 'stick');
  const stickPath = `M${P(CX + r(level) * .3, Math.min(floor - 10, level + 34))}L${P(CX + r(rim) * .42, rim - 40)}`;
  const strawFrom: [number, number] = [CX + r(level) * .25, Math.min(floor - 12, level + 70)], strawTo: [number, number] = [CX + r(rim) * .62 + 12, rim - (look.whip ? 58 : 44)];
  const pearls = look.pearls ? Array.from({ length: 34 }, (_, i) => { const y = floor - 5 - (i % 3) * 7 - rand(i + 700) * 3; const x = CX + (rand(i * 3 + 701) - .5) * 2 * (r(y) - 6); return circle(x, y, 4.2); }).join('') : '';
  const celery = s.garnish.some((item) => item.kind === 'celery');
  const fruitDrink = s.garnish.find((item) => item.kind === 'slices');
  const rightTaken = s.garnish.some((item) => item.kind === 'wheel' || item.kind === 'wedge' || (item.kind === 'twist' && stemmed));
  const side = rightTaken ? -1 : 1;
  const pickFrom = { x: CX + side * r(rim) * .72, y: Math.max(10, rim - 34) }, pickTo = { x: CX - side * r(level) * .22, y: Math.min(floor - 8, level + 34) };
  const along = (t: number) => ({ x: lerp(pickFrom.x, pickTo.x, t), y: lerp(pickFrom.y, pickTo.y, t) });
  const unit = (ax: number, ay: number, bx: number, by: number) => { const l = Math.hypot(bx - ax, by - ay) || 1; return { dx: (bx - ax) / l, dy: (by - ay) / l }; };
  const ribbon = s.garnish.find((item) => item.kind === 'ribbon');
  const celeryPath = `M${P(CX + 8, floor - 14)}Q${P(CX + 28, (floor + rim) / 2)} ${P(CX + 30, rim - 14)}`;
  const twist = stemmed ? undefined : s.garnish.find((item) => item.kind === 'twist');
  let order = 0;
  const next = () => (order++) * .22;

  const inDrink = <>
    {fruitDrink ? <>
      <Move pose={G0('float', { h: 70, ox: CX - 18, oy: level + 24, delay: next(), surface: -24 }, true)}><Citrus x={CX - 18} y={level + 24} r={16} fruit={fruitDrink.fruit} rot={20} /></Move>
      <Move pose={G0('float', { h: 80, ox: CX + 21, oy: level + 34, delay: next(), surface: -34 }, true)}><Citrus x={CX + 21} y={level + 34} r={14} fruit={fruitDrink.fruit} rot={-12} /></Move>
    </> : null}
    {celery ? <Move pose={G0('lower', { h: 60, dx: 0, dy: 1, ox: CX + 8, oy: floor - 14, delay: next() })}>
      <Path d={celeryPath} stroke="#86B04B" strokeWidth={13} strokeLinecap="round" fill="none" />
      <Path d={celeryPath} stroke="#B7D77C" strokeWidth={10} strokeLinecap="round" fill="none" />
      <Path d={celeryPath} stroke="#E2F1C2" strokeWidth={1.3} fill="none" transform="translate(-2.4 0)" />
      {[[-70, 20], [-110, 18], [-35, 16], [-140, 14], [-90, 22]].map(([angle, len], j) => <Leaf key={j} x={CX + 30} y={rim - 16} len={len} angle={angle} fill={j % 2 ? '#7DB352' : '#5E9A3E'} vein="#3D6E26" />)}
    </Move> : null}
    {twist ? <Move pose={G0('lower', { h: 46, ...unit(rimX + 3, rim - 24, CX + r(rim) * .2, level + 26), ox: CX + r(rim) * .2, oy: level + 26, delay: next() })}>
      <Peel fruit={twist.fruit} from={[CX + r(rim) * .2, level + 26]} via={[rimX - 4, level - 6]} to={[rimX + 3, rim - 24]} width={11} />
    </Move> : null}
    {ribbon && kind !== 'coupe' && kind !== 'copper' ? <Move pose={G0('lower', { h: 60, dx: 0, dy: 1, ox: CX, oy: level, delay: next() })}>
      <Peel fruit="cucumber" flesh from={[CX - r(level) * .55, Math.min(floor - 10, level + 70)]} via={[CX - r(level) * 1.05, level + 20]} to={[CX - r(rim) * .5, rim - 16]} width={13} />
    </Move> : null}
    {stick ? <Move pose={G0('lower', { h: 60, ...unit(CX + r(rim) * .42, rim - 40, CX + r(level) * .3, level + 34), ox: CX, oy: level, delay: next() })}>
      <Path d={stickPath} stroke="#7A3F1C" strokeWidth={7} strokeLinecap="round" /><Path d={stickPath} stroke="#A8622F" strokeWidth={3} strokeLinecap="round" transform="translate(-1.2 0)" />
    </Move> : null}
    {look.straw ? <Move pose={G0('lower', { h: 70, ...unit(strawTo[0], strawTo[1], strawFrom[0], strawFrom[1]), ox: strawFrom[0], oy: strawFrom[1], delay: next() })}>
      <Straw from={strawFrom} to={strawTo} colour={look.straw} width={look.pearls ? 10 : 6} />
    </Move> : null}
    {pick ? <Move pose={G0('lower', { h: 60, ...unit(pickFrom.x, pickFrom.y, pickTo.x, pickTo.y), ox: pickTo.x, oy: pickTo.y, delay: next() })}>
      <Pick x1={pickFrom.x} y1={pickFrom.y} x2={pickTo.x} y2={pickTo.y} />
      {pick.kind === 'cherry' ? <Circle cx={along(.9).x} cy={along(.9).y} r={8.5} fill={url('cherry')} />
        : pick.kind === 'onion' ? <>{[.8, .93].map((t) => <Circle key={t} cx={along(t).x} cy={along(t).y} r={6.4} fill={url('onion')} />)}</>
          : <>{[.78, .92].map((t) => <G key={t}>
            <Ellipse cx={along(t).x} cy={along(t).y} rx={8.6} ry={6.8} fill={url('olive')} transform={`rotate(-50 ${f(along(t).x)} ${f(along(t).y)})`} />
            <Circle cx={along(t).x - 3.6} cy={along(t).y - 4.2} r={2.6} fill="#D2442F" />
          </G>)}</>}
      <Circle cx={pickFrom.x} cy={pickFrom.y} r={3.2} fill={pick.kind === 'cherry' ? '#C9A54E' : '#C9343A'} />
    </Move> : null}
  </>;

  const muddled = <>
    {pearls ? <Move pose={muddlePose({ kind: 'pulp', x: CX, y: floor - 10, lift: floor - 10, size: 10, rot: 0, at: 0, colour: '', fruit: 'lime' })}><Path d={pearls} fill="#2B1D17" /><Path d={pearls} fill="none" stroke="#5A4034" strokeWidth={.8} /></Move> : null}
    {st.muddle.map((m, i) => <Move key={i} pose={muddlePose(m)}>
      {m.kind === 'citrus' ? <Citrus x={m.x} y={m.y} r={m.size} fruit={m.fruit} rot={m.rot} half />
        : m.kind === 'leaf' ? <Leaf x={m.x} y={m.y} len={m.size} angle={m.rot} fill="#4F9A3C" vein="#2C6424" />
          : <Path d={pebble(m.x, m.y, m.size, i * 5 + 7)} fill={m.colour} opacity={.85} />}
    </Move>)}
  </>;

  const iceDry = <>
    {cubes.map((cube, i) => <LivePath key={i} d={cubeD(i, 'outer')} fill={url('ice')} stroke="#FFFFFF" strokeOpacity={.95} strokeWidth={1.1} />)}
    {cubes.length ? <>
      <LivePath d={allCubes('inner', false)} fill="none" stroke="#FFFFFF" strokeOpacity={.6} strokeWidth={.9} />
      <LivePath d={allCubes('glint', false)} stroke="#FFFFFF" strokeWidth={2.2} strokeLinecap="round" fill="none" />
      <LivePath d={allCubes('shade', false)} stroke="#C7D5DA" strokeOpacity={.6} strokeWidth={1.4} strokeLinecap="round" />
    </> : null}
    {crushed ? <>
      <LivePath d={pebbleD('shade')} fill="#BCC8CC" opacity={.35} />
      <LivePath d={pebbleD('body')} fill={url('ice')} stroke="#FFFFFF" strokeWidth={.8} />
      <LivePath d={pebbleD('shine')} fill="#FFFFFF" />
    </> : null}
  </>;
  const iceWet = <>
    {cubes.length ? <>
      <LivePath d={allCubes('outer', true)} fill="#FFFFFF" fillOpacity={alpha >= 1 ? .07 : .13} stroke="#FFFFFF" strokeOpacity={alpha >= 1 ? .16 : .3} strokeWidth={.8} />
      <LivePath d={allCubes('wetGlint', true)} stroke="#FFFFFF" strokeOpacity={alpha >= 1 ? .18 : .38} strokeWidth={1.6} strokeLinecap="round" fill="none" />
    </> : null}
    {crushed ? <LivePath d={pebbleD('wet')} fill="#FFFFFF" fillOpacity={.16} stroke="#FFFFFF" strokeOpacity={.3} strokeWidth={.6} /> : null}
  </>;
  const juice = st.muddle.length ? <LivePath d={ovalD(CX, floor - 2, r(floor) * .86, r(floor) * .86 * k(floor) + 2)} fill={st.muddle[0].kind === 'pulp' ? st.muddle[0].colour : st.muddle[0].kind === 'citrus' ? mix(FRUIT[st.muddle[0].fruit].flesh, FRUIT[st.muddle[0].fruit].juice, .4) : '#9CC77A'} op={juiceOp} /> : null;

  const surfaceTop = (mouth: boolean) => <>
    {layers ? layers.map((_, i) => <LivePath key={i} d={surface} fill={url(`surfL${i}`)} op={topBand(i)} />)
      : tintCols.map((_, j) => <LivePath key={j} d={surface} fill={url(`surf${j}`)} op={tintOp(j, 1)} />)}
    {s.over ? <>
      <LivePath d={overSpot} fill={url('surfOver')} op={() => { 'worklet'; return Math.min(1, v.over.value * 4) * .95; }} />
      <LivePath d={overSpot} fill="none" stroke={darken(s.over, .25)} strokeWidth={1.2} op={() => { 'worklet'; const o = v.over.value; return Math.min(1, o * 5) * (1 - smooth((o - .55) / .4)) * .7; }} />
    </> : null}
    <LivePath d={vortex} fill={url('vortex')} op={vortexOp} />
    <LivePath d={vortexLip} stroke="#FFFFFF" strokeOpacity={.55} strokeWidth={1.3} strokeLinecap="round" fill="none" op={vortexOp} />
    <LivePath d={streaks} stroke={darken(liquid, .3)} strokeOpacity={.5} strokeWidth={1.8} strokeLinecap="round" fill="none" op={streakOp} />
    <LivePath d={streaks} stroke="#FFFFFF" strokeWidth={.9} strokeLinecap="round" fill="none" op={streakOp} />
    {foam && !look.art ? <LivePath d={foamSurface} fill={foam.surface} op={foamNow} /> : null}
    {foam && !look.art ? <LivePath d={foamDots} fill={foam.dots} op={() => { 'worklet'; return foamNow() * .6; }} /> : null}
    <LivePath d={glint} fill="#FFFFFF" op={glintOp} />
    {[0, 1, 2].map((j) => <LivePath key={j} d={rings(j)} stroke="#FFFFFF" strokeWidth={1} fill="none" op={ringOp(j)} />)}
    <LivePath d={impactRings} stroke="#FFFFFF" strokeWidth={1.2} strokeOpacity={.55} fill="none" />
    {mouth ? null : <LivePath d={surface} fill="none" stroke={foam ? '#FFFFFF' : lighten(liquid, .55)} strokeOpacity={.75} strokeWidth={1.1} />}
    {look.art ? <G opacity={1}><Move pose={() => { 'worklet'; const sf = surf.value; return { x: -sf.tiltF * .3, y: sf.L - level + sf.tzF * .3, rot: Math.atan(sf.tiltF / Math.max(4, sf.rx)) * 57 * .7, sx: 1, sy: 1, ox: CX, oy: level, op: smooth((v.foam.value - .6) / .4) * sf.on }; }}><LatteArt cx={CX} cy={level} rx={g.rxL} ry={g.ryL} kind={look.art} /></Move></G> : null}
  </>;

  const onSurface = <>
    {look.marshmallows ? <Move pose={G0('float', { h: 50, ox: CX, oy: level, delay: next() }, true)}><Marshmallows cx={CX} cy={level} rx={g.rxL} ry={g.ryL} /></Move> : null}
    {s.garnish.filter((item) => item.kind === 'dust').map((item, i) => <LivePath key={i} fill={item.colour ?? '#8A5A34'} opacity={.85} d={() => {
      'worklet';
      // Spice falls in a fine shower and lands on the drink.
      const sf = surf.value, gp = v.garnish.value;
      if (gp <= 0 || !sf.on) return NOTHING;
      let d = '';
      for (let j = 0; j < 40; j++) {
        const a = rand(j * 3 + 300) * TAU, dd = Math.sqrt(rand(j * 5 + 301)) * .62, size = .45 + rand(j * 7 + 302) * .7;
        const q = reduced ? 1 : Math.max(0, Math.min(1, (gp - rand(j + 303) * .4) / .45));
        if (q <= 0) continue;
        const x = CX + Math.cos(a) * dd * sf.rx + (1 - q) * (rand(j + 304) - .5) * 20;
        const y = sf.L + Math.sin(a) * dd * sf.ry + (sf.tiltF * Math.cos(a) + sf.tzF * Math.sin(a)) * dd - (1 - q * q) * 60;
        d += ovalD(x, y, size, size * .7);
      }
      return d || NOTHING;
    }} />)}
    {look.scoop ? <Move pose={G0('float', { h: 60, ox: CX - 4, oy: level, delay: next() }, true)}><Scoop cx={CX - 4} cy={level - 6} r={Math.min(22, g.rxL * .5)} colour={look.scoop} /></Move> : null}
    {s.bitters ? <Move pose={G0('float', { h: 20, ox: CX, oy: level, delay: next() }, true)}>{[[-12, .5], [0, -1], [12, .8]].map(([dx, dy], i) => <Ellipse key={i} cx={CX + dx} cy={level + dy} rx={2.8} ry={1.4} fill="#7A2E16" opacity={.85} />)}</Move> : null}
    {s.garnish.some((item) => item.kind === 'beans') ? [[-11, 1.5, -20], [1, -1.5, 10], [12, 1, 30]].map(([dx, dy, rot], i) => <Move key={i} pose={G0('float', { h: 46 + i * 8, ox: CX + dx, oy: level + dy, delay: next() }, true)}><Bean x={CX + dx} y={level + dy} rot={rot} /></Move>) : null}
  </>;

  const rimGarnish = s.garnish.map((item, i) => {
    switch (item.kind) {
      case 'wheel': { const rr = kind === 'coupe' ? 17 : 15; return <Move key={i} pose={G0('drop', { h: 64, ox: rimX - 3, oy: rim, delay: next() })}><Citrus x={rimX - 3} y={rim - rr * .45} r={rr} fruit={item.fruit} rot={10} /></Move>; }
      case 'wedge': return <Move key={i} pose={G0('drop', { h: 64, ox: rimX - 2, oy: rim, delay: next() })}>
        {item.fruit === 'pineapple' ? <>
          <Leaf x={rimX + 10} y={rim - 12} len={22} angle={-78} fill="#4C8C3A" vein="#2E5F22" />
          <Leaf x={rimX + 8} y={rim - 10} len={18} angle={-112} fill="#5DA046" vein="#2E5F22" />
          <Leaf x={rimX + 12} y={rim - 10} len={17} angle={-48} fill="#3F7B30" vein="#2E5F22" />
        </> : null}
        <Citrus x={rimX - 2} y={rim - 1} r={item.fruit === 'pineapple' ? 19 : 15} fruit={item.fruit} rot={-32} half />
      </Move>;
      case 'twist': return stemmed ? <Move key={i} pose={G0('drop', { h: 56, ox: rimX + 2, oy: rim - 4, delay: next() })}><Peel fruit={item.fruit} from={[rimX - 30, rim - 2]} via={[rimX + 2, rim - 14]} to={[rimX + 6, rim + 26]} width={10} /></Move> : null;
      case 'mint': {
        const x = crushed ? CX - 14 : CX - 12;
        const y = crushed ? rim - dome + 6 : kind === 'wine' ? level + 2 : rim + 2;
        return <Move key={i} pose={G0('lower', { h: 54, dx: 0, dy: 1, ox: x, oy: y, delay: next() })}><MintSprig x={x} y={y} scale={kind === 'highball' ? .9 : 1.05} fill={url('mint')} /></Move>;
      }
      case 'herb': {
        const x = crushed ? CX - 14 : CX - 12;
        const y = crushed ? rim - dome + 6 : kind === 'wine' ? level + 2 : rim + 2;
        return <Move key={i} pose={G0('lower', { h: 54, dx: 0, dy: 1, ox: x, oy: y, delay: next() })}>{item.herb === 'basil' ? <G>
          <Path d={`M${P(x, y + 4)}Q${P(x + 1, y - 8)} ${P(x - 1, y - 18)}`} stroke="#3F7A2E" strokeWidth={1.4} fill="none" strokeLinecap="round" />
          <Leaf x={x - 1} y={y - 16} len={17} angle={-105} fill="#3E8E36" vein="#24601F" wide />
          <Leaf x={x} y={y - 8} len={20} angle={-160} fill="#4A9A3E" vein="#24601F" wide />
          <Leaf x={x} y={y - 6} len={19} angle={-25} fill="#438F38" vein="#24601F" wide />
        </G> : <RosemarySprig x={x + 2} y={y + 2} scale={Math.min(1, (y - 6) / 46)} />}</Move>;
      }
      case 'berries': {
        const bx = side === -1 || s.garnish.some((other) => other.kind === 'twist' && !geo.stem) ? CX - ro(rim) + 6 : rimX - 4;
        return <Move key={i} pose={G0('drop', { h: 60, ox: bx, oy: rim, delay: next() })}><Berries kind={item.berry ?? 'raspberry'} x={bx} y={rim - 7} fill={url('berry')} /></Move>;
      }
      default: return null;
    }
  });

  const steam = !(s.hot || kind === 'glassMug' || kind === 'cup') ? null : [[-18, 0], [0, 2.1], [17, 4.2]].map(([dx, seed], i) => <LivePath key={i} stroke={url('steamS')} strokeWidth={5} strokeLinecap="round" fill="none"
    op={() => { 'worklet'; return v.heat.value * .75; }}
    d={() => {
      'worklet';
      const hv = v.heat.value;
      if (hv <= .01) return NOTHING;
      const sf = surf.value, t = sf.t, top = sf.on ? sf.L - 3 : rim - 6, rise = Math.max(0, top - rim) + 30 + 22 * hv;
      // Wisps lift off the drink, drift and curl as they rise; hotter means taller.
      const lift = (t * .35 + seed * .23) % 1;
      let d = '';
      for (let j = 0; j <= 12; j++) {
        const q = j / 12;
        const px = CX + dx + Math.sin(q * 5 + t * 1.6 + seed) * (2 + q * 6) + q * q * 6 * Math.sin(seed + t * .3);
        d += `${j ? 'L' : 'M'}${fx(px)},${fx(top - 2 - q * rise - lift * 3)}`;
      }
      return d;
    }} />);

  const grains = () => { 'worklet'; const n = Math.round(Math.max(0, Math.min(1, v.rim.value)) * grainAt.length); let d = ''; for (let i = 0; i < n; i++) d += grainAt[i]; return d || NOTHING; };
  const grainShades = () => { 'worklet'; const n = Math.round(Math.max(0, Math.min(1, v.rim.value)) * shadeAt.length); let d = ''; for (let i = 0; i < n; i++) d += shadeAt[i]; return d || NOTHING; };

  const beads = (stroke: string, body: string) => <>
    <LivePath d={st.beadBody} fill={body} fillOpacity={.18} stroke={stroke} strokeOpacity={.3} strokeWidth={.45} op={coldOp} />
    <LivePath d={st.beadGlow} stroke="#FFFFFF" strokeOpacity={.85} strokeWidth={.7} fill="none" strokeLinecap="round" op={coldOp} />
    <LivePath d={st.beadShine} fill="#FFFFFF" op={coldOp} />
  </>;

  return <Svg width={height * W / H} height={height} viewBox={`0 0 ${W} ${H}`} accessible={false}>
    <Defs>
      <RadialGradient id={id('shadow')} cx="50%" cy="50%" rx="50%" ry="50%"><Stop offset="0" stopColor="#1B1A16" stopOpacity={.3} /><Stop offset="1" stopColor="#1B1A16" stopOpacity={0} /></RadialGradient>
      <RadialGradient id={id('caustic')} cx="50%" cy="50%" rx="50%" ry="50%">
        <Stop offset="0" stopColor={lighten(liquid, .1)} stopOpacity={alpha >= 1 ? .3 : .55} /><Stop offset="0.55" stopColor={liquid} stopOpacity={.2} /><Stop offset="1" stopColor={liquid} stopOpacity={0} />
      </RadialGradient>
      <LinearGradient id={id('body')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#EEF1F1" stopOpacity={.5} /><Stop offset="0.08" stopColor="#FFFFFF" stopOpacity={.42} /><Stop offset="0.3" stopColor="#FFFFFF" stopOpacity={.14} />
        <Stop offset="0.7" stopColor="#FFFFFF" stopOpacity={.06} /><Stop offset="0.92" stopColor="#FFFFFF" stopOpacity={.32} /><Stop offset="1" stopColor="#EEF1F1" stopOpacity={.5} />
      </LinearGradient>
      <LinearGradient id={id('edge')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.6} /><Stop offset="0.045" stopColor="#FFFFFF" stopOpacity={.2} /><Stop offset="0.1" stopColor="#FFFFFF" stopOpacity={0} />
        <Stop offset="0.9" stopColor="#FFFFFF" stopOpacity={0} /><Stop offset="0.955" stopColor="#FFFFFF" stopOpacity={.2} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={.55} />
      </LinearGradient>
      <LinearGradient id={id('stem')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#DCE1E0" stopOpacity={.9} /><Stop offset="0.35" stopColor="#FFFFFF" stopOpacity={.95} /><Stop offset="0.65" stopColor="#F1F3F3" stopOpacity={.8} /><Stop offset="1" stopColor="#D6DBDA" stopOpacity={.9} />
      </LinearGradient>
      {tintCols.map((c, j) => <LinearGradient key={j} id={id(`liq${j}`)} x1={CX - st.rmax} y1="0" x2={CX + st.rmax} y2="0" gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor={darken(c, .14)} /><Stop offset="0.14" stopColor={darken(c, .03)} /><Stop offset="0.38" stopColor={lighten(c, .16)} />
        <Stop offset="0.62" stopColor={c} /><Stop offset="0.88" stopColor={darken(c, .05)} /><Stop offset="1" stopColor={darken(c, .16)} />
      </LinearGradient>)}
      {tintCols.map((c, j) => <LinearGradient key={j} id={id(`surf${j}`)} x1="0" y1="0" x2="1" y2="0.4">
        <Stop offset="0" stopColor={lighten(c, .12)} /><Stop offset="0.4" stopColor={lighten(c, .4)} /><Stop offset="1" stopColor={lighten(c, .15)} />
      </LinearGradient>)}
      {layers ? layers.map((band, i) => <LinearGradient key={i} id={id(`surfL${i}`)} x1="0" y1="0" x2="1" y2="0.4">
        <Stop offset="0" stopColor={lighten(band.colour, .12)} /><Stop offset="0.4" stopColor={lighten(band.colour, .4)} /><Stop offset="1" stopColor={lighten(band.colour, .15)} />
      </LinearGradient>) : null}
      {layers ? <LinearGradient id={id('shadeH')} x1={CX - st.rmax} y1="0" x2={CX + st.rmax} y2="0" gradientUnits="userSpaceOnUse">{shadeStops()}</LinearGradient> : null}
      <LinearGradient id={id('depth')} x1="0" y1={level} x2="0" y2={floor} gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor="#000000" stopOpacity={0} /><Stop offset="1" stopColor="#000000" stopOpacity={s.clear ? .04 : .1} />
      </LinearGradient>
      {s.under ? <LinearGradient id={id('under')} x1="0" y1={level} x2="0" y2={floor} gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor={s.under} stopOpacity={0} /><Stop offset="0.42" stopColor={s.under} stopOpacity={0} /><Stop offset="1" stopColor={s.under} stopOpacity={.95} />
      </LinearGradient> : null}
      {s.under ? <LinearGradient id={id('plume')} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={s.under} stopOpacity={.35} /><Stop offset="0.5" stopColor={s.under} stopOpacity={.7} /><Stop offset="1" stopColor={darken(s.under, .1)} stopOpacity={.9} />
      </LinearGradient> : null}
      {s.over ? <LinearGradient id={id('over')} x1="0" y1={level} x2="0" y2={floor} gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor={s.over} stopOpacity={.95} /><Stop offset="0.4" stopColor={s.over} stopOpacity={0} />
      </LinearGradient> : null}
      {s.over ? <LinearGradient id={id('surfOver')} x1="0" y1="0" x2="1" y2="0.4">
        <Stop offset="0" stopColor={lighten(s.over, .12)} /><Stop offset="0.4" stopColor={lighten(s.over, .4)} /><Stop offset="1" stopColor={lighten(s.over, .15)} />
      </LinearGradient> : null}
      {foam ? <LinearGradient id={id('foam')} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={foam.top} /><Stop offset="0.8" stopColor={foam.bottom} /><Stop offset="1" stopColor={foam.bottom} stopOpacity={.2} />
      </LinearGradient> : null}
      <LinearGradient id={id('ice')} x1="0" y1="0" x2="1" y2="1">
        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.95} /><Stop offset="0.55" stopColor="#EEF5F7" stopOpacity={.6} /><Stop offset="1" stopColor="#CFE0E6" stopOpacity={.75} />
      </LinearGradient>
      <LinearGradient id={id('haze')} x1="0" y1={rim} x2="0" y2={base} gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.05} /><Stop offset="0.25" stopColor="#FFFFFF" stopOpacity={.12} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={.18} />
      </LinearGradient>
      <RadialGradient id={id('vortex')} cx="50%" cy="58%" rx="50%" ry="50%">
        <Stop offset="0" stopColor={darken(liquid, .5)} stopOpacity={.8} /><Stop offset="0.45" stopColor={darken(liquid, .3)} stopOpacity={.45} /><Stop offset="1" stopColor={darken(liquid, .1)} stopOpacity={0} />
      </RadialGradient>
      <LinearGradient id={id('frost')} x1="0" y1={rim} x2="0" y2={base} gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor="#F4F8FA" stopOpacity={.2} /><Stop offset="0.5" stopColor="#EEF4F7" stopOpacity={.3} /><Stop offset="1" stopColor="#F7FAFB" stopOpacity={.4} />
      </LinearGradient>
      <LinearGradient id={id('mint')} x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#82C860" /><Stop offset="1" stopColor="#3B8731" /></LinearGradient>
      <RadialGradient id={id('cherry')} cx="50%" cy="50%" rx="50%" ry="50%" fx="35%" fy="30%">
        <Stop offset="0" stopColor="#F36B74" /><Stop offset="0.45" stopColor="#B8132B" /><Stop offset="1" stopColor="#5A0512" />
      </RadialGradient>
      <RadialGradient id={id('onion')} cx="50%" cy="50%" rx="50%" ry="50%" fx="35%" fy="30%">
        <Stop offset="0" stopColor="#FFFFFF" /><Stop offset="0.6" stopColor="#F1EDDC" /><Stop offset="1" stopColor="#CFC8AE" />
      </RadialGradient>
      <RadialGradient id={id('berry')} cx="50%" cy="50%" rx="50%" ry="50%" fx="35%" fy="30%">
        <Stop offset="0" stopColor="#FF7A7E" /><Stop offset="0.5" stopColor="#E0313C" /><Stop offset="1" stopColor="#8E1220" />
      </RadialGradient>
      <RadialGradient id={id('olive')} cx="50%" cy="50%" rx="50%" ry="50%" fx="35%" fy="30%">
        <Stop offset="0" stopColor="#C2D477" /><Stop offset="0.5" stopColor="#7E9833" /><Stop offset="1" stopColor="#4A5F1C" />
      </RadialGradient>
      {kind === 'cup' ? <LinearGradient id={id('ceramic')} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#D6D3CB" /><Stop offset="0.22" stopColor="#FFFFFF" /><Stop offset="0.55" stopColor="#F6F4EF" /><Stop offset="0.85" stopColor="#E4E1DA" /><Stop offset="1" stopColor="#C9C5BC" />
      </LinearGradient> : null}
      {kind === 'copper' || kind === 'cup' ? <>
        <LinearGradient id={id('copper')} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#5A230C" /><Stop offset="0.1" stopColor="#9C4B22" /><Stop offset="0.24" stopColor="#E0915A" /><Stop offset="0.32" stopColor="#FCD3A6" />
          <Stop offset="0.4" stopColor="#E79A62" /><Stop offset="0.62" stopColor="#B0592A" /><Stop offset="0.84" stopColor="#7F3616" /><Stop offset="0.94" stopColor="#B46B3C" /><Stop offset="1" stopColor="#4E1E09" />
        </LinearGradient>
        <LinearGradient id={id('shade')} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.12} /><Stop offset="0.35" stopColor="#FFFFFF" stopOpacity={0} /><Stop offset="1" stopColor="#000000" stopOpacity={.28} />
        </LinearGradient>
        <LinearGradient id={id('well')} x1="0" y1={rim - r(rim) * ky(rim)} x2="0" y2={rim + r(rim) * ky(rim)} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#000000" stopOpacity={.16} /><Stop offset="1" stopColor="#000000" stopOpacity={0} />
        </LinearGradient>
        <ClipPath id={id('mouth')}><Ellipse cx={CX} cy={rim} rx={r(rim)} ry={r(rim) * ky(rim)} /></ClipPath>
        <ClipPath id={id('mouthTall')}><Ellipse cx={CX} cy={rim} rx={r(rim)} ry={r(rim) * ky(rim)} /><Rect x={0} y={0} width={W} height={rim} /></ClipPath>
      </> : null}
      <LinearGradient id={id('steamS')} x1="0" y1="1" x2="0" y2="0">
        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.35} /><Stop offset="0.45" stopColor="#FFFFFF" stopOpacity={.85} /><Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
      </LinearGradient>
      <ClipPath id={id('inner')}><Path d={st.interior} /></ClipPath>
      <ClipPath id={id('innerSky')}><Path d={st.interior} /><Rect x={0} y={-60} width={W} height={rim + 60} /></ClipPath>
    </Defs>

    {/* The surface it stands on: a soft shadow, and the drink's colour thrown through the glass. */}
    <Ellipse cx={CX} cy={249} rx={footR * 1.2} ry={7} fill={url('shadow')} />
    {glass ? <LivePath d={ovalD(CX + 18, 250, footR * 1.12, 9)} fill={url('caustic')} op={() => { 'worklet'; return Math.min(1, v.fill.value * 1.5); }} /> : null}

    {geo.stem ? <G>
      <Ellipse cx={CX} cy={geo.stem.foot + 2.4} rx={geo.stem.footR} ry={geo.stem.footR * k(geo.stem.foot)} fill="#DDE2E1" opacity={.9} />
      <Ellipse cx={CX} cy={geo.stem.foot} rx={geo.stem.footR} ry={geo.stem.footR * k(geo.stem.foot)} fill="#FAFBFB" fillOpacity={.9} stroke="#CDD3D2" strokeWidth={.8} />
      <Path d={open(arc(geo.stem.foot, geo.stem.footR * .96, PI * .95, PI * .55, 14))} stroke="#FFFFFF" strokeWidth={1.4} fill="none" strokeLinecap="round" />
      <Path d={`M${P(CX - 6, base - 2)}C${P(CX - 3.2, base + 4)} ${P(CX - 3, base + 8)} ${P(CX - 3, base + 16)}L${P(CX - 3.4, geo.stem.foot - 14)}C${P(CX - 3.6, geo.stem.foot - 6)} ${P(CX - 12, geo.stem.foot - 2.5)} ${P(CX - 24, geo.stem.foot - 1)}L${P(CX + 24, geo.stem.foot - 1)}C${P(CX + 12, geo.stem.foot - 2.5)} ${P(CX + 3.6, geo.stem.foot - 6)} ${P(CX + 3.4, geo.stem.foot - 14)}L${P(CX + 3, base + 16)}C${P(CX + 3, base + 8)} ${P(CX + 3.2, base + 4)} ${P(CX + 6, base - 2)}Z`}
        fill={url('stem')} stroke="#C8CFCE" strokeWidth={.6} strokeOpacity={.8} />
      <Line x1={CX - 1.3} y1={base + 14} x2={CX - 1.5} y2={geo.stem.foot - 16} stroke="#FFFFFF" strokeWidth={1.1} opacity={.85} />
      <LivePath d={ovalD(CX, base + 1, 4.5, 2.4)} fill={liquid} op={() => { 'worklet'; return Math.min(1, v.fill.value * 2) * .35; }} />
    </G> : null}

    {kind === 'glassMug' ? <G>
      <Path d={`M${P(CX + ro(rim + 18) - 2, rim + 18)}C${P(CX + ro(rim) + 30, rim + 14)} ${P(CX + ro(rim) + 34, rim + 92)} ${P(CX + ro(rim + 96) - 2, rim + 96)}`} stroke="#D3D9D8" strokeOpacity={.6} strokeWidth={12} fill="none" strokeLinecap="round" />
      <Path d={`M${P(CX + ro(rim + 18) - 2, rim + 18)}C${P(CX + ro(rim) + 30, rim + 14)} ${P(CX + ro(rim) + 34, rim + 92)} ${P(CX + ro(rim + 96) - 2, rim + 96)}`} stroke="#FFFFFF" strokeOpacity={.6} strokeWidth={3.5} fill="none" strokeLinecap="round" transform="translate(-1.5 -1)" />
    </G> : null}

    {kind === 'cup' || kind === 'copper' ? <G>
      {kind === 'cup' ? <>
        <Ellipse cx={CX} cy={210} rx={74} ry={74 * ky(210)} fill="#D9D6CE" />
        <Ellipse cx={CX} cy={206} rx={74} ry={74 * ky(206)} fill={url('ceramic')} stroke="#D2CFC7" strokeWidth={.8} />
        <Ellipse cx={CX} cy={205} rx={44} ry={44 * ky(205)} fill="none" stroke="#E6E3DC" strokeWidth={1.4} />
        <Path d={`M${P(CX + ro(rim + 16) - 2, rim + 16)}C${P(CX + ro(rim) + 30, rim + 8)} ${P(CX + ro(rim) + 30, rim + 70)} ${P(CX + ro(rim + 64) - 2, rim + 64)}`} stroke="#CFCBC2" strokeWidth={11} fill="none" strokeLinecap="round" />
        <Path d={`M${P(CX + ro(rim + 16) - 2, rim + 16)}C${P(CX + ro(rim) + 30, rim + 8)} ${P(CX + ro(rim) + 30, rim + 70)} ${P(CX + ro(rim + 64) - 2, rim + 64)}`} stroke="#FFFFFF" strokeWidth={6} fill="none" strokeLinecap="round" />
        <Path d={g.outer} fill={url('ceramic')} />
        <Path d={g.outer} fill={url('shade')} />
        <Path d={g.outer} fill="none" stroke="#CFCBC2" strokeWidth={.8} />
        <Ellipse cx={CX} cy={rim} rx={r(rim)} ry={r(rim) * ky(rim)} fill="#E8E5DE" />
      </> : <>
        <Path d={`M${P(CX + ro(rim + 22) - 3, rim + 22)}C${P(rimX + 30, rim + 18)} ${P(rimX + 34, rim + 96)} ${P(CX + ro(rim + 100) - 3, rim + 100)}`} stroke="#6E2D12" strokeWidth={11} fill="none" strokeLinecap="round" />
        <Path d={`M${P(CX + ro(rim + 22) - 3, rim + 22)}C${P(rimX + 30, rim + 18)} ${P(rimX + 34, rim + 96)} ${P(CX + ro(rim + 100) - 3, rim + 100)}`} stroke="#D2814B" strokeWidth={7.5} fill="none" strokeLinecap="round" />
        <Path d={`M${P(CX + ro(rim + 22) - 3, rim + 20)}C${P(rimX + 28, rim + 16)} ${P(rimX + 32, rim + 94)} ${P(CX + ro(rim + 100) - 3, rim + 98)}`} stroke="#FCD3A6" strokeWidth={1.8} fill="none" strokeOpacity={.7} />
        <Path d={g.outer} fill={url('copper')} />
        <Path d={g.outer} fill={url('shade')} />
        <Path d={g.dimpleLight} fill="#FFE3C4" opacity={.1} />
        <Path d={g.dimpleDark} fill="#3B1405" opacity={.09} />
        <Circle cx={CX + ro(rim + 22) - 5} cy={rim + 22} r={2.6} fill="#E9A570" stroke="#7F3616" strokeWidth={.8} />
        <Circle cx={CX + ro(rim + 100) - 5} cy={rim + 100} r={2.6} fill="#E9A570" stroke="#7F3616" strokeWidth={.8} />
        <LivePath d={g.outer} fill={url('frost')} op={() => { 'worklet'; return Math.max(smooth(v.frost.value), coldOp()) * .45; }} />
        <LivePath d={st.frost} fill="#FFFFFF" fillOpacity={.35} op={frostOp} />
        {beads('#4A1A06', '#5A230C')}
        <Ellipse cx={CX} cy={rim} rx={r(rim)} ry={r(rim) * k(rim)} fill="#4A1E0B" />
      </>}
      <G clipPath={url('mouth')}>
        {surfaceTop(true)}
        {mixColours.map((c, j) => <LivePath key={`m${j}`} d={mixTopD(j)} fill={c} op={mixOp(j)} />)}
        {kind === 'cup' ? <Ellipse cx={CX} cy={rim} rx={r(rim)} ry={r(rim) * ky(rim)} fill={url('well')} /> : null}
      </G>
      <G clipPath={url('mouthTall')}>{iceDry}{onSurface}</G>
      {kind === 'cup' ? <>
        <Ellipse cx={CX} cy={rim} rx={ro(rim) - 2} ry={(ro(rim) - 2) * ky(rim)} fill="none" stroke="#FFFFFF" strokeWidth={3.6} />
        <Path d={g.rimFront} stroke="#E1DED6" strokeWidth={1} fill="none" />
        {g.streaks.map((item, i) => <Path key={i} d={item.d} stroke="#FFFFFF" strokeWidth={item.w} strokeOpacity={item.o * 1.2} strokeLinecap="round" fill="none" />)}
      </> : <>
        <Ellipse cx={CX} cy={rim} rx={ro(rim) - 1.6} ry={(ro(rim) - 1.6) * k(rim)} fill="none" stroke="#F3B988" strokeWidth={3.4} />
        <Path d={g.rimFront} stroke="#FFE7CC" strokeWidth={1.2} strokeOpacity={.9} fill="none" />
        {g.streaks.map((item, i) => <Path key={i} d={item.d} stroke="#FFFFFF" strokeWidth={item.w} strokeOpacity={item.o} strokeLinecap="round" fill="none" />)}
      </>}
      {/* Straws, sticks and picks stand in the drink: below the rim they're hidden by the vessel's wall. */}
      <G clipPath={url('mouthTall')}>{inDrink}</G>
    </G> : <G>
      {/* Back of the glass. */}
      <Path d={g.outer} fill={url('body')} />
      <Path d={g.rimBack} stroke="#C8CFCE" strokeOpacity={.8} strokeWidth={1} fill="none" />

      {/* The drink: body, depth and layers, then its top. */}
      <G clipPath={url('inner')}>
        {drinkBody(alpha)}
        <LivePath d={body} fill={url('depth')} />
        {s.under ? <LivePath d={body} fill={url('under')} op={underOp} /> : null}
        {s.over ? <LivePath d={body} fill={url('over')} op={overNow} /> : null}
        {surfaceTop(false)}
        <LivePath d={film} fill={foam ? foam.surface : lighten(liquid, .1)} op={filmOp} />
      </G>
      {/* Muddled fruit at the base and the ice, as if dry; the drink is laid back over what is under its surface. */}
      <G clipPath={url('innerSky')}>{muddled}{iceDry}</G>
      <G clipPath={url('inner')}>
        {drinkBody(alpha * .82)}
        {s.under ? <LivePath d={body} fill={url('under')} op={() => { 'worklet'; return underOp() * .8; }} /> : null}
        {s.under ? <LivePath d={plumes} fill={url('plume')} op={plumeOp} /> : null}
        {mixColours.map((c, j) => <G key={`m${j}`}>
          <LivePath d={mixD(j, 1.45)} fill={c} op={() => { 'worklet'; return mixOp(j)() * .35; }} />
          <LivePath d={mixD(j)} fill={c} op={mixOp(j)} />
        </G>)}
        {mixColours.length ? <LivePath d={schlieren} stroke="#FFFFFF" strokeWidth={.8} strokeLinecap="round" fill="none" op={schlierenOp} /> : null}
        {iceWet}
        {juice}
      </G>
      {inDrink}
      <G clipPath={url('inner')}>
        {drinkBody(s.veil, true)}
        <LivePath d={caustics} stroke="#FFFFFF" strokeWidth={10} strokeOpacity={alpha >= 1 ? .07 : .12} strokeLinecap="round" strokeLinejoin="round" fill="none" op={causticOp} />
        <LivePath d={caustics} stroke="#FFFFFF" strokeWidth={2.2} strokeOpacity={alpha >= 1 ? .12 : .18} strokeLinecap="round" strokeLinejoin="round" fill="none" op={causticOp} />
        {s.fizzy ? <>
          <LivePath d={cling} fill="#FFFFFF" fillOpacity={.3} stroke="#FFFFFF" strokeOpacity={.85} strokeWidth={.5} op={fizzNow} />
          <LivePath d={rising} fill="#FFFFFF" fillOpacity={.35} stroke="#FFFFFF" strokeWidth={.6} strokeOpacity={.9} op={() => { 'worklet'; return Math.min(1, fizzNow() * 3); }} />
        </> : null}
        {foam ? <LivePath d={foamBand} fill={url('foam')} op={foamNow} /> : null}
      </G>
      <LivePath d={() => { 'worklet'; return edgeD(surf.value, sg); }} fill="none" stroke={darken(liquid, .15)} strokeOpacity={.22} strokeWidth={1} />
      {g.tumbler ? <>
        <LivePath d={g.baseBlock} fill={liquid} opacity={.12} op={() => { 'worklet'; return Math.min(1, v.fill.value * 3) * .12; }} />
        <Path d={g.baseBlock} fill="#FFFFFF" opacity={.28} />
        <Path d={g.floorFront} stroke="#FFFFFF" strokeOpacity={.55} strokeWidth={1.2} fill="none" />
      </> : null}
      {foam ? <G clipPath={url('innerSky')}>
        <LivePath d={surface} fill="none" stroke="#FFFFFF" strokeWidth={1.1} op={() => { 'worklet'; return foamNow() * .75; }} />
      </G> : null}
      <G clipPath={url('innerSky')}>{onSurface}</G>
      <LivePath d={droplets} fill={lighten(liquid, .25)} fillOpacity={.8} stroke="#FFFFFF" strokeOpacity={.7} strokeWidth={.4} />

      {/* Front of the glass: thick edges, outline, frost and condensation, a heavy base. */}
      <Path d={g.outer} fill={url('edge')} />
      <Path d={g.outer} fill="none" stroke="#C3CAC9" strokeOpacity={.75} strokeWidth={1} />
      {g.facets ? <Path d={g.facets} stroke="#FFFFFF" strokeOpacity={.35} strokeWidth={1.4} strokeLinecap="round" /> : null}
      <LivePath d={g.outer} fill={url('haze')} op={coldOp} />
      <LivePath d={g.outer} fill={url('frost')} op={frostOp} />
      <LivePath d={st.frost} fill="#FFFFFF" fillOpacity={.6} op={crystalOp} />
      {beads(darken(liquid, .2), darken(liquid, .15))}
      {g.tumbler ? <>
        <Path d={g.baseFront} stroke="#FFFFFF" strokeOpacity={.8} strokeWidth={1.5} fill="none" strokeLinecap="round" />
        <Path d={g.baseShine} stroke="#FFFFFF" strokeOpacity={.7} strokeWidth={2} fill="none" strokeLinecap="round" />
      </> : null}
    </G>}

    {look.whip ? <Move pose={G0('pipe', { h: 0, ox: CX, oy: rim, delay: next() })}><Whip cx={CX} y={rim - 4} w={r(rim) * .86} drizzle={look.drizzle} sprinkles={look.sprinkles} cherry={cherryOnWhip ? url('cherry') : undefined} /></Move> : null}
    {look.tag ? <Move pose={G0('lower', { h: 40, dx: 0, dy: 1, ox: rimX, oy: rim, delay: next() })}>
      <Path d={`M${P(CX + r(rim) * .45, level + 8)}Q${P(rimX - 8, rim - 12)} ${P(rimX - 1, rim - 1)}L${P(rimX + 3, rim + 32)}`} stroke="#E4DECD" strokeWidth={1} fill="none" />
      <Rect x={rimX - 4} y={rim + 32} width={15} height={18} rx={1.6} fill={look.tag} />
      <Rect x={rimX - 1} y={rim + 36} width={9} height={9} rx={1} fill="#FFFFFF" opacity={.8} />
    </Move> : null}

    {rimGarnish}

    {glass ? <>
      <Path d={g.rimFront} stroke="#FFFFFF" strokeWidth={1.8} strokeOpacity={.95} fill="none" strokeLinecap="round" />
      {g.tumbler ? <Path d={g.rimInnerFront} stroke="#FFFFFF" strokeOpacity={.5} strokeWidth={1} fill="none" /> : null}
      {s.salt ? <>
        <LivePath d={grainShades} fill="#AEB4AA" opacity={.7} />
        <LivePath d={grains} fill="#FFFFFF" />
      </> : null}
      {g.streaks.map((item, i) => <Path key={i} d={item.d} stroke="#FFFFFF" strokeWidth={item.w} strokeOpacity={item.o} strokeLinecap="round" fill="none" />)}
      <Path d={`M${P(CX - r(rim) * .72, rim - 1)}m0,-5q0,5 5,5q-5,0 -5,5q0,-5 -5,-5q5,0 5,-5z`} fill="#FFFFFF" />
    </> : null}

    {steam}
  </Svg>;
}

/**
 * A realistic cocktail, drawn from its recipe: the right glass with thickness, refraction and highlights; the drink
 * with depth, a lit surface and layers; ice that floats (cubes, one big cube, or crushed and heaped); bubbles, foam,
 * crema, a salted rim, condensation on cold glasses, steam on hot ones, and the garnish it's served with.
 * `live` lets the bubbles rise and the steam drift. With `stage` it shows the drink being made, right now: the glass
 * fills from empty, ice drops in, garnish lands, all from the stage's live values (see make/contract.ts).
 */
export const CocktailGlass = memo(function CocktailGlass({ cocktail, height = 240, live = false, paused = false, stage }: { cocktail: Cocktail; height?: number; live?: boolean; paused?: boolean; stage?: GlassLive }) {
  if (stage) return <StagedGlass cocktail={cocktail} height={height} stage={stage} />;
  return live ? <LiveGlass cocktail={cocktail} height={height} paused={paused} /> : <StillGlass cocktail={cocktail} height={height} />;
});
