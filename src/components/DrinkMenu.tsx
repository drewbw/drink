import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Boop } from './Motion';
import { BottleArtwork, CocktailArtwork } from './DrinkArtwork';
import { colors, fonts } from '../theme';

type IngredientProps = {
  label: string; itemKey: string; tint: string; selected?: boolean; disabled?: boolean; outOfStock?: boolean;
  onPress: () => void; onLongPress?: () => void; pinned?: boolean; compact?: boolean; row?: boolean; style?: StyleProp<ViewStyle>;
  /** Multi-select shelves (up to two mixers) read as checkboxes; `order` badges the pick as 1 or 2. */
  multi?: boolean; order?: number;
};

export function IngredientTile({ label, itemKey, tint, selected = false, disabled = false, outOfStock = false, onPress, onLongPress, pinned, compact, row, style, multi, order }: IngredientProps) {
  return <Pressable accessibilityRole={multi ? 'checkbox' : 'radio'} accessibilityLabel={outOfStock ? `${label}, out of stock` : order ? `${label}, mixer ${order}` : label} accessibilityState={{ selected, checked: selected, disabled: disabled || outOfStock }}
    accessibilityHint={onLongPress ? 'Hold to pin or unpin' : undefined} disabled={disabled || outOfStock} onPress={onPress} onLongPress={onLongPress} delayLongPress={500}
    style={({ pressed }) => [styles.ingredient, compact && styles.compact, row && styles.row, selected && (row ? styles.rowOn : styles.ingredientOn), disabled && styles.disabled, pressed && styles.pressed, style]}>
    <View style={styles.bottleStage}>{itemKey === 'ice' || itemKey === 'neat' ? <CocktailArtwork name={`Spirit, ${itemKey === 'ice' ? 'on the rocks' : 'neat'}`} shape="rocks" tint={tint} height={row ? 47 : compact ? 65 : 92} ice={itemKey === 'ice'} /> : <BottleArtwork itemKey={itemKey} tint={tint} height={row ? 47 : compact ? 65 : 92} />}</View>
    {!row && (selected || pinned) ? <View style={[styles.mark, selected && styles.markOn]}><Boop trigger={selected && order ? order : selected}>{selected && order ? <Text style={styles.markOrder}>{order}</Text> : <Ionicons name={selected ? 'checkmark' : 'ellipse'} color={selected ? colors.inverse : colors.ink} size={selected ? 12 : 5} />}</Boop></View> : null}
    <Text style={[styles.ingredientName, row && styles.rowName, selected && styles.nameOn, selected && row && styles.rowNameOn]}>{label}</Text>
    {outOfStock ? <Text style={styles.stockStatus}>Out of stock</Text> : null}
    {row && selected ? <View style={styles.rowPick}><Ionicons name="checkmark" color={colors.ink} size={12} /></View> : null}
  </Pressable>;
}

type RecipeProps = {
  name: string; alcohol: string | null; mixer: string | null; tint: string; selected?: boolean; outOfStock?: boolean;
  onPress: () => void; compact?: boolean; style?: StyleProp<ViewStyle>;
};
export function CocktailTile({ name, alcohol, mixer, tint, selected = false, outOfStock = false, onPress, compact, style }: RecipeProps) {
  return <Pressable accessibilityRole="radio" accessibilityLabel={outOfStock ? `${name}, out of stock` : name} accessibilityState={{ selected, checked: selected, disabled: outOfStock }} disabled={outOfStock} onPress={onPress}
    style={({ pressed }) => [styles.cocktail, selected && styles.cocktailOn, pressed && styles.pressed, style]}>
    <View style={[styles.cocktailStage, compact && styles.cocktailStageCompact]}><CocktailArtwork name={name} tint={tint} height={compact ? 84 : 108} /></View>
    {!outOfStock ? <View style={[styles.mark, selected && styles.markOn]}><Boop trigger={selected}><Ionicons name={selected ? 'checkmark' : 'add'} color={selected ? colors.inverse : colors.ink} size={15} /></Boop></View> : null}
    <Text style={styles.cocktailName}>{name}</Text>
    <Text style={styles.ingredients}>{outOfStock ? 'Out of stock' : [alcohol, mixer].filter(Boolean).join(' · ') || 'House recipe'}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  ingredient: { width: 91, minHeight: 135, borderRadius: 17, backgroundColor: '#F6F5F0', padding: 8, paddingBottom: 12, borderWidth: 1.2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'space-between' },
  compact: { minHeight: 108, paddingBottom: 8 }, ingredientOn: { borderColor: '#242422', backgroundColor: '#E7E6E2' },
  row: { width: '100%', minHeight: 59, flexDirection: 'row', justifyContent: 'flex-start', gap: 4, paddingVertical: 4, paddingHorizontal: 4 }, rowName: { textAlign: 'left', flex: 1, fontSize: 11, marginTop: 0 },
  rowOn: { backgroundColor: colors.ink, borderColor: colors.ink, transform: [{ scale: .985 }] }, rowNameOn: { color: colors.inverse }, rowPick: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.inverse, alignItems: 'center', justifyContent: 'center' },
  bottleStage: { alignItems: 'center', justifyContent: 'center' },
  ingredientName: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 3 }, nameOn: { fontFamily: fonts.semibold },
  mark: { position: 'absolute', top: 8, right: 8, width: 19, height: 19, borderRadius: 10, backgroundColor: '#FFFFFFCC', alignItems: 'center', justifyContent: 'center' }, markOn: { backgroundColor: colors.ink }, markOrder: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 10, lineHeight: 13, textAlign: 'center' },
  cocktail: { width: '48%', backgroundColor: '#F6F5F0', borderRadius: 20, padding: 14, paddingTop: 4, borderWidth: 1.2, borderColor: 'transparent' }, cocktailOn: { borderColor: colors.ink, backgroundColor: '#EEEEE5' },
  cocktailStage: { height: 119, alignItems: 'center', justifyContent: 'center' }, cocktailStageCompact: { height: 91 },
  cocktailName: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 13, lineHeight: 18, letterSpacing: -.25 }, ingredients: { fontFamily: fonts.regular, color: '#73736A', fontSize: 10, lineHeight: 15, marginTop: 4, minHeight: 30 },
  stockStatus: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, textAlign: 'center', marginTop: 4 },
  disabled: { opacity: .3 }, pressed: { opacity: .7, transform: [{ scale: .98 }] },
});
