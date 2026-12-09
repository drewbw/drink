import { useCallback, useMemo, useRef, useState, type ComponentRef } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { CocktailCard, MyBarHeader, MY_BAR_GAP, MY_BAR_GUTTER } from '../components/CocktailCards';
import { useReducedMotion } from '../lib/motionPreferences';
import { MY_BAR_ITEMS, useMyBar } from '../lib/myBar';
import { categoryOf, COCKTAIL_FILTERS, DRINK_CATEGORIES, readCraving, suggestCocktails, type CocktailFilter, type Cocktail, type DrinkCategory, type Suggestion } from '../lib/cocktails';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Recipes'>;

/** Every cocktail (or just your saved ones, or what you can make now, or what fits a craving), as cards. */
// What a search looks through for each drink, built the first time it is needed.
const SEARCH_TEXT = new WeakMap<Cocktail, string>();
function searchText(cocktail: Cocktail) {
  let text = SEARCH_TEXT.get(cocktail);
  if (text === undefined) { text = `${cocktail.name} ${cocktail.taste} ${cocktail.ingredients.map((item) => item.name).join(' ')}`.toLocaleLowerCase(); SEARCH_TEXT.set(cocktail, text); }
  return text;
}

export function RecipesScreen({ navigation, route }: Props) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const { bar, saved } = useMyBar();
  const craving = route.params?.craving?.trim() || '';
  const onlySaved = route.params?.saved === true;
  const onlyReady = route.params?.ready === true;
  // Opened from "One bottle away": only the drinks that use that bottle.
  const using = route.params?.using;
  const [query, setQuery] = useState(route.params?.query ?? '');
  const [filter, setFilter] = useState<CocktailFilter>('all');
  const [category, setCategory] = useState<DrinkCategory | 'all'>(route.params?.category ?? 'all');
  const search = useRef<ComponentRef<typeof TextInput>>(null);
  const cardWidth = (Math.min(width, 640) - MY_BAR_GUTTER * 2 - MY_BAR_GAP) / 2;
  const open = useCallback((key: string) => navigation.navigate('Cocktail', { key }), [navigation]);

  const read = useMemo(() => craving ? readCraving(craving, bar) : null, [craving, bar]);
  // Sorting a thousand drinks by name is the slow part, and it only depends on the bar: done once, not per keystroke.
  const all = useMemo(() => read ? [] : suggestCocktails(bar), [read, bar]);
  const list = useMemo(() => {
    if (read) return read.matches;
    const test = COCKTAIL_FILTERS.find((item) => item.key === filter)!.test as (cocktail: Cocktail) => boolean;
    const term = query.trim().toLocaleLowerCase();
    return all.filter(({ cocktail, missing }) => (!onlySaved || saved.has(cocktail.key)) && (!onlyReady || !missing.length) && test(cocktail)
      && (category === 'all' || categoryOf(cocktail) === category)
      && (!using || cocktail.ingredients.some((item) => item.key === using || item.alt?.includes(using)))
      && (!term || searchText(cocktail).includes(term)));
  }, [read, all, filter, query, saved, onlySaved, onlyReady, using, category]);
  const subtitles = useMemo(() => read ? Object.fromEntries(read.matches.filter((match) => match.reasons.length).map((match) => [match.cocktail.key, match.reasons.join(' · ')])) : undefined, [read]);

  const title = craving ? 'For you' : using ? `With ${MY_BAR_ITEMS.get(using)?.name ?? 'this'}` : onlySaved ? 'Saved' : onlyReady ? 'Ready to make' : 'Recipes';
  const subtitle = craving ? undefined : onlySaved ? 'Cocktails you’ve bookmarked.' : onlyReady ? 'Everything your bar can make right now.' : `${list.length.toLocaleString()} ${list.length === 1 ? 'drink' : 'drinks'}`;

  // A long library: only the cards near the screen are drawn, two to a row.
  const renderItem = useCallback(({ item }: { item: Suggestion }) => <CocktailCard suggestion={item} width={cardWidth} subtitle={subtitles?.[item.cocktail.key]} onOpen={open} />, [cardWidth, subtitles, open]);

  return <View style={s.screen}>
    <FlatList
      data={list}
      keyExtractor={(item) => item.cocktail.key}
      renderItem={renderItem}
      numColumns={2}
      columnWrapperStyle={s.row}
      ListHeaderComponent={<>
      <MyBarHeader title={title} subtitle={subtitle} onBack={() => navigation.goBack()} />

      {read ? <Reanimated.View entering={reduced ? undefined : FadeIn.duration(260)} style={s.craving}>
        <View style={s.cravingRow}><Ionicons name="sparkles" size={14} color={colors.muted} /><Text style={s.cravingLabel}>You asked for</Text></View>
        <Text style={s.cravingText}>“{craving}”</Text>
        {read.understood.length ? <View style={s.understood}>
          {read.understood.map((word) => <View key={word} style={s.understoodChip}><Text style={s.understoodText}>{word}</Text></View>)}
        </View> : null}
        <Text style={s.cravingNote}>Matched by flavour, style and what’s in your bar.</Text>
      </Reanimated.View> : <>
        <View style={s.search}>
          <Ionicons name="search" size={16} color={colors.faint} />
          <TextInput ref={search} autoFocus={route.params?.search === true} value={query} onChangeText={setQuery} placeholder="Search drinks or ingredients" placeholderTextColor={colors.faint}
            selectionColor={colors.ink} returnKeyType="search" style={s.searchInput} />
          {query ? <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => setQuery('')}><Ionicons name="close-circle" size={17} color={colors.faint} /></Pressable> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filters} style={s.filterRow}>
          {[{ key: 'all' as const, label: 'All drinks' }, ...DRINK_CATEGORIES].map((item) => <Pressable key={item.key} accessibilityRole="button" accessibilityState={{ selected: category === item.key }}
            onPress={() => setCategory(item.key)} style={[s.category, category === item.key && s.filterOn]}>
            <Text style={[s.filterText, category === item.key && s.filterTextOn]}>{item.label}</Text>
          </Pressable>)}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filters} style={s.filterRowTight}>
          {COCKTAIL_FILTERS.map((item) => <Pressable key={item.key} accessibilityRole="button" accessibilityState={{ selected: filter === item.key }}
            onPress={() => setFilter(item.key)} style={[s.filter, filter === item.key && s.filterOn]}>
            <Text style={[s.filterText, filter === item.key && s.filterTextOn]}>{item.label}</Text>
          </Pressable>)}
        </ScrollView>
      </>}
        <View style={s.results} />
      </>}
      ListEmptyComponent={<View style={s.empty}>
        <Ionicons name={onlySaved ? 'bookmark-outline' : craving ? 'sparkles-outline' : 'search'} size={30} color="#C9C9C2" />
        <Text style={s.emptyTitle}>{onlySaved ? 'Nothing saved yet' : craving ? 'Nothing quite fits' : onlyReady ? 'Nothing ready yet' : 'No cocktails found'}</Text>
        <Text style={s.emptyBody}>{onlySaved ? 'Tap the bookmark on any cocktail to keep it here.' : craving ? 'Try a flavour or a spirit, like “fruity”, “bitter” or “gin”.' : onlyReady ? 'Add a few bottles to your bar and the drinks you can make appear here.' : 'Try another word or filter.'}</Text>
      </View>}
      initialNumToRender={8}
      maxToRenderPerBatch={8}
      windowSize={7}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={s.content}
    />
  </View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingBottom: 56 },
  craving: { marginHorizontal: MY_BAR_GUTTER, marginTop: 14, padding: 18, borderRadius: 24, backgroundColor: colors.surface },
  cravingRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cravingLabel: { flexShrink: 1, color: colors.muted, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase' },
  cravingText: { marginTop: 8, color: colors.ink, fontFamily: fonts.bold, fontSize: 19, lineHeight: 25, letterSpacing: -.4 },
  understood: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  understoodChip: { minHeight: 26, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 13, justifyContent: 'center', backgroundColor: colors.ink },
  understoodText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11.5 },
  cravingNote: { marginTop: 12, color: colors.faint, fontFamily: fonts.medium, fontSize: 11.5 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: MY_BAR_GUTTER, marginTop: 16, minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: colors.surface },
  searchInput: { flex: 1, minHeight: 44, color: colors.ink, fontFamily: fonts.medium, fontSize: 14 },
  filterRow: { flexGrow: 0, marginTop: 12 },
  filterRowTight: { flexGrow: 0, marginTop: 8 },
  category: { minHeight: 34, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 17, justifyContent: 'center', backgroundColor: colors.surface },
  filters: { gap: 8, paddingHorizontal: MY_BAR_GUTTER },
  filter: { minHeight: 34, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 17, justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.line },
  filterOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  filterText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12.5 },
  filterTextOn: { color: colors.inverse },
  results: { height: 20 },
  row: { gap: MY_BAR_GAP, paddingHorizontal: MY_BAR_GUTTER, marginBottom: MY_BAR_GAP },
  empty: { alignItems: 'center', gap: 8, paddingHorizontal: 40, paddingTop: 70 },
  emptyTitle: { marginTop: 6, color: colors.ink, fontFamily: fonts.bold, fontSize: 17 },
  emptyBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 20, textAlign: 'center' },
});
