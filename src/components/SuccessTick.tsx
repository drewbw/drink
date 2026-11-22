import { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Reanimated, { Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors } from '../theme';

const AnimatedPath = Reanimated.createAnimatedComponent(Path);
/**
 * The original thin delivered check: exactly the Ionicons "checkmark" geometry the committed mark
 * used (512 unit grid, 32 unit stroke, round caps and joins), drawn as a path so it can draw on.
 * Its length is about 476, so a 480 unit dash covers it.
 */
const CHECK = 'M416 128L192 384l-96-96';
const CHECK_LENGTH = 480;
const CHECK_STROKE = 32;

export type SuccessTickProps = {
  size?: number;
  /** Delay before the drop lands, in ms. */
  delay?: number;
  /** Disc colour. White on ink by default (the "Delivered" mark); pass ink for light surfaces. */
  color?: string;
  /** Optional hairline border on the disc (the original light-sheet mark had one). */
  borderColor?: string;
  /** Check colour. */
  tickColor?: string;
  /** Draw the check without a disc, for small inline badges. */
  disc?: boolean;
  /** Play the drop and draw. Pass false to show the settled mark immediately. */
  animate?: boolean;
  /** Check size as a fraction of the disc (the original glyph sat at half the disc). Ignored without a disc. */
  tickScale?: number;
  /** Fire a success haptic as the check lands. Off by default; most callers already buzz. */
  haptic?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * The app's one success mark, matching "Marked as delivered": no rings, no confetti. A drop of
 * colour lands, springs open into a disc with a short gooey wobble, and the original thin check
 * draws itself on with a small boop at the end. Reduced motion shows the settled mark.
 */
export function SuccessTick({ size = 84, delay = 0, color = colors.inverse, tickColor = colors.ink, disc = true, animate = true, haptic = false, tickScale = .5, borderColor, style }: SuccessTickProps) {
  const reduced = useReducedMotion();
  const still = reduced || !animate;
  const drop = useSharedValue(still ? 1 : 0);
  const jelly = useSharedValue(0);
  const draw = useSharedValue(still ? 1 : 0);
  const boop = useSharedValue(1);
  useEffect(() => {
    if (still) { drop.value = 1; draw.value = 1; jelly.value = 0; boop.value = 1; return; }
    // Lands as a flattened drop, then the underdamped spring makes it wobble round.
    drop.value = withDelay(delay, withSpring(1, { damping: 11, stiffness: 230, mass: .65 }));
    jelly.value = withDelay(delay, withSequence(withTiming(1, { duration: 90, easing: Easing.out(Easing.quad) }), withSpring(0, { damping: 5.5, stiffness: 260, mass: .5 })));
    const drawAt = delay + (disc ? 150 : 40);
    draw.value = withDelay(drawAt, withTiming(1, { duration: 300, easing: Easing.bezier(.3, .7, .2, 1) }));
    boop.value = withDelay(drawAt + 260, withSequence(withTiming(1.1, { duration: 90, easing: Easing.out(Easing.quad) }), withSpring(1, { damping: 8, stiffness: 320, mass: .5 })));
    if (!haptic) return;
    const timer = setTimeout(() => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); }, drawAt + 240);
    return () => clearTimeout(timer);
  }, [boop, delay, disc, draw, drop, haptic, jelly, still]);
  const discStyle = useAnimatedStyle(() => {
    const d = Math.max(0, drop.value);
    return {
      opacity: Math.min(1, d * 3),
      transform: [{ scaleX: d * (1 + .16 * jelly.value) }, { scaleY: d * (1 - .16 * jelly.value) }],
    };
  });
  const iconSize = disc ? size * tickScale : size;
  const checkStyle = useAnimatedStyle(() => ({ transform: [{ scale: boop.value }] }));
  const checkProps = useAnimatedProps(() => ({ strokeDashoffset: CHECK_LENGTH * (1 - draw.value), strokeOpacity: draw.value > .01 ? 1 : 0 }));
  return <View style={[{ width: size, height: size }, style]}>
    {disc ? <Reanimated.View style={[StyleSheet.absoluteFill, { borderRadius: size / 2, backgroundColor: color }, borderColor ? { borderWidth: 1, borderColor } : null, discStyle]} /> : null}
    <Reanimated.View style={[StyleSheet.absoluteFill, s.center, checkStyle]}>
      <Svg width={iconSize} height={iconSize} viewBox="0 0 512 512">
        <AnimatedPath d={CHECK} fill="none" stroke={tickColor} strokeWidth={CHECK_STROKE} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${CHECK_LENGTH} ${CHECK_LENGTH}`} animatedProps={checkProps} />
      </Svg>
    </Reanimated.View>
  </View>;
}

const s = StyleSheet.create({ center: { alignItems: 'center', justifyContent: 'center' } });
