import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop, Text as SvgText, TextPath } from 'react-native-svg';
import { fonts } from '../theme';

/**
 * Die-cut stickers: a real shape (burst, seal, heart, ticket, cloud…) with a thick white cut line around it, a
 * gradient fill, and its words (and a mark) on top. Stored as a `label` sticker whose style is the art id and whose
 * value is its words, so versions without the art still show the words as a label.
 */
type Shape = 'burst' | 'circle' | 'heart' | 'bubble' | 'seal' | 'ticket' | 'capsule' | 'arch' | 'cloud' | 'star' | 'ribbon' | 'hexagon' | 'flower' | 'drop' | 'blob' | 'sun';
type Art = { id: string; text: string; shape: Shape; colors: [string, string]; ink: string; w: number; h: number; emoji?: string; mark?: string; arc?: boolean; size?: number };

/**
 * Plain, warm, family-friendly words (no drinking references) set in clean type on grown-up colours: ink, cream,
 * red, cobalt, acid, gold. Short and understated rather than jokey.
 */
export const STICKER_ART: Art[] = [
  { id: 'art-new', text: 'new', shape: 'burst', colors: ['#141413', '#2A2A27'], ink: '#D7FF3A', w: 160, h: 160, size: 34 },
  { id: 'art-thankyou', text: 'thank\nyou', shape: 'heart', colors: ['#E0283E', '#9E1426'], ink: '#FFF4E6', w: 170, h: 156, size: 24 },
  { id: 'art-onmyway', text: 'on my way', shape: 'bubble', colors: ['#FFFFFF', '#F2F2EE'], ink: '#141413', w: 196, h: 120, size: 24 },
  { id: 'art-weekend', text: 'WEEKEND', shape: 'capsule', colors: ['#D7FF3A', '#B5F01E'], ink: '#141413', w: 200, h: 80, size: 24 },
  { id: 'art-goodmorning', text: 'good\nmorning', shape: 'arch', colors: ['#3557FF', '#1F33C9'], ink: '#F7F1E3', w: 150, h: 184, size: 24 },
  { id: 'art-missyou', text: 'miss you', shape: 'cloud', colors: ['#E6E0FF', '#C9BEFF'], ink: '#1F1A4D', w: 196, h: 128, size: 24 },
  { id: 'art-encore', text: 'ENCORE', shape: 'star', colors: ['#141413', '#2A2A27'], ink: '#F3D58A', w: 196, h: 188, size: 19 },
  { id: 'art-welcome', text: 'WELCOME', shape: 'ribbon', colors: ['#E0283E', '#9E1426'], ink: '#FFF4E6', w: 236, h: 84, size: 24 },
  { id: 'art-drink2', text: 'DRINK2 · DRINK2 · DRINK2 · DRINK2 ·', mark: 'd2', shape: 'circle', arc: true, colors: ['#141413', '#2A2A27'], ink: '#FFFFFF', w: 160, h: 160 },
  { id: 'art-yes', text: 'yes', shape: 'hexagon', colors: ['#E39A3B', '#A65A12'], ink: '#FFF4E6', w: 156, h: 146, size: 36 },
  { id: 'art-birthday', text: 'happy\nbirthday', shape: 'flower', colors: ['#FF7A2F', '#F04E14'], ink: '#FFF4E6', w: 176, h: 176, size: 21 },
  { id: 'art-fresh', text: 'fresh', shape: 'drop', colors: ['#CFEFFF', '#7CC3F2'], ink: '#0B2E4A', w: 160, h: 196, size: 24 },
  { id: 'art-seeyousoon', text: 'SEE YOU SOON · SEE YOU SOON ·', mark: '→', shape: 'circle', arc: true, colors: ['#5F6B2E', '#3D461C'], ink: '#F3EBC8', w: 160, h: 160 },
  { id: 'art-wow', text: 'wow', shape: 'blob', colors: ['#141413', '#2A2A27'], ink: '#FF6BD6', w: 172, h: 164, size: 40 },
  { id: 'art-goldenhour', text: 'GOLDEN\nHOUR', shape: 'sun', colors: ['#FFC94A', '#F08A24'], ink: '#3A1E00', w: 180, h: 180, size: 20 },
  { id: 'art-party', text: 'party', shape: 'burst', colors: ['#E0283E', '#9E1426'], ink: '#FFF4E6', w: 166, h: 166, size: 32 },
  { id: 'art-tonight', text: 'TONIGHT', shape: 'ribbon', colors: ['#141413', '#2A2A27'], ink: '#F3D58A', w: 236, h: 84, size: 23 },
  { id: 'art-seeyouthere', text: 'see you there?', shape: 'bubble', colors: ['#D7FF3A', '#B5F01E'], ink: '#141413', w: 210, h: 120, size: 22 },
];
const BY_ID = new Map(STICKER_ART.map((art) => [art.id, art]));
export const isStickerArt = (style: string) => BY_ID.has(style);
/** The plain words a sticker is saved with (and read out as): no ring repeats or line breaks. */
export const stickerArtWords = (art: Art) => art.text.split(' · ')[0].replace(/\n/g, ' ').replace(/ ·$/, '');

