import { MotionSurface } from './MotionSurface';
import { SheetGrip, SmoothModal as Modal } from './SmoothModal';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton, WiggleIcon } from './Motion';
import { useKeyboardInset } from './useKeyboardInset';
import { LiquidSegmentedControl } from './LiquidSegmentedControl';
import { LiquidSwitch } from './CoffeeMenu';
import type { DrinkStrength, FulfilmentMode } from '../lib/drinks';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean; onClose: () => void; beer: boolean; alcoholic: boolean;
  ice: boolean; onIce: (ice: boolean) => void;
  strength: DrinkStrength; onStrength: (strength: DrinkStrength) => void;
  fulfilment: FulfilmentMode; onFulfilment: (mode: FulfilmentMode) => void;
  notes: string; onNotes: (notes: string) => void;
  /** Short or tall, for a drink the guest builds. Left out for drinks with a glass of their own (cocktails, beer, coffee). */
  glass?: DrinkGlass; onGlass?: (glass: DrinkGlass) => void;
};
export type DrinkGlass = 'rocks' | 'highball';

export function DrinkOptionsSheet({ visible, onClose, beer, alcoholic, ice, onIce, strength, onStrength, fulfilment, onFulfilment, notes, onNotes, glass, onGlass }: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const { height } = useWindowDimensions();
  const dismiss = () => { Keyboard.dismiss(); onClose(); };
  return <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={dismiss}>
    <View style={styles.backdrop}>
      <Pressable accessible={false} onPress={dismiss} style={StyleSheet.absoluteFill} />
      <MotionSurface accessible={false} style={[styles.sheet, { marginBottom: keyboard + sheetGap(insets.bottom, keyboard), maxHeight: Math.max(180, height - insets.top - keyboard - sheetGap(insets.bottom, keyboard) - 24) }]}>
        <SheetGrip style={styles.grip} />
        <View style={styles.head}><Text accessibilityRole="header" style={styles.title}>Make it yours</Text><IconButton accessibilityLabel="Close" name="close" color={colors.ink} size={20} onPress={dismiss} style={styles.close} /></View>
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text style={styles.label}>How would you like it?</Text>
          <LiquidSegmentedControl accessibilityLabel="How would you like it" height={48} fontSize={12} options={[{ value: 'pickup', label: 'I’ll pick it up', icon: 'bag-handle-outline' }, { value: 'delivery', label: 'Bring it to me', icon: 'walk-outline' }] as const} value={fulfilment} onChange={(mode) => onFulfilment(mode)} />
          {glass && onGlass && !beer ? <><Text style={styles.label}>Glass</Text><LiquidSegmentedControl accessibilityLabel="Glass" height={46} fontSize={12} options={[{ value: 'rocks', label: 'Short' }, { value: 'highball', label: 'Tall' }] as const} value={glass} onChange={(value) => onGlass(value)} /></> : null}
          {!beer ? <View style={styles.iceRow}><LiquidSwitch label="With ice" icon="cube-outline" value={ice} onChange={onIce} /></View> : null}
          {alcoholic && !beer ? <><Text style={styles.label}>Pour strength</Text><LiquidSegmentedControl accessibilityLabel="Pour strength" height={46} fontSize={12} options={(['light', 'standard', 'strong'] as const).map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))} value={strength === 'none' ? 'standard' : strength} onChange={(value) => onStrength(value)} /></> : null}
          <Text style={styles.label}>Special request</Text>
          <TextInput accessibilityLabel="Order note" value={notes} onChangeText={onNotes} maxLength={160} placeholder="Anything else? Add a note…" placeholderTextColor={colors.muted} returnKeyType="done" style={styles.note} />
        </ScrollView>
        <Pressable accessibilityRole="button" onPress={dismiss} style={styles.done}><Text style={styles.doneText}>Done</Text><WiggleIcon name="checkmark" size={18} color={colors.inverse} /></Pressable>
      </MotionSurface>
    </View>
  </Modal>;
}
function Option({ label, selected, onPress, icon }: { label: string; selected: boolean; onPress: () => void; icon?: 'bag-handle-outline' | 'walk-outline' }) {
  return <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ selected, checked: selected }} onPress={onPress} style={[styles.option, selected && styles.optionOn]}>{icon ? <WiggleIcon name={icon} size={17} color={selected ? colors.ink : colors.muted} /> : null}<Text style={[styles.optionText, selected && styles.optionTextOn]}>{label}</Text></Pressable>;
}
const styles = StyleSheet.create({
  backdrop: { ...FLOATING_HOST, backgroundColor: colors.scrim }, sheet: { ...FLOATING_SHEET, paddingHorizontal: 24, backgroundColor: colors.canvas, paddingTop: 10, paddingBottom: 18 }, grip: { width: 34, height: 4, backgroundColor: colors.line, borderRadius: 2, alignSelf: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, marginBottom: 4 }, title: { fontFamily: fonts.medium, flexShrink: 1, fontSize: 24, letterSpacing: -.9, color: colors.ink }, close: { height: 44, width: 44, alignItems: 'center', justifyContent: 'center', marginRight: -9 }, scroll: { flexShrink: 1 }, label: { fontFamily: fonts.medium, color: colors.muted, fontSize: 11, marginTop: 16, marginBottom: 10 }, row: { flexDirection: 'row', gap: 8 },
  option: { flex: 1, minHeight: 48, paddingHorizontal: 6, borderRadius: 13, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: 'transparent' }, optionOn: { backgroundColor: colors.surfacePressed, borderColor: colors.ink }, optionText: { color: colors.muted, fontFamily: fonts.medium, flexShrink: 1, fontSize: 10 }, optionTextOn: { color: colors.ink, fontFamily: fonts.semibold },
  iceRow: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, marginTop: 10 }, iceLabel: { flexDirection: 'row', gap: 10, alignItems: 'center' }, iceText: { fontFamily: fonts.medium, color: colors.ink, fontSize: 12 }, switch: { width: 38, height: 24, padding: 3, backgroundColor: colors.line, borderRadius: 12 }, switchOn: { backgroundColor: colors.ink }, thumb: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.inverse }, thumbOn: { alignSelf: 'flex-end' },
  note: { minHeight: 49, borderRadius: 13, backgroundColor: colors.surface, color: colors.ink, fontFamily: fonts.regular, fontSize: 12, paddingHorizontal: 14, marginBottom: 8 }, done: { minHeight: 52, backgroundColor: colors.ink, borderRadius: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 16 }, doneText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
});
