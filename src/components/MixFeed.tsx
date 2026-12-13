import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, type ListRenderItem, type StyleProp, type TextStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Reanimated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { CocktailGlass } from './CocktailGlass';
import { MY_BAR_GUTTER, READY_GREEN, needLabel } from './CocktailCards';
import { isLiquidBottle, LiquidBottle } from './LiquidBottle';
import { ShelfArtwork } from './ShelfArtwork';
import { SpringPressable } from './Motion';
import type { Suggestion } from '../lib/cocktails';
import { setInMyBar, toggleSaved, type BarShelfItem, useBarEmpty } from '../lib/myBar';
import type { FeedRail } from '../lib/mixFeed';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

// One card language for the whole Mix feed: the drink standing on a soft tile of its own colour, its name in ink
// beside or beneath it, and one quiet line under that. Sections share one heading style and one rhythm.
const SECTION_GAP = 36;
const TODAY_ART = 216;
const CARD = 140;
const CARD_ART = 156;
const CARD_GAP = 12;
const THUMB = 68;

const channels = (hex: string) => [0, 2, 4].map((i) => parseInt(hex.replace('#', '').slice(i, i + 2), 16));
const SURFACE = channels(colors.surface);
const SURFACE_LIGHT = (.299 * SURFACE[0] + .587 * SURFACE[1] + .114 * SURFACE[2]) / 255;

