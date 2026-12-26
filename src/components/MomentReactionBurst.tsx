import { useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import Reanimated, { cancelAnimation, Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';

export type BurstOrigin = { x: number; y: number };

const COUNT = Platform.OS === 'android' ? 64 : 90;
/** All times are in milliseconds on one shared clock. */
const DURATION = 3300;
const SPAWN_WINDOW = 1300;
const RIPPLE = 220;
const HERO_SIZE = 104;
const HERO_LIFE = 1050;
const REDUCED_LIFE = 900;

type Piece = { spawn: number; life: number; x: number; travel: number; drift: number; sway: number; swaySpeed: number; phase: number; size: number; tilt: number };

/** Mostly small emoji far back, some mid-size, and a few huge ones that rush past the front. */
function makePieces(width: number, height: number, fromX: number): Piece[] {
  return Array.from({ length: COUNT }, (_, index) => {
    // Golden-ratio lanes fill the width evenly, where pure random would leave clumps and holes.
    const lane = (index * .618034 + Math.random() * .05) % 1;
    const front = index % 11 === 5;
    const middle = !front && index % 3 === 0;
    const size = front ? 68 + Math.random() * 24 : middle ? 40 + Math.random() * 14 : 24 + Math.random() * 12;
    return {
      // A dense crest first, thinning into stragglers, rippling outwards from under the finger.
      spawn: 60 + Math.pow(index / COUNT, 1.5) * SPAWN_WINDOW + Math.abs(lane - fromX / width) * RIPPLE,
      life: (front ? 1250 : middle ? 1400 : 1500) + Math.random() * 200,
      x: lane * width,
      travel: height * (front ? .95 + Math.random() * .3 : .5 + Math.random() * .65),
      drift: (Math.random() - .5) * 90,
      sway: 8 + Math.random() * 20,
      swaySpeed: .8 + Math.random() * .9,
      phase: Math.random() * Math.PI * 2,
      size,
      tilt: 10 + Math.random() * 18,
    };
  }).sort((a, b) => a.size - b.size);
}

/**
 * Reacting sets off an eruption: one big emoji springs out of the tap, then a wall of them surges up from the
 * bottom of the screen, stretching as they launch, swaying as they slow, and popping like bubbles at the top.
 */
export function MomentReactionBurst({ id, emoji, origin, onFinished }: { id: number; emoji: string; origin?: BurstOrigin; heroAt?: BurstOrigin; onFinished: (id: number) => void }) {
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const clock = useSharedValue(0);
  const [from] = useState<BurstOrigin>(() => origin ?? { x: width - 34, y: height - 170 });
  const pieces = useMemo(() => reduced ? [] : makePieces(width, height, from.x), [from, height, reduced, width]);

  useEffect(() => {
    const done = () => onFinished(id);
    const duration = reduced ? REDUCED_LIFE : DURATION;
    clock.value = 0;
    clock.value = withTiming(duration, { duration, easing: Easing.linear }, (finished) => { if (finished) runOnJS(done)(); });
    const ticks: ReturnType<typeof setTimeout>[] = [];
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    if (!reduced) {
      // A thump as the crest breaks, then a fizz of ticks that spreads out as the stragglers leave.
      ticks.push(setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => undefined), 150));
      for (let tick = 1; tick <= 16; tick++) ticks.push(setTimeout(() => void Haptics.selectionAsync().catch(() => undefined), 190 + tick * 45 + tick * tick * 2.6));
    }
    return () => { cancelAnimation(clock); ticks.forEach(clearTimeout); };
  }, [clock, id, onFinished, reduced]);

  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.overlay}>
    {pieces.map((piece, index) => <RisingEmoji key={index} clock={clock} emoji={emoji} piece={piece} floor={height} />)}
    <HeroEmoji clock={clock} emoji={emoji} from={from} width={width} reduced={reduced} />
  </View>;
}

