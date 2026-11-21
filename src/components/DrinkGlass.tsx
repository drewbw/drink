import { useAmbientMotion } from '../lib/motionActivity';
import { memo, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { colors } from '../theme';

type Props = {
  /** Fractions of the glass height, 0-1. The spirit sits under the mixer, as it would in the glass. */
  baseFill: number;
  baseTint: string | null;
  fizzy: boolean;
  height: number;
  mixFill: number;
  mixTint: string | null;
  ice?: boolean;
};

const BUBBLES = [0.22, 0.4, 0.55, 0.72, 0.86];

/**
 * The glass is the whole point of the builder: every choice lands in it before the order is sent,
 * so a guest can see what they are about to drink instead of reading a spec line.
 *
 * Everything decorative is absolutely positioned. The component occupies exactly the height it is
 * given and nothing inside it can push a sibling around — an earlier version let the pour stream
 * take up layout, which shunted the glass down the screen every time the mixer changed.
 */
export const DrinkGlass = memo(function DrinkGlass({ baseFill, baseTint, fizzy, height, mixFill, mixTint, ice = true }: Props) {
  const active = useAmbientMotion();
  const width = Math.round(height * 1.02);
  const baseHeight = useRef(new Animated.Value(0)).current;
  const mixHeight = useRef(new Animated.Value(0)).current;
  const pour = useRef(new Animated.Value(0)).current;
  const lastMix = useRef<string | null>(null);

  useEffect(() => {
    if (!active) { baseHeight.setValue(baseFill); mixHeight.setValue(mixFill); return; }
    // Fixed-size liquid layers translate inside the glass; Yoga does no work per frame.
    const animation = Animated.parallel([
      Animated.spring(baseHeight, { toValue: baseFill, damping: 16, stiffness: 130, mass: .9, useNativeDriver: true, isInteraction: false }),
      Animated.spring(mixHeight, { toValue: mixFill, damping: 16, stiffness: 130, mass: .9, useNativeDriver: true, isInteraction: false }),
    ]);
    animation.start(); return () => animation.stop();
  }, [active, baseFill, baseHeight, mixFill, mixHeight]);

  // A splash falling in whenever the mixer changes. Short enough to read as a pour, not a loader.
  useEffect(() => {
    if (!active) { lastMix.current = mixTint; pour.stopAnimation(); pour.setValue(0); return; }
    if (mixTint === lastMix.current) return;
    lastMix.current = mixTint;
    if (!mixTint) return;
    pour.setValue(0);
    Animated.sequence([
      Animated.timing(pour, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true, isInteraction: false }),
      Animated.timing(pour, { toValue: 0, duration: 240, easing: Easing.in(Easing.quad), useNativeDriver: true, isInteraction: false }),
    ]).start();
  }, [active, mixTint, pour]);

  const total = useMemo(() => Animated.add(baseHeight, mixHeight), [baseHeight, mixHeight]);

  return (
    <View style={[styles.frame, { width, height }]}>
      <View style={[styles.floorShadow, { width: width * .82 }]} />
      <Animated.View
        pointerEvents="none"
        style={[styles.stream, { height: Math.round(height * .34), backgroundColor: mixTint ?? colors.line, opacity: pour, transform: [{ scaleY: pour }] }]}
      />

      <View style={[styles.rimBack, { width: width + 8 }]} />
      <View style={[styles.glass, { width, height }]}>
        <Animated.View style={[styles.liquid, { height, backgroundColor: mixTint ?? 'transparent', transform: [{ translateY: Animated.multiply(Animated.subtract(1, total), height) }] }]}>
          <View style={styles.liquidSurface} />
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: baseTint ?? 'transparent', transform: [{ translateY: Animated.multiply(mixHeight, height) }] }]} />

          {fizzy && active ? <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {BUBBLES.map((offset, index) => <Bubble key={offset} index={index} left={Math.round(offset * width) - 3} rise={height} />)}
          </View> : null}
        </Animated.View>

        {ice ? <View pointerEvents="none" style={StyleSheet.absoluteFill}>{[[-13, 24, -15], [19, 49, 17], [-16, 71, -9]].map(([left, bottom, angle], index) => <View key={index} style={{ position: 'absolute', width: width * .31, height: width * .28, left: width * .36 + left, bottom: height * bottom / 120, borderRadius: 7, backgroundColor: '#FFFFFF70', borderWidth: 1.3, borderColor: '#FFFFFFBB', transform: [{ rotate: `${angle}deg` }] }} />)}</View> : null}
        <View pointerEvents="none" style={styles.shine} />
        <View pointerEvents="none" style={styles.edgeShine} />
        <View pointerEvents="none" style={styles.baseRefraction} />
      </View>
      <View style={[styles.rimFront, { width: width + 8 }]} />
    </View>
  );
});