/** How much of each shape's width is safe for words (its narrowest part across the text band). */
const TEXT_WIDTH: Record<Shape, number> = {
  burst: .6, circle: .66, heart: .56, bubble: .84, seal: .68, ticket: .74, capsule: .76, arch: .8, cloud: .6, star: .4,
  ribbon: .64, hexagon: .68, flower: .6, drop: .7, blob: .64, sun: .58,
};
/**
 * The words' size and line height, worked out so every line fits the shape with room to spare: a generous
 * per-character width for Manrope ExtraBold (wider than it really is) plus the tracking, and line height with
 * headroom for ascenders and descenders, so nothing is ever cut off or ellipsised on either platform.
 */
function fitWords(art: Art, height: number) {
  const lines = art.text.split('\n');
  const longest = Math.max(...lines.map((line) => line.length));
  const width = art.w * TEXT_WIDTH[art.shape];
  const byWidth = (width - 8 - longest * 1) / (longest * .7);
  const byHeight = height / (lines.length * 1.32);
  const size = Math.floor(Math.min(art.size ?? 24, byWidth, byHeight));
  return { lines: lines.length, size, lineHeight: Math.ceil(size * 1.3), width };
}

const CUT = 12; // the white cut line, drawn centred on the edge so half of it shows outside the shape
const PAD = CUT / 2 + 2;

const polygon = (points: [number, number][]) => `M${points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}Z`;
const radial = (cx: number, cy: number, rx: number, ry: number, steps: number, radius: (angle: number, index: number) => number) =>
  polygon(Array.from({ length: steps }, (_, i) => { const a = (i / steps) * Math.PI * 2 - Math.PI / 2; const r = radius(a, i); return [cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]; }));
const circle = (cx: number, cy: number, r: number) => `M${cx - r},${cy}a${r},${r} 0 1,0 ${r * 2},0a${r},${r} 0 1,0 ${-r * 2},0Z`;

/** The shape's outline as one or more paths in a w×h box. */
function paths(shape: Shape, w: number, h: number): string[] {
  const cx = w / 2; const cy = h / 2; const rx = w / 2; const ry = h / 2;
  switch (shape) {
    case 'burst': return [radial(cx, cy, rx, ry, 32, (_a, i) => i % 2 ? .8 : 1)];
    case 'sun': return [radial(cx, cy, rx, ry, 24, (_a, i) => i % 2 ? .66 : 1), circle(cx, cy, Math.min(rx, ry) * .64)];
    case 'star': return [radial(cx, cy * 1.06, rx, ry * 1.02, 10, (_a, i) => i % 2 ? .52 : 1)];
    case 'seal': return [radial(cx, cy, rx, ry, 144, (a) => .92 + .08 * Math.cos(a * 18))];
    case 'flower': return [radial(cx, cy, rx, ry, 160, (a) => .78 + .22 * Math.abs(Math.cos(a * 4)))];
    case 'blob': return [radial(cx, cy, rx, ry, 120, (a) => .88 + .07 * Math.sin(a * 3 + .6) + .05 * Math.cos(a * 5))];
    case 'hexagon': return [radial(cx, cy, rx, ry, 6, () => 1)];
    case 'circle': return [circle(cx, cy, Math.min(rx, ry))];
    case 'capsule': return [`M${h / 2},0H${w - h / 2}A${h / 2},${h / 2} 0 0,1 ${w - h / 2},${h}H${h / 2}A${h / 2},${h / 2} 0 0,1 ${h / 2},0Z`];
    case 'arch': return [`M0,${w / 2}A${w / 2},${w / 2} 0 0,1 ${w},${w / 2}V${h - 16}Q${w},${h} ${w - 16},${h}H16Q0,${h} 0,${h - 16}Z`];
    case 'heart': return [`M${cx},${h}C${w * .2},${h * .72} 0,${h * .5} 0,${h * .28}C0,${h * .1} ${w * .14},0 ${w * .28},0C${w * .4},0 ${cx},${h * .1} ${cx},${h * .2}C${cx},${h * .1} ${w * .6},0 ${w * .72},0C${w * .86},0 ${w},${h * .1} ${w},${h * .28}C${w},${h * .5} ${w * .8},${h * .72} ${cx},${h}Z`];
    case 'drop': return [`M${cx},0C${w * .62},${h * .2} ${w},${h * .44} ${w},${h * .66}A${rx},${rx} 0 0,1 0,${h * .66}C0,${h * .44} ${w * .38},${h * .2} ${cx},0Z`];
    case 'bubble': { const b = h - 22; return [`M22,0H${w - 22}Q${w},0 ${w},22V${b - 22}Q${w},${b} ${w - 22},${b}H64L36,${h}L42,${b}H22Q0,${b} 0,${b - 22}V22Q0,0 22,0Z`]; }
    case 'ticket': { const n = 14; return [`M10,0H${w - 10}Q${w},0 ${w},10V${cy - n}A${n},${n} 0 0,0 ${w},${cy + n}V${h - 10}Q${w},${h} ${w - 10},${h}H10Q0,${h} 0,${h - 10}V${cy + n}A${n},${n} 0 0,0 0,${cy - n}V10Q0,0 10,0Z`]; }
    case 'cloud': return [circle(w * .3, h * .58, h * .3), circle(w * .52, h * .4, h * .36), circle(w * .74, h * .58, h * .28), `M${w * .26},${h * .88}H${w * .78}V${h * .58}H${w * .26}Z`];
    case 'ribbon': { const t = 26; const f = 12; return [
      polygon([[0, f], [t + f, f], [t + f, h], [0, h], [t * .55, (f + h) / 2]]),
      polygon([[w, f], [w - t - f, f], [w - t - f, h], [w, h], [w - t * .55, (f + h) / 2]]),
      `M${t},0H${w - t}V${h - f}H${t}Z`,
    ]; }
  }
}

