import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from '../lib/motionPreferences';
import { fonts } from '../theme';

/** Fixed reels and native transforms: a busy bar does not create animation nodes on every render. */
export function RollingCounter({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const count = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(Number.isFinite(value) ? value : 0)));
  const digits = String(count).padStart(3, '0');
  const size = digits.length > 7 ? 19 : digits.length > 5 ? 25 : 30;
  return <View accessible accessibilityLabel={`${count.toLocaleString()} total drinks served`} style={styles.counter}>
    {Array.from(digits).map((digit, index) => <DigitReel key={digits.length - index} digit={digit} size={size} reduced={reduced} />)}
  </View>;
}

function DigitReel({ digit, size, reduced }: { digit: string; size: number; reduced: boolean }) {
  const [pair, setPair] = useState([digit, digit]);
  const target = useRef(digit);
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => { if (reduced) { y.stopAnimation(); y.setValue(-48); } }, [reduced, y]);
  useEffect(() => {
    if (target.current === digit) return;
    const previous = target.current;
    target.current = digit;
    y.stopAnimation();
    y.setValue(0);
    setPair([previous, digit]);
    if (reduced) { y.setValue(-48); return; }
    const motion = Animated.timing(y, { toValue: -48, duration: 460, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    motion.start();
    return () => motion.stop();
  }, [digit, reduced, y]);
  return <View importantForAccessibility="no-hide-descendants" style={[styles.reel, { width: size + 7 }]}>
    <Animated.View style={{ transform: [{ translateY: y }] }}>{pair.map((number, index) => <Text key={index} style={[styles.digit, { fontSize: size }]}>{number}</Text>)}</Animated.View>
    <View pointerEvents="none" style={styles.seam} /><View pointerEvents="none" style={styles.shine} />
  </View>;
}
const styles = StyleSheet.create({
  counter: { flexDirection: 'row', gap: 3, backgroundColor: '#17191C', padding: 6, borderRadius: 12, borderWidth: 1, borderColor: '#313337' },
  reel: { height: 48, overflow: 'hidden', backgroundColor: '#26292D', borderRadius: 6 },
  digit: { height: 48, lineHeight: 48, textAlign: 'center', color: '#FCFAF5', fontFamily: fonts.semibold, fontVariant: ['tabular-nums'], includeFontPadding: false },
  seam: { position: 'absolute', left: 0, right: 0, top: 24, height: 1, backgroundColor: '#141518', opacity: .55 },
  shine: { position: 'absolute', left: 0, right: 0, top: 0, height: 1, backgroundColor: '#FFFFFF', opacity: .09 },
});
