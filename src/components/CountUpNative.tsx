import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, useWindowDimensions, type TextProps } from 'react-native';
import Reanimated, { cancelAnimation, Easing, ReduceMotion, useAnimatedProps, useAnimatedReaction, useSharedValue, withTiming } from 'react-native-reanimated';

const AnimatedInput = Reanimated.createAnimatedComponent(TextInput);

/** Native text updates avoid a React render for every counter on every frame. */
export function CountUpNative({ value, replay, style }: { value: number; replay: number; style?: TextProps['style'] }) {
  const target = Math.max(0, Math.trunc(Number.isFinite(value) ? value : 0));
  const number = useSharedValue(0);
  const shown = useSharedValue(0);
  const [availableWidth, setAvailableWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const typography = StyleSheet.flatten(style) ?? {};
  const baseSize = typography.fontSize ?? 28;
  const digits = String(target).padStart(2, '0').length;
  // The hidden Text measures height only. Android's editable text uses different
  // horizontal metrics, so give it the full stat cell and fit large counts there.
  const fontSize = availableWidth > 12 ? Math.min(baseSize * fontScale, (availableWidth - 12) / (digits * .7)) : baseSize * fontScale;
  const lineHeight = fontSize * Math.max(1.38, (typography.lineHeight ?? 0) / baseSize);
  const lastReplay = useRef(replay);
  useEffect(() => {
    if (lastReplay.current !== replay) number.value = 0;
    lastReplay.current = replay;
    // Small counts tick at an even rhythm; big counts get a little longer but never drag.
    // A gentle ease-out keeps the steps evenly spaced instead of bunching up then crawling.
    const duration = Math.min(1400, 500 + Math.min(target, 30) * 32);
    number.value = withTiming(target, { duration, easing: Easing.bezier(.33, .1, .25, 1), reduceMotion: ReduceMotion.System });
    return () => cancelAnimation(number);
  }, [number, replay, target]);
  // Only touch the native text when the visible number actually changes, not on every frame.
  useAnimatedReaction(() => Math.round(number.value), (current, previous) => {
    if (current !== previous) shown.value = current;
  });
  const animatedProps = useAnimatedProps(() => {
    const text = String(shown.value).padStart(2, '0');
    return { text, defaultValue: text };
  });
  return <View pointerEvents="none" accessible={false} onLayout={({ nativeEvent: { layout } }) => setAvailableWidth((width) => Math.abs(width - layout.width) < .5 ? width : layout.width)} style={s.container}>
    <Text accessible={false} allowFontScaling={false} numberOfLines={1} style={[style, s.metrics, { fontSize, lineHeight, opacity: 0 }]}>{String(target).padStart(2, '0')}</Text>
    <AnimatedInput accessible={false} importantForAccessibility="no-hide-descendants" editable={false} caretHidden allowFontScaling={false} multiline={false} underlineColorAndroid="transparent" animatedProps={animatedProps} style={[StyleSheet.absoluteFill, style, s.metrics, s.input, { fontSize, lineHeight }]} />
  </View>;
}
const s = StyleSheet.create({
  container: { alignSelf: 'stretch', paddingVertical: 4, minWidth: 0 },
  metrics: { textAlign: 'center', includeFontPadding: true },
  input: { paddingVertical: 0, paddingHorizontal: 6, margin: 0, textAlignVertical: 'center' },
});
