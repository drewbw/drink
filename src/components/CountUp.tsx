import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Text, type TextProps } from 'react-native';
import { useReducedMotion } from '../lib/motionPreferences';
import { nativeMotionAvailable } from '../lib/nativeMotion';
const NativeCount = nativeMotionAvailable ? (require('./CountUpNative') as typeof import('./CountUpNative')).CountUpNative : null;

/** One cancellable animation per number; screen focus supplies a new replay key. */
export function CountUp({ value, replay, style }: { value: number; replay: number; style?: TextProps['style'] }) {
  if (NativeCount) return <NativeCount value={value} replay={replay} style={style} />;
  return <FallbackCount value={value} replay={replay} style={style} />;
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
