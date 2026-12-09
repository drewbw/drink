import { memo, useEffect, useId, useRef } from 'react';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import Reanimated, { Easing, useAnimatedProps, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';
import { SHELF_FORMS } from '../lib/shelfForms';

const AnimatedPath = Reanimated.createAnimatedComponent(Path);
const AnimatedCircle = Reanimated.createAnimatedComponent(Circle);

const WINE = /wine|prosecco|champagne|vermouth|^port$|sherry|lillet/;
const DARK = /whiskey|bourbon|^rye$|scotch|brandy|dark-rum|spiced-rum|coffee|campari|amaro|fernet|jagermeister|drambuie|benedictine|cacao/;
const GIN = /gin|elderflower|chartreuse|absinthe|menthe/;
const CANS = /beer|cider|seltzer|coke|red-bull|v-energy|soda|lemonade|ginger-ale/;
const NOT_BOTTLES = new Set(['lime', 'lemon', 'orange', 'grapefruit', 'mint', 'basil', 'rosemary', 'cucumber', 'strawberries', 'raspberries', 'blackberries', 'watermelon', 'passion-fruit', 'ginger', 'chilli', 'eggs', 'honey', 'espresso', 'milk', 'cream', 'coconut-cream']);

/** Whether this shelf item is a glass bottle (so it gets real liquid) rather than a can, carton or fruit. */
export function isLiquidBottle(itemKey: string) {
  return !NOT_BOTTLES.has(itemKey) && !SHELF_FORMS[itemKey] && !/-juice$/.test(itemKey) && !CANS.test(itemKey);
}

/** Clear spirits read as a faint cool liquid (a white tint would vanish); everything else pours in its own colour. */
function liquidColour(tint: string) {
  const value = tint.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16));
  const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (light < .82) return tint;
  return r > b + 18 ? '#E8D39A' : '#CFE0EA';
}

/** The liquid's top edge at height y, bowed by a (the slosh). */
function surfaceD(y: number, a: number) {
  'worklet';
  return `M16 ${y} Q32 ${y - a} 48 ${y} T80 ${y} V132 H16 Z`;
}

/** The liquid while it fills or drains: its level, the slosh at its surface and the bubbles rising through it. */
function MovingLiquid({ full, from, top, bottom, reduced, fill }: { full: boolean; from: boolean; top: number; bottom: number; reduced: boolean; fill: string }) {
  const level = useSharedValue(from ? 1 : 0);
  const slosh = useSharedValue(0);
  const rise = useSharedValue(1);
  // Mounted by the first change, so this plays straight away, and again on every change after it.
  useEffect(() => {
    if (reduced) { level.value = full ? 1 : 0; return; }
    if (full) {
      level.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) });
      slosh.value = withSequence(withTiming(1, { duration: 220, easing: Easing.out(Easing.quad) }), withSpring(0, { damping: 4, stiffness: 70, mass: .6 }));
      rise.value = 0;
      rise.value = withDelay(320, withTiming(1, { duration: 1300, easing: Easing.out(Easing.quad) }));
    } else {
      level.value = withTiming(0, { duration: 560, easing: Easing.in(Easing.quad) });
      slosh.value = withSequence(withTiming(-.6, { duration: 160 }), withSpring(0, { damping: 6, stiffness: 90 }));
    }
  }, [full, level, reduced, rise, slosh]);

  // The surface: a gentle wave whose height settles as the slosh dies down.
  const surface = useAnimatedProps(() => {
    const y = bottom - (bottom - top) * level.value;
    const a = 5 * slosh.value;
    return { d: surfaceD(y, a) };
  });
  // Three bubbles, each a little behind the last (always created in the same order, so hooks stay stable).
  const bubble = (lag: number) => useAnimatedProps(() => {
    const p = Math.min(1, Math.max(0, (rise.value - lag) / (1 - lag)));
    const y = bottom - (bottom - top) * level.value;
    return { cy: bottom - 6 - (bottom - 10 - y) * p, opacity: level.value > .3 && p > 0 && p < 1 ? Math.sin(p * Math.PI) * .75 : 0 };
  });
  const bubbleA = bubble(0), bubbleB = bubble(.18), bubbleC = bubble(.34);
  return <>
    <AnimatedPath animatedProps={surface} fill={fill} />
    <AnimatedCircle animatedProps={bubbleA} cx={38} r={2.2} fill="#FFFFFF" />
    <AnimatedCircle animatedProps={bubbleB} cx={55} r={1.6} fill="#FFFFFF" />
    <AnimatedCircle animatedProps={bubbleC} cx={47} r={1.3} fill="#FFFFFF" />
  </>;
}