/** The tile behind a drink or bottle: the app's grey surface with a hint of the drink's colour, never darker than a pale pastel. */
function tileColour(hex: string) {
  if (!/^#?[0-9a-f]{6}$/i.test(hex)) return colors.surface;
  const rgb = channels(hex);
  const light = (.299 * rgb[0] + .587 * rgb[1] + .114 * rgb[2]) / 255;
  if (light >= SURFACE_LIGHT) return colors.surface;
  const amount = Math.min(.32, .055 / (SURFACE_LIGHT - light));
  return `#${rgb.map((c, i) => Math.round(SURFACE[i] + (c - SURFACE[i]) * amount).toString(16).padStart(2, '0')).join('')}`;
}

const spoken = ({ cocktail, missing }: Suggestion, empty = false) => `${cocktail.name}. ${cocktail.taste.replace(/ · /g, ', ')}.${empty ? '' : ` ${needLabel(missing)}.`}`;

type DetailMode = 'status' | 'taste' | 'both';

/** The quiet line under a drink: its taste, what you still need ("Ready" in green), or both. Wraps rather than cutting off what you need. */
function Detail({ suggestion, mode: asked, style }: { suggestion: Suggestion; mode: DetailMode; style?: StyleProp<TextStyle> }) {
  const { cocktail, missing } = suggestion;
  // With an empty bar, "Need 4" says nothing: show what the drink tastes like instead.
  const mode = useBarEmpty() ? 'taste' : asked;
  const status = <Text style={missing.length ? null : s.ready}>{needLabel(missing)}</Text>;
  return <Text style={[s.detail, style]}>
    {mode === 'taste' ? cocktail.taste : mode === 'status' ? status : <>{cocktail.taste}{'  ·  '}{status}</>}
  </Text>;
}

// Titles wrap in full ("Because you liked the ..."); the action sits on the first line.
function SectionHead({ title, action, actionLabel, onAction }: { title: string; action?: string; actionLabel?: string; onAction?: () => void }) {
  return <View style={s.head}>
    <Text accessibilityRole="header" style={s.heading}>{title}</Text>
    {onAction && action ? <Pressable accessibilityRole="button" accessibilityLabel={actionLabel ?? action} hitSlop={12} onPress={onAction}
      style={({ pressed }) => pressed && s.pressed}>
      <Text style={s.headAction}>{action}</Text>
    </Pressable> : null}
  </View>;
}

/** Bookmark that pops when you save. */
export function SaveButton({ cocktailKey, saved }: { cocktailKey: string; saved: boolean }) {
  const reduced = useReducedMotion();
  const pop = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const press = () => {
    void Haptics.impactAsync(saved ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    if (!reduced && !saved) pop.value = withSequence(withTiming(1.25, { duration: 110 }), withSpring(1, { damping: 9, stiffness: 260 }));
    toggleSaved(cocktailKey);
  };
  return <Pressable accessibilityRole="button" accessibilityLabel={saved ? 'Remove from saved' : 'Save cocktail'} accessibilityState={{ selected: saved }} hitSlop={4} onPress={press}
    style={({ pressed }) => [s.save, pressed && s.pressed]}>
    <Reanimated.View style={style}><Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={22} color={colors.ink} /></Reanimated.View>
  </Pressable>;
}

/** Today's pick: the drink large on its tile with its liquid moving, then its name, taste and what you need. */
export const TodayCard = memo(function TodayCard({ suggestion, saved, paused, onOpen }: { suggestion: Suggestion; saved: boolean; paused: boolean; onOpen: (key: string) => void }) {
  const empty = useBarEmpty();
  const { cocktail } = suggestion;
  return <View style={s.section}>
    <SectionHead title="Today’s pick" />
    <View style={s.todaySlot}>
      <SpringPressable accessibilityRole="button" accessibilityLabel={`Today’s pick: ${spoken(suggestion, empty)}`} scaleTo={.985} onPress={() => onOpen(cocktail.key)}>
        <View style={[s.todayArt, { backgroundColor: tileColour(cocktail.liquid) }]}><CocktailGlass cocktail={cocktail} height={TODAY_ART - 24} live paused={paused} /></View>
        <View style={s.todayCaption}>
          <Text style={s.todayName}>{cocktail.name}</Text>
          <Detail suggestion={suggestion} mode="both" style={s.todayDetail} />
        </View>
      </SpringPressable>
      {/* A sibling of the card rather than inside it, so screen readers reach it on its own. */}
      <View style={s.todaySave}><SaveButton cocktailKey={cocktail.key} saved={saved} /></View>
    </View>
  </View>;
});

/** A row of the "For you" list: a small tile, the name, and taste with what you need. */
const FeedRow = memo(function FeedRow({ suggestion, onOpen }: { suggestion: Suggestion; onOpen: (key: string) => void }) {
  const empty = useBarEmpty();
  const { cocktail } = suggestion;
  return <SpringPressable accessibilityRole="button" accessibilityLabel={spoken(suggestion, empty)} scaleTo={.98} onPress={() => onOpen(cocktail.key)} style={s.row}>
    <View style={[s.thumb, { backgroundColor: tileColour(cocktail.liquid) }]}><CocktailGlass cocktail={cocktail} height={THUMB - 6} /></View>
    <View style={s.rowCopy}>
      <Text style={s.rowName}>{cocktail.name}</Text>
      <Detail suggestion={suggestion} mode="both" style={s.rowDetail} />
    </View>
  </SpringPressable>;
});

/** "For you": a short, calm list (the feed's 'grid' item). */
export function FeedList({ title, items, onOpen }: { title: string; items: { suggestion: Suggestion }[]; onOpen: (key: string) => void }) {
  return <View style={s.section}>
    <SectionHead title={title} />
    <View style={s.list}>
      {items.map(({ suggestion }) => <FeedRow key={suggestion.cocktail.key} suggestion={suggestion} onOpen={onOpen} />)}
    </View>
  </View>;
}

const RailCard = memo(function RailCard({ suggestion, mode, onOpen }: { suggestion: Suggestion; mode: DetailMode; onOpen: (key: string) => void }) {
  const empty = useBarEmpty();
  const { cocktail } = suggestion;
  return <SpringPressable accessibilityRole="button" accessibilityLabel={spoken(suggestion, empty)} scaleTo={.97} onPress={() => onOpen(cocktail.key)} containerStyle={s.card}>
    <View style={[s.cardArt, { backgroundColor: tileColour(cocktail.liquid) }]}><CocktailGlass cocktail={cocktail} height={CARD_ART - 24} /></View>
    {/* Names wrap in full: the row grows to its longest name, so every card's art still lines up. */}
    <Text style={s.cardName}>{cocktail.name}</Text>
    <Detail suggestion={suggestion} mode={mode} style={s.cardDetail} />
  </SpringPressable>;
});

const railKey = (item: Suggestion) => item.cocktail.key;
const RailGap = () => <View style={s.railGap} />;

/** A titled row of drinks that scrolls sideways. Only the cards near the screen are drawn. */
export const FeedRailView = memo(function FeedRailView({ rail, onOpen, onMore }: { rail: FeedRail; onOpen: (key: string) => void; onMore?: () => void }) {
  // When everything in the row is ready (say, "Ready tonight"), the line says the taste instead of "Ready" ten times.
  const mode: DetailMode = rail.items.every((item) => !item.missing.length) ? 'taste' : 'status';
  const renderItem = useCallback<ListRenderItem<Suggestion>>(({ item }) => <RailCard suggestion={item} mode={mode} onOpen={onOpen} />, [mode, onOpen]);
  return <View style={s.section}>
    <SectionHead title={rail.title} action="See all" actionLabel={`See all: ${rail.title}`} onAction={onMore} />
    <FlatList horizontal data={rail.items} keyExtractor={railKey} renderItem={renderItem} ItemSeparatorComponent={RailGap}
      showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={CARD + CARD_GAP} contentContainerStyle={s.rail}
      initialNumToRender={3} maxToRenderPerBatch={2} windowSize={5} removeClippedSubviews={false} />
  </View>;
});

/** One bottle away, as one tidy row. Add fills the bottle, then puts it in your bar; the rest shows the drinks it opens up. */
export const UnlockCard = memo(function UnlockCard({ item, drinks, onSeeAll }: { item: BarShelfItem; drinks: Suggestion[]; onSeeAll: () => void }) {
  const empty = useBarEmpty();
  const [added, setAdded] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const add = () => {
    if (added) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setAdded(true);
    timer.current = setTimeout(() => setInMyBar([item.key], true), 1300);
  };
  const count = `${drinks.length} ${drinks.length === 1 ? 'drink' : 'drinks'}`;
  // With nothing in the bar, every bottle is "one away" from something: the section means nothing yet.
  if (empty) return null;
  return <View style={s.section}>
    <SectionHead title="One bottle away" action="See drinks" actionLabel={`See the ${count} ${item.name} unlocks`} onAction={onSeeAll} />
    <View style={s.unlock}>
      <SpringPressable accessibilityRole="button" accessibilityLabel={`${item.name} unlocks ${count}. See them.`} scaleTo={.98} onPress={onSeeAll} containerStyle={s.unlockMain} style={s.row}>
        <View style={[s.thumb, { backgroundColor: tileColour(item.tint) }]}>
          {isLiquidBottle(item.key) ? <LiquidBottle itemKey={item.key} tint={item.tint} height={THUMB - 12} full={added} /> : <ShelfArtwork itemKey={item.key} tint={item.tint} height={THUMB - 14} />}
        </View>
        <View style={s.rowCopy}>
          <Text style={s.rowName}>{item.name}</Text>
          <Text style={[s.detail, s.rowDetail]}>Unlocks {count}</Text>
        </View>
      </SpringPressable>
      <Pressable accessibilityRole="button" accessibilityLabel={added ? `${item.name} added to your bar` : `I’ve got ${item.name}. Add it to your bar`} accessibilityState={{ disabled: added }}
        hitSlop={8} onPress={add} style={({ pressed }) => [s.add, added && s.added, pressed && !added && s.pressed]}>
        <Text style={[s.addText, added && s.addedText]}>{added ? 'Added' : 'Add'}</Text>
      </Pressable>
    </View>
  </View>;
});

export function FeedEnd({ total, onBrowse }: { total: number; onBrowse: () => void }) {
  return <SpringPressable accessibilityRole="button" accessibilityLabel={`Browse all ${total} recipes`} scaleTo={.98} onPress={onBrowse} containerStyle={s.endSlot} style={s.end}>
    <Text style={s.endText}>Browse all {total} recipes</Text>
  </SpringPressable>;
}

const s = StyleSheet.create({
  pressed: { opacity: .5 },
  section: { marginTop: SECTION_GAP },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 16, paddingHorizontal: MY_BAR_GUTTER, marginBottom: 14 },
  heading: { flex: 1, color: colors.ink, fontFamily: fonts.extraBold, fontSize: 20, lineHeight: 26, letterSpacing: -.6 },
  // Same line height as the heading, so it centres on the heading's first line.
  headAction: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 26 },

  detail: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  ready: { color: READY_GREEN, fontFamily: fonts.semibold },

  save: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },

  todaySlot: { marginHorizontal: MY_BAR_GUTTER },
  todayArt: { height: TODAY_ART, borderRadius: 28, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  todayCaption: { marginTop: 14, paddingRight: 40 },
  // Line heights stay at 1.28x the size or more: tighter than that, Manrope's descenders (g, y, p) get sliced off the last line.
  todayName: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 24, lineHeight: 31, letterSpacing: -.8 },
  todayDetail: { marginTop: 2, fontSize: 14, lineHeight: 20 },
  // Centred on the name's first line, flush with the tile's right edge.
  todaySave: { position: 'absolute', right: -11, top: TODAY_ART + 14 + 15.5 - 22 },

  list: { gap: 12, paddingHorizontal: MY_BAR_GUTTER },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  thumb: { width: THUMB, height: THUMB, borderRadius: 18, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  rowCopy: { flex: 1, minWidth: 0 },
  rowName: { color: colors.ink, fontFamily: fonts.bold, fontSize: 16, lineHeight: 21, letterSpacing: -.3 },
  rowDetail: { marginTop: 2 },

  rail: { paddingHorizontal: MY_BAR_GUTTER },
  railGap: { width: CARD_GAP },
  card: { width: CARD },
  cardArt: { height: CARD_ART, borderRadius: 22, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  cardName: { marginTop: 10, color: colors.ink, fontFamily: fonts.bold, fontSize: 15, lineHeight: 20, letterSpacing: -.3 },
  cardDetail: { marginTop: 1 },

  unlock: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: MY_BAR_GUTTER },
  unlockMain: { flex: 1, minWidth: 0 },
  add: { minHeight: 34, minWidth: 64, paddingHorizontal: 16, paddingVertical: 6, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  added: { backgroundColor: 'transparent' },
  addText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 14 },
  addedText: { color: colors.muted, fontFamily: fonts.semibold },

  endSlot: { marginHorizontal: MY_BAR_GUTTER, marginTop: SECTION_GAP + 4 },
  end: { minHeight: 52, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  endText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 15, textAlign: 'center' },
});
