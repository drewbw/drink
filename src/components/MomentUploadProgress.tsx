import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { useReducedMotion } from '../lib/motionPreferences';
import { nativeMotionAvailable } from '../lib/nativeMotion';

const NativeFill = nativeMotionAvailable ? (require('./MomentUploadProgressNative') as typeof import('./MomentUploadProgressNative')).MomentUploadProgressNative : null;
export function MomentUploadProgress({ progress }: { progress: number }) {
  const value = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  return <View accessibilityRole="progressbar" accessibilityLabel="Uploading moment" accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }} style={styles.track}>
    {NativeFill ? <NativeFill progress={value} /> : <FallbackFill progress={value} />}
  </View>;
}
function FallbackFill({ progress }: { progress: number }) {
  const amount = useRef(new Animated.Value(0)).current, reduced = useReducedMotion();
  useEffect(() => {
    const animation = Animated.timing(amount, { toValue: progress, duration: reduced ? 0 : 240, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false });
    animation.start(); return () => animation.stop();
  }, [progress, reduced, amount]);
  return <Animated.View style={[styles.fill, { transform: [{ scaleX: amount }] }]} />;
}
const styles = StyleSheet.create({ track: { height: 3, marginTop: 14, marginHorizontal: 24, backgroundColor: '#FFFFFF22', borderRadius: 2, overflow: 'hidden' }, fill: { flex: 1, backgroundColor: '#D6ECD9', borderRadius: 99, transformOrigin: 'left center' } });
