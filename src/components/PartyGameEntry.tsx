import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet } from 'react-native';
import { colors } from '../theme';

/** A quiet header action with a full-size touch target. */
export function PartyGameEntry({ onPress }: { onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel="Open party games" hitSlop={4} onPress={onPress} style={({ pressed }) => [s.entry, pressed && { opacity: .5 }]}>
    <Ionicons name="dice-outline" size={19} color={colors.muted} />
  </Pressable>;
}
const s = StyleSheet.create({ entry: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' } });
