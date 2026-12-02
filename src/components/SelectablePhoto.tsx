import { useEffect } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import Reanimated, { Easing, interpolate, interpolateColor, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { GalleryImage } from './GalleryImage';
import type { EventPhoto } from '../lib/gallery';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors } from '../theme';

const AnimatedPath = Reanimated.createAnimatedComponent(Path);
const TICK = 'M6.5 12.5 l3.6 3.6 l7.4 -7.6';
const TICK_LENGTH = 16;

/**
 * A gallery tile that feels physical: it squishes under your finger, springs down into a framed
 * "picked" state, and its check pops in with a drawn tick. Entering selection mode, marks cascade in.
 */
export function SelectablePhoto({ photo, index, selecting, selected, disabled, label, onPress, onLongPress, style }: {
  photo: EventPhoto; index: number; selecting: boolean; selected: boolean; disabled?: boolean; label: string;
  onPress: () => void; onLongPress: () => void; style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const press = useSharedValue(0);
  const pick = useSharedValue(selected ? 1 : 0);
  const mode = useSharedValue(selecting ? 1 : 0);
  const pop = useSharedValue(1);

  useEffect(() => {
    pick.value = reduced ? (selected ? 1 : 0) : withSpring(selected ? 1 : 0, { damping: 14, stiffness: 220, mass: .7 });
    if (selected && !reduced) pop.value = withSequence(withTiming(1.06, { duration: 110, easing: Easing.out(Easing.quad) }), withSpring(1, { damping: 14, stiffness: 260 }));
  }, [pick, pop, reduced, selected]);
  useEffect(() => {
    mode.value = reduced ? (selecting ? 1 : 0) : selecting ? withDelay(Math.min(index * 28, 280), withSpring(1, { damping: 15, stiffness: 200 })) : withTiming(0, { duration: 160 });
  }, [index, mode, reduced, selecting]);

  const tile = useAnimatedStyle(() => ({ transform: [{ scale: (1 - press.value * .04) * (1 - pick.value * .09) }] }));
  const frame = useAnimatedStyle(() => ({ opacity: pick.value, borderWidth: 3 * pick.value }));
  const mark = useAnimatedStyle(() => ({
    opacity: mode.value,
    transform: [{ scale: interpolate(mode.value, [0, 1], [.85, 1]) * pop.value }],
    backgroundColor: interpolateColor(pick.value, [0, 1], ['#11110F40', colors.ink]),
  }));
  const tickProps = useAnimatedProps(() => ({ strokeDashoffset: TICK_LENGTH * (1 - pick.value) }));

  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ selected }}
    disabled={disabled}
    delayLongPress={450}
    onPressIn={() => { press.value = withTiming(1, { duration: 110 }); }}
    onPressOut={() => { press.value = withSpring(0, { damping: 14, stiffness: 300 }); }}
    // Only a long press that starts selecting buzzes; while selecting, the gallery ignores it.
    onLongPress={() => { if (!selecting) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined); onLongPress(); }}
    onPress={() => { if (selecting) void Haptics.selectionAsync().catch(() => undefined); onPress(); }}
    style={style}
  >
    <Reanimated.View style={[s.fill, tile]}>
      <GalleryImage photo={photo} style={s.fill} />
      <Reanimated.View pointerEvents="none" style={[s.frame, frame]} />
      {selecting ? <Reanimated.View pointerEvents="none" style={[s.mark, mark]}>
        <Svg width={22} height={22} viewBox="0 0 24 24">
          <AnimatedPath d={TICK} fill="none" stroke="#FFFFFF" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={[TICK_LENGTH, TICK_LENGTH]} animatedProps={tickProps} />
        </Svg>
      </Reanimated.View> : null}
    </Reanimated.View>
  </Pressable>;
}

const s = StyleSheet.create({
  fill: { width: '100%', height: '100%' },
  frame: { ...StyleSheet.absoluteFill, borderRadius: 14, borderColor: colors.ink },
  mark: { position: 'absolute', right: 10, top: 10, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});

