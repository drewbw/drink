import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

type Option<T extends string> = { value: T; label: string; icon?: keyof typeof Ionicons.glyphMap; iconOnly?: boolean };
type Props<T extends string> = {
  options: readonly Option<T>[]; value: T | null; onChange: (value: T) => void;
  accessibilityLabel: string; disabled?: boolean; deselectable?: boolean; swipe?: boolean;
  style?: StyleProp<ViewStyle>; height?: number; inset?: number; radius?: number; fontSize?: number; iconSize?: number;
  thumbColor?: string; activeColor?: string; inactiveColor?: string; vertical?: boolean;
  fromValue?: T;
};

/** One mounted indicator travels, stretches, and settles; selection never swaps the thumb. */
export function LiquidSegmentedControl<T extends string>({ options, value, onChange, accessibilityLabel, disabled, deselectable, swipe = true, style, height = 42, inset = 4, radius = height / 2, fontSize = 11, iconSize = 17, thumbColor = colors.ink, activeColor = colors.inverse, inactiveColor = colors.muted, vertical, fromValue }: Props<T>) {
  const index = options.findIndex((option) => option.value === value);
  const [width, setWidth] = useState(0);
  const reduced = useReducedMotion();
  const initialIndex = fromValue === undefined ? index : options.findIndex(option => option.value === fromValue);
  const position = useRef(new Animated.Value(Math.max(0, initialIndex))).current;
  const stretch = useRef(new Animated.Value(0)).current;
  const visible = useRef(new Animated.Value(index < 0 ? 0 : 1)).current;
  const segment = Math.max(0, (width - inset * 2) / options.length);
  const latest = useRef({ index, options, onChange, disabled, deselectable, segment, reduced });
  latest.current = { index, options, onChange, disabled, deselectable, segment, reduced };
  const animate = (target: number) => {
    position.stopAnimation(); stretch.stopAnimation(); visible.stopAnimation();
    if (latest.current.reduced) { position.setValue(Math.max(0, target)); stretch.setValue(0); visible.setValue(target < 0 ? 0 : 1); return; }
    Animated.parallel([
      Animated.timing(position, { toValue: Math.max(0, target), duration: 440, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(stretch, { toValue: 1, duration: 130, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(stretch, { toValue: 0, damping: 15, stiffness: 145, mass: .8, useNativeDriver: true }),
      ]),
      Animated.timing(visible, { toValue: target < 0 ? 0 : 1, duration: 160, useNativeDriver: true }),
    ]).start();
  };
  const animateRef = useRef(animate); animateRef.current = animate;
  const choose = (next: number) => {
    const state = latest.current;
    if (state.disabled || !state.options[next]) return;
    if (state.index !== next) void Haptics.selectionAsync();
    if (state.index !== next || state.deselectable) state.onChange(state.options[next].value);
    else animateRef.current(next);
  };
  const chooseRef = useRef(choose); chooseRef.current = choose;
  const previous = useRef({ index: initialIndex, reduced });
  const origin = useRef(0);
  const drag = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => !latest.current.disabled && latest.current.segment > 0 && Math.abs(gesture.dx) > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.25,
    onPanResponderGrant: () => {
      origin.current = Math.max(0, latest.current.index);
      position.stopAnimation((current) => { origin.current = current; });
      stretch.stopAnimation(); stretch.setValue(latest.current.reduced ? 0 : .8); visible.setValue(1);
    },
    onPanResponderMove: (_, gesture) => {
      if (latest.current.disabled || !latest.current.segment) return;
      position.setValue(Math.max(0, Math.min(latest.current.options.length - 1, origin.current + gesture.dx / latest.current.segment)));
    },
    onPanResponderRelease: (_, gesture) => {
      let target = latest.current.index;
      if (!latest.current.disabled && latest.current.segment) {
        const next = Math.max(0, Math.min(latest.current.options.length - 1, Math.round(origin.current + gesture.dx / latest.current.segment)));
        target = next;
        chooseRef.current(next);
      }
      animateRef.current(target);
    },
    onPanResponderTerminate: () => animateRef.current(latest.current.index),
  })).current;
  useEffect(() => {
    if (previous.current.index === index && previous.current.reduced === reduced) return;
    previous.current = { index, reduced };
    animateRef.current(index);
  }, [index, reduced]);
  useEffect(() => () => { position.stopAnimation(); stretch.stopAnimation(); visible.stopAnimation(); }, [position, stretch, visible]);
  const motion = useMemo(() => ({
    transform: [
      { translateX: position.interpolate({ inputRange: [0, 1], outputRange: [0, segment] }) },
      { scaleX: stretch.interpolate({ inputRange: [0, 1], outputRange: [1, 1.13] }) },
      { scaleY: stretch.interpolate({ inputRange: [0, 1], outputRange: [1, .9] }) },
    ], opacity: visible,
  }), [position, segment, stretch, visible]);
  const opacities = useMemo(() => options.map((_, i) => position.interpolate({ inputRange: [i - 1, i, i + 1], outputRange: [0, 1, 0], extrapolate: 'clamp' })), [position, options.length]);
  return <View accessibilityLabel={accessibilityLabel} accessibilityRole="tablist" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={[styles.track, { minHeight: height, borderRadius: radius, padding: inset }, style]} {...(swipe ? drag.panHandlers : {})}>
    {segment > 0 ? <Animated.View pointerEvents="none" style={[styles.thumb, { left: inset, top: inset, bottom: inset, width: segment, borderRadius: Math.max(0, radius - inset), backgroundColor: thumbColor }, motion]} /> : null}
    {options.map((option, i) => <Pressable key={option.value} disabled={disabled} accessibilityLabel={option.label} accessibilityRole="tab" accessibilityState={{ selected: index === i, disabled: Boolean(disabled) }} onPress={() => choose(i)} style={styles.option}>
      <View style={[styles.copy, vertical && styles.vertical]}>
        {option.icon ? <Ionicons name={option.icon} size={iconSize} color={inactiveColor} /> : null}
        {!option.iconOnly ? <Text style={[styles.text, { fontSize, color: inactiveColor }]}>{option.label}</Text> : null}
      </View>
      {index >= 0 ? <Animated.View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, styles.copy, vertical && styles.vertical, { opacity: opacities[i] }]}>
        {option.icon ? <Ionicons name={option.icon} size={iconSize} color={activeColor} /> : null}
        {!option.iconOnly ? <Text style={[styles.text, { fontSize, color: activeColor }]}>{option.label}</Text> : null}
      </Animated.View> : null}
    </Pressable>)}
  </View>;
}
const styles = StyleSheet.create({
  track: { flexDirection: 'row', backgroundColor: colors.surface, overflow: 'hidden' },
  thumb: { position: 'absolute' }, option: { flex: 1, alignItems: 'center', justifyContent: 'center', minWidth: 0, paddingVertical: 3 },
  copy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, width: '100%', paddingHorizontal: 2 }, vertical: { flexDirection: 'column', gap: 3 },
  text: { flexShrink: 1, textAlign: 'center', fontFamily: fonts.semibold },
});
