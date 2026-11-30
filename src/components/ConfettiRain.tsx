import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import Reanimated, { cancelAnimation, Easing, interpolate, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';

const CYCLE = 5200;

type Drop = { x: number; offset: number; speed: number; sway: number; flip: number; spin: number; w: number; h: number; round: boolean; color: string };

/**
 * Confetti that keeps falling across the whole screen for as long as it's mounted. One clock drives every piece,
 * each on its own lane and speed; pieces wait above the screen until their first lap, so the rain builds in.
 */
export function ConfettiRain({ width, height, reduced, palette, count = 110, delay = 500 }: { width: number; height: number; reduced: boolean; palette: string[]; count?: number; delay?: number }) {
  const clock = useSharedValue(0);
  const [drops] = useState<Drop[]>(() => Array.from({ length: count }, (_, index) => ({
    x: Math.random(),
    offset: Math.random(),
    speed: .75 + Math.random() * .6,
    sway: 8 + Math.random() * 26,
    flip: 2 + Math.random() * 5,
    spin: (Math.random() - .5) * 900,
    w: 5 + Math.random() * 5,
    h: 9 + Math.random() * 8,
    round: Math.random() < .2,
    color: palette[index % palette.length],
  })));
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => { const listener = AppState.addEventListener('change', (state) => setForeground(state === 'active')); return () => listener.remove(); }, []);
  useEffect(() => {
    if (reduced || !foreground) return;
    // Resumes from where it paused; the clock is long enough that it never visibly wraps.
    const from = clock.value;
    clock.value = withDelay(from ? 0 : delay, withRepeat(withTiming(from + 1000, { duration: CYCLE * 1000, easing: Easing.linear }), -1));
    return () => cancelAnimation(clock);
  }, [clock, delay, foreground, reduced]);
  if (reduced) return null;
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    {drops.map((drop, index) => <RainPiece key={index} drop={drop} clock={clock} width={width} height={height} />)}
  </View>;
}

function RainPiece({ drop, clock, width, height }: { drop: Drop; clock: SharedValue<number>; width: number; height: number }) {
  const style = useAnimatedStyle(() => {
    const travel = clock.value * drop.speed + drop.offset;
    const arrived = travel >= 1;
    const p = travel - Math.floor(travel);
    const s = clock.value * CYCLE / 1000;
    return {
      opacity: arrived ? interpolate(p, [0, .05, .85, 1], [0, 1, 1, 0]) : 0,
      transform: [
        { translateX: drop.x * width + Math.sin(s * drop.flip * .6) * drop.sway - drop.w / 2 },
        { translateY: -30 + p * (height + 60) },
        { rotate: `${drop.spin * s}deg` },
        { scaleY: drop.round ? 1 : Math.cos(s * drop.flip * 2) },
      ],
    };
  });
  return <Reanimated.View style={[styles.piece, { width: drop.w, height: drop.round ? drop.w : drop.h, borderRadius: drop.round ? drop.w / 2 : 1.5, backgroundColor: drop.color }, style]} />;
}

const styles = StyleSheet.create({ piece: { position: 'absolute', left: 0, top: 0 } });
