import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts } from '../theme';

type Props = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  loading?: boolean;
  disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
};

export function ActionButton({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  icon = 'arrow-forward',
}: Props) {
  const primary = variant === 'primary';

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.primary : styles.secondary,
        pressed && styles.pressed,
        (disabled || loading) && styles.disabled,
      ]}
    >
      <View style={styles.labelSpacer} />
      {loading ? (
        <ActivityIndicator color={primary ? colors.inverse : colors.ink} />
      ) : (
        <Text style={[styles.label, primary ? styles.primaryLabel : styles.secondaryLabel]}>{label}</Text>
      )}
      <View style={[styles.iconWell, primary ? styles.primaryIconWell : styles.secondaryIconWell]}>
        <Ionicons color={primary ? colors.ink : colors.inverse} name={icon} size={17} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 62,
    borderRadius: 31,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  primary: { backgroundColor: colors.ink },
  secondary: { backgroundColor: colors.surface },
  labelSpacer: { width: 44 },
  label: {
    fontFamily: fonts.bold,
    fontSize: 15,
    letterSpacing: -0.15,
  },
  primaryLabel: { color: colors.inverse },
  secondaryLabel: { color: colors.ink },
  iconWell: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryIconWell: { backgroundColor: colors.inverse },
  secondaryIconWell: { backgroundColor: colors.ink },
  pressed: { opacity: 0.72, transform: [{ scale: 0.992 }] },
  disabled: { opacity: 0.5 },
});
