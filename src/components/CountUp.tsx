import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type TextProps } from 'react-native';
import Reanimated, { cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';
import { nativeMotionAvailable } from '../lib/nativeMotion';
const NativeCount = nativeMotionAvailable ? (require('./CountUpNative') as typeof import('./CountUpNative')).CountUpNative : null;

/** One cancellable animation per number; screen focus supplies a new replay key. */
export function CountUp({ value, replay, style }: { value: number; replay: number; style?: TextProps['style'] }) {
  const digits = String(Math.max(0, Math.trunc(Number.isFinite(value) ? value : 0))).padStart(2, '0').length;
  // Everyday counts roll like liquid digit wheels; very long numbers keep the fitted counter.
  if (nativeMotionAvailable && digits <= 4) return <LiquidCount value={value} replay={replay} style={style} />;
  if (NativeCount) return <NativeCount value={value} replay={replay} style={style} />;
  return <FallbackCount value={value} replay={replay} style={style} />;
}

// A padding 9 above and 0 below let the spring overshoot past either end without showing a gap.
const WHEEL = ['9', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

/**
 * Each digit is a wheel that rolls up to its value on a soft, slightly wobbly spring, starting
 * from the ones column. Uses the caller's exact text style, so font and spacing are unchanged.
 */
function LiquidCount({ value, replay, style }: { value: number; replay: number; style?: TextProps['style'] }) {
  const reduced = useReducedMotion();
  const target = Math.max(0, Math.trunc(Number.isFinite(value) ? value : 0));
  const text = String(target).padStart(2, '0');
  const flat = StyleSheet.flatten(style) ?? {};
  const lineHeight = flat.lineHeight ?? (flat.fontSize ?? 28) * 1.4;
  return <View accessible={false} pointerEvents="none" style={s.row}>
    {text.split('').map((digit, index) => <LiquidDigit
      key={`${text.length}-${index}`}
      digit={Number(digit)}
      order={text.length - 1 - index}
      replay={replay}
      style={style}
      lineHeight={lineHeight}
      reduced={reduced}
    />)}
  </View>;
}

function LiquidDigit({ digit, order, replay, style, lineHeight, reduced }: { digit: number; order: number; replay: number; style?: TextProps['style']; lineHeight: number; reduced: boolean }) {
  const position = useSharedValue(reduced ? digit : 0);
  const lastReplay = useRef(replay);
  useEffect(() => {
    if (reduced) { position.value = digit; return; }
    if (lastReplay.current !== replay) position.value = 0;
    lastReplay.current = replay;
    position.value = withDelay(order * 90, withSpring(digit, { damping: 12, stiffness: 62, mass: 1.1 }));
    return () => cancelAnimation(position);
  }, [digit, order, position, reduced, replay]);
  const wheel = useAnimatedStyle(() => ({
    transform: [{ translateY: -(Math.min(10, Math.max(-1, position.value)) + 1) * lineHeight }],
  }));
  return <View style={[s.column, { height: lineHeight }]}>
    {/* Sizes the column to the resting digit so spacing matches plain text exactly. */}
    <Text accessible={false} allowFontScaling={false} style={[style, s.sizer, { lineHeight }]}>{digit}</Text>
    <Reanimated.View style={[s.wheel, wheel]}>
      {WHEEL.map((glyph, index) => <Text key={index} accessible={false} allowFontScaling={false} style={[style, s.glyph, { lineHeight, height: lineHeight }]}>{glyph}</Text>)}
    </Reanimated.View>
  </View>;
}

function FallbackCount({ value, replay, style }: { value: number; replay: number; style?: TextProps['style'] }) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;
  const [display, setDisplay] = useState(0);
  const target = Math.max(0, Math.trunc(Number.isFinite(value) ? value : 0));
  const lastReplay = useRef(replay);
  useEffect(() => {
    progress.stopAnimation();
    if (lastReplay.current !== replay) { progress.setValue(0); setDisplay(0); }
    lastReplay.current = replay;
    if (reduced) { progress.setValue(target); setDisplay(target); return; }
    const listener = progress.addListener(({ value: count }) => setDisplay(Math.round(count)));
    const animation = Animated.timing(progress, { toValue: target, duration: 1250, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start(({ finished }) => { if (finished) setDisplay(target); });
    return () => { animation.stop(); progress.removeListener(listener); };
  }, [progress, reduced, replay, target]);
  return <Text accessible={false} numberOfLines={1} adjustsFontSizeToFit style={[style, { alignSelf: 'stretch', textAlign: 'center', paddingVertical: 4 }]}>{String(display).padStart(2, '0')}</Text>;
}

const s = StyleSheet.create({
  row: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'center', paddingVertical: 4 },
  // A hair of negative margin pulls each digit a touch closer to its neighbour.
  column: { overflow: 'hidden', alignItems: 'center', marginHorizontal: -0.6 },
  sizer: { opacity: 0, includeFontPadding: false },
  wheel: { position: 'absolute', top: 0, left: -8, right: -8 },
  glyph: { textAlign: 'center', includeFontPadding: false },
});
