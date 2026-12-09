import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { GoogleLogo } from './GoogleLogo';
import { SpringPressable } from './Motion';
import { colors, fonts } from '../theme';

type Props = {
  label: string;
  accessibilityLabel?: string;
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
};

/**
 * Ultra-minimal Google sign-in: a white 62dp pill with a 1dp hairline, and the official
 * four-colour G with its label centred as one group. Flat by brand rule, with no shadows. While
 * loading, a spinner takes the G's slot so the label never shifts.
 */
export function GoogleSignInButton({ label, accessibilityLabel, loading = false, disabled = false, onPress }: Props) {
  const inactive = disabled || loading;
  const [pressed, setPressed] = useState(false);

  return (
    <SpringPressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: inactive }}
      disabled={inactive}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[styles.button, pressed && styles.buttonPressed, disabled && !loading && styles.dimmed]}
    >
      <View style={styles.icon}>
        {loading ? <ActivityIndicator color={colors.muted} size="small" /> : <GoogleLogo size={ICON} />}
      </View>
      <Text numberOfLines={1} style={styles.label}>{label}</Text>
    </SpringPressable>
  );
}

const ICON = 20;
const GAP = 12;

const styles = StyleSheet.create({
  button: {
    minHeight: 62,
    borderRadius: 31,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: GAP,
    backgroundColor: colors.canvas,
  },
  buttonPressed: { backgroundColor: colors.surface },
  dimmed: { opacity: 0.55 },
  icon: {
    width: ICON,
    height: ICON,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flexShrink: 1,
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 15,
    lineHeight: 21,
    letterSpacing: -0.15,
  },
});
