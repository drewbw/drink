import { useEffect, useState } from 'react';
import { StyleSheet, Text, View, type TextStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, { cancelAnimation, Easing, interpolate, useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors } from '../theme';

const EASE = Easing.bezierFn(.22, 1, .36, 1);
const LINE_STAGGER = 130;
const LINE_DURATION = 1150;
const FEATHER = 96; // width of the soft edge on the reveal

/**
 * The greeting is the exact same single Text as before, so wrapping and spacing are untouched.
 * A canvas-coloured veil with a feathered edge slides off each line in turn while the text
 * settles up into place, so the words appear to be written in, line by line.
 */
export function GreetingReveal({ text, ready, style }: { text: string; ready: boolean; style: TextStyle[] | TextStyle }) {
  const reduced = useReducedMotion();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const progress = useSharedValue(reduced ? 1 : 0);
  const flat = StyleSheet.flatten(style) as TextStyle;
  const lineHeight = flat.lineHeight ?? 60;
  const lines = box.height ? Math.max(1, Math.round(box.height / lineHeight)) : 0;
  const total = LINE_DURATION + Math.max(0, lines - 1) * LINE_STAGGER;
  const started = ready && box.width > 0;

  useEffect(() => {
    if (!started) return;
    if (reduced) { progress.value = 1; return; }
    progress.value = withDelay(120, withTiming(1, { duration: total, easing: Easing.linear }));
    return () => cancelAnimation(progress);
    // The entrance plays once, when the text and its layout are both ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, reduced]);

  const rise = useAnimatedStyle(() => {
    const p = EASE(Math.min(1, progress.value * total / LINE_DURATION));
    return {
      opacity: interpolate(p, [0, .35], [0, 1], 'clamp'),
      transform: [{ translateY: interpolate(p, [0, 1], [10, 0]) }],
    };
  });

  return <View onLayout={({ nativeEvent: { layout } }) => setBox((current) => current.width === layout.width && current.height === layout.height ? current : { width: layout.width, height: layout.height })}>
    <Reanimated.View style={[!ready && styles.hidden, rise]}>
      <Text accessibilityRole="header" style={style}>{text}</Text>
    </Reanimated.View>
    {!reduced && lines ? Array.from({ length: lines }, (_, index) => <LineVeil key={index} index={index} lineHeight={lineHeight} width={box.width} progress={progress} total={total} />) : null}
  </View>;
}

function LineVeil({ index, lineHeight, width, progress, total }: { index: number; lineHeight: number; width: number; progress: SharedValue<number>; total: number }) {
  const start = index * LINE_STAGGER / total;
  const span = LINE_DURATION / total;
  const veil = useAnimatedStyle(() => {
    const local = EASE(Math.min(1, Math.max(0, (progress.value - start) / span)));
    // Fully covering at 0, fully cleared (feather and all) at 1.
    return { transform: [{ translateX: interpolate(local, [0, 1], [-FEATHER, width + 8]) }] };
  });
  return <Reanimated.View pointerEvents="none" style={[styles.veil, { top: index * lineHeight, height: lineHeight + 2, width: width + FEATHER * 2 }, veil]}>
    <LinearGradient colors={[`${colors.canvas}00`, colors.canvas]} start={{ x: 0, y: .5 }} end={{ x: 1, y: .5 }} style={styles.feather} />
    <View style={[styles.solid, { width: width + FEATHER }]} />
  </Reanimated.View>;
}

const styles = StyleSheet.create({
  hidden: { opacity: 0 },
  veil: { position: 'absolute', left: 0, flexDirection: 'row' },
  feather: { width: FEATHER, height: '100%' },
  solid: { height: '100%', backgroundColor: colors.canvas },
});
