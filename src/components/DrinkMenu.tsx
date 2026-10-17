import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BottleArtwork, CocktailArtwork } from './DrinkArtwork';
import { colors, fonts } from '../theme';

type IngredientProps = {
  label: string; itemKey: string; tint: string; selected?: boolean; disabled?: boolean;
  onPress: () => void; onLongPress?: () => void; pinned?: boolean; compact?: boolean; row?: boolean; style?: StyleProp<ViewStyle>;
};

export function IngredientTile({ label, itemKey, tint, selected = false, disabled = false, onPress, onLongPress, pinned, compact, row, style }: IngredientProps) {
  return <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ selected, checked: selected, disabled }}
    accessibilityHint={onLongPress ? 'Hold to pin or unpin' : undefined} disabled={disabled} onPress={onPress} onLongPress={onLongPress} delayLongPress={500}
    style={({ pressed }) => [styles.ingredient, compact && styles.compact, row && styles.row, selected && (row ? styles.rowOn : styles.ingredientOn), disabled && styles.disabled, pressed && styles.pressed, style]}>
    <View style={styles.bottleStage}>{itemKey === 'ice' || itemKey === 'neat' ? <CocktailArtwork name={`Spirit, ${itemKey === 'ice' ? 'on the rocks' : 'neat'}`} shape="rocks" tint={tint} height={row ? 47 : compact ? 65 : 92} ice={itemKey === 'ice'} /> : <BottleArtwork itemKey={itemKey} tint={tint} height={row ? 47 : compact ? 65 : 92} />}</View>
    {!row && (selected || pinned) ? <View style={[styles.mark, selected && styles.markOn]}><Text style={[styles.markText, selected && styles.markTextOn]}>{selected ? '✓' : '•'}</Text></View> : null}
    <Text numberOfLines={2} style={[styles.ingredientName, row && styles.rowName, selected && styles.nameOn, selected && row && styles.rowNameOn]}>{label}</Text>
    {row && selected ? <View style={styles.rowPick}><Ionicons name="checkmark" color={colors.ink} size={12} /></View> : null}
  </Pressable>;
}

type RecipeProps = {
  name: string; alcohol: string | null; mixer: string | null; tint: string; selected?: boolean;
  onPress: () => void; compact?: boolean; style?: StyleProp<ViewStyle>;
};
export function CocktailTile({ name, alcohol, mixer, tint, selected = false, onPress, compact, style }: RecipeProps) {
  return <Pressable accessibilityRole="radio" accessibilityLabel={name} accessibilityState={{ selected, checked: selected }} onPress={onPress}
    style={({ pressed }) => [styles.cocktail, selected && styles.cocktailOn, pressed && styles.pressed, style]}>
    <View style={[styles.cocktailStage, compact && styles.cocktailStageCompact]}><CocktailArtwork name={name} tint={tint} height={compact ? 84 : 108} /></View>
    <View style={[styles.mark, selected && styles.markOn]}><Text style={[styles.add, selected && styles.markTextOn]}>{selected ? '✓' : '+'}</Text></View>
    <Text numberOfLines={2} style={styles.cocktailName}>{name}</Text>
    <Text numberOfLines={2} style={styles.ingredients}>{[alcohol, mixer].filter(Boolean).join(' · ') || 'House recipe'}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  ingredient: { width: 91, minHeight: 135, borderRadius: 17, backgroundColor: '#F6F5F0', padding: 8, paddingBottom: 11, borderWidth: 1.2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'space-between' },
  compact: { minHeight: 108, paddingBottom: 9 }, ingredientOn: { borderColor: '#242422', backgroundColor: '#E7E6E2' },
  row: { width: '100%', minHeight: 59, flexDirection: 'row', justifyContent: 'flex-start', gap: 5, paddingVertical: 5, paddingHorizontal: 5 }, rowName: { textAlign: 'left', flex: 1, fontSize: 11, marginTop: 0 },
  rowOn: { backgroundColor: colors.ink, borderColor: colors.ink, transform: [{ scale: .985 }] }, rowNameOn: { color: colors.inverse }, rowPick: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.inverse, alignItems: 'center', justifyContent: 'center' },
  bottleStage: { alignItems: 'center', justifyContent: 'center' },
  ingredientName: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11, lineHeight: 15, textAlign: 'center', marginTop: 3 }, nameOn: { fontFamily: fonts.semibold },
  mark: { position: 'absolute', top: 8, right: 8, width: 19, height: 19, borderRadius: 10, backgroundColor: '#FFFFFFCC', alignItems: 'center', justifyContent: 'center' }, markOn: { backgroundColor: colors.ink },
  markText: { fontSize: 11, color: colors.ink, fontFamily: fonts.bold }, markTextOn: { color: colors.inverse }, add: { color: colors.ink, fontFamily: fonts.regular, fontSize: 20, lineHeight: 22 },
  cocktail: { width: '48%', backgroundColor: '#F6F5F0', borderRadius: 20, padding: 14, paddingTop: 4, borderWidth: 1.2, borderColor: 'transparent' }, cocktailOn: { borderColor: colors.ink, backgroundColor: '#EEEEE5' },
  cocktailStage: { height: 119, alignItems: 'center', justifyContent: 'center' }, cocktailStageCompact: { height: 91 },
  cocktailName: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 13, lineHeight: 18, letterSpacing: -.25 }, ingredients: { fontFamily: fonts.regular, color: '#73736A', fontSize: 10, lineHeight: 15, marginTop: 4, minHeight: 30 },
  disabled: { opacity: .3 }, pressed: { opacity: .7, transform: [{ scale: .98 }] },
});
