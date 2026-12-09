import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, { interpolateColor, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { useReducedMotion } from '../lib/motionPreferences';
import { LIQUID, tickHaptic } from '../lib/liquid';
import { colors, fonts } from '../theme';

const TRACK_W = 51, TRACK_H = 31, THUMB = 26, INSET = 3;
const TRAVEL = TRACK_W - THUMB - INSET * 2;

/**
 * The track and its drop of a thumb. The thumb stretches while it travels, widens toward its
 * destination while a finger is down, and squashes against the wall when the spring overshoots.
 */
function ToggleTrack({ value, pressed, reduced, offColor = '#E2DFD6', onColor = colors.ink }: { value: boolean; pressed: SharedValue<number>; reduced: boolean; offColor?: string; onColor?: string }) {
  const on = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    // Reduced motion: a short fade across, no stretch or overshoot.
    on.value = reduced ? withTiming(value ? 1 : 0, { duration: 140 }) : withSpring(value ? 1 : 0, LIQUID.thumb);
  }, [on, reduced, value]);
  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(Math.min(1, Math.max(0, on.value)), [0, 1], [offColor, onColor]) }));
  const thumb = useAnimatedStyle(() => {
    const at = Math.min(1, Math.max(0, on.value));
    const over = on.value > 1 ? on.value - 1 : on.value < 0 ? -on.value : 0;
    const travelling = reduced ? 0 : 1 - Math.abs(2 * at - 1);
    const grow = reduced ? 0 : travelling * 10 + pressed.value * 5;
    // Edges in track space. The stretch grows away from the wall the thumb sits against, and an
    // overshoot squashes the drop against that wall (the wall edge stays put), so nothing ever
    // crosses the inset.
    const squash = reduced ? 0 : Math.min(THUMB * .3, over * 26);
    let left = INSET + at * TRAVEL - grow * at + (on.value > 1 ? squash : 0);
    let right = INSET + THUMB + at * TRAVEL + grow * (1 - at) - (on.value < 0 ? squash : 0);
    left = Math.max(INSET, Math.min(TRACK_W - INSET - 4, left));
    right = Math.min(TRACK_W - INSET, Math.max(left + 4, right));
    const maxScaleY = (TRACK_H - 2) / THUMB;
    return {
      width: right - left,
      transform: [
        { translateX: left },
        { scaleY: Math.min(maxScaleY, 1 - travelling * .1 + over * .6) },
      ],
    };
  });
  return <Reanimated.View style={[styles.track, track]}><Reanimated.View style={[styles.thumb, thumb]} /></Reanimated.View>;
}

type ToggleProps = {
  value: boolean;
  onChange: (value: boolean) => void;
  accessibilityLabel: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  offColor?: string;
  onColor?: string;
};

/** A bare liquid switch: a drop-in for React Native's Switch (value / onChange) with a stretchy thumb and a haptic tick. Callers dim it when disabled. */
export function LiquidToggle({ value, onChange, accessibilityLabel, disabled, style, offColor, onColor }: ToggleProps) {
  const reduced = useReducedMotion();
  const pressed = useSharedValue(0);
  return <Pressable
    accessibilityRole="switch" accessibilityLabel={accessibilityLabel} accessibilityState={{ checked: value, disabled: Boolean(disabled) }}
    disabled={disabled} hitSlop={8} style={style}
    onPressIn={() => { pressed.value = withSpring(1, LIQUID.pressIn); }}
    onPressOut={() => { pressed.value = withSpring(0, LIQUID.pressOut); }}
    onPress={() => { tickHaptic(); onChange(!value); }}>
    <ToggleTrack value={value} pressed={pressed} reduced={reduced} offColor={offColor} onColor={onColor} />
  </Pressable>;
}

/** A labelled switch row whose thumb stretches as it travels, like a drop of liquid, then settles with a spring. */
export function LiquidSwitch({ label, icon, value, onChange, description }: { label: string; icon?: keyof typeof Ionicons.glyphMap; value: boolean; onChange: (value: boolean) => void; description?: string }) {
  const reduced = useReducedMotion();
  const pressed = useSharedValue(0);
  return <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value }}
    onPressIn={() => { pressed.value = withSpring(1, LIQUID.pressIn); }}
    onPressOut={() => { pressed.value = withSpring(0, LIQUID.pressOut); }}
    onPress={() => { tickHaptic(); onChange(!value); }} style={({ pressed: down }) => [styles.row, down && styles.pressed]}>
    {icon ? <Ionicons name={icon} size={18} color={colors.muted} /> : null}
    {description ? <View style={styles.copy}><Text style={styles.labelTight}>{label}</Text><Text style={styles.description}>{description}</Text></View> : <Text style={styles.label}>{label}</Text>}
    <ToggleTrack value={value} pressed={pressed} reduced={reduced} />
  </Pressable>;
}

const styles = StyleSheet.create({
  row: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12 },
  pressed: { opacity: .85 },
  label: { flex: 1, fontFamily: fonts.medium, color: colors.ink, fontSize: 13 },
  copy: { flex: 1, minWidth: 0 },
  labelTight: { fontFamily: fonts.medium, color: colors.ink, fontSize: 13 },
  description: { fontFamily: fonts.regular, color: colors.muted, fontSize: 11, marginTop: 2 },
  track: { width: TRACK_W, height: TRACK_H, borderRadius: TRACK_H / 2, justifyContent: 'center' },
  thumb: { height: THUMB, borderRadius: THUMB / 2, backgroundColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: .18, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
});
