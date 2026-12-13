import { createContext, useContext, useEffect, useMemo, useRef, type PropsWithChildren, type ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { playSound } from '../lib/sounds';
import { getPreferences } from '../lib/preferences';
import { isReducedMotionEnabled, useReducedMotion } from '../lib/motionPreferences';
import { nativeMotionAvailable } from '../lib/nativeMotion';
import { LIQUID, PRESS_SQUASH, tapHaptic } from '../lib/liquid';
import { SOFT_FADE, useEntranceMode, useEntranceTempo, type EntranceMode } from './ScreenMotion';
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
/**
 * Content rises into place as its screen arrives. Content that mounts after the screen has already
 * landed (late data, refreshes) only crossfades in place, and content mounted offscreen (preloaded
 * screens) shows settled, so nothing does a second, jerky "load" animation.
 */
export function Entrance(asked: EntranceProps) {
  const reduced = useReducedMotion();
  const mode = useEntranceMode();
  const tempo = useEntranceTempo();
  // Inside a fast-arriving surface (a sheet), the same entrance at that surface's tempo.
  const props = tempo.delay === 1 && tempo.duration === Number.POSITIVE_INFINITY ? asked : { ...asked, delay: Math.round((asked.delay ?? 0) * tempo.delay), duration: Math.min(asked.duration ?? 460, tempo.duration), distance: Math.min(asked.distance ?? 18, tempo.distance) };
  if (NativeEntrance) return <NativeEntrance {...props} mode={mode} exact={tempo.exact} immediate={reduced || getPreferences().quiet_entrances || mode === 'none'} />;
  return <FallbackEntrance {...props} mode={mode} />;
}
function FallbackEntrance({ children, fade = true, delay: requestedDelay = 0, distance: requestedDistance = 18, duration: requestedDuration = 460, style, mode = 'full' }: EntranceProps & { mode?: EntranceMode }) {
  const reduced = useReducedMotion() || mode === 'none';
  const soft = mode === 'soft';
  const delay = soft ? Math.min(requestedDelay, 90) : requestedDelay;
  const distance = soft ? 0 : requestedDistance;
  const duration = soft ? SOFT_FADE : requestedDuration;
  const progress = useRef(new Animated.Value(0)).current;
  const entranceMotion = useMemo(() => ({ opacity: fade || soft ? progress : 1, transform: [
    { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) },
  ] }), [distance, progress, fade, soft]);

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

/** A quick pop for state changes (a heart fills, a tick appears): up fast, then a springy settle that dips just under rest. */
export function runBoop(value: Animated.Value) {
  value.stopAnimation();
  if (isReducedMotionEnabled()) { value.setValue(0); return; }
  Animated.sequence([
    Animated.timing(value, { toValue: 1, duration: 85, easing: Easing.out(Easing.quad), useNativeDriver: true, isInteraction: false }),
    Animated.spring(value, { toValue: 0, ...LIQUID.boop, useNativeDriver: true, isInteraction: false }),
  ]).start();
}

const wiggleTransforms = (value: Animated.Value) => [
  { rotate: value.interpolate({ inputRange: [-1, 1], outputRange: ['-14deg', '14deg'] }) },
  { scale: value.interpolate({ inputRange: [-1, 0, 1], outputRange: [1.12, 1, 1.12] }) },
];
const boopTransform = (value: Animated.Value) => ({ scale: value.interpolate({ inputRange: [0, 1], outputRange: [1, 1.26] }) });

/** Boops whenever `key` changes after mount, so an icon swap (heart-outline to heart) lands with a pop. */
export function useBoopOnChange(key: unknown) {
  const boop = useRef(new Animated.Value(0)).current;
  const previous = useRef(key);
  useEffect(() => {
    if (Object.is(previous.current, key)) return;
    previous.current = key;
    runBoop(boop);
  }, [boop, key]);
  useEffect(() => () => boop.stopAnimation(), [boop]);
  return boop;
}

/** Wraps any content (a filled heart, a check, a count) so it boops when `trigger` changes. */
export function Boop({ trigger, children, style }: { trigger: unknown; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const boop = useBoopOnChange(trigger);
  const motion = useMemo(() => ({ transform: [boopTransform(boop)] }), [boop]);
  return <Animated.View style={[style, motion]}>{children}</Animated.View>;
}

/** Press squish shared by every pressable: a fast squash in, and a springy release that pops a hair past rest. */
function usePressSquish(scaleTo: number) {
  const reduced = useReducedMotion();
  const press = useRef(new Animated.Value(0)).current;
  const pressedAt = useRef(0);
  const transforms = useMemo(() => [
    // Extrapolation stays open, so the release overshoot (press below 0) reads as a tiny vertical stretch.
    { scaleX: press.interpolate({ inputRange: [0, 1], outputRange: [1, scaleTo + PRESS_SQUASH] }) },
    { scaleY: press.interpolate({ inputRange: [0, 1], outputRange: [1, scaleTo - PRESS_SQUASH] }) },
  ], [press, scaleTo]);
  const pressIn = () => {
    pressedAt.current = Date.now();
    press.stopAnimation();
    if (reduced) { press.setValue(0); return; }
    Animated.spring(press, { toValue: 1, ...LIQUID.pressIn, useNativeDriver: true, isInteraction: false }).start();
  };
  const pressOut = () => {
    press.stopAnimation();
    if (reduced) { press.setValue(0); return; }
    const release = Animated.spring(press, { toValue: 0, ...LIQUID.pressOut, useNativeDriver: true, isInteraction: false });
    // A very quick tap still gets a visible squish before the release; otherwise it would barely move.
    const held = Date.now() - pressedAt.current;
    if (held < 70) Animated.sequence([Animated.timing(press, { toValue: 1, duration: Math.max(35, 70 - held), easing: Easing.out(Easing.quad), useNativeDriver: true, isInteraction: false }), release]).start();
    else release.start();
  };
  useEffect(() => () => press.stopAnimation(), [press]);
  return { transforms, pressIn, pressOut };
}

type IconName = keyof typeof Ionicons.glyphMap;

/** An icon that wiggles with the nearest SpringPressable / WigglePressable, or on its own if there is none. It boops when its glyph changes. */
export function WiggleIcon({ color, name, size, style }: { color: string; name: IconName; size: number; style?: StyleProp<ViewStyle> }) {
  const shared = useContext(PressPulse);
  const own = useRef(new Animated.Value(0)).current;
  const boop = useBoopOnChange(name);
  const motion = useMemo(() => ({ transform: [...wiggleTransforms(shared ?? own), boopTransform(boop)] }), [boop, own, shared]);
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
  /** A light haptic on press. On by default. */
  haptic?: boolean;
};

export function IconButton({ accessibilityLabel, color, hitSlop = 10, name, onPress, size = 20, style, haptic = true }: IconButtonProps) {
  const pulse = useRef(new Animated.Value(0)).current;
  const boop = useBoopOnChange(name);
  const squish = usePressSquish(.86);
  const motion = useMemo(() => ({ transform: [...squish.transforms, ...wiggleTransforms(pulse), boopTransform(boop)] }), [boop, pulse, squish.transforms]);
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      hitSlop={hitSlop}
      onPress={() => { playSound(); if (haptic) tapHaptic(); onPress(); }}
      onPressIn={() => { runWiggle(pulse); squish.pressIn(); }}
      onPressOut={squish.pressOut}
      style={style}
    >
      <Animated.View style={motion}><Ionicons color={color} name={name} size={size} /></Animated.View>
    </Pressable>
  );
}

type WigglePressableProps = Omit<PressableProps, 'children'> & { children: ReactNode; haptic?: boolean };

/** A plain Pressable that lets any WiggleIcon inside it react to the touch. */
export function WigglePressable({ children, onPress, onPressIn, haptic = true, ...props }: WigglePressableProps) {
  const pulse = useRef(new Animated.Value(0)).current;
  return (
    <Pressable
      accessibilityRole="button"
      {...props}
      onPress={(event) => { if (onPress) { playSound(); if (haptic) tapHaptic(); onPress(event); } }}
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
  /** A light haptic when the press lands (not on press-in, so scroll touches stay silent). On by default. */
  haptic?: boolean;
};

export function SpringPressable({ children, containerStyle, onPress, onPressIn, onPressOut, scaleTo = .965, style, haptic = true, ...props }: SpringPressableProps) {
  const pulse = useRef(new Animated.Value(0)).current;
  const squish = usePressSquish(scaleTo);
  const motion = useMemo(() => ({ transform: squish.transforms }), [squish.transforms]);

  return (
    <Animated.View style={[styles.container, containerStyle, motion]}>
      <Pressable
        accessibilityRole="button"
        {...props}
        onPress={(event) => { if (onPress) { playSound(); if (haptic) tapHaptic(); onPress(event); } }}
        onPressIn={(event) => {
          squish.pressIn();
          runWiggle(pulse);
          onPressIn?.(event);
        }}
        onPressOut={(event) => {
          squish.pressOut();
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
