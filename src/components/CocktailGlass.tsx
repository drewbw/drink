import { memo, useEffect, useId, useMemo } from 'react';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Line, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import Reanimated, { cancelAnimation, Easing, useAnimatedProps, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';
import type { Cocktail, DrinkLook } from '../lib/cocktails';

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
const rand = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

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
  under: string | null; over: string | null; bitters: boolean; salt: boolean; chunks: boolean; muddledMint: boolean;
  garnish: Garnish[];
  look: DrinkLook;
};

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
  const iceItem = cocktail.ingredients.find((item) => item.key === null && /^ice$/i.test(item.name));
  // Ice used only to shake or stir, or blended into the drink, never shows as cubes in the glass.
  const inGlass = iceItem && !/^for (shaking|stirring)$/i.test(iceItem.amount) ? iceItem : undefined;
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
  const level = kind === 'cup' ? geo.level : ice === 'crushed' ? geo.rim + 12 : ice === 'big' ? 132 : hot ? geo.rim + 14 : look.whip ? geo.rim + 16 : geo.level;
  return {
    kind, geo, level, liquid, ice, hot, foam,
    alpha: opaque ? 1 : clear ? .45 : .9,
    veil: opaque ? .35 : clear ? .1 : .2, clear,
    fizzy: FIZZ.some((key) => keys.has(key)),
    // Grenadine only settles in a layer when it's poured in last, not when it's shaken or blended into the drink.
    under: look.sink ? look.sink : keys.has('grenadine') && cocktail.method.some((step) => /grenadine/i.test(step) && !/shake|blend|stir/i.test(step)) ? '#B81D34'
      : cocktail.key === 'white-russian' ? '#4A2B17' : null,
    over: look.float ?? FLOATS[cocktail.key] ?? null,
    bitters: keys.has('eggs') && keys.has('bitters'),
    salt: cocktail.ingredients.some((item) => item.key === null && /salt|sugar/i.test(item.name) && /rim/i.test(item.amount)) || /(salt|sugar) rim/i.test(cocktail.garnish ?? ''),
    chunks: ice === 'crushed' && keys.has('lime'),
    muddledMint: ice === 'crushed' && keys.has('mint') && kind === 'highball',
    garnish: garnishFor(cocktail.garnish, kind),
    look,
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

function CubePart({ motion, wave, cube, part, ...paint }: { motion: SharedValue<number>; wave: Wave; cube: Cube; part: 'outer' | 'inner' | 'glint' | 'wetGlint' | 'shade' } & Paint) {
  const props = useAnimatedProps(() => {
    const pose = cubePose(cube, wave, motion.value * Math.PI * 2);
    return { d: cubePath(pose.x, pose.y, pose.rot, cube.s, part) };
  });
  return <AnimatedPath animatedProps={props} {...paint} />;
}

/** A floating ice cube: crisp above the surface, faint where it's under the drink. */
function IceCube({ motion, wave, cube, wet, fill, faint }: { motion: SharedValue<number>; wave: Wave; cube: Cube; wet: boolean; fill: string; faint?: boolean }) {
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
function SurfaceDust({ motion, wave, colour }: { motion: SharedValue<number>; wave: Wave; colour: string }) {
  const specks = useMemo(() => Array.from({ length: 40 }, (_, i) => {
    const a = rand(i * 3 + 300) * TAU, d = Math.sqrt(rand(i * 5 + 301)) * .62;
    return [Math.cos(a) * d, Math.sin(a) * d, .45 + rand(i * 7 + 302) * .7];
  }), []);
  const props = useAnimatedProps(() => {
    const ph = motion.value * Math.PI * 2;
    let d = '';
    for (let i = 0; i < specks.length; i++) {
      const [u, v, size] = specks[i];
      const x = CX + u * wave.rx;
      const y = wave.level + v * wave.ry + wave.tilt * u * slosh(ph) + wave.ripple * .4 * Math.sin(2 * ph + u * 3);
      d += `M${(x - size).toFixed(1)},${y.toFixed(1)}a${size.toFixed(2)},${(size * .7).toFixed(2)} 0 1,0 ${(size * 2).toFixed(2)},0a${size.toFixed(2)},${(size * .7).toFixed(2)} 0 1,0 ${(-size * 2).toFixed(2)},0`;
    }
    return { d };
  });
  return <AnimatedPath animatedProps={props} fill={colour} opacity={.85} />;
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

function Bubble({ motion, x, top, bottom, size, offset, speed }: { motion: SharedValue<number>; x: number; top: number; bottom: number; size: number; offset: number; speed: number }) {
  const props = useAnimatedProps(() => {
    const p = (motion.value * speed + offset) % 1;
    return { cy: bottom - p * (bottom - top), cx: x + Math.sin(p * 14 + offset * 9) * 1.1, opacity: p < .1 ? p * 8 : p > .9 ? (1 - p) * 8 : .8 };
  });
  return <AnimatedCircle animatedProps={props} r={size} fill="#FFFFFF" fillOpacity={.35} stroke="#FFFFFF" strokeWidth={.6} />;
}


/** The body of the drink, its top edge following the moving surface. */
function LiquidBody({ motion, wave, bottom, ...paint }: { motion: SharedValue<number>; wave: Wave; bottom: string } & Paint) {
  const props = useAnimatedProps(() => {
    const ph = motion.value * Math.PI * 2;
    let d = bottom;
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI;
      const y = wave.level + wave.ry * Math.sin(a) + wave.tilt * Math.cos(a) * slosh(ph) + wave.ripple * Math.sin(3 * a + 2 * ph);
      d += `L${(CX + wave.rx * Math.cos(a)).toFixed(1)},${y.toFixed(1)}`;
    }
    return { d: `${d}Z` };
  });
  return <AnimatedPath animatedProps={props} {...paint} />;
}

/** The top of the drink: a gentle side-to-side slosh with a ripple running round it. */
function LiquidSurface({ motion, wave, ...paint }: { motion: SharedValue<number>; wave: Wave } & Paint) {
  const props = useAnimatedProps(() => {
    const ph = motion.value * Math.PI * 2;
    let d = '';
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const y = wave.level + wave.ry * Math.sin(a) + wave.tilt * Math.cos(a) * slosh(ph) + wave.ripple * Math.sin(3 * a + 2 * ph);
      d += `${i ? 'L' : 'M'}${(CX + wave.rx * Math.cos(a)).toFixed(1)},${y.toFixed(1)}`;
    }
    return { d: `${d}Z` };
  });
  return <AnimatedPath animatedProps={props} {...paint} />;
}

/** Light bending through the moving drink: soft bright ribbons that sway as the surface moves. */
function Caustics({ motion, wave, floor, width, opacity }: { motion: SharedValue<number>; wave: Wave; floor: number; width: number; opacity: number }) {
  const props = useAnimatedProps(() => {
    const ph = motion.value * Math.PI * 2;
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
  });
  return <AnimatedPath animatedProps={props} stroke="#FFFFFF" strokeWidth={width} strokeOpacity={opacity} strokeLinecap="round" strokeLinejoin="round" fill="none" />;
}

/** The window reflection on the surface, drifting and shimmering with the slosh. */
function SurfaceGlint({ motion, wave }: { motion: SharedValue<number>; wave: Wave }) {
  const props = useAnimatedProps(() => {
    const ph = motion.value * Math.PI * 2;
    return {
      cx: CX - wave.rx * .35 + slosh(ph) * wave.rx * .14,
      cy: wave.level - wave.ry * .3 - wave.tilt * .35 * slosh(ph),
      rx: wave.rx * (.28 + .06 * Math.sin(ph * 2)),
      opacity: .3 + .15 * Math.sin(ph * 2 + 1),
    };
  });
  return <AnimatedEllipse animatedProps={props} ry={wave.ry * .28} fill="#FFFFFF" />;
}

function Steam({ motion, x, top, seed, stroke }: { motion: SharedValue<number>; x: number; top: number; seed: number; stroke: string }) {
  const props = useAnimatedProps(() => {
    const phase = motion.value * Math.PI * 2;
    let d = '';
    for (let j = 0; j <= 12; j++) {
      const t = j / 12;
      const px = x + Math.sin(t * 5 + phase + seed) * (2 + t * 5);
      d += `${j === 0 ? 'M' : 'L'}${px.toFixed(1)},${(top - t * 48).toFixed(1)}`;
    }
    return { d };
  });
  return <AnimatedPath animatedProps={props} stroke={stroke} strokeWidth={5} strokeLinecap="round" fill="none" opacity={.75} />;
}

/**
 * A realistic cocktail, drawn from its recipe: the right glass with thickness, refraction and highlights; the drink
 * with depth, a lit surface and layers; ice that floats (cubes, one big cube, or crushed and heaped); bubbles, foam,
 * crema, a salted rim, condensation on cold glasses, steam on hot ones, and the garnish it's served with.
 * `live` lets the bubbles rise and the steam drift.
 */
export const CocktailGlass = memo(function CocktailGlass({ cocktail, height = 240, live = false }: { cocktail: Cocktail; height?: number; live?: boolean }) {
  const raw = useId().replace(/:/g, '');
  const reduced = useReducedMotion();
  const s = useMemo(() => specFor(cocktail), [cocktail]);
  const g = useMemo(() => build(s), [s]);
  const motion = useSharedValue(0);
  const animate = live && !reduced;
  useEffect(() => {
    if (!animate) return;
    motion.value = 0;
    motion.value = withRepeat(withTiming(1, { duration: 4000, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(motion);
  }, [animate, motion]);

  const id = (name: string) => `${name}${raw}`;
  const url = (name: string) => `url(#${id(name)})`;
  const { kind, geo, level, liquid } = s;
  const { rim, floor, base, r, ro } = geo;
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
    {cubes.map((cube, i) => <IceCube key={i} motion={motion} wave={g.wave} cube={cube} wet fill={url('ice')} faint={s.alpha >= 1} />)}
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
    {s.foam ? null : cubes.map((cube, i) => <IceCube key={i} motion={motion} wave={g.wave} cube={cube} wet={false} fill={url('ice')} />)}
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
      <LinearGradient id={id('surf')} x1="0" y1="0" x2="1" y2="0.4">
        <Stop offset="0" stopColor={lighten(s.over ?? liquid, .12)} /><Stop offset="0.4" stopColor={lighten(s.over ?? liquid, .4)} /><Stop offset="1" stopColor={lighten(s.over ?? liquid, .15)} />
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
        <LiquidSurface motion={motion} wave={g.wave} fill={s.foam && !look.art ? s.foam.surface : url('surf')} />
        {look.art ? <LatteArt cx={CX} cy={level} rx={g.rxL} ry={g.ryL} kind={look.art} /> : <SurfaceGlint motion={motion} wave={g.wave} />}
        {look.marshmallows ? <Marshmallows cx={CX} cy={level} rx={g.rxL} ry={g.ryL} /> : null}
        {s.garnish.filter((item) => item.kind === 'dust').map((item, i) => <SurfaceDust key={i} motion={motion} wave={g.wave} colour={item.colour ?? '#8A5A34'} />)}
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
        <LiquidSurface motion={motion} wave={g.wave} fill={url('surf')} />
        <SurfaceGlint motion={motion} wave={g.wave} />
      </G>
      <G clipPath={url('mouthTall')}>{cubes.map((cube, i) => <IceCube key={i} motion={motion} wave={g.wave} cube={cube} wet={false} fill={url('ice')} />)}</G>
      <Ellipse cx={CX} cy={rim} rx={ro(rim) - 1.6} ry={(ro(rim) - 1.6) * k(rim)} fill="none" stroke="#F3B988" strokeWidth={3.4} />
      <Path d={g.rimFront} stroke="#FFE7CC" strokeWidth={1.2} strokeOpacity={.9} fill="none" />
      {g.streaks.map((item, i) => <Path key={i} d={item.d} stroke="#FFFFFF" strokeWidth={item.w} strokeOpacity={item.o} strokeLinecap="round" fill="none" />)}
    </G> : <G>
      {/* Back of the glass. */}
      <Path d={g.outer} fill={url('body')} />
      <Path d={g.rimBack} stroke="#C8CFCE" strokeOpacity={.8} strokeWidth={1} fill="none" />

      {/* The drink, seen through the glass: shaded body, depth, layers, and everything in it. */}
      <G clipPath={url('below')}>
        <LiquidBody motion={motion} wave={g.wave} bottom={g.bodyBottom} fill={url('liq')} opacity={s.alpha} />
        <LiquidBody motion={motion} wave={g.wave} bottom={g.bodyBottom} fill={url('depth')} />
        {s.under ? <LiquidBody motion={motion} wave={g.wave} bottom={g.bodyBottom} fill={url('under')} /> : null}
        {s.over ? <LiquidBody motion={motion} wave={g.wave} bottom={g.bodyBottom} fill={url('over')} /> : null}
        {submerged}
        <LiquidBody motion={motion} wave={g.wave} bottom={g.bodyBottom} fill={liquid} opacity={s.veil} />
        {s.foam ? null : <>
          <Caustics motion={motion} wave={g.wave} floor={floor} width={10} opacity={s.alpha >= 1 ? .07 : .12} />
          <Caustics motion={motion} wave={g.wave} floor={floor} width={2.2} opacity={s.alpha >= 1 ? .12 : .18} />
        </>}
        {g.bubbles ? <Path d={g.bubbles} fill="#FFFFFF" fillOpacity={.3} stroke="#FFFFFF" strokeOpacity={.85} strokeWidth={.5} /> : null}
        {liveBubbles.map((bubble, i) => <Bubble key={i} motion={motion} x={bubble.x} top={level + 3} bottom={floor - 4} size={bubble.size} offset={bubble.offset} speed={bubble.speed} />)}
        {s.foam ? <Rect x={0} y={level - 30} width={W} height={30 + s.foam.thick} fill={url('foam')} /> : null}
      </G>
      <LiquidBody motion={motion} wave={g.wave} bottom={g.bodyBottom} fill="none" stroke={darken(liquid, .15)} strokeOpacity={.22} strokeWidth={1} />
      {g.tumbler ? <>
        <Path d={g.baseBlock} fill={liquid} opacity={.12} />
        <Path d={g.baseBlock} fill="#FFFFFF" opacity={.28} />
        <Path d={g.floorFront} stroke="#FFFFFF" strokeOpacity={.55} strokeWidth={1.2} fill="none" />
      </> : null}

      {/* The top of the drink. */}
      <LiquidSurface motion={motion} wave={g.wave} fill={s.foam && !look.art ? s.foam.surface : url('surf')} />
      {s.foam && !look.art ? <Path d={Array.from({ length: 14 }, (_, i) => circle(CX + (rand(i * 3 + 70) - .5) * g.rxL * 1.6, level + (rand(i * 5 + 71) - .5) * g.ryL * 1.4, .6 + rand(i + 72) * .9)).join('')} fill={s.foam.dots} opacity={.6} />
        : <SurfaceGlint motion={motion} wave={g.wave} />}
      <LiquidSurface motion={motion} wave={g.wave} fill="none" stroke={s.foam ? '#FFFFFF' : lighten(liquid, .55)} strokeOpacity={.75} strokeWidth={1.1} />
      {look.art ? <LatteArt cx={CX} cy={level} rx={g.rxL} ry={g.ryL} kind={look.art} /> : null}
      {look.marshmallows ? <Marshmallows cx={CX} cy={level} rx={g.rxL} ry={g.ryL} /> : null}
      {s.garnish.filter((item) => item.kind === 'dust').map((item, i) => <SurfaceDust key={i} motion={motion} wave={g.wave} colour={item.colour ?? '#8A5A34'} />)}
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

    {s.hot ? [[-18, 0], [0, 2.1], [17, 4.2]].map(([dx, seed], i) => <Steam key={i} motion={motion} x={CX + dx} top={rim - 6} seed={seed} stroke={url('steam')} />) : null}
  </Svg>;
});
