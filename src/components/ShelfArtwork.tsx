import { memo, type ReactNode } from 'react';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';
import { BottleArtwork } from './DrinkArtwork';
import { SHELF_FORMS } from '../lib/shelfForms';

const CITRUS: Record<string, { rind: string; flesh: string; pith: string }> = {
  lime: { rind: '#7FA244', flesh: '#D6E7A1', pith: '#F1F6D8' },
  lemon: { rind: '#E2BE2C', flesh: '#F7E68C', pith: '#FCF6D2' },
  orange: { rind: '#E58A22', flesh: '#F6BE62', pith: '#FCE8C4' },
  grapefruit: { rind: '#EE9A6E', flesh: '#F2867A', pith: '#FCE4DA' },
};

const HERBS: Record<string, { stem: string; top: string; leaf: string; vein: string; wide: number }> = {
  mint: { stem: '#5C8A55', top: '#8CC283', leaf: '#78B26F', vein: '#B9DDB2', wide: 12 },
  basil: { stem: '#4E7A3C', top: '#5FA84E', leaf: '#4C9A40', vein: '#9ED18F', wide: 16 },
};

/**
 * Art for anything on a home bar shelf: the same bottles and cans as the event bar, plus fresh citrus, mint, eggs,
 * honey and cartons drawn in the same soft, flat style so a whole shelf reads as one set.
 */
