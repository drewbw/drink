import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { DrinkStrength } from '../lib/drinks';
import { colors, fonts } from '../theme';

export type RecentOrder = { name: string; alcohol: string | null; mixer: string | null; strength: DrinkStrength };
export const recentOrderKey = (order: RecentOrder) => [order.name, order.alcohol, order.mixer, order.strength].join('|').toLowerCase();
export function RecentOrders({ orders, onPick }: { orders: RecentOrder[]; onPick: (order: RecentOrder) => void }) {
  if (!orders.length) return null;
  return <View style={styles.section}>
    <Text style={styles.label}>RECENTLY ORDERED</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {orders.map((order) => <Pressable key={recentOrderKey(order)} accessibilityRole="button" accessibilityLabel={`Order ${order.name} again`} onPress={() => onPick(order)} style={styles.shortcut}>
        <Ionicons color={colors.muted} name="refresh-outline" size={12} />
        <Text numberOfLines={1} style={styles.name}>{order.name}</Text>
      </Pressable>)}
    </ScrollView>
  </View>;
}
const styles = StyleSheet.create({
  section: { marginTop: 12, marginBottom: 6 },
  label: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.2, marginBottom: 7 },
  row: { gap: 7, paddingBottom: 2 },
  shortcut: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 36, maxWidth: 200, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas },
  name: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11, flexShrink: 1 },
});
