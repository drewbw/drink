import { VEnergyCan } from './VEnergyCan';
import { memo, useId } from 'react';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

type BottleProps = { itemKey: string; tint: string; height?: number };

/** Small, static vector artwork. A full shelf has no timers, image requests or animation loops. */
export const BottleArtwork = memo(function BottleArtwork({ itemKey, tint, height = 100 }: BottleProps) {
  const id = useId().replace(/:/g, '');
  const wine = /wine|prosecco|champagne|vermouth/.test(itemKey);
  const can = /beer|cider|seltzer|coke|red-bull|v-energy|soda|lemonade|ginger-ale/.test(itemKey);
  const dark = /whiskey|bourbon|scotch|brandy|dark-rum|spiced-rum|coffee|campari/.test(itemKey);
  const gin = /gin|elderflower/.test(itemKey);
  const soft = itemKey === 'soft';
  const canColor = itemKey === 'coke' ? '#D91C2B' : itemKey === 'lemonade' ? '#27984B' : null;
  const silhouette = wine
    ? 'M40 12H56V40C56 49 68 53 68 67V119Q68 124 62 124H34Q28 124 28 119V67C28 53 40 49 40 40Z'
    : dark
      ? 'M39 19H57V42C57 49 75 49 75 61V116Q75 124 66 124H30Q21 124 21 116V61C21 49 39 49 39 42Z'
      : 'M39 17H57V42C57 48 68 50 70 63L72 113Q73 124 62 124H34Q23 124 24 113L26 63C28 50 39 48 39 42Z';
  const body = `body${id}`, fill = `fill${id}`, clip = `clip${id}`;
  if (itemKey === 'v-energy' || itemKey === 'v-blue') return <VEnergyCan blue={itemKey === 'v-blue'} height={height} />;
  return <Svg width={height * .72} height={height} viewBox="0 0 96 140" accessible={false}>
    <Defs>
      <LinearGradient id={body} x1="0" y1="0" x2="1" y2="0"><Stop stopColor={gin ? '#7C9F82' : '#CACBC3'} /><Stop offset={0.22} stopColor={gin ? '#E2ECE0' : '#FBFAF4'} /><Stop offset={0.7} stopColor={gin ? '#A5BCA5' : '#E8E7DD'} /><Stop offset="1" stopColor={gin ? '#6F9174' : '#B5B7AD'} /></LinearGradient>
      <LinearGradient id={fill} x1="0" y1="0" x2="1" y2={0.25}><Stop stopColor={tint} stopOpacity=".7" /><Stop offset={0.45} stopColor={tint} /><Stop offset="1" stopColor={tint} stopOpacity=".72" /></LinearGradient>
      <ClipPath id={clip}><Path d={silhouette} /></ClipPath>
    </Defs>
    <Ellipse cx="48" cy="130" rx={can ? 24 : 29} ry="4" fill="#25241E" opacity=".09" />
    {soft ? <G>
      <Path d="M25 48H73L66 121Q48 128 30 121Z" fill="#E6F0D7" stroke="#AEC38E" strokeWidth="1.2" />
      <Path d="M28 65H70L64 118Q48 123 32 118Z" fill="#CEE29D" />
      <Path d="M56 64L67 24" stroke="#5C7243" strokeWidth="3" strokeLinecap="round" />
      <Circle cx="31" cy="52" r="15" fill="#B7D37E" stroke="#779B4F" strokeWidth="2" /><Circle cx="31" cy="52" r="10" fill="#EEF4C4" /><Path d="M31 42V62M21 52H41M24 45L38 59M24 59L38 45" stroke="#B0CC75" strokeWidth="1.4" />
      <Rect x="39" y="73" width="17" height="18" rx="4" fill="white" opacity=".6" transform="rotate(15 47 82)" />
    </G> : can ? <G>
      <Rect x="25" y="31" width="46" height="94" rx="11" fill={canColor ?? `url(#${body})`} stroke="#C0C2B9" strokeWidth=".8" />
      <Rect x="26" y="42" width="44" height="72" rx="4" fill={canColor ?? `url(#${fill})`} />
      <Ellipse cx="48" cy="34" rx="20" ry="4" fill="#E9E9E2" stroke="#AFB2A8" strokeWidth="1" /><Ellipse cx="48" cy="34" rx="6" ry="2" fill="#ABB0A4" />
      <Path d="M33 48V108" stroke="white" strokeOpacity=".5" strokeWidth="3" strokeLinecap="round" />
      {canColor ? itemKey === 'coke' ? <G fill="none" stroke="#FFFFFF" strokeLinecap="round"><Path d="M32 84Q42 68 51 75T65 67M30 92Q49 79 67 85" strokeWidth="2.7" /><Path d="M35 61H60" strokeWidth="1.3" /></G> : <G><Circle cx="48" cy="78" r="13" fill="#E6EB89" /><Circle cx="48" cy="78" r="9" fill="#F8F5CB" /><Path d="M48 69V87M39 78H57M42 72L54 84M42 84L54 72" stroke="#99B34A" strokeWidth="1.2" /></G> : <G><Path d="M27 64L69 56V91L27 99Z" fill="#F9F7EF" /><Circle cx="48" cy="77" r="10" fill="none" stroke={tint} strokeWidth="1.4" /><Path d="M42 77H54M48 71V83" stroke={tint} strokeWidth="1" /></G>}
      <Path d="M39 105H57" stroke="#FFFFFFAA" strokeWidth="1.5" />
    </G> : <G>
      <Path d={silhouette} fill={`url(#${body})`} stroke={gin ? '#739279' : '#B9B7AA'} strokeWidth=".9" />
      <G clipPath={`url(#${clip})`}>
        <Rect x="21" y={wine ? 61 : 57} width="54" height="69" fill={`url(#${fill})`} opacity={dark || wine ? '.94' : '.62'} />
        <Path d="M31 57V114" stroke="white" strokeWidth="4" strokeOpacity=".45" strokeLinecap="round" /><Path d="M65 61V115" stroke="#FFFFFF" strokeWidth="1" strokeOpacity=".45" />
        <Path d="M29 120H68" stroke="#373322" strokeOpacity=".16" strokeWidth="3" />
      </G>
      <Rect x={wine ? 39 : 37} y={wine ? 9 : 13} width={wine ? 18 : 22} height={wine ? 23 : 15} rx="3" fill={gin ? '#304D38' : dark ? '#302A24' : '#B9AA84'} />
      <Path d={wine ? 'M42 11V29M46 11V29M50 11V29M54 11V29' : 'M40 15V25M44 15V25M48 15V25M52 15V25M56 15V25'} stroke="white" strokeWidth=".6" opacity=".22" />
      <Rect x={dark ? 28 : 30} y={wine ? 79 : 72} width={dark ? 40 : 36} height={wine ? 28 : 34} rx={gin ? 16 : 2} fill="#FBF7E8" />
      {gin ? <G stroke="#557451" strokeWidth="1.1" fill="none"><Path d="M48 98V81M48 89L42 84M48 94L54 88" /><Ellipse cx="41" cy="82" rx="3" ry="2" transform="rotate(30 41 82)" /><Ellipse cx="55" cy="86" rx="3" ry="2" transform="rotate(-30 55 86)" /></G> : <G>
        <Path d={wine ? 'M37 88H59M41 92H55M37 97H59' : 'M35 80H61M39 84H57M35 99H61'} stroke={dark ? '#71472B' : '#88866E'} strokeWidth="1" />
        {!wine ? <Circle cx="48" cy="91" r="4" fill="none" stroke={dark ? '#B5854F' : '#AAA27E'} strokeWidth="1.2" /> : null}
      </G>}
    </G>}
  </Svg>;
});

