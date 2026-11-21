import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { nativeMotionAvailable } from '../lib/nativeMotion';
import { useReducedMotion } from '../lib/motionPreferences';
const NativeContent = nativeMotionAvailable ? (require('./ContentTransitionNative') as typeof import('./ContentTransitionNative')).ContentTransitionNative : null;

/** Remount only the content transition, never the surrounding sheet. */
export function ContentTransition({ children, transitionKey }: { children: ReactNode; transitionKey: string }) {
  const last = useRef({ key: transitionKey, children }), previous = useRef<ReactNode>(null);
  if (last.current.key !== transitionKey) previous.current = last.current.children;
  last.current = { key: transitionKey, children };
  if (NativeContent) return <NativeContent key={transitionKey} previous={previous.current}>{children}</NativeContent>;
  return <Fallback key={transitionKey} previous={previous.current}>{children}</Fallback>;
}
function Fallback({ children, previous }: { children: ReactNode; previous: ReactNode }) {
  const [old, setOld] = useState(previous);
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => { const run = Animated.timing(progress, { toValue: 1, duration: reduced ? 0 : 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }); run.start(); const timer = setTimeout(() => setOld(null), reduced ? 0 : 260); return () => { run.stop(); clearTimeout(timer); }; }, [progress, reduced]);
  return <View style={{ flex: 1 }}>{old ? <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>{old}</View> : null}<Animated.View pointerEvents={old ? 'none' : 'auto'} style={{ flex: 1, opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>{children}</Animated.View></View>;
}