/**
 * A bottle that holds real liquid. Adding it to your bar fills it from the bottom with a soft slosh at the surface
 * and a few bubbles rising through; taking it off drains it. Each change plays once (nothing loops), so a whole
 * shelf of bottles costs nothing while it sits still.
 */
export const LiquidBottle = memo(function LiquidBottle({ itemKey, tint, height = 72, full }: { itemKey: string; tint: string; height?: number; full: boolean }) {
  const reduced = useReducedMotion();
  const id = useId().replace(/:/g, '');
  const wine = WINE.test(itemKey), dark = DARK.test(itemKey), gin = GIN.test(itemKey);
  const silhouette = wine
    ? 'M40 12H56V40C56 49 68 53 68 67V119Q68 124 62 124H34Q28 124 28 119V67C28 53 40 49 40 40Z'
    : dark
      ? 'M39 19H57V42C57 49 75 49 75 61V116Q75 124 66 124H30Q21 124 21 116V61C21 49 39 49 39 42Z'
      : 'M39 17H57V42C57 48 68 50 70 63L72 113Q73 124 62 124H34Q23 124 24 113L26 63C28 50 39 48 39 42Z';
  const top = wine ? 60 : 56;
  const bottom = 125;
  const liquid = liquidColour(tint);

  // A bottle is a plain drawing until it is first filled or drained. Only then does it take on the moving liquid,
  // starting from how it stood. A shelf of 160 bottles used to carry three shared values and four animated nodes each.
  const stood = useRef(full);
  const moved = useRef(false);
  if (full !== stood.current) moved.current = true;

  const glass = `glass${id}`, fill = `fill${id}`, clip = `clip${id}`;
  return <Svg width={height * .72} height={height} viewBox="0 0 96 140" accessible={false}>
    <Defs>
      <LinearGradient id={glass} x1="0" y1="0" x2="1" y2="0">
        <Stop stopColor={gin ? '#B9CDB9' : '#D9DBD4'} /><Stop offset={0.25} stopColor="#FBFBF8" /><Stop offset={0.7} stopColor={gin ? '#D6E3D4' : '#EEEEE8'} /><Stop offset="1" stopColor={gin ? '#A9BEA9' : '#D2D4CC'} />
      </LinearGradient>
      <LinearGradient id={fill} x1="0" y1="0" x2="1" y2="0">
        <Stop stopColor={liquid} stopOpacity=".78" /><Stop offset={0.4} stopColor={liquid} /><Stop offset="1" stopColor={liquid} stopOpacity=".82" />
      </LinearGradient>
      <ClipPath id={clip}><Path d={silhouette} /></ClipPath>
    </Defs>
    <Ellipse cx="48" cy="130" rx="29" ry="4" fill="#25241E" opacity=".08" />
    <Path d={silhouette} fill={`url(#${glass})`} stroke={gin ? '#8FA98F' : '#BDBDB3'} strokeWidth=".9" />
    <G clipPath={`url(#${clip})`}>
      {moved.current
        ? <MovingLiquid full={full} from={stood.current} top={top} bottom={bottom} reduced={reduced} fill={`url(#${fill})`} />
        : <Path d={surfaceD(bottom - (bottom - top) * (full ? 1 : 0), 0)} fill={`url(#${fill})`} />}
      <Path d="M31 58V116" stroke="#FFFFFF" strokeWidth="4" strokeOpacity=".5" strokeLinecap="round" />
      <Path d="M65 62V114" stroke="#FFFFFF" strokeWidth="1" strokeOpacity=".5" />
    </G>
    <Rect x={wine ? 39 : 37} y={wine ? 9 : 13} width={wine ? 18 : 22} height={wine ? 23 : 15} rx="3" fill={gin ? '#304D38' : dark ? '#302A24' : '#B9AA84'} />
    <Rect x={dark ? 29 : 31} y={wine ? 82 : 76} width={dark ? 38 : 34} height={wine ? 24 : 28} rx={gin ? 14 : 3} fill="#FBF8EE" opacity=".96" />
    <Path d={wine ? 'M38 90H58M42 95H54' : 'M36 85H60M40 90H56'} stroke={dark ? '#71472B' : '#8E8C78'} strokeWidth="1.1" strokeLinecap="round" />
  </Svg>;
});
