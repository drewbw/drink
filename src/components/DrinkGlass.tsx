import { useEffect, useRef } from 'react';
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
export function DrinkGlass({ baseFill, baseTint, fizzy, height, mixFill, mixTint }: Props) {
  const width = Math.round(height * .56);
  const baseHeight = useRef(new Animated.Value(0)).current;
  const mixHeight = useRef(new Animated.Value(0)).current;
  const pour = useRef(new Animated.Value(0)).current;
  const lastMix = useRef<string | null>(null);

  useEffect(() => {
    // Layout heights cannot ride the native driver, but the glass is one small view — it stays smooth.
    Animated.parallel([
      Animated.spring(baseHeight, { toValue: Math.round(baseFill * height), damping: 16, stiffness: 130, mass: .9, useNativeDriver: false }),
      Animated.spring(mixHeight, { toValue: Math.round(mixFill * height), damping: 16, stiffness: 130, mass: .9, useNativeDriver: false }),
    ]).start();
  }, [baseFill, baseHeight, height, mixFill, mixHeight]);

  // A splash falling in whenever the mixer changes. Short enough to read as a pour, not a loader.
  useEffect(() => {
    if (mixTint === lastMix.current) return;
    lastMix.current = mixTint;
    if (!mixTint) return;
    pour.setValue(0);
    Animated.sequence([
      Animated.timing(pour, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(pour, { toValue: 0, duration: 240, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [mixTint, pour]);

  const total = Animated.add(baseHeight, mixHeight);

  return (
    <View style={[styles.frame, { width, height }]}>
      <Animated.View
        pointerEvents="none"
        style={[styles.stream, { height: Math.round(height * .34), backgroundColor: mixTint ?? colors.line, opacity: pour, transform: [{ scaleY: pour }] }]}
      />

      <View style={[styles.glass, { width, height }]}>
        <Animated.View style={[styles.liquid, { height: total }]}>
          <Animated.View style={{ height: mixHeight, backgroundColor: mixTint ?? 'transparent' }} />
          <Animated.View style={{ height: baseHeight, backgroundColor: baseTint ?? 'transparent' }} />

          {fizzy ? <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {BUBBLES.map((offset, index) => <Bubble key={offset} index={index} left={Math.round(offset * width) - 3} rise={height} />)}
          </View> : null}
        </Animated.View>

        <View pointerEvents="none" style={styles.shine} />
      </View>
    </View>
  );
}

function Bubble({ index, left, rise }: { index: number; left: number; rise: number }) {
  const travel = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(index * 300),
      Animated.timing(travel, { toValue: 1, duration: 1800 + index * 210, easing: Easing.out(Easing.quad), useNativeDriver: true }),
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
  frame: { alignItems: 'center' },
  // Sits above the rim without claiming a single pixel of layout.
  stream: { position: 'absolute', top: -6, width: 3, borderRadius: 2, transformOrigin: 'bottom' },
  glass: {
    borderWidth: 1.5,
    borderColor: colors.line,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    backgroundColor: colors.canvas,
    overflow: 'hidden',
  },
  liquid: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  bubble: { position: 'absolute', bottom: 2, backgroundColor: '#FFFFFF' },
  shine: { position: 'absolute', top: 14, left: 10, width: 4, bottom: 30, borderRadius: 2, backgroundColor: '#FFFFFF59' },
});