function RisingEmoji({ clock, emoji, piece, floor }: { clock: SharedValue<number>; emoji: string; piece: Piece; floor: number }) {
  const box = piece.size * 1.5;
  const style = useAnimatedStyle(() => {
    const p = (clock.value - piece.spawn) / piece.life;
    if (p <= 0 || p >= 1) return { opacity: 0, transform: [{ translateX: 0 }, { translateY: floor + box }, { rotate: '0deg' }, { scaleX: 1 }, { scaleY: 1 }] };
    // Shot upwards, then slowing into a float that never quite stops.
    const rise = .78 * (1 - Math.pow(1 - p, 3)) + .22 * p;
    const stretch = .32 * Math.pow(1 - p, 5);
    // The bubble pop: a quick swell, then gone.
    const end = Math.max(0, (p - .86) / .14);
    const pop = end < .45 ? 1 + (end / .45) * .35 : 1.35 * (1 - (end - .45) / .55);
    const swing = piece.phase + p * Math.PI * 2 * piece.swaySpeed;
    return {
      opacity: end > .45 ? 1 - (end - .45) / .55 : 1,
      transform: [
        { translateX: piece.x - box / 2 + piece.drift * rise + Math.sin(swing) * piece.sway * Math.min(1, p * 3) },
        { translateY: floor + box * .2 - (piece.travel + box) * rise },
        { rotate: `${Math.cos(swing) * piece.tilt}deg` },
        { scaleX: pop * (1 - stretch * .6) },
        { scaleY: pop * (1 + stretch) },
      ],
    };
  });
  return <Reanimated.View style={[s.piece, { width: box, height: box }, style]}><Text allowFontScaling={false} style={{ fontSize: piece.size, lineHeight: box }}>{emoji}</Text></Reanimated.View>;
}

/** The emoji you picked, springing out of the button. With reduced motion it simply fades in and out. */
function HeroEmoji({ clock, emoji, from, width, reduced }: { clock: SharedValue<number>; emoji: string; from: BurstOrigin; width: number; reduced: boolean }) {
  const box = HERO_SIZE * 1.5;
  // Buttons sit against the edge, so it swings inwards far enough to be seen whole.
  const restX = Math.min(width - box / 2, Math.max(box / 2, from.x));
  const style = useAnimatedStyle(() => {
    const p = clock.value / (reduced ? REDUCED_LIFE : HERO_LIFE);
    if (p >= 1) return { opacity: 0, transform: [{ translateX: restX - box / 2 }, { translateY: from.y - box / 2 }, { rotate: '0deg' }, { scale: 0 }] };
    if (reduced) return {
      opacity: Math.min(1, p / .2, (1 - p) / .3),
      transform: [{ translateX: restX - box / 2 }, { translateY: from.y - box / 2 - 70 }, { rotate: '0deg' }, { scale: .7 }],
    };
    // A damped spring: overshoots, wobbles, settles.
    const spring = 1 - Math.exp(-7 * p) * Math.cos(p * 17);
    const out = 1 - Math.pow(1 - p, 3);
    const end = Math.max(0, (p - .82) / .18);
    const pop = end < .4 ? 1 + (end / .4) * .3 : 1.3 * (1 - (end - .4) / .6);
    return {
      opacity: end > .4 ? 1 - (end - .4) / .6 : 1,
      transform: [
        { translateX: from.x + (restX - from.x) * Math.min(1, out * 1.6) - box / 2 },
        { translateY: from.y - box / 2 - 130 * out },
        { rotate: `${Math.sin(p * 15) * 16 * (1 - p)}deg` },
        { scale: Math.max(0, spring) * pop },
      ],
    };
  });
  return <Reanimated.View style={[s.piece, { width: box, height: box }, style]}><Text allowFontScaling={false} style={{ fontSize: HERO_SIZE, lineHeight: box }}>{emoji}</Text></Reanimated.View>;
}

const s = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, overflow: 'hidden', zIndex: 10 },
  piece: { position: 'absolute', left: 0, top: 0, alignItems: 'center', justifyContent: 'center' },
});
