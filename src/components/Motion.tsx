import { createContext, useContext, useEffect, useMemo, useRef, type PropsWithChildren, type ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { playSound } from '../lib/sounds';
import { getPreferences } from '../lib/preferences';
import { isReducedMotionEnabled, useReducedMotion } from '../lib/motionPreferences';
import { nativeMotionAvailable } from '../lib/nativeMotion';
import {
  Animated,
  Easing,
  Pressable,
  type PressableProps,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

const PressPulse = createContext<Animated.Value | null>(null);

export type EntranceProps = PropsWithChildren<{
  fade?: boolean;
  delay?: number;
  distance?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}>;

const NativeEntrance = nativeMotionAvailable ? (require('./EntranceNative') as typeof import('./EntranceNative')).EntranceNative : null;
export function Entrance(props: EntranceProps) {
  const reduced = useReducedMotion();
  if (NativeEntrance) return <NativeEntrance {...props} immediate={reduced || getPreferences().quiet_entrances} />;
  return <FallbackEntrance {...props} />;
}
function FallbackEntrance({ children, fade = true, delay = 0, distance = 18, duration = 460, style }: EntranceProps) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;
  const entranceMotion = useMemo(() => ({ opacity: fade ? progress : 1, transform: [
    { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) },
  ] }), [distance, progress, fade]);

  useEffect(() => {
    let alive = true;
    // Accessibility/native bridge delays must not leave the entire screen transparent.
    const reveal = setTimeout(() => { if (alive) progress.setValue(1); }, delay + duration + 500);
    if (reduced || getPreferences().quiet_entrances) progress.setValue(1);
    else {
      Animated.timing(progress, {
        toValue: 1,
        delay,
        duration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
        isInteraction: false,
      }).start();
    }
    return () => {
      alive = false;
      clearTimeout(reveal);
      progress.stopAnimation();
    };
  }, [delay, duration, progress, reduced]);

  return (
    <Animated.View
      style={[
        style,
        entranceMotion,
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** Shakes an icon awake on touch. Values live between -1 and 1 so a single node drives rotation and lift. */
export function runWiggle(value: Animated.Value) {
  value.stopAnimation();
  if (isReducedMotionEnabled()) { value.setValue(0); return; }
  Animated.sequence([
    Animated.timing(value, { toValue: 1, duration: 80, easing: Easing.out(Easing.quad), useNativeDriver: true, isInteraction: false }),
    Animated.timing(value, { toValue: -1, duration: 115, easing: Easing.inOut(Easing.quad), useNativeDriver: true, isInteraction: false }),
    Animated.timing(value, { toValue: .5, duration: 95, easing: Easing.inOut(Easing.quad), useNativeDriver: true, isInteraction: false }),
    Animated.spring(value, { toValue: 0, damping: 7, stiffness: 250, mass: .5, useNativeDriver: true, isInteraction: false }),
  ]).start();
}

function wiggleStyle(value: Animated.Value) {
  return {
    transform: [
      { rotate: value.interpolate({ inputRange: [-1, 1], outputRange: ['-14deg', '14deg'] }) },
      { scale: value.interpolate({ inputRange: [-1, 0, 1], outputRange: [1.12, 1, 1.12] }) },
    ],
  };
}

type IconName = keyof typeof Ionicons.glyphMap;

/** An icon that wiggles with the nearest SpringPressable / WigglePressable, or on its own if there is none. */
export function WiggleIcon({ color, name, size, style }: { color: string; name: IconName; size: number; style?: StyleProp<ViewStyle> }) {
  const shared = useContext(PressPulse);
  const own = useRef(new Animated.Value(0)).current;
  const motion = useMemo(() => wiggleStyle(shared ?? own), [own, shared]);
  return <Animated.View style={[style, motion]}><Ionicons color={color} name={name} size={size} /></Animated.View>;
}

type IconButtonProps = {
  accessibilityLabel: string;
  color: string;
  hitSlop?: number;
  name: IconName;
  onPress: () => void;
  size?: number;
  style?: StyleProp<ViewStyle>;
};

export function IconButton({ accessibilityLabel, color, hitSlop = 10, name, onPress, size = 20, style }: IconButtonProps) {
  const pulse = useRef(new Animated.Value(0)).current;
  const motion = useMemo(() => wiggleStyle(pulse), [pulse]);
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      hitSlop={hitSlop}
      onPress={() => { playSound(); onPress(); }}
      onPressIn={() => runWiggle(pulse)}
      style={style}
    >
      <Animated.View style={motion}><Ionicons color={color} name={name} size={size} /></Animated.View>
    </Pressable>
  );
}

type WigglePressableProps = Omit<PressableProps, 'children'> & { children: ReactNode };

/** A plain Pressable that lets any WiggleIcon inside it react to the touch. */
export function WigglePressable({ children, onPress, onPressIn, ...props }: WigglePressableProps) {
  const pulse = useRef(new Animated.Value(0)).current;
  return (
    <Pressable
      {...props}
      onPress={(event) => { if (onPress) { playSound(); onPress(event); } }}
      onPressIn={(event) => {
        runWiggle(pulse);
        onPressIn?.(event);
      }}
    >
      <PressPulse.Provider value={pulse}>{children}</PressPulse.Provider>
    </Pressable>
  );
}

type SpringPressableProps = Omit<PressableProps, 'children' | 'style'> & {
  children: ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
  style?: StyleProp<ViewStyle>;
};

export function SpringPressable({ children, containerStyle, onPress, onPressIn, onPressOut, scaleTo = .975, style, ...props }: SpringPressableProps) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  const spring = (toValue: number) => {
    if (reduced) { scale.setValue(1); return; }
    Animated.spring(scale, {
      toValue,
      damping: 16,
      stiffness: 260,
      mass: .55,
      useNativeDriver: true,
    }).start();
  };

  return (
    <Animated.View style={[styles.container, containerStyle, { transform: [{ scale }] }]}>
      <Pressable
        {...props}
        onPress={(event) => { if (onPress) { playSound(); onPress(event); } }}
        onPressIn={(event) => {
          spring(scaleTo);
          runWiggle(pulse);
          onPressIn?.(event);
        }}
        onPressOut={(event) => {
          spring(1);
          onPressOut?.(event);
        }}
        style={style}
      >
        <PressPulse.Provider value={pulse}>{children}</PressPulse.Provider>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({ container: { alignSelf: 'stretch' } });