export const ShelfArtwork = memo(function ShelfArtwork({ itemKey, tint, height = 72 }: { itemKey: string; tint: string; height?: number }) {
  const citrus = CITRUS[itemKey];
  const shadow = <Ellipse cx="48" cy="130" rx="30" ry="4" fill="#25241E" opacity=".09" />;
  const svg = (children: ReactNode) => <Svg width={height * .72} height={height} viewBox="0 0 96 140" accessible={false}>{shadow}{children}</Svg>;
  if (citrus) {
    // A whole fruit with a wheel cut from it, like the garnish on the glass.
    return <Svg width={height * .72} height={height} viewBox="0 0 96 140" accessible={false}>
      {shadow}
      <Ellipse cx="40" cy="96" rx="27" ry="25" fill={citrus.rind} />
      <Ellipse cx="33" cy="88" rx="8" ry="5" fill="#FFFFFF" opacity=".28" />
      <Circle cx="62" cy="84" r="23" fill={citrus.rind} />
      <Circle cx="62" cy="84" r="19.5" fill={citrus.pith} />
      <Circle cx="62" cy="84" r="16.5" fill={citrus.flesh} />
      <G stroke={citrus.pith} strokeWidth="1.6" strokeLinecap="round">
        {[0, 45, 90, 135].map((angle) => <Path key={angle} d="M62 68V100" transform={`rotate(${angle} 62 84)`} />)}
      </G>
      <Circle cx="62" cy="84" r="2.4" fill={citrus.pith} />
    </Svg>;
  }
  const herb = HERBS[itemKey];
  if (herb) {
    const w = herb.wide;
    return <Svg width={height * .72} height={height} viewBox="0 0 96 140" accessible={false}>
      {shadow}
      <Path d="M48 126V58" stroke={herb.stem} strokeWidth="3" strokeLinecap="round" />
      {[[48, 58, 0], [36, 78, -38], [60, 78, 38], [34, 102, -48], [62, 102, 48]].map(([x, y, angle], index) =>
        <G key={index} transform={`rotate(${angle} ${x} ${y})`}>
          <Path d={`M${x} ${y}C${x - w} ${y - 10} ${x - w + 2} ${y - 32} ${x} ${y - 38}C${x + w - 2} ${y - 32} ${x + w} ${y - 10} ${x} ${y}Z`} fill={index === 0 ? herb.top : herb.leaf} />
          <Path d={`M${x} ${y - 4}V${y - 32}`} stroke={herb.vein} strokeWidth="1.2" />
        </G>)}
    </Svg>;
  }
  if (itemKey === 'rosemary') return svg(<>
    {[[40, -14], [54, 10], [47, -2]].map(([x, lean], index) => <G key={index} transform={`rotate(${lean} ${x} 126)`}>
      <Path d={`M${x} 126V${52 + index * 8}`} stroke="#6B5B3A" strokeWidth="2" strokeLinecap="round" />
      {Array.from({ length: 12 }, (_, i) => <Path key={i} d={`M${x} ${120 - i * 5.6}l${i % 2 ? 8 : -8} -5`} stroke={i % 3 ? '#557F4E' : '#6E9466'} strokeWidth="2.6" strokeLinecap="round" />)}
    </G>)}
  </>);
  if (itemKey === 'cucumber') return svg(<>
    <Rect x="14" y="84" width="66" height="20" rx="10" fill="#4E8A3A" transform="rotate(-34 47 94)" />
    <Path d="M24 100L66 72" stroke="#7DB25E" strokeWidth="3" strokeLinecap="round" opacity=".7" />
    <Circle cx="66" cy="112" r="14" fill="#3E7A2E" />
    <Circle cx="66" cy="112" r="12.5" fill="#CFE6A6" />
    <Circle cx="66" cy="112" r="6.5" fill="#E6F2CE" />
    {[0, 60, 120, 180, 240, 300].map((angle) => <Ellipse key={angle} cx="66" cy="107.5" rx="1.2" ry="2" fill="#A9C97E" transform={`rotate(${angle} 66 112)`} />)}
  </>);
  if (itemKey === 'strawberries') return svg(<>
    {[[36, 104, -14], [60, 98, 12]].map(([x, y, angle], index) => <G key={index} transform={`rotate(${angle} ${x} ${y})`}>
      <Path d={`M${x} ${y - 14}C${x + 18} ${y - 18} ${x + 18} ${y + 6} ${x} ${y + 24}C${x - 18} ${y + 6} ${x - 18} ${y - 18} ${x} ${y - 14}Z`} fill={index ? '#E3474F' : '#D63A44'} />
      {Array.from({ length: 10 }, (_, i) => <Ellipse key={i} cx={x - 8 + (i % 4) * 5.3} cy={y - 6 + Math.floor(i / 4) * 8} rx=".9" ry="1.3" fill="#F6D86E" />)}
      <Path d={`M${x - 10} ${y - 15}L${x} ${y - 9}L${x + 10} ${y - 15}L${x + 4} ${y - 19}L${x} ${y - 24}L${x - 4} ${y - 19}Z`} fill="#4F9A3C" />
    </G>)}
  </>);
  if (itemKey === 'raspberries' || itemKey === 'blackberries') {
    const dark = itemKey === 'blackberries';
    return svg(<>
      {[[34, 112], [60, 112], [47, 94]].map(([x, y], index) => <G key={index}>
        <Ellipse cx={x} cy={y} rx="12" ry="13" fill={dark ? '#2B1530' : '#C42D52'} />
        {Array.from({ length: 12 }, (_, i) => <Circle key={i} cx={x - 7.5 + (i % 4) * 5 + (Math.floor(i / 4) % 2) * 2.5} cy={y - 7 + Math.floor(i / 4) * 6} r="3.1" fill={dark ? '#4A2650' : '#E24B6E'} />)}
        {Array.from({ length: 12 }, (_, i) => <Circle key={i} cx={x - 8.5 + (i % 4) * 5 + (Math.floor(i / 4) % 2) * 2.5} cy={y - 8 + Math.floor(i / 4) * 6} r=".9" fill={dark ? '#9C7AA8' : '#FFC2CF'} />)}
      </G>)}
    </>);
  }
  if (itemKey === 'ginger') return svg(<>
    <Path d="M18 112C14 100 26 92 36 98C38 86 50 82 56 92C64 84 78 88 76 100C86 104 82 120 70 120H28C22 120 19 117 18 112Z" fill="#E2C27F" stroke="#B9944E" strokeWidth="1.2" />
    <Path d="M32 104Q36 108 40 104M52 98Q56 102 60 98M62 112Q66 116 70 112" stroke="#B9944E" strokeWidth="1.2" fill="none" strokeLinecap="round" />
    <Ellipse cx="30" cy="104" rx="5" ry="2.5" fill="#FFFFFF" opacity=".35" />
  </>);
  if (itemKey === 'chilli') return svg(<>
    {[[30, -18, '#D6372C'], [58, 14, '#E2512F']].map(([x, angle, colour], index) => <G key={index} transform={`rotate(${angle} ${x} 96)`}>
      <Path d={`M${x} 62C${Number(x) + 12} 70 ${Number(x) + 12} 104 ${Number(x) + 2} 128C${Number(x) - 4} 112 ${Number(x) - 9} 84 ${x} 62Z`} fill={colour as string} />
      <Path d={`M${x} 64C${x} 56 ${Number(x) + 6} 52 ${Number(x) + 10} 50`} stroke="#4F8A3A" strokeWidth="3" fill="none" strokeLinecap="round" />
      <Path d={`M${Number(x) + 4} 74C${Number(x) + 7} 88 ${Number(x) + 6} 100 ${Number(x) + 3} 112`} stroke="#FFFFFF" strokeOpacity=".4" strokeWidth="2" fill="none" strokeLinecap="round" />
    </G>)}
  </>);
  if (itemKey === 'watermelon') return svg(<>
    <Path d="M14 112A38 38 0 0 0 82 112Z" fill="#3E7A2E" transform="rotate(180 48 112)" />
    <Path d="M18 112A34 34 0 0 0 78 112Z" fill="#E9F2D2" transform="rotate(180 48 112)" />
    <Path d="M21 112A31 31 0 0 0 75 112Z" fill="#EF6470" transform="rotate(180 48 112)" />
    {[[36, 98], [48, 94], [60, 98], [42, 86], [54, 86]].map(([x, y], i) => <Ellipse key={i} cx={x} cy={y} rx="1.4" ry="2.4" fill="#2A1A14" />)}
  </>);
  if (itemKey === 'passion-fruit') return svg(<>
    <Circle cx="36" cy="104" r="20" fill="#6E3A5E" />
    <Ellipse cx="29" cy="96" rx="6" ry="4" fill="#FFFFFF" opacity=".22" />
    <Circle cx="62" cy="108" r="18" fill="#5A2E4C" />
    <Circle cx="62" cy="108" r="15" fill="#F4E6B0" />
    <Circle cx="62" cy="108" r="12" fill="#F2B632" />
    {Array.from({ length: 9 }, (_, i) => <Circle key={i} cx={62 + Math.cos(i * .7) * (3 + (i % 3) * 3)} cy={108 + Math.sin(i * .7) * (3 + (i % 3) * 3)} r="1.6" fill="#2D1E14" />)}
  </>);
  if (itemKey === 'eggs') {
    return <Svg width={height * .72} height={height} viewBox="0 0 96 140" accessible={false}>
      {shadow}
      <Path d="M34 126C20 126 16 110 18 98C20 82 28 68 36 68C44 68 52 82 54 98C56 110 50 126 34 126Z" fill="#F1E6CC" stroke="#D8C9A6" strokeWidth="1" />
      <Path d="M62 126C48 126 44 112 46 101C48 87 55 75 62 75C69 75 76 87 78 101C80 112 76 126 62 126Z" fill="#F7EEDA" stroke="#D8C9A6" strokeWidth="1" />
      <Ellipse cx="28" cy="86" rx="4" ry="7" fill="#FFFFFF" opacity=".6" transform="rotate(20 28 86)" />
    </Svg>;
  }
  if (itemKey === 'honey') {
    return <Svg width={height * .72} height={height} viewBox="0 0 96 140" accessible={false}>
      {shadow}
      <Rect x="30" y="46" width="36" height="12" rx="4" fill="#B98A3A" />
      <Path d="M26 62Q26 56 32 56H64Q70 56 70 62V116Q70 126 60 126H36Q26 126 26 116Z" fill="#F3D68E" stroke="#C99A45" strokeWidth="1" />
      <Path d="M28 74H68V116Q68 124 60 124H36Q28 124 28 116Z" fill="#E5B14C" />
      <Path d="M36 70V112" stroke="#FFFFFF" strokeOpacity=".5" strokeWidth="3" strokeLinecap="round" />
      <Rect x="36" y="86" width="24" height="16" rx="3" fill="#FBF3DE" />
    </Svg>;
  }
  if (itemKey === 'espresso') {
    return <Svg width={height * .72} height={height} viewBox="0 0 96 140" accessible={false}>
      {shadow}
      <Ellipse cx="46" cy="124" rx="32" ry="6" fill="#E7E6DF" stroke="#C6C7BF" strokeWidth="1" />
      <Path d="M70 92C86 90 86 110 68 110" fill="none" stroke="#D9D8D0" strokeWidth="6" strokeLinecap="round" />
      <Path d="M22 84H72L66 114Q64 122 54 122H40Q30 122 28 114Z" fill="#FAFAF6" stroke="#C6C7BF" strokeWidth="1" />
      <Ellipse cx="47" cy="85" rx="24" ry="5" fill="#C89A6A" />
      <Ellipse cx="47" cy="85" rx="16" ry="3" fill="#E2C49A" />
      <Path d="M40 74C36 66 46 62 42 54M52 74C48 66 58 62 54 54" fill="none" stroke="#D9D8D0" strokeWidth="2" strokeLinecap="round" />
    </Svg>;
  }
  const form = SHELF_FORMS[itemKey];
  const label = (y: number, h: number) => <Rect x="30" y={y} width="36" height={h} rx="3" fill="#FFFFFF" opacity=".75" />;
  if (form === 'tub') return svg(<>
    <Ellipse cx="48" cy="66" rx="26" ry="6" fill={tint} />
    <Path d="M22 66L27 120Q48 128 69 120L74 66Q48 74 22 66Z" fill="#FAFAF6" stroke="#C6C7BF" strokeWidth="1" />
    <Path d="M24 80L27.6 110Q48 117 68.4 110L72 80Q48 87 24 80Z" fill={tint} opacity=".9" />
    <Path d="M30 72V114" stroke="#FFFFFF" strokeWidth="3" strokeOpacity=".6" strokeLinecap="round" />
  </>);
  if (form === 'tin') return svg(<>
    <Rect x="26" y="52" width="44" height="74" rx="5" fill="#D9DAD3" stroke="#B5B7AD" strokeWidth="1" />
    <Rect x="26" y="66" width="44" height="46" fill={tint} />
    {label(78, 20)}
    <Ellipse cx="48" cy="52" rx="22" ry="5" fill="#EEEFE8" stroke="#B5B7AD" strokeWidth="1" />
    <Path d="M31 56V122" stroke="#FFFFFF" strokeWidth="3" strokeOpacity=".55" strokeLinecap="round" />
  </>);
  if (form === 'jar') return svg(<>
    <Rect x="30" y="48" width="36" height="12" rx="3" fill={tint} opacity=".85" />
    <Rect x="25" y="58" width="46" height="68" rx="12" fill="#F4F6F3" stroke="#C6CCC8" strokeWidth="1" />
    <Rect x="27" y="68" width="42" height="56" rx="10" fill={tint} />
    {label(84, 18)}
    <Path d="M31 66V118" stroke="#FFFFFF" strokeWidth="3" strokeOpacity=".6" strokeLinecap="round" />
  </>);
  if (form === 'box') return svg(<>
    <Path d="M22 62L48 52L74 62V126H22Z" fill={tint} />
    <Path d="M22 62L48 52L74 62L48 70Z" fill="#FFFFFF" opacity=".25" />
    {label(82, 26)}
    <Path d="M66 70V96" stroke="#E9E4D6" strokeWidth="1" />
    <Rect x="61" y="96" width="10" height="12" rx="1.5" fill="#FBF8EE" />
  </>);
  if (form === 'bag') return svg(<>
    <Path d="M26 58L70 58L74 124H22Z" fill={tint} />
    <Path d="M26 58L30 50L66 50L70 58Z" fill={tint} opacity=".8" />
    <Path d="M28 54H68" stroke="#FFFFFF" strokeWidth="1" strokeDasharray="2 2" opacity=".6" />
    {label(80, 22)}
  </>);
  if (form === 'banana') return svg(<>
    {[0, 1].map((i) => <G key={i} transform={`rotate(${i ? 18 : -6} 48 100)`}>
      <Path d="M20 86C30 118 66 124 80 96C70 106 42 108 26 84Z" fill={i ? '#F2D35B' : '#E8C643'} stroke="#C9A62C" strokeWidth="1" />
      <Path d="M78 98L84 92" stroke="#5B4A2A" strokeWidth="3" strokeLinecap="round" />
      <Path d="M20 86L18 82" stroke="#5B4A2A" strokeWidth="3" strokeLinecap="round" />
    </G>)}
  </>);
  if (form === 'pineapple') return svg(<>
    {[-30, -12, 0, 12, 30].map((angle) => <Path key={angle} d="M48 70C44 56 46 42 48 30C50 42 52 56 48 70Z" fill="#4F8F3A" transform={`rotate(${angle} 48 70)`} />)}
    <Ellipse cx="48" cy="100" rx="22" ry="28" fill="#D9A93A" />
    <Path d="M30 84L66 120M30 100L56 126M38 74L70 104M58 74L28 108M66 86L36 124M48 72L26 96" stroke="#A97A23" strokeWidth="1.4" />
    <Ellipse cx="40" cy="90" rx="5" ry="8" fill="#FFFFFF" opacity=".2" />
  </>);
  if (form === 'round') {
    const fruit = { apple: ['#C9473B', '#F6E9C8', '#6B3A22'], pear: ['#C9D36A', '#F4F0D0', '#6B3A22'], peach: ['#F2A07A', '#F7C24F', '#8A4A2A'], mango: ['#E9A43A', '#F7B93A', '#F2E0A0'],
      kiwi: ['#8A6A3A', '#8DB33F', '#2A2418'], avocado: ['#3E5A28', '#C9DB7A', '#7A4A2A'] }[itemKey] ?? [tint, '#F6E9C8', '#6B3A22'];
    const [skin, flesh, core] = fruit;
    return svg(<>
      <Circle cx="38" cy="100" r="24" fill={skin} />
      <Ellipse cx="31" cy="91" rx="7" ry="5" fill="#FFFFFF" opacity=".25" />
      {itemKey === 'apple' || itemKey === 'pear' || itemKey === 'peach' ? <><Path d="M38 76V68" stroke="#6B4A2A" strokeWidth="2.4" strokeLinecap="round" /><Path d="M39 72C46 64 54 66 56 70C50 74 44 74 39 72Z" fill="#5E9A3E" /></> : null}
      <Circle cx="64" cy="108" r="18" fill={skin} />
      <Circle cx="64" cy="108" r="15.5" fill={flesh} />
      {itemKey === 'kiwi' ? Array.from({ length: 10 }, (_, i) => <Ellipse key={i} cx={64 + Math.cos(i * .63) * 7} cy={108 + Math.sin(i * .63) * 7} rx="1" ry="1.6" fill={core} transform={`rotate(${i * 36} ${64 + Math.cos(i * .63) * 7} ${108 + Math.sin(i * .63) * 7})`} />)
        : itemKey === 'avocado' || itemKey === 'peach' ? <Circle cx="64" cy="108" r="7" fill={core} />
          : itemKey === 'mango' ? <Path d="M54 102H74M54 110H74M60 98V118M68 98V118" stroke={core} strokeWidth="1.2" />
            : <><Ellipse cx="62" cy="106" rx="1.4" ry="2.4" fill={core} /><Ellipse cx="67" cy="106" rx="1.4" ry="2.4" fill={core} /></>}
    </>);
  }
  if (form === 'berries') {
    const blue = itemKey === 'blueberries';
    const colours = blue ? ['#3F4F9A', '#4A5BA8', '#36447F'] : ['#C42D52', '#3D2340', '#4A5BA8', '#E3474F'];
    return svg(<>
      {[[30, 112], [50, 116], [68, 110], [40, 96], [60, 94], [50, 78]].map(([x, y], i) => <G key={i}>
        <Circle cx={x} cy={y} r={blue ? 11 : 12} fill={colours[i % colours.length]} />
        {blue ? <Path d={`M${x - 3} ${y - 6}L${x} ${y - 9}L${x + 3} ${y - 6}`} stroke="#2A3366" strokeWidth="1.4" fill="none" /> : null}
        <Circle cx={x - 4} cy={y - 4} r="2.6" fill="#FFFFFF" opacity={blue ? .25 : .35} />
      </G>)}
    </>);
  }
  if (form === 'leafy') {
    const dark = itemKey === 'kale';
    return svg(<>
      {[[48, 120, 0, 40], [34, 122, -28, 34], [62, 122, 28, 34], [40, 124, -12, 46], [56, 124, 12, 44]].map(([x, y, angle, len], i) =>
        <G key={i} transform={`rotate(${angle} ${x} ${y})`}>
          <Path d={`M${x} ${y}C${x - 16} ${y - 14} ${x - 14} ${y - len} ${x} ${y - len - 6}C${x + 14} ${y - len} ${x + 16} ${y - 14} ${x} ${y}Z`} fill={i % 2 ? (dark ? '#2E5428' : '#4A8A3A') : (dark ? '#3A6632' : '#5A9E46')} />
          <Path d={`M${x} ${y - 2}V${y - len}`} stroke={dark ? '#7FA86E' : '#9ED18F'} strokeWidth="1.2" />
        </G>)}
    </>);
  }
  if (form === 'carrot') return svg(<>
    {[[-14, 40], [10, 56]].map(([angle, x], i) => <G key={i} transform={`rotate(${angle} ${x} 96)`}>
      <Path d={`M${x - 9} 74Q${x} 70 ${x + 9} 74L${x + 1} 128Q${x} 130 ${x - 1} 128Z`} fill={i ? '#EE8A2E' : '#E07A22'} />
      <Path d={`M${x - 4} 86H${x + 2}M${x - 3} 100H${x + 3}M${x - 2} 112H${x + 2}`} stroke="#C8651A" strokeWidth="1.2" />
      <Path d={`M${x} 74C${x - 8} 62 ${x - 6} 54 ${x - 10} 46M${x} 74C${x} 60 ${x + 4} 52 ${x + 2} 44M${x} 74C${x + 6} 64 ${x + 12} 58 ${x + 12} 50`} stroke="#5E9A3E" strokeWidth="2.6" fill="none" strokeLinecap="round" />
    </G>)}
  </>);
  if (form === 'beet') return svg(<>
    <Path d="M48 82C40 70 34 58 30 48M48 82C48 66 50 56 50 44M48 82C56 70 62 62 68 54" stroke="#9E2A4E" strokeWidth="2.4" fill="none" />
    <Path d="M30 48C24 40 32 34 38 42Z M50 44C46 34 56 32 56 42Z M68 54C70 44 78 46 74 54Z" fill="#4F8F3A" />
    <Circle cx="48" cy="104" r="24" fill="#8E1E3E" />
    <Path d="M48 128V136" stroke="#6E1530" strokeWidth="2" strokeLinecap="round" />
    <Ellipse cx="40" cy="96" rx="6" ry="4" fill="#FFFFFF" opacity=".2" />
  </>);
  if (form === 'celery') return svg(<>
    {[34, 46, 58].map((x, i) => <G key={x}>
      <Path d={`M${x} 126V${66 + i * 4}`} stroke="#A9CF6E" strokeWidth="9" strokeLinecap="round" />
      <Path d={`M${x - 2} 124V${70 + i * 4}`} stroke="#D6EBB0" strokeWidth="1.4" />
      <Path d={`M${x} ${66 + i * 4}C${x - 10} ${56 + i * 4} ${x - 6} ${46 + i * 4} ${x} ${44 + i * 4}C${x + 6} ${46 + i * 4} ${x + 10} ${56 + i * 4} ${x} ${66 + i * 4}Z`} fill="#6FA548" />
    </G>)}
  </>);
  if (form === 'dates') return svg(<>
    {[[34, 116, -20], [54, 118, 10], [44, 100, -5], [64, 104, 25]].map(([x, y, angle], i) =>
      <G key={i} transform={`rotate(${angle} ${x} ${y})`}>
        <Ellipse cx={x} cy={y} rx="9" ry="14" fill={i % 2 ? '#6B3A22' : '#5A2E1A'} />
        <Path d={`M${x - 3} ${y - 8}Q${x - 6} ${y} ${x - 2} ${y + 8}`} stroke="#8A5236" strokeWidth="1" fill="none" />
      </G>)}
  </>);
  if (form === 'carton' || itemKey === 'milk' || itemKey === 'cream' || itemKey === 'coconut-cream' || /-juice$/.test(itemKey)) {
    // A carton, in the colour of what's inside.
    return <Svg width={height * .72} height={height} viewBox="0 0 96 140" accessible={false}>
      {shadow}
      <Path d="M30 40L40 24H56L66 40Z" fill="#ECECE6" stroke="#C6C7BF" strokeWidth="1" />
      <Rect x="44" y="18" width="8" height="8" rx="2" fill={tint} />
      <Rect x="30" y="40" width="36" height="86" rx="3" fill="#FAFAF6" stroke="#C6C7BF" strokeWidth="1" />
      <Rect x="30" y="68" width="36" height="40" fill={tint} opacity=".9" />
      <Circle cx="48" cy="88" r="9" fill="#FFFFFF" opacity=".55" />
      <Path d="M35 46V120" stroke="#FFFFFF" strokeWidth="3" strokeOpacity=".7" strokeLinecap="round" />
    </Svg>;
  }
  return <BottleArtwork itemKey={itemKey} tint={tint} height={height} />;
});
