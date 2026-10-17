import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Text, type TextProps } from 'react-native';
import { useReducedMotion } from '../lib/motionPreferences';

/** One cancellable animation per number; screen focus supplies a new replay key. */
export function CountUp({ value, replay, style }: { value: number; replay: number; style?: TextProps['style'] }) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;
  const [display, setDisplay] = useState(0);
  const target = Math.max(0, Math.trunc(Number.isFinite(value) ? value : 0));
  useEffect(() => {
    progress.stopAnimation();
    progress.setValue(0);
    setDisplay(reduced ? target : 0);
    if (reduced) return;
    const listener = progress.addListener(({ value: fraction }) => setDisplay(Math.round(target * fraction)));
    const animation = Animated.timing(progress, { toValue: 1, duration: 1050, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start(({ finished }) => { if (finished) setDisplay(target); });
    return () => { animation.stop(); progress.removeListener(listener); };
  }, [progress, reduced, replay, target]);
  return <Text accessible={false} style={style}>{String(display).padStart(2, '0')}</Text>;
}
