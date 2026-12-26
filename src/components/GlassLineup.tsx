import { useEffect, useId, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from 'react-native-svg';

import { useAmbientMotion } from '../lib/motionActivity';
import { colors } from '../theme';

const GLASS = '#F1F0EE';
const AMBER = '#F2AE45';
const AMBER_LIGHT = '#FADDA9';
const CORAL = '#EE6C4D';
const CORAL_LIGHT = '#FBD3C4';
const CORAL_PALE = '#FDEBE4';
const OLIVE = '#8FA35A';

// Drawing space: 436 x 196, starting at x = -18 so the clink sits in the centre. The tumblers stand on y = 192; the two stemmed glasses meet at (200, 50).
const LEFT = -18;
const WIDTH = 436;
const HEIGHT = 196;
/** How far each glass travels to the clink, as a share of the drawing. */
const REACH = 0.028;
const REST = 4200;

const point = (cx: number, cy: number, r: number, degrees: number) => {
  const angle = degrees * Math.PI / 180;
  return `${(cx + r * Math.cos(angle)).toFixed(1)} ${(cy + r * Math.sin(angle)).toFixed(1)}`;
};
const SLICE = { x: 24, y: 62, r: 17 };
const SEGMENTS = Array.from({ length: 8 }, (_, i) => {
  const from = i * 45 + 4, to = from + 37, r = SLICE.r * 0.75;
  return `M${point(SLICE.x, SLICE.y, SLICE.r * 0.09, from + 18.5)}L${point(SLICE.x, SLICE.y, r, from)}A${r} ${r} 0 0 1 ${point(SLICE.x, SLICE.y, r, to)}Z`;
}).join('');
const SPARK = [-128, -90, -52].map((angle) => `M${point(200, 42, 15, angle)}L${point(200, 42, 29, angle)}`).join('');

const HIGHBALL = 'M22 64H76V184Q76 192 68 192H30Q22 192 22 184Z';
const TUMBLER = 'M310 124H380V182Q380 192 370 192H320Q310 192 310 182Z';

/** Two glasses meeting in a toast between two tumblers. Flat shapes, and a small clink now and then. */
export function GlassLineup({ width }: { width: number }) {
  const id = useId().replace(/:/g, '');
  const active = useAmbientMotion();
  const height = width * HEIGHT / WIDTH;
  // 0 = drawn back, 1 = touching. The spark goes 0 to 1 as it flies out and fades.
  const meet = useSharedValue(1);
  const spark = useSharedValue(1);

  useEffect(() => {
    if (!active) { meet.value = 1; spark.value = 1; return; }
    meet.value = 0;
    spark.value = 0;
    const together = { duration: 420, easing: Easing.in(Easing.cubic) };
    const apart = { duration: 900, easing: Easing.out(Easing.cubic) };
    meet.value = withRepeat(withSequence(withDelay(500, withTiming(1, together)), withDelay(REST, withTiming(0, apart))), -1);
    spark.value = withRepeat(withSequence(
      withDelay(920, withTiming(1, { duration: 380, easing: Easing.out(Easing.back(1.8)) })),
      withDelay(REST - 380, withTiming(0, { duration: 300 })),
      withTiming(0, { duration: 600 }),
    ), -1);
    return () => { cancelAnimation(meet); cancelAnimation(spark); };
  }, [active, meet, spark]);

  const left = useAnimatedStyle(() => ({ transform: [{ translateX: (meet.value - 1) * width * REACH }] }));
  const right = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - meet.value) * width * REACH }] }));
  const burst = useAnimatedStyle(() => ({ opacity: Math.min(1, spark.value), transform: [{ scale: 0.4 + spark.value * 0.6 }] }));

  const layer = (children: ReactNode) => <Svg height={height} viewBox={`${LEFT} 0 ${WIDTH} ${HEIGHT}`} width={width}>{children}</Svg>;
  return (
    <View style={{ width, height }}>
      {layer(<>
        <Defs>
          <ClipPath id={`${id}h`}><Path d={HIGHBALL} /></ClipPath>
          <ClipPath id={`${id}t`}><Path d={TUMBLER} /></ClipPath>
        </Defs>
        <G transform="translate(-20 0)">
        <Path d={HIGHBALL} fill={GLASS} />
        <Path d="M53 88L63 34L84 25" fill="none" stroke={CORAL} strokeLinecap="round" strokeLinejoin="round" strokeWidth={5} />
        <G clipPath={`url(#${id}h)`}><Rect fill={AMBER} height={120} width={100} x={0} y={86} /></G>
        {[[36, 168, 3.5], [47, 141, 2.5], [61, 158, 3], [38, 116, 2.5], [62, 112, 3.5]].map(([x, y, r]) => <Circle cx={x} cy={y} fill={AMBER_LIGHT} key={y} r={r} />)}
        <Circle cx={SLICE.x} cy={SLICE.y} fill={AMBER} r={SLICE.r} />
        <Circle cx={SLICE.x} cy={SLICE.y} fill={colors.canvas} r={SLICE.r * 0.84} />
        <Path d={SEGMENTS} fill={CORAL} />
        </G>

        <G transform="translate(24 0)">
        <Path d={TUMBLER} fill={GLASS} />
        <G clipPath={`url(#${id}t)`}><Rect fill={CORAL} height={60} width={100} x={300} y={150} /></G>
        <Rect fill={CORAL_LIGHT} height={27} rx={4} transform="rotate(-14 333 149)" width={27} x={319.5} y={135.5} />
        <Rect fill={CORAL_PALE} height={24} rx={4} transform="rotate(18 360 154)" width={24} x={348} y={142} />
        </G>
      </>)}

      <Reanimated.View style={[StyleSheet.absoluteFill, left]}>
        {layer(<Toast angle={14} bowl="M100 50H200L150 110Z" drink={colors.ink} id={`${id}m`} level={64} stem={150} top={106}>
          <Path d="M137 63L169 27" stroke={colors.ink} strokeLinecap="round" strokeWidth={2.5} />
          <Circle cx={149} cy={49.5} fill={OLIVE} r={9} />
          <Circle cx={153} cy={46} fill={CORAL} r={2.8} />
        </Toast>)}
      </Reanimated.View>
      <Reanimated.View style={[StyleSheet.absoluteFill, right]}>
        {layer(<Toast angle={-14} bowl="M200 50H292A46 46 0 0 1 200 50Z" drink={AMBER} id={`${id}c`} level={56} stem={246} top={94} />)}
      </Reanimated.View>
      <Reanimated.View style={[StyleSheet.absoluteFill, styles.spark, burst]}>
        {layer(<Path d={SPARK} fill="none" stroke={CORAL} strokeLinecap="round" strokeWidth={4} />)}
      </Reanimated.View>
    </View>
  );
}

/** A stemmed glass leaning in to the toast. The glass tilts; the drink inside stays level. */
function Toast({ angle, bowl, children, drink, id, level, stem, top }: { angle: number; bowl: string; children?: ReactNode; drink: string; id: string; level: number; stem: number; top: number }) {
  const tilt = `rotate(${angle} 200 50)`;
  return <>
    <Defs><ClipPath id={id}><Path d={bowl} transform={tilt} /></ClipPath></Defs>
    <G transform={tilt}>
      <Rect fill={colors.ink} height={178 - top} width={3.5} x={stem - 1.75} y={top} />
      <Rect fill={colors.ink} height={3.5} rx={1.75} width={42} x={stem - 21} y={174.5} />
      <Path d={bowl} fill={GLASS} />
    </G>
    {children}
    <G clipPath={`url(#${id})`}><Rect fill={drink} height={HEIGHT} width={WIDTH} x={LEFT} y={level} /></G>
  </>;
}

const styles = StyleSheet.create({
  spark: { transformOrigin: '50% 21%' },
});
