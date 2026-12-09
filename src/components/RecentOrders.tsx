import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CocktailArtwork } from './DrinkArtwork';
import { drinkSpec, tintFor } from '../lib/bar';
import type { DrinkStrength } from '../lib/drinks';
import { colors, fonts } from '../theme';

export type RecentOrder = { name: string; alcohol: string | null; mixer: string | null; mixer2?: string | null; strength: DrinkStrength };
export const recentOrderKey = (order: RecentOrder) => [order.name, order.alcohol, order.mixer, order.strength, ...(order.mixer2 ? [order.mixer2] : [])].join('|').toLowerCase();
export function RecentOrders({ orders, onPick }: { orders: RecentOrder[]; onPick: (order: RecentOrder) => void }) {
  if (!orders.length) return null;
  return <View style={styles.section}>
    <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {orders.map((order) => <Pressable key={recentOrderKey(order)} accessibilityRole="button" accessibilityLabel={`Order ${order.name} again`} onPress={() => onPick(order)} style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}>
        <View style={styles.thumbnail}><CocktailArtwork name={order.name} tint={tintFor((order.alcohol ?? order.mixer ?? '').toLowerCase().replace(/ /g, '-'))} height={54} /></View>
        <View style={styles.copy}><Text numberOfLines={2} style={styles.name}>{order.name}</Text><Text numberOfLines={2} style={styles.ingredients}>{drinkSpec({ alcohol: order.alcohol, mixer: order.mixer, mixer_2: order.mixer2 }) || 'House pour'}</Text></View>
      </Pressable>)}
    </ScrollView>
  </View>;
}
const styles = StyleSheet.create({
  section: { marginTop: 12, marginBottom: 6 },
  row: { gap: 8, paddingBottom: 2 },
  shortcut: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 8, width: 216, minHeight: 78, borderRadius: 20, backgroundColor: colors.surface },
  thumbnail: { width: 50, height: 60, borderRadius: 14, backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center' }, copy: { flex: 1 }, ingredients: { fontFamily: fonts.regular, color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 4 },
  name: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11, flexShrink: 1 },
  pressed: { opacity: .7, transform: [{ scale: .98 }] },
});