export type GlassShape = 'rocks' | 'highball' | 'coupe' | 'wine' | 'mug' | 'beer' | 'cup';
export function glassForDrink(name: string): GlassShape {
  if (/martini|cosmopolitan|daiquiri|margarita|manhattan|french 75/i.test(name)) return 'coupe';
  if (/wine|rosé|spritz|prosecco|champagne/i.test(name)) return 'wine';
  if (/mule/i.test(name)) return 'mug';
  if (/beer|cider/i.test(name)) return 'beer';
  if (/collins|fizz|mojito|sunrise|soda|tonic|lemonade|breeze|mary|paloma/i.test(name)) return 'highball';
  return 'rocks';
}

type GlassProps = { name?: string; tint: string; height?: number; ice?: boolean; shape?: GlassShape };
export const CocktailArtwork = memo(function CocktailArtwork({ name = '', tint, height = 110, ice = true, shape: forced }: GlassProps) {
  const id = useId().replace(/:/g, '');
  const shape = forced ?? glassForDrink(name);
  if (shape === 'cup') {
    // A cup on its saucer, the drink seen from above.
    return <Svg width={height * .9} height={height} viewBox="0 0 120 140" accessible={false}>
      <Ellipse cx="60" cy="126" rx="48" ry="9" fill="#29241D" opacity=".07" />
      <Ellipse cx="60" cy="118" rx="48" ry="11" fill="#E9E6DF" stroke="#D6D2C9" strokeWidth="1" />
      <Path d="M90 72C112 70 110 100 88 98" fill="none" stroke="#E4E1D9" strokeWidth="7" />
      <Path d="M24 66H96L91 100Q88 114 74 114H46Q32 114 29 100Z" fill="#FAF8F4" stroke="#D6D2C9" strokeWidth="1.2" />
      <Ellipse cx="60" cy="66" rx="36" ry="9" fill={tint} stroke="#FFFFFF" strokeWidth="2.5" />
      <Ellipse cx="60" cy="67" rx="12" ry="3.4" fill="#FFF8EC" opacity=".85" />
      <Path d="M34 74L38 104" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" opacity=".8" />
    </Svg>;
  }
  const stem = shape === 'coupe' || shape === 'wine';
  const path = shape === 'coupe' ? 'M19 34H101C99 57 79 74 60 74S21 57 19 34Z'
    : shape === 'wine' ? 'M34 17H86L94 53C98 75 83 90 60 90S22 75 26 53Z'
    : shape === 'highball' || shape === 'beer' ? 'M34 17H86L82 116Q60 123 38 116Z'
    : shape === 'mug' ? 'M27 43H89V99Q89 116 73 116H43Q27 116 27 99Z'
    : 'M21 48Q60 43 99 48L93 111Q60 122 27 111Z';
  const top = shape === 'coupe' ? 42 : shape === 'wine' ? 51 : shape === 'highball' || shape === 'beer' ? 38 : 64;
  const gradient = `drink${id}`, glass = `glass${id}`, clip = `drinkclip${id}`;
  const coffee = /espresso|coffee|russian/i.test(name);
  const liquid = /espresso|coffee/i.test(name) ? '#5A3826' : /white russian/i.test(name) ? '#D9C09A'
    : /cosmopolitan|sea breeze/i.test(name) ? '#D7818D' : /cranberry/i.test(name) ? '#B9435B'
    : /negroni/i.test(name) ? '#CE5A29' : /aperol|sunrise|screwdriver|mimosa/i.test(name) ? '#EF9639'
    : /americano/i.test(name) ? '#CA4A39' : /margarita|daiquiri/i.test(name) ? '#DEDFA1'
    : /mule|stormy|ginger/i.test(name) ? '#D8AF67' : /mojito/i.test(name) ? '#D8E6B7'
    : /sour/i.test(name) ? '#E6C169' : /bloody mary/i.test(name) ? '#B7482A' : tint;
  return <Svg width={height * .9} height={height} viewBox="0 0 120 140" accessible={false}>
    <Defs>
      <LinearGradient id={gradient} x1="0" y1="0" x2={0.9} y2="1"><Stop stopColor={liquid} stopOpacity=".7" /><Stop offset={0.55} stopColor={liquid} /><Stop offset="1" stopColor={liquid} stopOpacity=".9" /></LinearGradient>
      <LinearGradient id={glass} x1="0" y1="0" x2="1" y2={0.3}><Stop stopColor="#FFFFFF" stopOpacity=".75" /><Stop offset={0.4} stopColor="#E7EAE5" stopOpacity=".18" /><Stop offset="1" stopColor="#C5D1CC" stopOpacity=".5" /></LinearGradient>
      <ClipPath id={clip}><Path d={path} /></ClipPath>
    </Defs>
    <Ellipse cx="61" cy="130" rx={stem ? 24 : 36} ry="4" fill="#29241D" opacity=".08" />
    {stem ? <G fill="none" stroke="#BFCBC7" strokeWidth="2"><Path d={`M60 ${shape === 'wine' ? 87 : 74}V125`} /><Ellipse cx="60" cy="126" rx="22" ry="3" fill="#E9EFEC" /></G> : null}
    {shape === 'mug' ? <Path d="M88 57C120 53 115 91 90 92" fill="none" stroke="#A86C46" strokeWidth="7" /> : null}
    <Path d={path} fill={shape === 'mug' ? '#B47750' : `url(#${glass})`} stroke={shape === 'mug' ? '#8E5D3B' : '#A9BCB5'} strokeWidth="1.3" />
    <G clipPath={`url(#${clip})`}>
      <Rect x="18" y={top} width="84" height="80" fill={`url(#${gradient})`} />
      <Ellipse cx="60" cy={top + 1} rx="41" ry="4" fill={coffee ? '#E2C99E' : '#FFFFFF'} opacity={coffee ? '.95' : '.35'} />
      {ice && !coffee && !stem && shape !== 'beer' ? <G stroke="#FFFFFFBB" fill="#FFFFFF55" strokeWidth="1"><Rect x="35" y={top + 9} width="23" height="23" rx="4" transform={`rotate(-16 46 ${top + 20})`} /><Rect x="62" y={top + 23} width="24" height="24" rx="4" transform={`rotate(17 74 ${top + 35})`} /><Rect x="40" y={top + 34} width="20" height="20" rx="4" transform={`rotate(8 50 ${top + 44})`} /><Path d={`M40 ${top + 13}L51 ${top + 13}M67 ${top + 29}H79`} stroke="white" /></G> : null}
      {shape === 'beer' ? <G fill="#FAF5DB"><Rect x="29" y="30" width="64" height="13" rx="5" /><Circle cx="49" cy="85" r="1.4" /><Circle cx="65" cy="67" r="1.6" /><Circle cx="70" cy="103" r="1.2" /></G> : null}
      <Path d={stem ? 'M31 40Q37 63 48 66' : 'M31 57L35 104'} stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" opacity=".6" />
      {shape === 'rocks' ? <G stroke="#FFFFFF77" strokeWidth="2"><Line x1="38" y1="94" x2="39" y2="113" /><Line x1="49" y1="97" x2="49" y2="116" /><Line x1="62" y1="98" x2="62" y2="117" /><Line x1="75" y1="96" x2="74" y2="114" /><Line x1="86" y1="93" x2="84" y2="112" /></G> : null}
    </G>
    {coffee ? <G fill="#47301F"><Ellipse cx="52" cy={top + 4} rx="2" ry="3" transform={`rotate(30 52 ${top + 4})`} /><Ellipse cx="59" cy={top + 6} rx="2" ry="3" /><Ellipse cx="65" cy={top + 3} rx="2" ry="3" transform={`rotate(-30 65 ${top + 3})`} /></G> : shape !== 'beer' && !/, (neat|on the rocks)$/i.test(name) ? <G>
      <Circle cx={stem ? 86 : 88} cy={stem ? 34 : top - 4} r="13" fill={/orange|aperol|negroni|sunrise/i.test(name) ? '#E7A23D' : '#94AF5C'} />
      <Circle cx={stem ? 86 : 88} cy={stem ? 34 : top - 4} r="9.5" fill={/orange|aperol|negroni|sunrise/i.test(name) ? '#F5CE75' : '#DBE9A8'} />
      <Path d={`M${stem ? 86 : 88} ${stem ? 25 : top - 13}V${stem ? 43 : top + 5}M${stem ? 77 : 79} ${stem ? 34 : top - 4}H${stem ? 95 : 97}`} stroke="#FFF9D8" strokeWidth="1.3" />
    </G> : null}
  </Svg>;
});
