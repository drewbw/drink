import { useEffect, useMemo } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import Reanimated, { cancelAnimation, Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';

export type BurstOrigin = { x: number; y: number };
const DURATION = 2300;
const COUNT = 28;

type Bubble = { spawn: number; life: number; rise: number; drift: number; sway: number; swaySpeed: number; phase: number; size: number; wobble: number };

/**
 * A stream of emoji bubbles. Each one pops out of the button with a springy overshoot, floats up
 * at its own pace with a lazy sway and a little wobble, and fades near the top. They leave in a
 * quick, bubbly rhythm, matched by a run of soft haptic ticks.
 */
export function MomentReactionBurst({ id, emoji, origin, onFinished }: { id: number; emoji: string; origin?: BurstOrigin; heroAt?: BurstOrigin; onFinished: (id: number) => void }) {
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const t = useSharedValue(0);
  const from = origin ?? { x: width - 34, y: height - 170 };
  const lean = from.x > width * .62 ? -1 : from.x < width * .38 ? 1 : 0;

  const bubbles = useMemo<Bubble[]>(() => Array.from({ length: reduced ? 5 : COUNT }, (_, index) => {
    const hero = index === 0;
    const spawn = hero ? 0 : Math.pow(index / COUNT, 1.25) * .34 + Math.random() * .02;
    return {
      spawn,
      life: .5 + Math.random() * .16,
      rise: Math.min(height * .78, (hero ? 300 : 260) + Math.random() * 380),
      drift: (lean * (40 + Math.random() * 120)) + (Math.random() - .5) * 140,
      sway: 8 + Math.random() * 18,
      swaySpeed: 1.2 + Math.random() * 1.6,
      phase: Math.random() * Math.PI * 2,
      size: hero ? 54 : index % 7 === 0 ? 42 : 22 + Math.random() * 16,
      wobble: 6 + Math.random() * 12,
    };
  }), [height, lean, reduced]);

  useEffect(() => {
    const done = () => onFinished(id);
    t.value = 0;
    t.value = withTiming(1, { duration: DURATION, easing: Easing.linear }, (finished) => { if (finished) runOnJS(done)(); });
    const ticks: ReturnType<typeof setTimeout>[] = [];
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    if (!reduced) for (let tick = 1; tick <= 9; tick++) ticks.push(setTimeout(() => void Haptics.selectionAsync().catch(() => undefined), tick * 62 + tick * tick * 4));
    return () => { cancelAnimation(t); ticks.forEach(clearTimeout); };
  }, [id, onFinished, reduced, t]);

  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.overlay}>
    {bubbles.map((bubble, index) => <EmojiBubble key={index} t={t} emoji={emoji} from={from} bubble={bubble} />)}
  </View>;
}

function EmojiBubble({ t, emoji, from, bubble }: { t: SharedValue<number>; emoji: string; from: BurstOrigin; bubble: Bubble }) {
  const BOX = bubble.size * 1.5;
  const style = useAnimatedStyle(() => {
    const local = (t.value - bubble.spawn) / bubble.life;
    if (local <= 0 || local >= 1) return { opacity: 0, transform: [{ translateX: -999 }, { translateY: -999 }] };
    // Pop: quick overshoot to 1.3, then settle to 1.
    const popT = Math.min(1, local / .14);
    const pop = popT < .6 ? (popT / .6) * 1.3 : 1.3 - ((popT - .6) / .4) * .3;
    // Rise: eases out so they float rather than fly.
    const rise = 1 - Math.pow(1 - local, 2.4);
    const sway = Math.sin(bubble.phase + local * Math.PI * 2 * bubble.swaySpeed) * bubble.sway * Math.min(1, local * 4);
    const fade = local > .62 ? 1 - (local - .62) / .38 : 1;
    return {
      opacity: Math.min(1, local / .05) * fade,
      transform: [
        { translateX: from.x - BOX / 2 + bubble.drift * rise + sway },
        { translateY: from.y - BOX / 2 - bubble.rise * rise },
        { scale: pop * (1 - Math.max(0, local - .75) * .6) },
        { rotate: `${Math.sin(bubble.phase * 1.7 + local * Math.PI * 3) * bubble.wobble}deg` },
      ],
    };
  });
  return <Reanimated.View style={[s.bubble, { width: BOX, height: BOX }, style]}><Text allowFontScaling={false} style={{ fontSize: bubble.size, lineHeight: BOX }}>{emoji}</Text></Reanimated.View>;
}

const s = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, overflow: 'hidden', zIndex: 10 },
  bubble: { position: 'absolute', left: 0, top: 0, alignItems: 'center', justifyContent: 'center' },
});
