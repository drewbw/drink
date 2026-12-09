import { useId, useMemo, type ReactNode } from 'react';
import { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import Reanimated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import { useReducedMotion } from '../../lib/motionPreferences';
import type { GarnishSpot } from '../CocktailGlass';
import { GLASS_X, SURFACE_Y } from './contract';
import { clamp, easeInOut, easeOut, rand, window01, NOTHING } from './physics';

/**
 * Props for the make stage: the real objects a method touches (fruit, knife, board, hands, picks, dishes, the ice
 * scoop and tongs, an egg), drawn once as layered gradient art around their own origin and moved as whole groups by
 * one animated matrix each, so every object costs a single animated node. Choreographies here are pure functions of
 * the step clock, like the rest of the stage.
 *
 * Coordinates are stage units (viewBox 0 0 360 260). The bench to the right of the glass (x ≈ 284..356) is where
 * garnish is prepared; it's free once the bottles have gone.
 */

const AnimatedG = Reanimated.createAnimatedComponent(G);
const AnimatedPath = Reanimated.createAnimatedComponent(Path);
/** The preview harness renders without Reanimated: there a group's matrix is written as an SVG transform. */
const PREVIEW = (AnimatedG as unknown) === (G as unknown);
const PI = Math.PI;
const f1 = (n: number) => Math.round(n * 10) / 10;
const wf = (n: number) => { 'worklet'; return Math.round(n * 10) / 10; };

type Pose = { x: number; y: number; rot: number; sx: number; sy: number; op: number };
const HIDDEN: Pose = { x: -999, y: -999, rot: 0, sx: 1, sy: 1, op: 0 };
function poseProps(p: Pose) {
  'worklet';
  const r = p.rot * PI / 180, c = Math.cos(r), s = Math.sin(r);
  const sx = Math.abs(p.sx) < .02 ? .02 : p.sx, sy = Math.abs(p.sy) < .02 ? .02 : p.sy;
  const m = [c * sx, s * sx, -s * sy, c * sy, p.x, p.y];
  const op = Math.max(0, Math.min(1, p.op));
  const out: { opacity: number; matrix?: number[]; transform?: string } = { opacity: op };
  if (PREVIEW) out.transform = `matrix(${m.map((n) => n.toFixed(4)).join(' ')})`; else out.matrix = m;
  return out;
}
/** One object: its art (drawn around 0,0) placed by a pose worklet. */
function Mover({ pose, children }: { pose: () => Pose; children: ReactNode }) {
  const props = useAnimatedProps(() => poseProps(pose()));
  return <AnimatedG animatedProps={props}>{children}</AnimatedG>;
}
function useIds() { const raw = useId().replace(/[^a-zA-Z0-9]/g, ''); return (name: string) => `${name}${raw}`; }
const lerp = (a: number, b: number, u: number) => { 'worklet'; return a + (b - a) * u; };
const circleD = (x: number, y: number, r: number) => `M${f1(x - r)},${f1(y)}a${f1(r)},${f1(r)} 0 1,0 ${f1(r * 2)},0a${f1(r)},${f1(r)} 0 1,0 ${f1(-r * 2)},0`;

// ---------- palettes ----------

export type PropFruit = 'orange' | 'lemon' | 'lime' | 'grapefruit' | 'pineapple' | 'cucumber' | 'watermelon' | 'kiwi' | 'banana';
type Hue = { light: string; rind: string; dark: string; pith: string; flesh: string; juice: string };
const HUE: Record<PropFruit, Hue> = {
  orange: { light: '#FFB24E', rind: '#EE7A1C', dark: '#B4520A', pith: '#FFEBD0', flesh: '#F7A33C', juice: '#FFD495' },
  lemon: { light: '#FFEC85', rind: '#F3C82A', dark: '#C08F05', pith: '#FFF9DC', flesh: '#F7DE6A', juice: '#FFF3B3' },
  lime: { light: '#A6D263', rind: '#529E2C', dark: '#2C6514', pith: '#EEF5D2', flesh: '#BBD95D', juice: '#E2EEA6' },
  grapefruit: { light: '#FFC892', rind: '#EF9B57', dark: '#BF672A', pith: '#FFEDE2', flesh: '#EC6A5E', juice: '#FFB6AA' },
  pineapple: { light: '#E0BE5A', rind: '#B08A34', dark: '#6E5418', pith: '#FFF1B8', flesh: '#F4CB45', juice: '#FFE78F' },
  cucumber: { light: '#7FB55A', rind: '#3E7A2E', dark: '#24501A', pith: '#E6F2CE', flesh: '#CFE6A6', juice: '#EEF7DA' },
  watermelon: { light: '#6DB257', rind: '#2E7A3A', dark: '#1B4E22', pith: '#F2F6DA', flesh: '#EF5566', juice: '#F78A96' },
  kiwi: { light: '#A88A5C', rind: '#7A5A32', dark: '#4E3920', pith: '#B9D86A', flesh: '#8DBB3E', juice: '#F4F7DA' },
  banana: { light: '#FBE48A', rind: '#E2C24A', dark: '#A98A1E', pith: '#FFF7D6', flesh: '#FAEFC4', juice: '#FFF8E0' },
};

/** Gradients every prop shares, defined once per effect. */
function PropDefs({ id, fruits }: { id: (n: string) => string; fruits: PropFruit[] }) {
  return <Defs>
    {fruits.map((fr) => <RadialGradient key={fr} id={id(`rind${fr}`)} cx="38%" cy="32%" r="70%">
      <Stop offset="0" stopColor={HUE[fr].light} /><Stop offset=".55" stopColor={HUE[fr].rind} /><Stop offset="1" stopColor={HUE[fr].dark} />
    </RadialGradient>)}
    <LinearGradient id={id('steel')} x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor="#F4F7F8" /><Stop offset=".45" stopColor="#C3CBCF" /><Stop offset="1" stopColor="#8E989D" />
    </LinearGradient>
    <LinearGradient id={id('wood')} x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor="#E7C08A" /><Stop offset="1" stopColor="#B98A52" />
    </LinearGradient>
    <LinearGradient id={id('handle')} x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor="#4A3A30" /><Stop offset="1" stopColor="#1F1814" />
    </LinearGradient>
    <LinearGradient id={id('skin')} x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor="#F2C6A4" /><Stop offset="1" stopColor="#D49A74" />
    </LinearGradient>
    <RadialGradient id={id('cherry')} cx="35%" cy="30%" r="70%">
      <Stop offset="0" stopColor="#E2566A" /><Stop offset=".5" stopColor="#A8122C" /><Stop offset="1" stopColor="#5E0716" />
    </RadialGradient>
    <RadialGradient id={id('olive')} cx="35%" cy="30%" r="70%">
      <Stop offset="0" stopColor="#B9C56A" /><Stop offset=".6" stopColor="#7E8F35" /><Stop offset="1" stopColor="#4C5A1C" />
    </RadialGradient>
    <RadialGradient id={id('onion')} cx="35%" cy="30%" r="70%">
      <Stop offset="0" stopColor="#FFFFFF" /><Stop offset=".6" stopColor="#EEF0DE" /><Stop offset="1" stopColor="#C9CDB2" />
    </RadialGradient>
    <RadialGradient id={id('egg')} cx="38%" cy="30%" r="72%">
      <Stop offset="0" stopColor="#FFF6E8" /><Stop offset=".6" stopColor="#EED6B4" /><Stop offset="1" stopColor="#C9A57C" />
    </RadialGradient>
    <LinearGradient id={id('ice')} x1="0" y1="0" x2="1" y2="1">
      <Stop offset="0" stopColor="#FFFFFF" stopOpacity={.95} /><Stop offset="1" stopColor="#CFE6EE" stopOpacity={.85} />
    </LinearGradient>
    <LinearGradient id={id('leaf')} x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor="#6DB24C" /><Stop offset="1" stopColor="#3C7F2B" />
    </LinearGradient>
    <RadialGradient id={id('shadow')} cx="50%" cy="50%" r="50%">
      <Stop offset="0" stopColor="#000000" stopOpacity={.22} /><Stop offset="1" stopColor="#000000" stopOpacity={0} />
    </RadialGradient>
    <LinearGradient id={id('ceramic')} x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor="#FFFFFF" /><Stop offset="1" stopColor="#D9DEE2" />
    </LinearGradient>
  </Defs>;
}
type ArtProps = { id: (n: string) => string };

// ---------- art (each drawn around its own origin) ----------

/** A whole fruit resting on its origin's surface: centre at (0, -r). Lemons are a touch long with nubs. */
function WholeFruit({ id, fruit, r }: ArtProps & { fruit: PropFruit; r: number }) {
  const h = HUE[fruit];
  if (fruit === 'pineapple') {
    // A thick round of pineapple standing on its edge: rind round the outside, crosshatched eyes.
    const w = r * 1.05, hh = r * 2;
    const hatch = Array.from({ length: 5 }, (_, i) => { const y = -hh + 4 + i * hh / 5; return `M${f1(-w)},${f1(y)}L${f1(w)},${f1(y + hh / 5)}M${f1(w)},${f1(y)}L${f1(-w)},${f1(y + hh / 5)}`; }).join('');
    return <G>
      <Ellipse cx={0} cy={-.6} rx={w * 1.05} ry={2.6} fill={`url(#${id('shadow')})`} />
      <Rect x={-w} y={-hh} width={w * 2} height={hh} rx={w * .7} fill={`url(#${id('rindpineapple')})`} />
      <Path d={hatch} stroke="#6E5418" strokeWidth={.7} opacity={.55} />
      <Ellipse cx={-w * .4} cy={-hh * .72} rx={w * .22} ry={hh * .14} fill="#FFFFFF" opacity={.3} />
    </G>;
  }
  const long = fruit === 'lemon' ? 1.14 : fruit === 'cucumber' ? 2.2 : 1;
  const rx = r * long, ry = fruit === 'lemon' ? r * .9 : fruit === 'cucumber' ? r * .55 : r;
  const pores = Array.from({ length: 14 }, (_, i) => circleD((rand(i * 3 + 900) - .5) * rx * 1.4, -ry + (rand(i * 5 + 901) - .5) * ry * 1.4, .45)).join('');
  return <G>
    <Ellipse cx={0} cy={-.6} rx={rx * 1.05} ry={2.6} fill={`url(#${id('shadow')})`} />
    <Ellipse cx={0} cy={-ry} rx={rx} ry={ry} fill={`url(#${id(`rind${fruit}`)})`} />
    {fruit === 'lemon' ? <Path d={`M${f1(-rx)},${f1(-ry)}l-3,-.6l.2,1.6Z M${f1(rx)},${f1(-ry)}l3,.4l-.4,1.4Z`} fill={h.rind} /> : null}
    {fruit === 'cucumber' ? <Path d={`M${f1(-rx * .8)},${f1(-ry * 1.5)}L${f1(rx * .8)},${f1(-ry * 1.5)}`} stroke={h.light} strokeWidth={1.2} strokeOpacity={.6} strokeLinecap="round" />
      : <Path d={pores} fill={h.dark} opacity={.25} />}
    <Ellipse cx={-rx * .34} cy={-ry * 1.42} rx={rx * .26} ry={ry * .15} fill="#FFFFFF" opacity={.55} transform={`rotate(-25 ${f1(-rx * .34)} ${f1(-ry * 1.42)})`} />
    {fruit !== 'cucumber' ? <Circle cx={rx * .12} cy={-ry * 1.92} r={1.3} fill={h.dark} /> : null}
  </G>;
}

/** What's left of a fruit once a slice is taken off its left end: the body, and the fresh cut face. */
function CutFruit({ id, fruit, r, cut }: ArtProps & { fruit: PropFruit; r: number; cut: number }) {
  const h = HUE[fruit];
  if (fruit === 'pineapple') {
    const w = r * 1.05, hh = r * 2, x0 = -w + cut;
    return <G>
      <Ellipse cx={w * .2} cy={-.6} rx={w * .9} ry={2.6} fill={`url(#${id('shadow')})`} />
      <Path d={`M${f1(x0)},${f1(-hh)}L${f1(w * .3)},${f1(-hh)}Q${f1(w)},${f1(-hh)} ${f1(w)},${f1(-hh * .65)}L${f1(w)},${f1(-hh * .35)}Q${f1(w)},0 ${f1(w * .3)},0L${f1(x0)},0Z`} fill={`url(#${id('rindpineapple')})`} />
      <Ellipse cx={x0} cy={-hh / 2} rx={w * .28} ry={hh / 2 - .5} fill={h.flesh} />
      <Ellipse cx={x0} cy={-hh / 2} rx={w * .08} ry={hh * .14} fill={h.pith} />
    </G>;
  }
  const long = fruit === 'lemon' ? 1.14 : fruit === 'cucumber' ? 2.2 : 1;
  const rx = r * long, ry = fruit === 'lemon' ? r * .9 : fruit === 'cucumber' ? r * .55 : r;
  const cx = -rx + cut, half = ry * Math.sqrt(Math.max(0, 1 - (cx / rx) ** 2));
  const a = Math.acos(cx / rx);
  // Body: from the top of the cut round the right-hand side to its bottom.
  const body = `M${f1(cx)},${f1(-ry - half)}A${f1(rx)},${f1(ry)} 0 ${a > PI / 2 ? 1 : 0},1 ${f1(cx)},${f1(-ry + half)}Z`;
  const seg = Array.from({ length: 8 }, (_, i) => { const q = (i / 8) * PI * 2; return `M${f1(cx)},${f1(-ry)}L${f1(cx + Math.cos(q) * half * .24)},${f1(-ry + Math.sin(q) * half * .8)}`; }).join('');
  return <G>
    <Ellipse cx={rx * .1} cy={-.6} rx={rx * .95} ry={2.6} fill={`url(#${id('shadow')})`} />
    <Path d={body} fill={`url(#${id(`rind${fruit}`)})`} />
    <Ellipse cx={cx} cy={-ry} rx={half * .3} ry={half} fill={h.pith} />
    <Ellipse cx={cx} cy={-ry} rx={half * .25} ry={half * .86} fill={h.flesh} />
    <Path d={seg} stroke={h.pith} strokeWidth={.6} />
    <Ellipse cx={cx - half * .06} cy={-ry - half * .4} rx={half * .06} ry={half * .25} fill="#FFFFFF" opacity={.5} />
  </G>;
}

/** A fruit wheel (or slice), face on, centred on the origin. */
function Wheel({ id, fruit, r }: ArtProps & { fruit: PropFruit; r: number }) {
  const h = HUE[fruit];
  if (fruit === 'cucumber' || fruit === 'watermelon' || fruit === 'kiwi' || fruit === 'banana') {
    const seeds = Array.from({ length: 8 }, (_, i) => { const q = i / 8 * PI * 2; return circleD(Math.cos(q) * r * .4, Math.sin(q) * r * .4, r * .06); }).join('');
    return <G>
      <Circle r={r} fill={h.rind} /><Circle r={r * .9} fill={h.pith} /><Circle r={r * .82} fill={h.flesh} />
      <Path d={seeds} fill={fruit === 'cucumber' ? '#B9D58C' : '#2A1C16'} />
    </G>;
  }
  const n = 10, gap = .08;
  const segs = Array.from({ length: n }, (_, i) => {
    const a0 = (i / n) * PI * 2 + gap, a1 = ((i + 1) / n) * PI * 2 - gap, r0 = r * .12, r1 = r * .78;
    return `M${f1(Math.cos(a0) * r0)},${f1(Math.sin(a0) * r0)}L${f1(Math.cos(a0) * r1)},${f1(Math.sin(a0) * r1)}A${f1(r1)},${f1(r1)} 0 0,1 ${f1(Math.cos(a1) * r1)},${f1(Math.sin(a1) * r1)}L${f1(Math.cos(a1) * r0)},${f1(Math.sin(a1) * r0)}Z`;
  }).join('');
  const vesicles = Array.from({ length: n }, (_, i) => { const a = (i + .5) / n * PI * 2; return circleD(Math.cos(a) * r * .5, Math.sin(a) * r * .5, r * .08); }).join('');
  return <G>
    <Circle r={r} fill={`url(#${id(`rind${fruit}`)})`} />
    <Circle r={r * .9} fill={h.pith} />
    <Path d={segs} fill={h.flesh} />
    <Path d={vesicles} fill={h.juice} opacity={.7} />
    <Path d={`M${f1(-r * .62)},${f1(-r * .62)}A${f1(r * .88)},${f1(r * .88)} 0 0,1 ${f1(r * .1)},${f1(-r * .87)}`} stroke="#FFFFFF" strokeOpacity={.6} strokeWidth={1.1} fill="none" strokeLinecap="round" />
  </G>;
}

/** A wedge (half a wheel, cut side up), centred on the middle of its cut edge. Pineapple gets its leaves. */
function Wedge({ id, fruit, r }: ArtProps & { fruit: PropFruit; r: number }) {
  const h = HUE[fruit];
  const halfD = (rr: number) => `M${f1(rr)},0A${f1(rr)},${f1(rr)} 0 0,1 ${f1(-rr)},0Z`;
  if (fruit === 'pineapple') {
    const fibres = Array.from({ length: 6 }, (_, i) => { const a = PI * (i + 1) / 7; return `M${f1(Math.cos(a) * r * .3)},${f1(Math.sin(a) * r * .3)}L${f1(Math.cos(a) * r * .75)},${f1(Math.sin(a) * r * .75)}`; }).join('');
    return <G>
      <Path d={`M${f1(r * .55)},${f1(-r * .05)}q2,-14 -3,-24q7,6 8,20 M${f1(r * .5)},0q-6,-12 -16,-16q12,1 18,12`} fill="#4C8C3A" />
      <Path d={halfD(r)} fill={`url(#${id('rindpineapple')})`} />
      <Path d={halfD(r * .88)} fill={h.flesh} />
      <Path d={fibres} stroke="#DDA826" strokeWidth={.9} opacity={.7} />
      <Path d={halfD(r * .24)} fill={h.pith} />
    </G>;
  }
  const n = 5, gap = .09;
  const segs = Array.from({ length: n }, (_, i) => {
    const a0 = (i / n) * PI + gap, a1 = ((i + 1) / n) * PI - gap, r0 = r * .14, r1 = r * .78;
    return `M${f1(Math.cos(a0) * r0)},${f1(Math.sin(a0) * r0)}L${f1(Math.cos(a0) * r1)},${f1(Math.sin(a0) * r1)}A${f1(r1)},${f1(r1)} 0 0,1 ${f1(Math.cos(a1) * r1)},${f1(Math.sin(a1) * r1)}L${f1(Math.cos(a1) * r0)},${f1(Math.sin(a1) * r0)}Z`;
  }).join('');
  return <G>
    <Path d={halfD(r)} fill={`url(#${id(`rind${fruit}`)})`} />
    <Path d={halfD(r * .9)} fill={h.pith} />
    <Path d={segs} fill={h.flesh} />
    <Path d={`M${f1(-r)},0L${f1(r)},0`} stroke={h.juice} strokeWidth={1} />
  </G>;
}

/** A chef's knife in profile: origin at the middle of the edge, tip to the left, handle to the right. */
function Knife({ id }: ArtProps) {
  return <G>
    <Path d="M-30,0L14,0L14,-11L-10,-11Q-24,-9 -30,0Z" fill={`url(#${id('steel')})`} stroke="#7D878C" strokeWidth={.5} />
    <Path d="M-28,-1L13,-1" stroke="#FFFFFF" strokeWidth={.9} strokeOpacity={.9} />
    <Path d="M-10,-10L13,-10" stroke="#9AA4A9" strokeWidth={.6} />
    <Rect x={14} y={-11} width={3} height={11} fill="#9AA4A9" />
    <Path d="M17,-10.5L42,-9.5Q45,-6 42,-1.5L17,-.5Z" fill={`url(#${id('handle')})`} />
    <Circle cx={24} cy={-5.6} r={.9} fill="#C9D0D3" /><Circle cx={34} cy={-5.4} r={.9} fill="#C9D0D3" />
  </G>;
}

/** A small end-grain chopping board: origin at the middle of its top face. */
function Board({ id }: ArtProps) {
  return <G>
    <Ellipse cx={0} cy={7.5} rx={40} ry={2.4} fill={`url(#${id('shadow')})`} />
    <Path d="M-37,0L37,0Q39,0 39,2L39,6Q39,7.5 37,7.5L-37,7.5Q-39,7.5 -39,6L-39,2Q-39,0 -37,0Z" fill={`url(#${id('wood')})`} />
    <Path d="M-36,1.2L36,1.2" stroke="#F6DDB6" strokeWidth={.8} />
    <Path d="M-30,4.2L-12,4.4M2,3.8L26,4.2" stroke="#A97A44" strokeWidth={.5} strokeOpacity={.6} />
  </G>;
}

/** A hand seen from the side, palm up, fingers pointing left: origin at the middle of the palm. Flip for palm down. */
function Palm({ id }: ArtProps) {
  return <G>
    <Path d="M-30,-2Q-32,2 -28,3.6L8,5Q18,6 30,4L44,3L44,-6L30,-7Q16,-9 6,-6L-26,-5.4Q-30,-5 -30,-2Z" fill={`url(#${id('skin')})`} />
    <Path d="M-6,-5.8Q-2,-12 6,-11Q10,-10 8,-6" fill={`url(#${id('skin')})`} />
    <Path d="M-24,-1.6L-4,-1.2M-22,1.6L-2,1.8" stroke="#B9805E" strokeWidth={.6} strokeOpacity={.6} strokeLinecap="round" />
    <Path d="M-28,-4.2Q-14,-5.2 4,-5" stroke="#FFE3CF" strokeWidth={.8} strokeOpacity={.7} fill="none" />
    <Path d="M44,-6.6L60,-6L60,3.8L44,3.6Z" fill="#E7EBEE" />
  </G>;
}

function LeafArt({ id, x, y, len, angle, wide = false, fill }: ArtProps & { x: number; y: number; len: number; angle: number; wide?: boolean; fill?: string }) {
  const L = len, w = wide ? .55 : .4;
  return <G transform={`translate(${f1(x)} ${f1(y)}) rotate(${angle})`}>
    <Path d={`M0,0C${f1(L * .25)},${f1(-L * w)} ${f1(L * .72)},${f1(-L * (w - .02))} ${f1(L)},0C${f1(L * .72)},${f1(L * (w - .02))} ${f1(L * .25)},${f1(L * w)} 0,0Z`} fill={fill ?? `url(#${id('leaf')})`} />
    <Path d={`M${f1(L * .05)},0L${f1(L * .88)},0`} stroke="#2C6424" strokeWidth={.7} opacity={.6} />
  </G>;
}
/** A sprig standing up from its stem end at the origin: mint, basil or rosemary. */
function Sprig({ id, herb = 'mint', scale = 1 }: ArtProps & { herb?: 'mint' | 'basil' | 'rosemary'; scale?: number }) {
  if (herb === 'rosemary') {
    const needles = Array.from({ length: 15 }, (_, i) => { const t = (i + 1) / 16, px = -18 * t * scale, py = -46 * t * scale, side = i % 2 ? 1 : -1; return `M${f1(px)},${f1(py)}l${f1(side * 5.5 - 1.5)},-3.5`; }).join('');
    return <G>
      <Path d={`M0,0L${f1(-18 * scale)},${f1(-46 * scale)}`} stroke="#5D5236" strokeWidth={1.4} strokeLinecap="round" />
      <Path d={needles} stroke="#4E7A48" strokeWidth={1.8} strokeLinecap="round" />
    </G>;
  }
  const leaves: [number, number, number, number][] = herb === 'basil'
    ? [[-1, -16, 17, -105], [0, -8, 20, -160], [0, -6, 19, -25]]
    : [[-2, -30, 13, -100], [-1, -27, 14, -150], [0, -26, 14, -45], [0, -15, 17, -165], [1, -14, 16, -15], [0, -2, 18, -190], [1, -1, 17, 12]];
  return <G>
    <Path d={`M0,4Q${f1(2 * scale)},${f1(-14 * scale)} ${f1(-2 * scale)},${f1(-30 * scale)}`} stroke="#4E7F2E" strokeWidth={1.6} fill="none" strokeLinecap="round" />
    {leaves.map(([dx, dy, len, angle], i) => <LeafArt key={i} id={id} x={dx * scale} y={dy * scale} len={len * scale} angle={angle} wide={herb === 'basil'} />)}
  </G>;
}

/** A cocktail pick along +x from -back to +front, with what's speared on it at the origin. */
function PickWith({ id, what, back, front }: ArtProps & { what: 'cherry' | 'olive' | 'onion'; back: number; front: number }) {
  return <G>
    <Path d={`M${f1(-back)},0L${f1(front)},0`} stroke="#B98F52" strokeWidth={2.4} strokeLinecap="round" />
    <Path d={`M${f1(-back)},-.6L${f1(front)},-.6`} stroke="#F1DDB0" strokeWidth={.7} strokeLinecap="round" />
    <Circle cx={-back} cy={0} r={3.2} fill={what === 'cherry' ? '#C9A54E' : '#C9343A'} />
    {what === 'cherry' ? <G>
      <Path d="M0,-7Q3,-16 10,-18" stroke="#4E6B2A" strokeWidth={1.3} fill="none" strokeLinecap="round" />
      <Circle r={8.5} fill={`url(#${id('cherry')})`} />
      <Ellipse cx={-3} cy={-3.4} rx={2.2} ry={1.4} fill="#FFFFFF" opacity={.6} />
    </G> : what === 'onion' ? [0, -13].map((dx) => <G key={dx}>
      <Circle cx={dx} r={6.4} fill={`url(#${id('onion')})`} />
      <Path d={`M${dx - 3},-3Q${dx},-6 ${dx + 3},-3`} stroke="#FFFFFF" strokeWidth={.8} fill="none" />
    </G>) : [0, -14].map((dx) => <G key={dx}>
      <Ellipse cx={dx} rx={8.4} ry={6.6} fill={`url(#${id('olive')})`} />
      <Circle cx={dx + 5.4} cy={0} r={2.6} fill="#D2442F" />
      <Ellipse cx={dx - 2.6} cy={-3.2} rx={2.4} ry={1.1} fill="#FFFFFF" opacity={.45} />
    </G>)}
  </G>;
}

function BerryArt({ id, kind }: ArtProps & { kind: 'strawberry' | 'raspberry' | 'blackberry' | 'blueberry' }) {
  if (kind === 'strawberry') {
    const seeds = Array.from({ length: 12 }, (_, i) => circleD(-5 + rand(i * 3 + 500) * 10, -4 + rand(i * 5 + 501) * 13 * (1 - Math.abs(rand(i * 3 + 500) - .5)), .55)).join('');
    return <G transform="rotate(-22)">
      <Path d="M0,-7C10,-9 11,3 0,13C-11,3 -10,-9 0,-7Z" fill="#D8283F" />
      <Path d={seeds} fill="#F7D46A" />
      <Ellipse cx={-3.5} cy={-2} rx={2} ry={3.4} fill="#FFFFFF" opacity={.35} />
      {[-40, 0, 40, -80, 80].map((a, i) => <LeafArt key={i} id={id} x={0} y={-7} len={7} angle={a - 90} />)}
    </G>;
  }
  if (kind === 'blueberry') return <G>{[[-5, 2], [4, -1], [-1, -6]].map(([x, y], i) => <G key={i}>
    <Circle cx={x} cy={y} r={5.4} fill="#4A5BA8" /><Circle cx={x - 2} cy={y - 1.6} r={1.4} fill="#FFFFFF" opacity={.3} />
  </G>)}</G>;
  const dark = kind === 'blackberry';
  const body = dark ? '#2B1530' : '#C42D52', bead = dark ? '#4A2650' : '#E24B6E', shine = dark ? '#9C7AA8' : '#FFC2CF';
  const one = (bx: number, by: number) => Array.from({ length: 11 }, (_, i) => { const row = Math.floor(i / 4), col = i % 4; return { x: bx - 4.5 + col * 3 + (row % 2) * 1.5, y: by - 4 + row * 3.4 }; });
  return <G>{[[-4, 1], [5, -2]].map(([bx, by], j) => <G key={j}>
    <Ellipse cx={bx} cy={by} rx={6.6} ry={7.2} fill={body} />
    <Path d={one(bx, by).map((d) => circleD(d.x, d.y, 1.8)).join('')} fill={bead} />
    <Path d={one(bx, by).map((d) => circleD(d.x - .6, d.y - .6, .5)).join('')} fill={shine} opacity={.8} />
  </G>)}</G>;
}

function BeanArt() {
  return <G>
    <Ellipse cx={0} cy={0} rx={5.4} ry={3.1} fill="#3D2416" />
    <Path d="M-4.2,0Q0,1.5 4.2,0" stroke="#160C05" strokeWidth={1.1} fill="none" />
    <Ellipse cx={-1.6} cy={-1.4} rx={2} ry={.8} fill="#8B5E3C" opacity={.7} />
  </G>;
}

/** A celery stalk or cinnamon stick standing up from the origin. */
function Stalk({ id, kind }: ArtProps & { kind: 'celery' | 'stick' }) {
  if (kind === 'stick') return <G>
    <Path d="M0,0L0,-52" stroke="#7A3F1C" strokeWidth={7} strokeLinecap="round" />
    <Path d="M-1.2,-2L-1.2,-50" stroke="#A8622F" strokeWidth={3} strokeLinecap="round" />
  </G>;
  return <G>
    <Path d="M0,0Q4,-30 2,-62" stroke="#86B04B" strokeWidth={11} strokeLinecap="round" fill="none" />
    <Path d="M0,0Q4,-30 2,-62" stroke="#B7D77C" strokeWidth={8} strokeLinecap="round" fill="none" />
    <Path d="M-2,0Q2,-30 0,-62" stroke="#E2F1C2" strokeWidth={1.2} fill="none" />
    {[[-70, 18], [-110, 16], [-35, 14], [-140, 12]].map(([a, len], j) => <LeafArt key={j} id={id} x={2} y={-62} len={len} angle={a} />)}
  </G>;
}

/** A small white dish: origin at the middle of its floor, where things sit. */
function Dish({ id }: ArtProps) {
  return <G>
    <Ellipse cx={0} cy={5.4} rx={20} ry={2} fill={`url(#${id('shadow')})`} />
    <Path d="M-18,-3L18,-3Q16,5 11,5L-11,5Q-16,5 -18,-3Z" fill={`url(#${id('ceramic')})`} stroke="#C5CCD1" strokeWidth={.6} />
    <Ellipse cx={0} cy={-3} rx={18} ry={2.6} fill="#F3F5F7" stroke="#C5CCD1" strokeWidth={.6} />
  </G>;
}

// ---------- garnish prep: cut, slapped, speared, carried to the glass ----------

export type PrepKind = 'cut' | 'slap' | 'spear' | 'dish' | 'board' | 'beans';
/** One garnish piece's prep on the bench and its trip to the glass. Times are ms within the effect. */
export type PrepItem = {
  prep: PrepKind; spot: GarnishSpot;
  /** Stage coordinates the piece is handed to the glass at (where the glass's own piece first shows). */
  hx: number; hy: number;
  /** When the glass's piece shows (ms): the carry ends here. */
  arrive: number;
  /** The prep window (ms) on the bench. */
  p0: number; p1: number;
  /** Bench x the prep happens at. */
  bx: number;
  /** Which of several same pieces this is (two slices from one fruit): later ones lie stacked on the first. */
  nth: number;
};
export type PrepPlan = { items: PrepItem[]; prepMs: number; total: number };

const BENCH_X = 322, BOARD_TOP = SURFACE_Y - 7.5;
const PREP_MS: Record<PrepKind, number> = { cut: 1700, slap: 1500, spear: 1150, dish: 650, board: 650, beans: 650 };
const CARRY = 620;

/** What each garnish piece needs doing before it goes on, by kind. */
function prepOf(s: GarnishSpot): PrepKind | null {
  switch (s.kind) {
    case 'wheel': case 'wedge': case 'slices': return 'cut';
    case 'mint': case 'herb': return 'slap';
    case 'cherry': case 'olive': case 'onion': return 'spear';
    case 'berries': return 'dish';
    case 'beans': return 'beans';
    case 'celery': case 'stick': case 'ribbon': return 'board';
    default: return null;
  }
}
const WORDS: Record<string, RegExp> = {
  wheel: /wheel|slice|round/, wedge: /wedge/, slices: /slice|wheel/, mint: /mint|sprig/, herb: /basil|rosemary|thyme|sprig|herb/,
  cherry: /cherr/, olive: /olive/, onion: /onion/, berries: /berr/, beans: /bean/, celery: /celery/, stick: /cinnamon/, ribbon: /ribbon|cucumber/,
};

/**
 * Plans the garnish beat: which pieces get prepared on the bench (those the step names, else all of them), in what
 * order, and when each is carried to the glass. `garnishAt` (ms) is when the glass's own garnish arrival starts:
 * each piece is handed over at garnishAt + its stagger.
 */
export function planGarnishPrep(spots: GarnishSpot[], text: string): PrepPlan | null {
  if (!spots.length) return null;
  const named = spots.filter((s) => WORDS[s.kind]?.test(text));
  const chosen = (named.length ? named : /garnish|serve|add|finish/.test(text) ? spots : []).filter((s) => prepOf(s));
  if (!chosen.length) return null;
  // One prep per kind (three beans share a dish), at most three preps.
  const kinds: string[] = [];
  for (const s of chosen) if (!kinds.includes(s.kind + s.fruit)) kinds.push(s.kind + s.fruit);
  const used = kinds.slice(0, 3);
  let cur = 150;
  const windows = new Map<string, [number, number]>();
  // Cutting first (the board), then picks and dishes, then the herb slapped last so it's fresh.
  const rank = (k: string) => { const s = chosen.find((c) => c.kind + c.fruit === k)!; const p = prepOf(s)!; return p === 'cut' ? 0 : p === 'slap' ? 3 : p === 'board' ? 1 : 2; };
  for (const k of used.slice().sort((a, b) => rank(a) - rank(b))) {
    const s = chosen.find((c) => c.kind + c.fruit === k)!;
    const len = PREP_MS[prepOf(s)!];
    windows.set(k, [cur, cur + len]); cur += len + 120;
  }
  const prepMs = cur;
  const garnishAt = prepMs + CARRY - 100;
  const items: PrepItem[] = [];
  const slapping = chosen.some((s) => prepOf(s) === 'slap' && windows.has(s.kind + s.fruit));
  const seen = new Map<string, number>();
  for (const s of chosen) {
    const w = windows.get(s.kind + s.fruit);
    if (!w) continue;
    const prep = prepOf(s)!;
    // A dish or pick shares the bench with the hands: it sits a little nearer the glass.
    const bx = slapping && (prep === 'dish' || prep === 'spear') ? BENCH_X - 38 : BENCH_X;
    const nth = seen.get(s.kind + s.fruit) ?? 0;
    seen.set(s.kind + s.fruit, nth + 1);
    items.push({ prep, spot: s, hx: s.x + GLASS_X, hy: s.y, arrive: garnishAt + s.delay * 1000, p0: w[0], p1: w[1], bx, nth });
  }
  const last = Math.max(...items.map((it) => it.arrive));
  return { items, prepMs: garnishAt, total: last + 260 };
}

/** The rotation (deg) the glass draws a piece with as it first shows, so the hand-over doesn't jump. */
function arrivalRot(s: GarnishSpot) {
  switch (s.kind) {
    case 'wheel': return 24;
    case 'wedge': return -18;
    case 'slices': return 20;
    case 'twist': return 14;
    case 'berries': return 14;
    default: return 0;
  }
}

/** Where a carried piece is at time ms: from its bench pose to the hand-over spot, in an arc, then fading. */
function carry(ms: number, from: Pose, it: PrepItem, toRot: number) {
  'worklet';
  const a = it.arrive;
  if (ms < a - CARRY) return from;
  const u = clamp((ms - (a - CARRY)) / CARRY), e = easeInOut(u);
  const lift = 46 * Math.sin(PI * u) * (1 - .3 * u);
  return {
    x: lerp(from.x, it.hx, e), y: lerp(from.y, it.hy, e) - lift, rot: lerp(from.rot, toRot, e),
    sx: lerp(from.sx, 1, e), sy: lerp(from.sy, 1, e), op: from.op * (1 - window01(ms, a - 10, a + 90)),
  };
}

/**
 * The garnish prepared and placed: citrus cut on a board with a knife (the slice tips over, then is lifted to the
 * rim), herbs slapped between the palms (a puff of aroma), cherries and olives speared off a dish, beans and berries
 * picked off a dish, celery lifted off the board. Each piece is carried in an arc to where the glass's own garnish
 * starts its arrival, and handed over there.
 */
export function GarnishPrep({ t, plan, sizes }: { t: SharedValue<number>; plan: PrepPlan; sizes: { wheel: number } }) {
  const reduced = useReducedMotion();
  const id = useIds();
  const fruits = useMemo(() => [...new Set(plan.items.map((it) => it.spot.fruit as PropFruit))], [plan]);
  const board = plan.items.some((it) => it.prep === 'cut' || it.prep === 'board');
  const boardSpan = useMemo(() => {
    const on = plan.items.filter((it) => it.prep === 'cut' || it.prep === 'board');
    return on.length ? [Math.min(...on.map((it) => it.p0)) - 250, Math.max(...on.map((it) => it.arrive))] : [0, 0];
  }, [plan]);
  const boardPose = () => {
    'worklet';
    const ms = t.value, [a, b] = boardSpan;
    const inU = easeOut(window01(ms, a, a + 350)), outU = easeInOut(window01(ms, b, b + 400));
    return { x: BENCH_X - 6 + 90 * (1 - inU) + 90 * outU, y: BOARD_TOP, rot: 0, sx: 1, sy: 1, op: inU };
  };
  if (reduced) return null;
  return <G>
    <PropDefs id={id} fruits={fruits.length ? fruits : ['lime']} />
    {board ? <Mover pose={boardPose}><Board id={id} /></Mover> : null}
    {plan.items.map((it, i) => <PrepPiece key={i} it={it} t={t} id={id} sizes={sizes} first={plan.items.findIndex((o) => o.p0 === it.p0) === i} onBoard={board && it.prep !== 'board'} />)}
  </G>;
}

function PrepPiece({ it, t, id, sizes, first, onBoard }: { it: PrepItem; t: SharedValue<number>; id: (n: string) => string; sizes: { wheel: number }; first: boolean; onBoard: boolean }) {
  const s = it.spot, fruit = s.fruit as PropFruit;
  const toRot = arrivalRot(s);
  const [p0, p1] = [it.p0, it.p1], L = p1 - p0, bx = it.bx;
  switch (it.prep) {
    case 'cut': {
      const r = fruit === 'pineapple' ? 15 : fruit === 'cucumber' ? 9 : 16;
      const long = fruit === 'lemon' ? 1.14 : fruit === 'cucumber' ? 2.2 : fruit === 'pineapple' ? 1.05 : 1;
      const rx = r * long, ry = fruit === 'lemon' ? r * .9 : fruit === 'cucumber' ? r * .55 : r;
      const cut = rx * .5, cutX = bx + 8 - rx + cut;
      const pieceR = s.kind === 'wedge' ? (fruit === 'pineapple' ? 19 : 15) : s.kind === 'slices' ? 15 : sizes.wheel;
      // The slice stands edge on where it was cut (sx small), then tips over flat onto the board (sy small).
      const standY = BOARD_TOP - ry, lieX = cutX - pieceR * .9 - 4 - it.nth * 5, lieY = BOARD_TOP - pieceR * .2 - it.nth * 2.4;
      const fruitPose = (cutDone: boolean) => () => {
        'worklet';
        const ms = t.value, u = (ms - p0) / L;
        if (ms < p0 || u > 1.05 || (cutDone ? u < .5 : u >= .5)) return HIDDEN;
        const roll = 1 - easeOut(clamp(u / .16)), exit = easeInOut(window01(u, .8, 1));
        return { x: bx + 8 + 70 * roll + 80 * exit, y: BOARD_TOP, rot: 0, sx: 1, sy: 1, op: 1 - window01(u, .96, 1.02) };
      };
      const knifePose = () => {
        'worklet';
        const ms = t.value, u = (ms - p0) / L;
        if (u < .12 || u > .82) return HIDDEN;
        const top = BOARD_TOP - 2 * ry - 6;
        let x = cutX - 4, y = top, rot = -6, op = 1;
        if (u < .3) { const e = easeOut(window01(u, .12, .3)); x = lerp(cutX + 50, cutX - 4, e); y = lerp(top - 50, top, e); rot = lerp(-25, -6, e); op = clamp((u - .12) / .05); }
        else if (u < .5) { const e = easeInOut(window01(u, .3, .5)); x = cutX - 4 - 14 * e; y = lerp(top, BOARD_TOP, e); rot = -6 + 6 * e; }
        else if (u < .6) { x = cutX - 18; y = BOARD_TOP; rot = 0; }
        else { const e = easeInOut(window01(u, .6, .82)); x = cutX - 18 + 60 * e; y = BOARD_TOP - 70 * e; rot = -25 * e; op = 1 - window01(u, .75, .82); }
        // The knife's edge is its origin; it slices along its own length.
        return { x: x + 8, y, rot, sx: 1, sy: 1, op };
      };
      const piecePose = () => {
        'worklet';
        const ms = t.value, u = (ms - p0) / L;
        if (ms < p0 + .5 * L) return HIDDEN;
        let from: Pose;
        if (u < .58) from = { x: cutX - 1, y: standY, rot: 0, sx: .22, sy: ry / pieceR * .95, op: 1 };
        else {
          // Tipping over: it pivots on its bottom edge and lands flat with a little bounce.
          const e = clamp((u - .58) / .14), g = e * e;
          const bounce = u > .72 ? 2.2 * Math.exp(-(u - .72) * 30) * Math.abs(Math.sin((u - .72) * 60)) : 0;
          from = { x: lerp(cutX - 1, lieX, g), y: lerp(standY, lieY, g) - bounce, rot: 0, sx: lerp(.22, 1, g), sy: lerp(ry / pieceR * .95, .24, g), op: 1 };
        }
        return carry(ms, from, it, toRot);
      };
      return <G>
        <Mover pose={fruitPose(false)}><WholeFruit id={id} fruit={fruit} r={r} /></Mover>
        <Mover pose={fruitPose(true)}><G transform={`translate(${f1(-0)} 0)`}><CutFruit id={id} fruit={fruit} r={r} cut={cut} /></G></Mover>
        <Mover pose={piecePose}>{s.kind === 'wedge' ? <Wedge id={id} fruit={fruit} r={pieceR} /> : <Wheel id={id} fruit={fruit} r={pieceR} />}</Mover>
        <Mover pose={knifePose}><Knife id={id} /></Mover>
      </G>;
    }
    case 'slap': return <SlapPrep it={it} t={t} id={id} toRot={toRot} />;
    case 'spear': {
      const what = s.kind as 'cherry' | 'olive' | 'onion';
      const dx = s.restX - (s.x - 0), dy = s.restY - s.y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
      const ang = Math.atan2(uy, ux) * 180 / PI;
      const front = 9, back = 62;
      const dishY = onBoard ? BOARD_TOP + 3 : SURFACE_Y - 2, itemY = dishY - 9;
      const dish = () => {
        'worklet';
        const ms = t.value, u = (ms - p0) / L;
        if (u < 0) return HIDDEN;
        const inU = easeOut(clamp(u / .25)), out = easeInOut(window01(ms, it.arrive - CARRY + 150, it.arrive + 250));
        return { x: bx + 4 + 80 * (1 - inU) + 90 * out, y: dishY, rot: 0, sx: 1, sy: 1, op: 1 };
      };
      const item = () => {
        'worklet';
        const ms = t.value, u = (ms - p0) / L;
        if (u < 0) return HIDDEN;
        const inU = easeOut(clamp(u / .25));
        // Sitting on the dish until the pick has run through it, then lifted off with the pick.
        const lift = easeInOut(window01(u, .66, .95)) * 22;
        const from: Pose = u >= .62 ? { x: bx + 4 - ux * lift * .2, y: itemY - lift, rot: ang, sx: 1, sy: 1, op: 1 }
          : { x: bx + 4 + 80 * (1 - inU), y: itemY, rot: ang, sx: 1, sy: 1, op: 1 };
        return carry(ms, from, it, ang);
      };
      const pick = () => {
        'worklet';
        const ms = t.value, u = (ms - p0) / L;
        if (u < .28) return HIDDEN;
        if (u < .62) {
          const e = easeOut(window01(u, .3, .62)), back2 = (front + 40) * (1 - e);
          return { x: bx + 4 - ux * back2, y: itemY - uy * back2, rot: ang, sx: 1, sy: 1, op: clamp((u - .28) / .06) };
        }
        const lift = easeInOut(window01(u, .66, .95)) * 22;
        return carry(ms, { x: bx + 4 - ux * lift * .2, y: itemY - lift, rot: ang, sx: 1, sy: 1, op: 1 }, it, ang);
      };
      return <G>
        <Mover pose={dish}><Dish id={id} /></Mover>
        <Mover pose={item}><PickWith id={id} what={what} back={0.01} front={0.01} /></Mover>
        <Mover pose={pick}><G>
          <Path d={`M${-back},0L${front},0`} stroke="#B98F52" strokeWidth={2.4} strokeLinecap="round" />
          <Path d={`M${-back},-.6L${front},-.6`} stroke="#F1DDB0" strokeWidth={.7} strokeLinecap="round" />
          <Circle cx={-back} cy={0} r={3.2} fill={what === 'cherry' ? '#C9A54E' : '#C9343A'} />
        </G></Mover>
      </G>;
    }
    case 'beans': {
      // Three beans laid on the foam from a bar spoon: it swings over the drink, tips, and they slide off one by one.
      const i = Math.max(0, Math.min(2, Math.round((s.restX - 100 + 11) / 12)));
      const a0 = it.arrive - i * 220, a2 = a0 + 440;
      const sx = 100 + GLASS_X + 4, sy = s.restY - 58;
      const spoonPose = () => {
        'worklet';
        const ms = t.value;
        if (ms < a0 - 1100 || ms > a2 + 700) return HIDDEN;
        const inU = easeOut(clamp((ms - (a0 - 1100)) / 800)), outU = easeInOut(window01(ms, a2 + 150, a2 + 650));
        const tip = easeInOut(window01(ms, a0 - 250, a2));
        return { x: sx + 90 * (1 - inU) + 90 * outU, y: sy - 40 * (1 - inU) - 40 * outU, rot: -24 * tip, sx: 1, sy: 1, op: inU * (1 - outU) };
      };
      const bean = () => {
        'worklet';
        const ms = t.value, a = it.arrive;
        if (ms < a0 - 1100 || ms > a + 90) return HIDDEN;
        const sp = spoonPose();
        const c = Math.cos(sp.rot * PI / 180), sn = Math.sin(sp.rot * PI / 180);
        const lx = -14 + i * 7, ly = -3.2 - (i === 1 ? 1.2 : 0);
        const onX = sp.x + lx * c - ly * sn, onY = sp.y + lx * sn + ly * c;
        // Slides off the bowl's tip and drops to where the glass's bean takes over.
        const u = clamp((ms - (a - 200)) / 200);
        return { x: lerp(onX, it.hx, u), y: lerp(onY, it.hy, u * u), rot: i * 40 - 30 + 40 * u, sx: 1, sy: 1, op: 1 - window01(ms, a - 10, a + 90) };
      };
      return <G>
        {i === 0 ? <Mover pose={spoonPose}>
          <Path d="M-24,-1Q-24,3 -14,3.4L-6,3.4Q0,3 2,-1Z" fill={`url(#${id('steel')})`} stroke="#7D878C" strokeWidth={.5} />
          <Path d="M2,-1L62,-12" stroke="#AEB7BC" strokeWidth={2} strokeLinecap="round" />
          <Path d="M-23,-1.2L1,-1.2" stroke="#FFFFFF" strokeWidth={.8} />
        </Mover> : null}
        <Mover pose={bean}><BeanArt /></Mover>
      </G>;
    }
    case 'dish': case 'board': {
      const flat = it.prep === 'board';
      const baseY = flat || onBoard ? BOARD_TOP + (flat ? 0 : 3) : SURFACE_Y - 2;
      const dish = () => {
        'worklet';
        const ms = t.value, u = (ms - p0) / L;
        if (u < 0 || flat) return HIDDEN;
        const inU = easeOut(clamp(u / .5)), out = easeInOut(window01(ms, it.arrive - CARRY + 150, it.arrive + 300));
        return { x: bx + 4 + 80 * (1 - inU) + 90 * out, y: baseY, rot: 0, sx: 1, sy: 1, op: 1 };
      };
      const beanIdx = s.kind === 'beans' ? Math.round(((s.restX - 100) + 11) / 12) : 0;
      const piece = () => {
        'worklet';
        const ms = t.value, u = (ms - p0) / L;
        if (u < 0) return HIDDEN;
        const inU = easeOut(clamp(u / .5));
        let from: Pose;
        if (flat) from = { x: bx + 30 * (1 - inU) - 4, y: baseY - 4, rot: s.kind === 'ribbon' ? 0 : -90, sx: 1, sy: 1, op: inU };
        else if (s.kind === 'beans') from = { x: bx - 6 + beanIdx * 6 + 80 * (1 - inU), y: baseY - 6 - (beanIdx === 1 ? 2 : 0), rot: beanIdx * 40 - 30, sx: 1, sy: 1, op: 1 };
        else from = { x: bx + 4 + 80 * (1 - inU), y: baseY - 9, rot: 0, sx: .9, sy: .9, op: 1 };
        return carry(ms, from, it, toRot);
      };
      // Small things (beans, berries) are picked up with garnish tweezers, which come in for the lift.
      const tweezers = () => {
        'worklet';
        const ms = t.value, a = it.arrive;
        if (flat || ms < a - CARRY - 220 || ms > a + 260) return HIDDEN;
        const p = piece();
        const reach = 1 - easeOut(clamp((ms - (a - CARRY - 220)) / 220)), leave = easeInOut(window01(ms, a, a + 260));
        return { x: p.x + 40 * reach + 30 * leave, y: p.y - 30 * reach - 40 * leave, rot: 0, sx: 1, sy: 1, op: (1 - reach) * (1 - leave) };
      };
      return <G>
        {first && !flat ? <Mover pose={dish}><Dish id={id} /></Mover> : null}
        {!flat ? <Mover pose={tweezers}>
          <Path d="M1,-3L22,-44L25,-43L4,-2Z M-1,-3L14,-46L17,-45L2,-2Z" fill={`url(#${id('steel')})`} stroke="#7D878C" strokeWidth={.5} />
          <Circle cx={20} cy={-46} r={3} fill="#AEB7BC" />
        </Mover> : null}
        <Mover pose={piece}>{s.kind === 'beans' ? <BeanArt /> : s.kind === 'berries' ? <BerryArt id={id} kind={s.berry ?? 'raspberry'} />
          : s.kind === 'ribbon' ? <Path d="M-26,0Q-10,-6 0,0T26,0" stroke="#CFE6A6" strokeWidth={9} fill="none" strokeLinecap="round" />
            : <Stalk id={id} kind={s.kind === 'stick' ? 'stick' : 'celery'} />}</Mover>
      </G>;
    }
  }
}


/** A herb sprig slapped between the palms to wake its aroma (a puff of scent at the slap), then carried to the glass. */
function SlapPrep({ it, t, id, toRot }: { it: PrepItem; t: SharedValue<number>; id: (n: string) => string; toRot: number }) {
  const s = it.spot, p0 = it.p0, L = it.p1 - it.p0, bx = it.bx;
  const herb = s.kind === 'mint' ? 'mint' : s.herb === 'basil' ? 'basil' : 'rosemary';
  const palmY = 206, contact = .42;
  const lower = () => {
    'worklet';
    const ms = t.value, u = (ms - p0) / L;
    if (u < 0) return HIDDEN;
    const inU = easeOut(clamp(u / .2)), out = easeInOut(window01(ms, it.arrive - CARRY + 120, it.arrive + 200));
    const hit = u > contact ? 3 * Math.exp(-(u - contact) * 28) * Math.cos((u - contact) * 70) : 0;
    return { x: bx + 4 + 80 * (1 - inU) + 90 * out, y: palmY + hit, rot: 0, sx: 1, sy: 1, op: 1 };
  };
  const upper = () => {
    'worklet';
    const ms = t.value, u = (ms - p0) / L;
    if (u < .22 || u > .8) return HIDDEN;
    let x = bx + 6, y = palmY - 10;
    if (u < contact) { const e = window01(u, .22, contact); x = lerp(bx + 60, bx + 6, easeOut(e)); y = lerp(palmY - 70, palmY - 10, e * e); }
    else if (u > .5) { const e = easeInOut(window01(u, .5, .8)); x = bx + 6 + 70 * e; y = palmY - 10 - 70 * e; }
    return { x, y, rot: 180, sx: -1, sy: 1, op: 1 - window01(u, .72, .8) };
  };
  const sprig = () => {
    'worklet';
    const ms = t.value, u = (ms - p0) / L;
    if (u < 0) return HIDDEN;
    const inU = easeOut(clamp(u / .2));
    const squash = u > contact - .02 && u < .5 ? .55 + .45 * clamp((u - contact) / .08) : 1;
    const from: Pose = { x: bx + 16 + 80 * (1 - inU), y: palmY - 6, rot: -90, sx: 1, sy: squash, op: 1 };
    return carry(ms, from, it, toRot);
  };
  // The aroma: a puff of fine droplets and scent bursting out at the slap, drifting up as it fades.
  const tc = p0 + contact * L;
  const puff = useAnimatedProps(() => {
    const age = (t.value - tc) / 1000;
    if (age <= 0 || age > 1.1) return { d: NOTHING, opacity: 0 };
    let d = '';
    for (let i = 0; i < 22; i++) {
      const a = PI + PI * rand(i * 7 + 40) * (rand(i + 41) > .3 ? 1 : -1), sp = 60 + 90 * rand(i * 3 + 42), lam = 5;
      const e = (1 - Math.exp(-lam * age)) / lam;
      const x = bx + 2 + (rand(i + 43) - .5) * 26 + Math.cos(a) * sp * e, y = palmY - 8 + Math.sin(a) * sp * e * .7 - 18 * age;
      const rr = .7 + 1.2 * rand(i + 44) + age * 1.4;
      d += `M${wf(x - rr)},${wf(y)}a${wf(rr)},${wf(rr)} 0 1,0 ${wf(rr * 2)},0a${wf(rr)},${wf(rr)} 0 1,0 ${wf(-rr * 2)},0`;
    }
    return { d, opacity: .75 * (1 - age / 1.1) };
  });
  return <G>
    <Mover pose={lower}><Palm id={id} /></Mover>
    <Mover pose={sprig}><Sprig id={id} herb={herb} scale={.95} /></Mover>
    <Mover pose={upper}><Palm id={id} /></Mover>
    <AnimatedPath animatedProps={puff} fill={herb === 'rosemary' ? '#D9E4D0' : '#CFEBC2'} />
  </G>;
}

// ---------- ice: a scoop of cubes, or one big cube on tongs ----------

/**
 * Ice going into a glass or tool: a steel scoop heaped with cubes swings in over the mouth and tips them in (the
 * vessel's own cubes take over as they fall), or tongs lower one big cube and let go. `x`/`top`: the mouth (stage).
 * `at` [start, end] ms: when the cubes leave.
 */
export function IceScoop({ t, duration, x, top, big, crushed, at, side = 1 }: { t: SharedValue<number>; duration: number; x: number; top: number; big: boolean; crushed: boolean; at: [number, number]; side?: 1 | -1 }) {
const reduced = useReducedMotion();
const id = useIds();
const [a0, a1] = at;
const scoop = () => {
  'worklet';
  const ms = t.value;
  if (ms > duration) return HIDDEN;
  const inU = easeOut(clamp((ms - a0 + 520) / 520)), outU = easeInOut(window01(ms, a1, a1 + 500));
  // Tipping as the cubes go: mouth down toward the glass.
  const tip = easeInOut(window01(ms, a0 - 160, a0 + (a1 - a0) * .5));
  return { x: x + side * (30 + 70 * (1 - inU) + 80 * outU), y: top - 34 - 40 * (1 - inU) - 50 * outU, rot: side * (-78 * tip + 6), sx: side, sy: 1, op: inU * (1 - outU) };
};
// The cubes still heaped in the scoop: fewer as they pour out.
const heap = useAnimatedProps(() => {
  const ms = t.value, left = 1 - clamp((ms - a0) / Math.max(1, a1 - a0));
  if (left <= .02) return { d: NOTHING };
  let d = '';
  const n = Math.ceil(left * 5);
  for (let i = 0; i < n; i++) {
    const cx = -26 + i * 8 - (i % 2) * 2, cy = -7 - (i % 2) * 5, s = crushed ? 3 : 5;
    const rr = (i * 37) % 30 - 15;
    const c = Math.cos(rr * PI / 180) * s, sn = Math.sin(rr * PI / 180) * s;
    d += `M${wf(cx - c + sn)},${wf(cy - sn - c)}L${wf(cx + c + sn)},${wf(cy + sn - c)}L${wf(cx + c - sn)},${wf(cy + sn + c)}L${wf(cx - c - sn)},${wf(cy - sn + c)}Z`;
  }
  return { d };
});
const tongs = () => {
  'worklet';
  const ms = t.value;
  const inU = easeOut(clamp((ms - a0 + 700) / 700)), outU = easeInOut(window01(ms, a0 + 120, a0 + 700));
  return { x, y: top - 64 - 70 * (1 - inU) - 80 * outU, rot: 0, sx: 1, sy: 1, op: inU * (1 - outU) };
};
const held = () => {
  'worklet';
  const ms = t.value;
  if (ms > a0 + 40) return HIDDEN;
  const inU = easeOut(clamp((ms - a0 + 700) / 700));
  // Held where the glass's own big cube starts its drop (its centre, 68 above the rim), then let go.
  return { x, y: top - 68 - 70 * (1 - inU), rot: -5, sx: 1, sy: 1, op: inU };
};
const open = () => {
  'worklet';
  const o = clamp((t.value - a0 + 60) / 120);
  return { x: 0, y: 0, rot: 8 * o, sx: 1, sy: 1, op: 1 };
};
if (reduced) return null;
if (big) return <G>
  <PropDefs id={id} fruits={[]} />
  <Mover pose={held}>
    <Rect x={-21} y={-21} width={42} height={42} rx={6} fill={`url(#${id('ice')})`} stroke="#FFFFFF" strokeWidth={1.1} />
    <Rect x={-15} y={-15} width={30} height={30} rx={4} fill="none" stroke="#FFFFFF" strokeOpacity={.6} strokeWidth={.9} />
    <Path d="M-15,-17L8,-17" stroke="#FFFFFF" strokeWidth={2.2} strokeLinecap="round" />
  </Mover>
  <Mover pose={tongs}>
    <G><Mover pose={open}><Path d="M-2,-60L-25,-2L-21,0L1,-58Z" fill={`url(#${id('steel')})`} stroke="#7D878C" strokeWidth={.5} /></Mover></G>
    <Path d="M2,-60L25,-2L21,0L-1,-58Z" fill={`url(#${id('steel')})`} stroke="#7D878C" strokeWidth={.5} />
    <Circle cx={0} cy={-60} r={3} fill="#9AA4A9" />
  </Mover>
</G>;
return <G>
  <PropDefs id={id} fruits={[]} />
  <Mover pose={scoop}>
    <Path d="M-34,-12Q-36,2 -24,4L4,4Q8,4 8,-2L8,-12Z" fill={`url(#${id('steel')})`} stroke="#7D878C" strokeWidth={.6} />
    <AnimatedPath animatedProps={heap} fill={`url(#${id('ice')})`} stroke="#FFFFFF" strokeWidth={.8} />
    <Path d="M-34,-12L8,-12" stroke="#FFFFFF" strokeWidth={1} />
    <Path d="M8,-6L30,-6" stroke="#2A2420" strokeWidth={5} strokeLinecap="round" />
  </Mover>
</G>;
}

// ---------- egg: cracked on the tin's edge, the white let fall in ----------

/**
 * An egg tapped on the rim of the tin (`x`, `top`), cracked open over it: the white slides out in a thick, glossy
 * rope into the tin while the yolk stays cupped in a half shell, then the shells are taken away. `flow` [start, end]
 * ms: when the white falls (the pour itself is hidden; this shows it).
 */
export function EggCrack({ t, duration, x, top, flow }: { t: SharedValue<number>; duration: number; x: number; top: number; flow: [number, number] }) {
  const reduced = useReducedMotion();
  const id = useIds();
  const [f0, f1e] = flow;
  const tap = Math.max(250, f0 - 650);
  const hx = x + 6, hy = top - 26;
  const whole = () => {
    'worklet';
    const ms = t.value;
    if (ms > f0 - 60) return HIDDEN;
    const inU = easeOut(clamp(ms / Math.max(1, tap - 120)));
    // Swung in, then a sharp tap on the rim, and lifted over the middle.
    let x0 = lerp(x - 30, x + 30, inU), y0 = lerp(top - 110, top - 8, inU), rot = -30 * (1 - inU);
    if (ms > tap - 120 && ms < tap + 80) { const k = (ms - tap + 120) / 200; x0 = x + 30 - 6 * Math.sin(PI * k); y0 = top - 8 + 4 * Math.sin(PI * k); }
    if (ms >= tap + 80) { const e = easeInOut(window01(ms, tap + 80, f0 - 60)); x0 = lerp(x + 30, hx, e); y0 = lerp(top - 8, hy, e); rot = -90 * e; }
    return { x: x0, y: y0, rot, sx: 1, sy: 1, op: clamp(ms / 120) };
  };
  const crack = () => {
    'worklet';
    const ms = t.value;
    return { x: 0, y: 0, rot: 0, sx: 1, sy: 1, op: ms > tap ? 1 : 0 };
  };
  const half = (side: -1 | 1) => () => {
    'worklet';
    const ms = t.value;
    if (ms < f0 - 60) return HIDDEN;
    const open = easeOut(clamp((ms - f0 + 60) / 260));
    const leave = easeInOut(window01(ms, f1e + 150, f1e + 650));
    return { x: hx + side * (3 + 9 * open) - 50 * leave, y: hy - 4 * open - 70 * leave, rot: side * (10 + 50 * open) + (side === 1 ? 180 : 0), sx: 1, sy: 1, op: 1 - window01(ms, f1e + 500, f1e + 650) };
  };
  // The white: a viscous rope from the shells to the tin, thinning as it runs out, with a glossy highlight.
  const white = useAnimatedProps(() => {
    const ms = t.value;
    if (ms < f0 || ms > f1e + 450) return { d: NOTHING, opacity: 0 };
    const head = Math.min(1, (ms - f0) / 260), tail = clamp((ms - f1e) / 450);
    const y0 = hy + 6 + (top + 26 - hy - 6) * tail, y1 = hy + 6 + (top + 26 - hy - 6) * head;
    const w = 4.4 * (1 - .55 * clamp((ms - f0) / Math.max(1, f1e - f0)));
    const sway = 1.6 * Math.sin(ms / 140);
    const mid = (y0 + y1) / 2;
    const d = `M${wf(hx - w)},${wf(y0)}Q${wf(hx - w * .5 + sway)},${wf(mid)} ${wf(hx - w * 1.4)},${wf(y1)}A${wf(w * 1.4)},${wf(w * 1.4)} 0 0,0 ${wf(hx + w * 1.4)},${wf(y1)}Q${wf(hx + w * .5 + sway)},${wf(mid)} ${wf(hx + w)},${wf(y0)}Z`;
    return { d, opacity: .92 };
  });
  if (reduced) return null;
  const shell = (yolk: boolean) => <G>
    <Path d="M-9,0A9,11 0 0,0 9,0L6,-1.6L3,.8L0,-1.8L-3,.6L-6,-1.6Z" fill={`url(#${id('egg')})`} />
    <Ellipse cx={0} cy={0} rx={8.6} ry={2} fill="#FFF8EE" />
    {yolk ? <Circle cx={0} cy={-.4} r={4.6} fill="#F6B21C" /> : null}
    {yolk ? <Circle cx={-1.4} cy={-1.8} r={1.3} fill="#FFE08A" /> : null}
  </G>;
  return <G>
    <PropDefs id={id} fruits={[]} />
    <AnimatedPath animatedProps={white} fill="#F6F3DE" fillOpacity={.85} stroke="#FFFFFF" strokeWidth={.9} />
    <Mover pose={whole}>
      <Ellipse cx={0} cy={0} rx={9} ry={11.5} fill={`url(#${id('egg')})`} />
      <Ellipse cx={-3} cy={-5} rx={2.4} ry={3.4} fill="#FFFFFF" opacity={.5} />
      <Mover pose={crack}><Path d="M-8.8,2L-5,-.6L-2.4,2.4L.6,-.8L3,2L6,-.4L8.8,1.6" stroke="#8E6E4C" strokeWidth={.8} fill="none" /></Mover>
    </Mover>
    <Mover pose={half(-1)}>{shell(true)}</Mover>
    <Mover pose={half(1)}>{shell(false)}</Mover>
  </G>;
}

/** A whole fruit prop placed by a pose worklet (origin: where it touches the bench), for other effects to roll in. */
export function FruitProp({ pose, fruit, r }: { pose: () => Pose; fruit: PropFruit; r: number }) {
  const id = useIds();
  return <G>
    <PropDefs id={id} fruits={[fruit]} />
    <Mover pose={pose}><WholeFruit id={id} fruit={fruit} r={r} /></Mover>
  </G>;
}
export type { Pose as PropPose };

// ---------- a sugar cube, dropped in and soaked with bitters ----------

/**
 * A white sugar cube dropped into the glass: it falls past the rim, lands on the floor with a little bounce and tumble,
 * then turns rusty brown from the top down as the bitters (`soak` [start, end] ms) soak into it.
 */
export function SugarCube({ t, x, rim, floor, soak }: { t: SharedValue<number>; x: number; rim: number; floor: number; soak: [number, number] }) {
  const reduced = useReducedMotion();
  const S = 13;
  const pose = () => {
    'worklet';
    const ms = reduced ? 5000 : t.value;
    const sec = ms / 1000, y0 = rim - 30, rest = floor - S / 2;
    const hitT = Math.sqrt(2 * (rest - y0) / 1300);
    let y: number, rot: number;
    if (sec < hitT) { y = y0 + .5 * 1300 * sec * sec; rot = 50 * sec / hitT; }
    else {
      const u = sec - hitT, v = 1300 * hitT * .22;
      const up = Math.max(0, v * u - .5 * 1300 * u * u);
      y = rest - up; rot = 50 + 40 * clamp(u / .25);
    }
    // Settles flat on a face.
    return { x: x - 6, y, rot: sec > hitT + .3 ? 90 : rot, sx: 1, sy: 1, op: clamp(ms / 80) };
  };
  const stain = () => {
    'worklet';
    const u = reduced ? 1 : clamp((t.value - soak[0]) / Math.max(1, soak[1] - soak[0] + 500));
    return { x: 0, y: 0, rot: 0, sx: 1, sy: 1, op: .15 + .8 * u };
  };
  return <Mover pose={pose}>
    <Rect x={-S / 2} y={-S / 2} width={S} height={S} rx={1.2} fill="#FBF8F1" stroke="#DCD3C2" strokeWidth={.6} />
    <Mover pose={stain}><Rect x={-S / 2} y={-S / 2} width={S} height={S} rx={1.2} fill="#9A4A2A" /></Mover>
    <Path d={`M${-S / 2 + 1.2},${-S / 2 + 1.2}L${S / 2 - 2},${-S / 2 + 1.2}`} stroke="#FFFFFF" strokeWidth={.9} strokeLinecap="round" />
  </Mover>;
}
