import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { colors } from '../theme';

type Props = { level: number };

const BODY = 46;
const NECK = 20;

/**
 * Cubes bottom-up, in the order they leave the bag. There is deliberately no fill layer: a flat
 * animated waterline is the single most container-like thing you can draw, and it was what made
 * earlier attempts read as a jar. The count of cubes is the level.
 */
const CUBES = [
  { left: 6, bottom: 3, size: 13, tilt: '-10deg' },
  { left: 19, bottom: 2, size: 12, tilt: '13deg' },
  { left: 29, bottom: 5, size: 11, tilt: '-6deg' },
  { left: 11, bottom: 14, size: 12, tilt: '17deg' },
  { left: 24, bottom: 16, size: 13, tilt: '-9deg' },
  { left: 8, bottom: 26, size: 11, tilt: '7deg' },
  { left: 21, bottom: 28, size: 12, tilt: '-14deg' },
];

export function IceBag({ level }: Props) {
  const filled = Math.round(Math.max(0, Math.min(1, level)) * CUBES.length);
  const slump = useRef(new Animated.Value(level)).current;

  useEffect(() => {
    Animated.spring(slump, { toValue: level, damping: 14, stiffness: 120, mass: .9, useNativeDriver: true }).start();
  }, [level, slump]);

  return (
    <Animated.View
      style={[styles.stack, {
        transform: [
          { scaleY: slump.interpolate({ inputRange: [0, 1], outputRange: [.86, 1] }) },
          { scaleX: slump.interpolate({ inputRange: [0, 1], outputRange: [1.05, 1] }) },
        ],
      }]}
    >
      {/* Heat seal: a row of welded teeth, wider than the neck it closes. */}
      <View style={styles.seal}>
        {[0, 1, 2, 3, 4, 5].map((tooth) => <View key={tooth} style={styles.tooth} />)}
      </View>

      {/* Gathered top. Sitting over the body's shoulder line is what gives the bag its taper —
          narrow where it is held, flaring out to a heavy base. */}
      <View style={styles.neck} />

      <View style={styles.body}>
        <View style={styles.chill} />
        {CUBES.map((cube, at) => <Cube key={`${cube.left}-${cube.bottom}`} cube={cube} shown={at < filled} />)}
        <View pointerEvents="none" style={styles.sheen} />
        <View pointerEvents="none" style={styles.crease} />
      </View>
    </Animated.View>
  );
}

function Cube({ cube, shown }: { cube: (typeof CUBES)[number]; shown: boolean }) {
  const pop = useRef(new Animated.Value(shown ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(pop, { toValue: shown ? 1 : 0, damping: 13, stiffness: 220, mass: .5, useNativeDriver: true }).start();
  }, [pop, shown]);
  return <Animated.View
    style={[styles.cube, {
      left: cube.left,
      bottom: cube.bottom,
      width: cube.size,
      height: cube.size,
      opacity: pop,
      transform: [{ rotate: cube.tilt }, { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [.35, 1], extrapolate: 'clamp' }) }],
    }]}
  />;
}

const styles = StyleSheet.create({
  stack: { width: BODY + 4, alignItems: 'center', justifyContent: 'flex-end' },
  seal: { flexDirection: 'row', gap: 1.5, zIndex: 3, marginBottom: -1 },
  tooth: { width: 4, height: 7, backgroundColor: colors.line, transform: [{ rotate: '45deg' }] },
  neck: {
    width: NECK,
    height: 13,
    borderLeftWidth: 1.5,
    borderRightWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.canvas,
    zIndex: 2,
    marginBottom: -1.5,
  },
  body: {
    width: BODY,
    height: 50,
    borderWidth: 1.5,
    borderColor: colors.line,
    // Shoulders round hard off the neck; the base is broad and barely rounded, so it sits and spreads.
    borderTopLeftRadius: 23,
    borderTopRightRadius: 23,
    borderBottomLeftRadius: 9,
    borderBottomRightRadius: 9,
    backgroundColor: colors.canvas,
    overflow: 'hidden',
  },
  chill: { ...StyleSheet.absoluteFillObject, backgroundColor: '#EDF6FA' },
  cube: { position: 'absolute', borderRadius: 3.5, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#CDE3EE' },
  sheen: { position: 'absolute', left: 9, top: 16, bottom: 12, width: 4, borderRadius: 2, backgroundColor: '#FFFFFFA6' },
  crease: { position: 'absolute', right: 11, top: 14, width: 1.5, height: 18, borderRadius: 1, backgroundColor: '#00000012', transform: [{ rotate: '20deg' }] },
});
