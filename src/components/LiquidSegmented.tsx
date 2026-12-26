import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useReducedMotion } from '../lib/motionPreferences';
import { LIQUID, tickHaptic } from '../lib/liquid';
import { colors, fonts } from '../theme';

export type LiquidSegmentedOption<T extends string> = { value: T; label: string; caption?: string; icon?: keyof typeof Ionicons.glyphMap; iconOnly?: boolean; };
export type LiquidSegmentedProps<T extends string> = {
  options: readonly LiquidSegmentedOption<T>[]; value: T | null; onChange: (value: T) => void;
  accessibilityLabel: string; disabled?: boolean; deselectable?: boolean; swipe?: boolean;
  style?: StyleProp<ViewStyle>; height?: number; inset?: number; radius?: number; fontSize?: number; iconSize?: number;
  thumbColor?: string; activeColor?: string; inactiveColor?: string; vertical?: boolean;
  /** Space between an option's icon and its label. */
  gap?: number;
  /** Start the thumb on this option and travel to `value` on mount. */
  fromValue?: T;
  /** Fire a selection tick when the value changes. On by default. */
  haptic?: boolean;
};

const STRETCH_X = .16;
const STRETCH_Y = .1;
/** How much of the overshoot past an end turns into squash against the wall (1 = all of it). */
const SQUASH = 1.2;

/**
 * One mounted thumb travels on a spring, stretches toward where it is going, and settles with a jelly wobble.
 * The thumb can also be dragged; it follows the finger and snaps to the nearest option. All motion runs on the
 * native driver, and reduced motion snaps without stretch.
 */
