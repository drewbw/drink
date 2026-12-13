import { createContext, useCallback, useContext, useMemo, useRef, useState, type ComponentProps } from 'react';
import { FlatList, Keyboard, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type ListViewToken } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { SwipePage } from '../components/SwipePage';
import { NavSlider, pendingPage } from '../components/NavSlider';
import { SpringPressable } from '../components/Motion';
import { useScrollMotionHold } from '../lib/motionActivity';
import { MY_BAR_GUTTER } from '../components/CocktailCards';
import { FeedEnd, FeedList, FeedRailView, TodayCard, UnlockCard } from '../components/MixFeed';
import { KITCHEN_STARTER, STARTER_BAR, setInMyBar, useMyBar } from '../lib/myBar';
import { DRINK_CATEGORIES, missingFor, type Suggestion } from '../lib/cocktails';
import { useCocktailRatings } from '../lib/cocktailRatings';
import { buildFeed, type FeedCategory, type FeedItem } from '../lib/mixFeed';
import { slideHomeFromMoments } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'MyBar'>;
const VIEWABILITY = { itemVisiblePercentThreshold: 55 };

/** Mix, to the left of Home: ask for what you're craving, jump to your bar and recipes, then a short daily mix of drinks for you. */
export function MyBarScreen({ navigation }: Props) {
  const focused = useIsFocused();
  const { bar, saved, made, ready } = useMyBar();
  const { ratings } = useCocktailRatings();
  const [craving, setCraving] = useState('');
  const [salt, setSalt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [category, setCategory] = useState<FeedCategory>('all');

  // The feed's order is set when Mix opens (and on pull to refresh), so saving or stocking something never
  // reshuffles it under your finger. It rebuilds once the bar has loaded, when the bar goes from empty to
  // stocked, and when the first community ratings arrive. "Ready"/"Need" on each card always stays live.
  const latest = useRef({ bar, saved, made, ratings });
  latest.current = { bar, saved, made, ratings };
  const stocked = bar.size > 0;
  const rated = Object.keys(ratings).length > 0;
  const feed = useMemo(() => ready ? buildFeed({ ...latest.current, salt, category }) : [], [ready, stocked, rated, salt, category]);

  const scrollHold = useScrollMotionHold();
  const close = () => slideHomeFromMoments(navigation);
  // The feed reads navigation through a ref, so a new navigation object never re-renders every card.
  const nav = useRef(navigation); nav.current = navigation;
  const open = useCallback((key: string) => nav.current.navigate('Cocktail', { key }), []);
  const ask = () => {
    const value = craving.trim();
    if (!value) return;
    Keyboard.dismiss();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    navigation.navigate('Recipes', { craving: value });
    setCraving('');
  };
  const refresh = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    setRefreshing(true);
    setSalt((value) => value + 1);
    setTimeout(() => setRefreshing(false), 450);
  };

  // Today's pick has its liquid moving while it's on screen.
  const onViewable = useRef(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const today = viewableItems.find((token) => (token.item as FeedItem).type === 'today');
    setActive(today ? (today.item as FeedItem).id : null);
  }).current;

  // What each row hands its cards is worked out once per bar and feed, then reused. Built anew on every render (as it
  // was), every card and glass in the feed re-rendered whenever anything on the screen changed, memoised or not.
  const derived = useMemo(() => new Map<string, unknown>(), [bar, feed, category]);
  const once = useCallback(<T,>(key: string, make: () => T): T => {
    if (!derived.has(key)) derived.set(key, make());
    return derived.get(key) as T;
  }, [derived]);
  const fresh = useCallback((suggestion: Suggestion): Suggestion => once(`drink:${suggestion.cocktail.key}`, () => ({ cocktail: suggestion.cocktail, missing: missingFor(suggestion.cocktail, bar) })), [bar, once]);
  // Focus and Today's visibility only reach Today's card (LiveItem), so Mix arriving or leaving never re-renders the feed.
  const liveId = focused ? active : null;
  const extraData = useMemo(() => ({ bar, saved }), [bar, saved]);
  const renderItem = useCallback(({ item }: { item: FeedItem }) => {
    switch (item.type) {
      case 'today': return <LiveToday id={item.id} suggestion={fresh(item.suggestion)} saved={saved.has(item.suggestion.cocktail.key)} onOpen={open} />;
      case 'grid': return <FeedList title={item.title} items={once(`grid:${item.id}`, () => item.items.map((entry) => ({ suggestion: fresh(entry.suggestion) })))} onOpen={open} />;
      case 'rail': return <FeedRailView rail={once(`rail:${item.id}`, () => ({ ...item.rail, items: item.rail.items.map(fresh) }))} onOpen={open}
        onMore={item.rail.more ? once(`more:${item.id}`, () => () => nav.current.navigate('Recipes', item.rail.more)) : undefined} />;
      case 'unlock': return <UnlockCard item={item.item} drinks={item.drinks} onSeeAll={once(`all:${item.id}`, () => () => nav.current.navigate('Recipes', { using: item.item.key }))} />;
      case 'stock': return <View style={s.stock}>
        <Text accessibilityRole="header" style={s.stockTitle}>{item.kitchen ? 'Stock your kitchen' : 'Stock your bar'}</Text>
        <Text style={s.stockBody}>{item.kitchen ? 'Add the milk, fruit and pantry things you have and see what you can make now.' : 'Add what’s on your shelf and the feed fills with drinks you can make tonight.'}</Text>
        <SpringPressable accessibilityRole="button" accessibilityLabel={item.kitchen ? 'Add the kitchen basics' : 'Add the basics to your bar'} scaleTo={.97} containerStyle={s.primarySlot} style={s.primary}
          onPress={() => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); setInMyBar(item.kitchen ? KITCHEN_STARTER : STARTER_BAR, true); }}>
          <Text style={s.primaryText}>Add the basics</Text>
        </SpringPressable>
      </View>;
      case 'end': return <FeedEnd total={item.total} onBrowse={once(`browse:${item.id}`, () => () => nav.current.navigate('Recipes', category !== 'all' ? { category } : undefined))} />;
    }
  }, [category, fresh, open, saved]);

  const header = <>
    <View style={s.topBar}>
      <NavSlider page="Mix" onSelect={(page) => { if (page === 'Moments') pendingPage.page = 'Moments'; if (page !== 'Mix') close(); }} />
    </View>
    <View style={s.header}>
      <Text accessibilityRole="header" style={s.title}>Mix</Text>
    </View>

    <View style={s.ask}>
      <Ionicons name="search" size={17} color="#FFFFFFB3" />
      <TextInput value={craving} onChangeText={setCraving} onSubmitEditing={ask} returnKeyType="send" placeholder="What are you craving?"
        placeholderTextColor="#FFFFFF80" selectionColor="#FFFFFF" accessibilityLabel="What are you craving?" style={s.askInput} />
      {craving.trim() ? <Pressable accessibilityRole="button" accessibilityLabel="Find drinks" onPress={ask} style={s.askSend}>
        <Ionicons name="arrow-up" size={16} color={colors.ink} />
      </Pressable> : null}
    </View>

    <View style={s.tiles}>
      <Tile icon="wine-outline" label="My bar" onPress={() => navigation.navigate('BarShelf')} />
      <Tile icon="book-outline" label="Recipes" onPress={() => navigation.navigate('Recipes')} />
      <Tile icon="bookmark-outline" label="Saved" onPress={() => navigation.navigate('Recipes', { saved: true })} />
      <Tile icon="bag-handle-outline" label="Shopping" onPress={() => navigation.navigate('Shopping')} />
    </View>

    {/* What kind of drink: everything, or just cocktails, coffee, tea... */}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} style={s.chipRow}>
      {[{ key: 'all' as const, label: 'All' }, ...DRINK_CATEGORIES].map((chip) => {
        const on = chip.key === category;
        return <Pressable key={chip.key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { if (on) return; void Haptics.selectionAsync().catch(() => undefined); setCategory(chip.key); }}
          style={[s.chip, on && s.chipOn]}>
          <Text style={[s.chipText, on && s.chipTextOn]}>{chip.label}</Text>
        </Pressable>;
      })}
    </ScrollView>
  </>;

  return <SwipePage name="MyBar" navigation={navigation} onClose={close}>
    <SafeAreaView edges={['top']} style={s.screen}>
      <LiveItem.Provider value={liveId}>
      <FlatList
        data={feed}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        extraData={extraData}
        ListHeaderComponent={header}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={VIEWABILITY}
        // The feed is short, so all of it is built ahead (a row at a time, in the lull after Mix is built, usually
        // while Home is still showing): scrolling it then builds nothing, and every drink is already drawn.
        initialNumToRender={2}
        maxToRenderPerBatch={1}
        updateCellsBatchingPeriod={60}
        windowSize={21}
        // Android would otherwise detach rows that scroll out of view, and a detached drawing throws its picture away:
        // every drink in a row was being painted again, on the main thread, each time the row came back.
        removeClippedSubviews={false}
        {...scrollHold}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.muted} colors={[colors.ink]} />}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={s.content}
      />
      </LiveItem.Provider>
    </SafeAreaView>
  </SwipePage>;
}

