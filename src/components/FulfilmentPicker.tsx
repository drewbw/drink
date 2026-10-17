import { StyleSheet, Text, View } from 'react-native';
import { LiquidSegmentedControl } from './LiquidSegmentedControl';
import type { FulfilmentMode } from '../lib/drinks';
import { colors, fonts } from '../theme';

export function FulfilmentPicker({ value, onChange, disabled }: { value: FulfilmentMode; onChange: (mode: FulfilmentMode) => void; disabled?: boolean }) {
  return <View style={styles.row}><Text style={styles.label}>HOW YOU’LL GET IT <Text style={styles.optional}>/ optional</Text></Text>
    <LiquidSegmentedControl accessibilityLabel="How you’ll get it" options={[{ value: 'pickup', label: 'Pick up' }, { value: 'delivery', label: 'Delivery' }] as const} value={value} onChange={(mode) => onChange(value === mode ? null : mode)} disabled={disabled} deselectable style={{ width: 180 }} />
  </View>;
}
const styles = StyleSheet.create({
  row: { marginBottom: 13, gap: 9 }, label: { fontFamily: fonts.semibold, fontSize: 8, letterSpacing: .9, color: colors.muted }, optional: { fontFamily: fonts.regular, color: colors.faint, letterSpacing: 0 },
  choices: { flexDirection: 'row', gap: 7 }, choice: { paddingHorizontal: 16, paddingVertical: 10, minHeight: 38, borderRadius: 20, backgroundColor: colors.surface }, selected: { backgroundColor: colors.ink }, text: { fontFamily: fonts.medium, color: colors.muted, fontSize: 11 }, selectedText: { color: colors.inverse },
});
