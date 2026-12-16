import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { Entrance } from './Motion';
import { ChaseMap, chaseMapAvailable } from './ChaseMap';
import { CHASE_TINT, clock, type ChaseBoundary, type Fix } from '../lib/chase';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

type Props = {
  cop: boolean; left: number; total: number;
  boundary: ChaseBoundary | null; fix: Fix | null; blocked: 'off' | 'denied' | 'rough' | null; onFixLocation: () => void;
};
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** The countdown: one ring that empties, and the time inside it. Nothing else. */
function Dial({ size, fraction, left, label }: { size: number; fraction: number; left: number; label: string }) {
  const stroke = 6, r = (size - stroke) / 2, around = 2 * Math.PI * r, centre = size / 2;
  const reduced = useReducedMotion();
  const offset = useRef(new Animated.Value(around * (1 - fraction))).current;
  // One second of travel per second, so the ring glides instead of stepping.
  useEffect(() => {
    const target = around * (1 - fraction);
    if (reduced) { offset.setValue(target); return; }
    const run = Animated.timing(offset, { toValue: target, duration: 1000, easing: Easing.linear, useNativeDriver: false });
    run.start(); return () => run.stop();
  }, [around, fraction, offset, reduced]);
  return <View accessible accessibilityRole="timer" accessibilityLabel={`${clock(left)} ${label}`} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Circle cx={centre} cy={centre} r={r} fill="none" stroke={colors.ink} strokeOpacity={.1} strokeWidth={stroke} />
      <AnimatedCircle cx={centre} cy={centre} r={r} fill="none" stroke={colors.ink} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${around} ${around}`} strokeDashoffset={offset} rotation={-90} origin={`${centre}, ${centre}`} />
    </Svg>
    <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.time, { fontSize: Math.round(size * .3), lineHeight: Math.round(size * .36), maxWidth: size * .8 }]}>{clock(left)}</Text>
  </View>;
}

/**
 * The role reveal, and nothing but: who you are, and the clock. One card in the role's colour that owns the screen
 * until the cops are released. No captions, no fine print.
 */
export function ChaseReveal({ cop, left, total, boundary, fix, blocked, onFixLocation }: Props) {
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const [mapOpen, setMapOpen] = useState(false);
  // Only a waiting cop can flip to the boundary map; a robber just gets the reveal and the clock.
  const canMap = cop && !!boundary && chaseMapAvailable();
  const dial = Math.floor(Math.min(space.width, space.height, 340));
  const label = cop ? 'until you’re released' : 'until the cops are released';
  return <View style={styles.screen}>
    <View style={[styles.card, { backgroundColor: cop ? CHASE_TINT.cop : CHASE_TINT.robber }]}>
      <View style={styles.top}>
        <Entrance distance={16} style={styles.identity}>
          <Text style={styles.kicker}>You’re</Text>
          <Text accessibilityRole="header" adjustsFontSizeToFit numberOfLines={1} style={styles.role}>{cop ? 'A cop' : 'A robber'}</Text>
        </Entrance>
        {canMap ? <Pressable accessibilityRole="button" accessibilityLabel={mapOpen ? 'Show the timer' : 'Show the boundary map'} accessibilityState={{ selected: mapOpen }} hitSlop={10} onPress={() => setMapOpen(open => !open)} style={[styles.toggle, mapOpen && styles.toggleOn]}>
          <Ionicons name={mapOpen ? 'timer-outline' : 'map-outline'} size={22} color={mapOpen ? 'white' : colors.ink} />
        </Pressable> : null}
      </View>

      <View style={styles.stage} onLayout={event => { const { width, height } = event.nativeEvent.layout; setSpace({ width: Math.floor(width), height: Math.floor(height) }); }}>
        {mapOpen && boundary && space.height >= 140 ? <ChaseMap height={space.height} me={fix} boundary={boundary} />
          : dial >= 150 ? <Dial size={dial} fraction={total > 0 ? Math.min(1, Math.max(0, left / total)) : 0} left={left} label={label} />
          : <Text accessibilityLabel={`${clock(left)} ${label}`} adjustsFontSizeToFit numberOfLines={1} style={[styles.time, { fontSize: 72, lineHeight: 80 }]}>{clock(left)}</Text>}
      </View>

      {mapOpen ? <Text accessibilityLabel={`${clock(left)} ${label}`} style={[styles.time, styles.timeBelow]}>{clock(left)}</Text> : null}
      {blocked ? <Pressable accessibilityRole="button" onPress={onFixLocation} style={styles.fix}><Ionicons name="alert-circle" size={20} color="white" /><Text style={styles.fixText}>{blocked === 'off' ? 'Location services are off.' : blocked === 'rough' ? 'Precise location is off.' : 'drink2 can’t see your location.'} Tap to fix.</Text></Pressable> : null}
    </View>
  </View>;
}

const INK = (alpha: number) => `rgba(17,17,15,${alpha})`;
const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 10, maxWidth: 560, width: '100%', alignSelf: 'center' },
  card: { flex: 1, borderRadius: 36, paddingHorizontal: 30, paddingTop: 30, paddingBottom: 30, gap: 24 },
  top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  identity: { flex: 1 },
  kicker: { fontFamily: fonts.medium, fontSize: 22, lineHeight: 30, color: INK(.6) },
  role: { fontFamily: fonts.extraBold, fontSize: 84, lineHeight: 92, letterSpacing: -3.5, color: colors.ink },
  toggle: { width: 48, height: 48, borderRadius: 24, borderWidth: 1.5, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  toggleOn: { backgroundColor: colors.ink },
  stage: { flex: 1, minHeight: 90, alignItems: 'center', justifyContent: 'center' },
  time: { fontFamily: fonts.bold, color: colors.ink, letterSpacing: -3, fontVariant: ['tabular-nums'], textAlign: 'center' },
  timeBelow: { fontSize: 56, lineHeight: 62 },
  fix: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, minHeight: 56, borderRadius: 18, backgroundColor: colors.ink },
  fixText: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21, color: 'white' },
});