/** One die-cut sticker at its natural size. Unknown ids render nothing (callers check `isStickerArt`). */
export function StickerArt({ id }: { id: string }) {
  const art = BY_ID.get(id);
  if (!art) return null;
  const { w, h } = art;
  const parts = paths(art.shape, w, h);
  const gradient = `g-${art.id}`;
  const words = art.text;
  const ring = Math.min(w, h) / 2 - 20;
  const ringPath = `M${w / 2 - ring},${h / 2}a${ring},${ring} 0 1,1 ${ring * 2},0a${ring},${ring} 0 1,1 ${-ring * 2},0`;
  // Bubbles and ribbons have their middle away from the box's middle.
  const textTop = art.shape === 'bubble' ? 0 : art.shape === 'ribbon' ? 0 : art.shape === 'arch' ? h * .18 : art.shape === 'drop' ? h * .42 : art.shape === 'cloud' ? h * .12 : 0;
  const textBottom = art.shape === 'bubble' ? 22 : art.shape === 'ribbon' ? 12 : art.shape === 'star' ? -8 : 0;
  const fit = fitWords(art, h - textTop - textBottom - (art.emoji ? 40 : 0) - 8);
  return <View style={{ width: w + PAD * 2, height: h + PAD * 2 }}>
    <Svg height={h + PAD * 2} viewBox={`${-PAD} ${-PAD} ${w + PAD * 2} ${h + PAD * 2}`} width={w + PAD * 2}>
      <Defs>
        <LinearGradient gradientUnits="userSpaceOnUse" id={gradient} x1="0" x2={w} y1="0" y2={h}>
          <Stop offset="0" stopColor={art.colors[0]} /><Stop offset="1" stopColor={art.colors[1]} />
        </LinearGradient>
      </Defs>
      {parts.map((d, i) => <Path d={d} fill="#FFFFFF" key={`cut-${i}`} stroke="#FFFFFF" strokeLinejoin="round" strokeWidth={CUT} />)}
      {parts.map((d, i) => <Path d={d} fill={art.shape === 'sun' && i === 0 ? art.colors[1] : `url(#${gradient})`} key={`fill-${i}`} />)}
      {art.shape === 'circle' || art.shape === 'seal' ? <Circle cx={w / 2} cy={h / 2} fill="none" r={Math.min(w, h) / 2 - 7} stroke={art.ink} strokeOpacity={.35} strokeWidth={1.5} /> : null}
      {art.arc ? <>
        <Path d={ringPath} fill="none" id={`ring-${art.id}`} />
        <SvgText fill={art.ink} fontFamily={fonts.extraBold} fontSize={13} letterSpacing={1.6}>
          <TextPath href={`#ring-${art.id}`} startOffset="0">{words}</TextPath>
        </SvgText>
      </> : null}
    </Svg>
    <View pointerEvents="none" style={[s.content, { top: PAD + textTop, bottom: PAD + textBottom, left: PAD + (w - fit.width) / 2, right: PAD + (w - fit.width) / 2 }]}>
      {art.emoji ? <Text allowFontScaling={false} style={[s.emoji, art.arc && s.emojiBig]}>{art.emoji}</Text> : null}
      {art.mark ? <Text allowFontScaling={false} style={[s.mark, { color: art.ink }]}>{art.mark}</Text> : null}
      {!art.arc ? <Text adjustsFontSizeToFit allowFontScaling={false} minimumFontScale={.6} numberOfLines={fit.lines} style={[s.words, { color: art.ink, fontSize: fit.size, lineHeight: fit.lineHeight }]}>{words}</Text> : null}
    </View>
  </View>;
}

const s = StyleSheet.create({
  content: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 30, lineHeight: 36, textAlign: 'center' },
  emojiBig: { fontSize: 52, lineHeight: 60 },
  // A little side padding so the last letter's tracking and overhang never touch the edge of the box.
  words: { fontFamily: fonts.extraBold, textAlign: 'center', letterSpacing: 1, paddingHorizontal: 4 },
  mark: { fontFamily: fonts.extraBold, fontSize: 40, lineHeight: 46, textAlign: 'center', letterSpacing: -1 },
});
