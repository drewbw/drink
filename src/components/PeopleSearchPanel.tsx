import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors } from '../theme';

/** Search stays mounted while the measured results resize inside the same surface. */
export function PeopleSearchPanel({ search, children }: { search: ReactNode; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [measured, setMeasured] = useState(0);
  const height = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    height.stopAnimation();
    if (reduced) { height.setValue(measured); return; }
    const animation = Animated.timing(height, { toValue: measured, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [height, measured, reduced]);
  return <View style={styles.panel}>
    {search}
    <View style={styles.divider} />
    <Animated.View style={{ height, overflow: 'hidden' }}>
      <View onLayout={(event) => { const next = Math.ceil(event.nativeEvent.layout.height); setMeasured((current) => Math.abs(current - next) >= 1 ? next : current); }} style={styles.results}>{children}</View>
    </Animated.View>
  </View>;
}
const styles = StyleSheet.create({
  panel: { marginTop: 27, borderRadius: 20, backgroundColor: colors.surface, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginHorizontal: 16 },
  results: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
});