function Bubble({ index, left, rise }: { index: number; left: number; rise: number }) {
  const travel = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(index * 300),
      Animated.timing(travel, { toValue: 1, duration: 1800 + index * 210, easing: Easing.out(Easing.quad), useNativeDriver: true, isInteraction: false }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [index, travel]);
  const size = index % 2 === 0 ? 5 : 3;
  return <Animated.View
    style={[styles.bubble, {
      left,
      width: size,
      height: size,
      borderRadius: size / 2,
      opacity: travel.interpolate({ inputRange: [0, .15, .8, 1], outputRange: [0, .5, .38, 0] }),
      transform: [{ translateY: travel.interpolate({ inputRange: [0, 1], outputRange: [0, -rise] }) }],
    }]}
  />;
}

const styles = StyleSheet.create({
  frame: { alignItems: 'center', justifyContent: 'flex-end' },
  aura: { position: 'absolute', alignSelf: 'center', bottom: -22, backgroundColor: '#DDEFF4', opacity: .48 },
  floorShadow: { position: 'absolute', alignSelf: 'center', bottom: -7, height: 14, borderRadius: 20, backgroundColor: '#16262C', opacity: .1, transform: [{ scaleY: .38 }] },
  // Sits above the rim without claiming a single pixel of layout.
  stream: { position: 'absolute', top: -6, width: 3, borderRadius: 2, transformOrigin: 'bottom' },
  glass: {
    borderWidth: 1.3,
    borderColor: '#B9C9CE',
    borderTopLeftRadius: 11,
    borderTopRightRadius: 11,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    backgroundColor: '#FFFFFF70',
    overflow: 'hidden',
    shadowColor: '#1E343C',
    shadowOpacity: .12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 12 },
    elevation: 5,
  },
  liquid: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  liquidSurface: { position: 'absolute', left: 2, right: 2, top: 0, height: 3, borderRadius: 3, backgroundColor: '#FFFFFF73', zIndex: 3 },
  bubble: { position: 'absolute', bottom: 2, backgroundColor: '#FFFFFF' },
  shine: { position: 'absolute', top: 18, left: 11, width: 5, bottom: 38, borderRadius: 3, backgroundColor: '#FFFFFFA8' },
  edgeShine: { position: 'absolute', top: 24, right: 8, width: 2, bottom: 43, borderRadius: 2, backgroundColor: '#FFFFFF80' },
  baseRefraction: { position: 'absolute', left: 14, right: 14, bottom: 8, height: 10, borderRadius: 10, borderTopWidth: 1.5, borderColor: '#FFFFFF99' },
  rimBack: { position: 'absolute', top: -3, height: 10, borderRadius: 50, borderWidth: 1.3, borderColor: '#AEBFC5', backgroundColor: '#F8FCFD', zIndex: 0 },
  rimFront: { position: 'absolute', top: 1, height: 7, borderRadius: 50, borderBottomWidth: 1.7, borderColor: '#E8F2F5', zIndex: 4 },
});
