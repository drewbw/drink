import { memo, useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { HeaderIcon, MyBarHeader, MY_BAR_GUTTER } from '../components/CocktailCards';
import { SpringPressable } from '../components/Motion';
import { ShelfArtwork } from '../components/ShelfArtwork';
import { isLiquidBottle, LiquidBottle } from '../components/LiquidBottle';
import { PlatinumBadge } from '../components/PlatinumBadge';
import { SelectTick } from '../components/SelectTick';
import { ScanCamera } from '../components/ScanCamera';
import { AppAlert as Alert } from '../lib/dialogs';
import { usePlatinum } from '../lib/platinum';
import { clearMyBar, MY_BAR_SHELVES, STARTER_BAR, setInMyBar, toggleInMyBar, useMyBar, type BarShelfItem } from '../lib/myBar';
import { wash } from '../lib/cocktails';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'BarShelf'>;
const COLUMNS = 3;
const GAP = 10;

/** Your shelf at home, as cards: bottles you have are full, the rest stand empty. Tap to stock, or scan it all. */
export function BarShelfScreen({ navigation }: Props) {
  const { width } = useWindowDimensions();
  const { bar } = useMyBar();
  const { platinum } = usePlatinum();
  const member = platinum?.active === true;
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const card = (Math.min(width, 640) - MY_BAR_GUTTER * 2 - GAP * (COLUMNS - 1)) / COLUMNS;
  const term = query.trim().toLocaleLowerCase();
  const shelves = useMemo(() => MY_BAR_SHELVES.map((shelf) => ({ ...shelf, items: term ? shelf.items.filter((item) => item.name.toLocaleLowerCase().includes(term)) : shelf.items }))
    .filter((shelf) => shelf.items.length), [term]);
  const renderShelf = useCallback(({ item: shelf }: { item: Shelf }) => <View style={s.shelf}>
    <Text accessibilityRole="header" style={s.shelfTitle}>{shelf.title}</Text>
    <View style={s.grid}>
      {shelf.items.map((item) => <ShelfCard key={item.key} item={item} on={bar.has(item.key)} size={card} />)}
    </View>
  </View>, [bar, card]);
  const more = () => Alert.alert('My bar', undefined, [
    { text: 'Add the basics', onPress: () => setInMyBar(STARTER_BAR, true) },
    ...(bar.size ? [{ text: 'Clear my bar', style: 'destructive' as const, onPress: () => Alert.alert('Clear your bar?', 'Everything comes off your shelf. Saved and made drinks stay.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Clear', style: 'destructive', onPress: clearMyBar },
    ]) }] : []),
    { text: 'Cancel', style: 'cancel' as const },
  ]);

  return <View style={s.screen}>
    {/* One shelf at a time: the whole bar is about 160 cards, and drawing them all before the page showed made it slow to open. */}
    <FlatList data={shelves} keyExtractor={shelfKey} renderItem={renderShelf} extraData={bar}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} contentContainerStyle={s.content}
      initialNumToRender={2} maxToRenderPerBatch={1} windowSize={7}
      ListHeaderComponent={<>
      <MyBarHeader title="My bar" onBack={() => navigation.goBack()} right={<HeaderIcon name="ellipsis-horizontal" label="More" onPress={more} />} />

      {/* Scan with AI: Platinum. Everyone else sees it, quietly locked, with the diamond. */}
      <SpringPressable accessibilityRole="button" accessibilityLabel={member ? 'Scan your bar with AI' : 'Scan your bar with AI, a drink2 Platinum feature'} accessibilityState={{ disabled: !member }}
        disabled={!member} scaleTo={.97} onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined); setScanning(true); }}
        containerStyle={s.scanSlot} style={[s.scan, !member && s.scanLocked]}>
        <Ionicons name="scan" size={21} color={member ? colors.inverse : colors.faint} />
        <Text style={[s.scanText, !member && s.scanTextLocked]}>Scan with AI</Text>
        {!member ? <PlatinumBadge size={17} /> : null}
      </SpringPressable>

      <View style={s.search}>
        <Ionicons name="search" size={16} color={colors.faint} />
        <TextInput value={query} onChangeText={setQuery} placeholder="Search" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={s.searchInput} returnKeyType="search" accessibilityLabel="Search your bar" />
        {query ? <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => setQuery('')}><Ionicons name="close-circle" size={17} color={colors.faint} /></Pressable> : null}
      </View>
      </>} />
    <ScanCamera visible={scanning} onClose={() => setScanning(false)} />
  </View>;
}

type Shelf = { title: string; items: BarShelfItem[] };
const shelfKey = (shelf: Shelf) => shelf.title;

const ShelfCard = memo(function ShelfCard({ item, on, size }: { item: BarShelfItem; on: boolean; size: number }) {
  const bottle = isLiquidBottle(item.key);
  return <SpringPressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={item.name} scaleTo={.95}
    onPress={() => { void Haptics.selectionAsync().catch(() => undefined); toggleInMyBar(item.key); }}
    containerStyle={{ width: size }} style={[s.card, { minHeight: size * 1.3 }, on ? { backgroundColor: wash(item.tint, .3) } : s.cardOff]}>
    {/* Long names ("Chocolate hazelnut spread") wrap in full; the card, and the rest of its row, grow to fit. */}
    <View style={[s.art, { minHeight: size * (bottle ? .8 : .74) }, !on && !bottle && s.artOff]}>
      {bottle ? <LiquidBottle itemKey={item.key} tint={item.tint} height={size * .8} full={on} /> : <ShelfArtwork itemKey={item.key} tint={item.tint} height={size * .74} />}
    </View>
    <Text style={[s.name, !on && s.nameOff]}>{item.name}</Text>
    <SelectTick on={on} />
  </SpringPressable>;
});

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingBottom: 56 },
  scanSlot: { marginHorizontal: MY_BAR_GUTTER, marginTop: 18 },
  scan: { minHeight: 58, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 29, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: colors.ink },
  scanLocked: { backgroundColor: colors.surface },
  scanText: { flexShrink: 1, color: colors.inverse, fontFamily: fonts.bold, fontSize: 16, letterSpacing: -.2 },
  scanTextLocked: { color: colors.faint },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: MY_BAR_GUTTER, marginTop: 12, minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: colors.surface },
  searchInput: { flex: 1, minHeight: 44, color: colors.ink, fontFamily: fonts.medium, fontSize: 14 },
  shelf: { marginTop: 28 },
  shelfTitle: { paddingHorizontal: MY_BAR_GUTTER, marginBottom: 12, color: colors.ink, fontFamily: fonts.bold, fontSize: 19, letterSpacing: -.5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingHorizontal: MY_BAR_GUTTER },
  card: { flexGrow: 1, borderRadius: 22, alignItems: 'center', justifyContent: 'flex-end', paddingTop: 6, paddingBottom: 12, paddingHorizontal: 6, overflow: 'hidden' },
  cardOff: { backgroundColor: colors.surface },
  art: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  artOff: { opacity: .38 },
  name: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12.5, letterSpacing: -.1, textAlign: 'center' },
  nameOff: { color: colors.muted },
});
