import { useAmbientMotion } from '../lib/motionActivity';
import { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { colors } from '../theme';

/** `level` is 0-1 of the bottle's own capacity, so a shelf can show how much is actually left. */
type Props = { level: number; tint: string };

const WALL = 1.5;
const BODY = 40;
const NECK = 12;
/** Inside the glass, which is what the liquid and the waves actually live in. */
const INNER = BODY - WALL * 2;
/**
 * Each wave is a near-circle a good deal wider than the bottle, sunk so only its crown breaks the
 * surface. Rounding the corners to 43% rather than a true 50% leaves a slight lobe, so spinning it
 * raises and drops the surface by a couple of pixels — a ripple, without a single extra view.
 */
const WAVE = Math.round(INNER * 1.9);

export const Bottle = memo(function Bottle({ level, tint }: Props) {
  const active = useAmbientMotion();
  const on = level > 0;
  const fill = useRef(new Animated.Value(level)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const crest = useRef(new Animated.Value(0)).current;
  const swell = useRef(new Animated.Value(0)).current;
  const first = useRef(true);

  useEffect(() => {
    if (!active) { fill.stopAnimation(); fill.setValue(level); pop.stopAnimation(); pop.setValue(1); first.current = false; return; }
    if (first.current) {
      first.current = false;
      return;
    }
    const filling = Animated.spring(fill, { toValue: level, damping: 11, stiffness: 120, mass: .9, useNativeDriver: true, isInteraction: false });
    const bump = Animated.sequence([
      Animated.spring(pop, { toValue: on ? 1.06 : .96, damping: 12, stiffness: 320, mass: .5, useNativeDriver: true, isInteraction: false }),
      Animated.spring(pop, { toValue: 1, damping: 14, stiffness: 260, mass: .5, useNativeDriver: true, isInteraction: false }),
    ]);
    filling.start(); bump.start();
    return () => { filling.stop(); bump.stop(); };
  }, [active, fill, level, on, pop]);

  // The surface only moves while there is something in the bottle, so an untouched shelf of thirty
  // empty bottles runs no animations at all.
  useEffect(() => {
    if (!on || !active) return;
    crest.setValue(0);
    swell.setValue(0);
    const loops = [
      Animated.loop(Animated.timing(crest, { toValue: 1, duration: 3600, easing: Easing.linear, useNativeDriver: true, isInteraction: false })),
      Animated.loop(Animated.timing(swell, { toValue: 1, duration: 5300, easing: Easing.linear, useNativeDriver: true, isInteraction: false })),
    ];
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [active, crest, on, swell]);

  const spin = (value: Animated.Value, backwards = false) => ({
    transform: [{ rotate: value.interpolate({ inputRange: [0, 1], outputRange: backwards ? ['360deg', '0deg'] : ['0deg', '360deg'] }) }],
  });

  return (
    <Animated.View style={[styles.bottle, { transform: [{ scale: pop }] }]}>
      <View style={[styles.cap, on && styles.capOn]} />
      <View style={styles.neck} />

      {/* Neck, shoulder and body are one silhouette: a single wall of constant width whose top
          corners round hard enough to read as shoulders. Nothing steps in or out. */}
      <View style={styles.vessel}>
        <Animated.View style={[styles.liquid, { height: 54, transform: [{ translateY: fill.interpolate({ inputRange: [0, 1], outputRange: [54, 0], extrapolate: 'clamp' }) }] }]}>
          <View style={[styles.pour, { backgroundColor: tint }]} />
          {on ? <>
            <Animated.View style={[styles.wave, styles.waveBack, { backgroundColor: tint }, spin(swell, true)]} />
            <Animated.View style={[styles.wave, { backgroundColor: tint }, spin(crest)]} />
          </> : null}
        </Animated.View>

        <Animated.View pointerEvents="none" style={[styles.label, { opacity: fill.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }) }]} />
        <View pointerEvents="none" style={styles.shine} />
      </View>
    </Animated.View>
  );
});

/** The empty slot at the end of a shelf: dashed glass waiting for something the catalog missed. */
export function GhostBottle() {
  return (
    <View style={styles.bottle}>
      <View style={[styles.cap, styles.capGhost]} />
      <View style={[styles.neck, styles.ghostEdge]} />
      <View style={[styles.vessel, styles.ghostEdge]} />
    </View>
  );
}

const styles = StyleSheet.create({
  bottle: { alignItems: 'center', justifyContent: 'flex-end' },
  cap: { width: 14, height: 7, borderTopLeftRadius: 3, borderTopRightRadius: 3, backgroundColor: colors.line },
  capOn: { backgroundColor: colors.ink },
  neck: {
    width: NECK,
    height: 17,
    borderLeftWidth: WALL,
    borderRightWidth: WALL,
    borderColor: colors.line,
    backgroundColor: colors.canvas,
    // Tucks under the shoulder so the two walls meet as one line instead of butting together.
    marginBottom: -WALL,
    zIndex: 2,
  },
  vessel: {
    width: BODY,
    height: 64,
    borderWidth: WALL,
    borderColor: colors.line,
    borderTopLeftRadius: 15,
    borderTopRightRadius: 15,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
    backgroundColor: colors.canvas,
    overflow: 'hidden',
  },
  liquid: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  pour: StyleSheet.absoluteFill,
  wave: { position: 'absolute', left: (INNER - WAVE) / 2, top: -5, width: WAVE, height: WAVE, borderRadius: WAVE * .41 },
  waveBack: { top: -9, opacity: .45 },
  label: { position: 'absolute', left: 0, right: 0, top: 22, height: 17, backgroundColor: '#FFFFFFC7' },
  shine: { position: 'absolute', left: 6, top: 12, bottom: 10, width: 3, borderRadius: 2, backgroundColor: '#FFFFFF6B' },
  ghostEdge: { borderStyle: 'dashed' },
  capGhost: { backgroundColor: 'transparent' },
});