export function LiquidSegmented<T extends string>({ options, value, onChange, accessibilityLabel, disabled, deselectable, swipe = true, style, height = 42, inset = 4, radius = height / 2, fontSize = 11, iconSize = 17, thumbColor = colors.ink, activeColor = colors.inverse, inactiveColor = colors.muted, vertical, gap, fromValue, haptic = true }: LiquidSegmentedProps<T>) {
  const index = options.findIndex((option) => option.value === value);
  const [width, setWidth] = useState(0);
  const reduced = useReducedMotion();
  const initialIndex = fromValue === undefined ? index : options.findIndex(option => option.value === fromValue);
  const position = useRef(new Animated.Value(Math.max(0, initialIndex))).current;
  const stretch = useRef(new Animated.Value(0)).current;
  const direction = useRef(new Animated.Value(0)).current;
  const pressing = useRef(new Animated.Value(0)).current;
  const visible = useRef(new Animated.Value(index < 0 ? 0 : 1)).current;
  const lastTarget = useRef(Math.max(0, initialIndex));
  const segment = Math.max(0, (width - inset * 2) / options.length);
  const latest = useRef({ index, options, onChange, disabled, deselectable, segment, reduced, haptic });
  latest.current = { index, options, onChange, disabled, deselectable, segment, reduced, haptic };
  const animate = (target: number) => {
    position.stopAnimation(); stretch.stopAnimation(); visible.stopAnimation();
    const to = Math.max(0, target);
    const from = lastTarget.current;
    lastTarget.current = to;
    if (latest.current.reduced) { position.setValue(to); stretch.setValue(0); visible.setValue(target < 0 ? 0 : 1); return; }
    direction.setValue(Math.sign(to - from));
    // Longer jumps stretch a little more, like a drop pulled further.
    const pull = Math.min(1, .6 + Math.abs(to - from) * .25);
    Animated.parallel([
      Animated.spring(position, { toValue: to, ...LIQUID.thumb, useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(stretch, { toValue: to === from ? .35 : pull, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(stretch, { toValue: 0, ...LIQUID.settle, useNativeDriver: true }),
      ]),
      Animated.timing(visible, { toValue: target < 0 ? 0 : 1, duration: 160, useNativeDriver: true }),
    ]).start();
  };
  const animateRef = useRef(animate); animateRef.current = animate;
  const choose = (next: number) => {
    const state = latest.current;
    if (state.disabled || !state.options[next]) return;
    if (state.index !== next && state.haptic) tickHaptic();
    if (state.index !== next || state.deselectable) state.onChange(state.options[next].value);
    else animateRef.current(next);
  };
  const chooseRef = useRef(choose); chooseRef.current = choose;
  const press = (down: boolean) => {
    if (latest.current.reduced) return;
    Animated.spring(pressing, { toValue: down ? 1 : 0, ...(down ? LIQUID.pressIn : LIQUID.pressOut), useNativeDriver: true }).start();
  };
  const previous = useRef({ index: initialIndex, reduced });
  const origin = useRef(0);
  // Past the platform touch slop (~8dp) before a drag may take the touch from the option under the finger: at 6px a
  // tap with a little sideways jitter was stolen, and its release snapped back to the old option instead of choosing.
  const drag = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => !latest.current.disabled && latest.current.segment > 0 && Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.25,
    onPanResponderGrant: () => {
      origin.current = Math.max(0, latest.current.index);
      position.stopAnimation((current) => { origin.current = current; });
      stretch.stopAnimation(); stretch.setValue(latest.current.reduced ? 0 : .7); visible.setValue(1);
    },
    onPanResponderMove: (_, gesture) => {
      if (latest.current.disabled || !latest.current.segment) return;
      direction.setValue(Math.sign(gesture.vx || gesture.dx));
      position.setValue(Math.max(0, Math.min(latest.current.options.length - 1, origin.current + gesture.dx / latest.current.segment)));
    },
    onPanResponderRelease: (_, gesture) => {
      let target = latest.current.index;
      if (!latest.current.disabled && latest.current.segment) {
        const next = Math.max(0, Math.min(latest.current.options.length - 1, Math.round(origin.current + gesture.dx / latest.current.segment)));
        target = next;
        chooseRef.current(next);
        // This release already animates to the new option; the value-change effect should not restart it.
        previous.current = { index: next, reduced: latest.current.reduced };
      }
      lastTarget.current = Math.max(0, Math.min(latest.current.options.length - 1, origin.current + gesture.dx / Math.max(1, latest.current.segment)));
      animateRef.current(target);
    },
    onPanResponderTerminate: () => animateRef.current(latest.current.index),
  })).current;
  useEffect(() => {
    if (previous.current.index === index && previous.current.reduced === reduced) return;
    previous.current = { index, reduced };
    animateRef.current(index);
  }, [index, reduced]);
  useEffect(() => () => { position.stopAnimation(); stretch.stopAnimation(); visible.stopAnimation(); pressing.stopAnimation(); }, [position, stretch, visible, pressing]);
  const motion = useMemo(() => {
    // Work out the stretched thumb's two edges in track space, then clamp both to the track's inner
    // bounds. The stretch only ever grows inward at an edge, and the spring's overshoot becomes a
    // squash against the wall (anchored there) instead of a slide past the inset.
    const seg = Math.max(1, segment);
    const last = Math.max(0, options.length - 1);
    const inner = seg * options.length;
    const clampTo = (node: Animated.AnimatedInterpolation<number> | Animated.AnimatedAddition, min: number, max: number) => node.interpolate({ inputRange: [min, max], outputRange: [min, max], extrapolate: 'clamp' });
    const at = last > 0 ? position.interpolate({ inputRange: [0, last], outputRange: [0, last * seg], extrapolate: 'clamp' }) : position.interpolate({ inputRange: [0, 1], outputRange: [0, 0], extrapolate: 'clamp' });
    const overRight = position.interpolate({ inputRange: [last, last + 1], outputRange: [0, seg * SQUASH], extrapolate: 'clamp' });
    const overLeft = position.interpolate({ inputRange: [-1, 0], outputRange: [seg * SQUASH, 0], extrapolate: 'clamp' });
    const grow = Animated.multiply(stretch, seg * STRETCH_X);
    // Direction -1 grows the left edge, +1 the right, 0 (a re-tap or a still drag) both halves.
    const growLeft = Animated.multiply(grow, direction.interpolate({ inputRange: [-1, 0, 1], outputRange: [1, .5, 0], extrapolate: 'clamp' }));
    const growRight = Animated.multiply(grow, direction.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, .5, 1], extrapolate: 'clamp' }));
    const left = clampTo(Animated.add(Animated.subtract(at, growLeft), overRight), 0, inner);
    const right = clampTo(Animated.subtract(Animated.add(Animated.add(at, seg), growRight), overLeft), 0, inner);
    const width = Animated.subtract(right, left);
    // A squashed drop bulges a little taller, but never past the vertical inset.
    const bulge = Animated.add(overRight, overLeft).interpolate({ inputRange: [0, seg * .2], outputRange: [0, .06], extrapolate: 'clamp' });
    const thumbHeight = Math.max(1, height - inset * 2);
    const maxScaleY = 1 + Math.max(0, inset * 2 - 1) / thumbHeight;
    return {
      transform: [
        // The thumb is laid out one segment wide at the inset; centre it between the clamped edges and scale to their gap.
        { translateX: Animated.subtract(Animated.multiply(Animated.add(left, right), .5), seg / 2) },
        { scaleX: Animated.multiply(width, 1 / seg) },
        { scaleY: Animated.add(stretch.interpolate({ inputRange: [-1, 0, 1], outputRange: [1 + STRETCH_Y, 1, 1 - STRETCH_Y] }), bulge).interpolate({ inputRange: [0, maxScaleY], outputRange: [0, maxScaleY], extrapolate: 'clamp' }) },
        { scale: pressing.interpolate({ inputRange: [0, 1], outputRange: [1, .965] }) },
      ], opacity: visible,
    };
  }, [direction, height, inset, options.length, position, pressing, segment, stretch, visible]);
  const opacities = useMemo(() => options.map((_, i) => position.interpolate({ inputRange: [i - 1, i, i + 1], outputRange: [0, 1, 0], extrapolate: 'clamp' })), [position, options.length]);
  return <View accessibilityLabel={accessibilityLabel} accessibilityRole="tablist" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={[styles.track, { minHeight: height, borderRadius: radius, padding: inset }, style]} {...(swipe ? drag.panHandlers : {})}>
    {segment > 0 ? <Animated.View pointerEvents="none" style={[styles.thumb, { left: inset, top: inset, bottom: inset, width: segment, borderRadius: Math.max(0, radius - inset), backgroundColor: thumbColor }, motion]} /> : null}
    {options.map((option, i) => <Pressable key={option.value} disabled={disabled} accessibilityLabel={option.caption ? `${option.label}, ${option.caption}` : option.label} accessibilityRole="tab" accessibilityState={{ selected: index === i, disabled: Boolean(disabled) }} onPressIn={() => press(true)} onPressOut={() => press(false)} onPress={() => choose(i)} style={styles.option}>
      <View style={[styles.copy, vertical && styles.vertical, gap === undefined ? null : { gap }]}>
        {option.icon ? <Ionicons name={option.icon} size={iconSize} color={inactiveColor} /> : null}
        {option.caption ? <View style={styles.captionGroup}>
          <Text style={[styles.text, styles.captionTitle, { fontSize, color: inactiveColor }]}>{option.label}</Text>
          <Text style={[styles.caption, { color: colors.muted }]}>{option.caption}</Text>
        </View> : !option.iconOnly ? <Text numberOfLines={1} style={[styles.text, { fontSize, color: inactiveColor }]}>{option.label}</Text> : null}
      </View>
      {index >= 0 ? <Animated.View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, styles.copy, vertical && styles.vertical, gap === undefined ? null : { gap }, { opacity: opacities[i] }]}>
        {option.icon ? <Ionicons name={option.icon} size={iconSize} color={activeColor} /> : null}
        {option.caption ? <View style={styles.captionGroup}>
          <Text style={[styles.text, styles.captionTitle, { fontSize, color: activeColor }]}>{option.label}</Text>
          <Text style={[styles.caption, { color: colors.onInk }]}>{option.caption}</Text>
        </View> : !option.iconOnly ? <Text numberOfLines={1} style={[styles.text, { fontSize, color: activeColor }]}>{option.label}</Text> : null}
      </Animated.View> : null}
    </Pressable>)}
  </View>;
}
const styles = StyleSheet.create({
  track: { flexDirection: 'row', backgroundColor: colors.surface, overflow: 'hidden' },
  thumb: { position: 'absolute' }, option: { flex: 1, alignItems: 'center', justifyContent: 'center', minWidth: 0, paddingVertical: 3 },
  copy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, width: '100%', paddingHorizontal: 2 }, vertical: { flexDirection: 'column', gap: 3 },
  captionGroup: { flex: 1, gap: 4 },
  captionTitle: { letterSpacing: -.15 },
  caption: { fontFamily: fonts.regular, fontSize: 8, textAlign: 'center' },
  text: { flexShrink: 1, textAlign: 'center', fontFamily: fonts.semibold },
});