/** The feed item whose liquid is moving: Today's pick, while Mix is on screen and the card is in view. */
const LiveItem = createContext<string | null>(null);
/** Today's card, reading LiveItem itself, so focus or visibility changes re-render this one card, not the whole feed. */
function LiveToday({ id, ...card }: Omit<ComponentProps<typeof TodayCard>, 'paused'> & { id: string }) {
  return <TodayCard {...card} paused={useContext(LiveItem) !== id} />;
}

function Tile({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return <SpringPressable accessibilityRole="button" accessibilityLabel={label} scaleTo={.92} containerStyle={s.tileSlot} style={s.tile}
    onPress={() => { void Haptics.selectionAsync().catch(() => undefined); onPress(); }}>
    <View style={s.tileIcon}><Ionicons name={icon} size={22} color={colors.ink} /></View>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.7} style={s.tileLabel}>{label}</Text>
  </SpringPressable>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingBottom: 48 },
  topBar: { alignItems: 'center', paddingTop: 16 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: MY_BAR_GUTTER, paddingTop: 18 },
  // Same as the big titles inside Mix: roomy enough for Manrope's descenders, and full width so the last letter isn't trimmed.
  title: { flex: 1, color: colors.ink, fontFamily: fonts.bold, fontSize: 34, lineHeight: 44, letterSpacing: -1.3 },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: MY_BAR_GUTTER, marginTop: 22, minHeight: 54, paddingLeft: 18, paddingRight: 8, borderRadius: 27, backgroundColor: colors.ink },
  askInput: { flex: 1, minHeight: 54, color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 15 },
  askSend: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  // The empty-bar prompt, in the feed's rhythm: same section gap and heading size as the rest of Mix.
  stock: { marginHorizontal: MY_BAR_GUTTER, marginTop: 36, padding: 20, borderRadius: 24, backgroundColor: colors.surface },
  stockTitle: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 20, lineHeight: 26, letterSpacing: -.6 },
  stockBody: { marginTop: 4, color: colors.muted, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  primarySlot: { alignSelf: 'flex-start', marginTop: 16 },
  primary: { minHeight: 44, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  primaryText: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 14 },
  tiles: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: MY_BAR_GUTTER + 4, marginTop: 26 },
  tileSlot: { width: 70 },
  tile: { alignItems: 'center', gap: 8 },
  tileIcon: { width: 58, height: 58, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  tileLabel: { color: colors.ink, fontFamily: fonts.medium, fontSize: 12.5 },
  chipRow: { flexGrow: 0, marginTop: 28 },
  chips: { gap: 8, paddingHorizontal: MY_BAR_GUTTER },
  chip: { minHeight: 36, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 18, justifyContent: 'center', backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.ink },
  chipText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5 },
  chipTextOn: { color: colors.inverse },
});
