import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { BrandGlass } from './BootScreen';
import { POPUP_PRESS } from '../lib/modalTransition';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

/** A shade stronger than the card outlines, so a button drawn with it still reads as one on white. */
const BUTTON_LINE = '#E9E9E7';
const DANGER = '#A44137';

/** The shape every pop-up in the middle of the screen shares. */
export const POPUP_BACKDROP: ViewStyle = { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: colors.scrim };
export const POPUP_CARD: ViewStyle = { width: '100%', maxWidth: 380, alignSelf: 'center', borderRadius: 34, backgroundColor: colors.canvas, paddingHorizontal: 22, paddingTop: 28, paddingBottom: 22 };

const TONES = {
  brand: { fill: colors.canvas, line: '#EFEFEC', ink: colors.ink },
  danger: { fill: '#FBF0EE', line: 'transparent', ink: DANGER },
  warn: { fill: '#FCF4E6', line: 'transparent', ink: '#B27C22' },
  calm: { fill: '#F4F1FB', line: 'transparent', ink: '#7F68C4' },
  good: { fill: '#EDF6F0', line: 'transparent', ink: '#3F8A5F' },
} as const;
export type PopupTone = keyof typeof TONES;

/** The small tile at the top of a pop-up: what it's about, at a glance. Without an icon it's the drink2 glass. */
export function PopupMark({ icon, tone = 'brand' }: { icon?: keyof typeof Ionicons.glyphMap; tone?: PopupTone }) {
  const { fill, line, ink } = TONES[tone];
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[s.mark, { backgroundColor: fill, borderColor: line }]}>
    {icon ? <Ionicons color={ink} name={icon} size={26} /> : <BrandGlass color={ink} size={28} />}
  </View>;
}

/** The quiet cross in a pop-up's corner. */
export function PopupClose({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable accessibilityLabel={label} accessibilityRole="button" hitSlop={10} onPress={onPress} style={s.close}><Ionicons color={colors.faint} name="close" size={20} /></Pressable>;
}

export type PopupButtonKind = 'primary' | 'danger' | 'quiet' | 'quietDanger';

/** A pop-up's button: squeezes softly while held and springs back on release (UI thread). */
export function PopupButton({ label, kind = 'primary', busy = false, disabled = false, accessibilityLabel, onPress, children, style, wrapStyle }: {
  label: string; kind?: PopupButtonKind; busy?: boolean; disabled?: boolean; accessibilityLabel?: string; onPress: () => void;
  /** Shown after the label, e.g. an icon. */
  children?: ReactNode; style?: StyleProp<ViewStyle>; wrapStyle?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const squeeze = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const quiet = kind === 'quiet' || kind === 'quietDanger';
  return <Reanimated.View style={[wrapStyle, squeeze]}>
    <Pressable accessibilityLabel={accessibilityLabel} accessibilityRole="button" accessibilityState={{ busy, disabled: busy || disabled }} disabled={busy || disabled} onPress={onPress}
      onPressIn={() => { if (!reduced) scale.value = withSpring(POPUP_PRESS.scale, POPUP_PRESS.spring); }}
      onPressOut={() => { scale.value = reduced ? 1 : withSpring(1, POPUP_PRESS.spring); }}
      style={[s.button, quiet && s.quiet, kind === 'danger' && s.danger, disabled && s.disabled, style]}>
      {busy ? <ActivityIndicator color={quiet ? colors.ink : colors.inverse} /> : <>
        <Text style={[s.label, kind === 'quiet' && s.quietLabel, kind === 'quietDanger' && s.dangerLabel]}>{label}</Text>
        {children}
      </>}
    </Pressable>
  </Reanimated.View>;
}

const s = StyleSheet.create({
  mark: { width: 60, height: 60, borderRadius: 20, borderWidth: 1, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  close: { position: 'absolute', top: 16, right: 16, zIndex: 1, width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 52, borderRadius: 26, borderWidth: 1, borderColor: 'transparent', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 12, backgroundColor: colors.ink },
  quiet: { backgroundColor: colors.canvas, borderColor: BUTTON_LINE },
  danger: { backgroundColor: DANGER },
  disabled: { opacity: .4 },
  label: { flexShrink: 1, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, letterSpacing: -.1, textAlign: 'center' },
  quietLabel: { color: colors.ink },
  dangerLabel: { color: DANGER },
});
