import { memo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { SpringPressable } from './Motion';
import { CocktailArtwork } from './DrinkArtwork';
import { wash, type Cocktail, type Suggestion } from '../lib/cocktails';
import { MY_BAR_ITEMS, useBarEmpty } from '../lib/myBar';
import { useCocktailRatings } from '../lib/cocktailRatings';
import { RatingStars } from './RatingStars';
import { colors, fonts } from '../theme';

export const MY_BAR_GUTTER = 20;
export const MY_BAR_GAP = 12;
export const READY_GREEN = '#087F5B';

/** "Ready", "Need limes" or "Need 3": what stands between you and this drink. */
export function needLabel(missing: Suggestion['missing']) {
  if (!missing.length) return 'Ready';
  const one = missing.length === 1 && missing[0].key ? MY_BAR_ITEMS.get(missing[0].key)?.name ?? missing[0].name : null;
  return one ? `Need ${one.toLowerCase()}` : `Need ${missing.length}`;
}

/** The drink on a soft wash of its own colour, as a small square thumbnail. */
export function CocktailThumb({ cocktail, size = 48 }: { cocktail: Cocktail; size?: number }) {
  return <View style={[s.thumb, { width: size, height: size, borderRadius: size * .32, backgroundColor: wash(cocktail.liquid, .2) }]}>
    <CocktailArtwork name={cocktail.name} tint={cocktail.liquid} shape={cocktail.shape} height={size * .86} ice={false} />
  </View>;
}

/** Grid card: the drink on its colour, name, a two-word taste (or why it matches) and what you need. */
export const CocktailCard = memo(function CocktailCard({ suggestion, width, subtitle, onOpen, compact = false }: { suggestion: Suggestion; width: number; subtitle?: string; onOpen: (key: string) => void; compact?: boolean }) {
  const { cocktail, missing } = suggestion;
  const empty = useBarEmpty();
  const status = needLabel(missing);
  const rating = useCocktailRatings().ratings[cocktail.key];
  return <SpringPressable accessibilityRole="button" accessibilityLabel={`${cocktail.name}, ${(subtitle ?? cocktail.taste).replace(/ · /g, ', ')}.${empty ? '' : ` ${status}.`}`}
    onPress={() => onOpen(cocktail.key)} scaleTo={.97} containerStyle={{ width }} style={[s.card, compact && s.cardCompact, { backgroundColor: wash(cocktail.liquid, .14) }]}>
    <View style={[s.cardArt, compact && s.cardArtCompact]}><CocktailArtwork name={cocktail.name} tint={cocktail.liquid} shape={cocktail.shape} height={compact ? 78 : 104} /></View>
    {/* Names and tastes wrap in full; the card stretches to its row-mate and the status pill stays at the bottom. */}
    <Text style={s.cardName}>{cocktail.name}</Text>
    <Text style={s.cardTaste}>{subtitle ?? cocktail.taste}</Text>
    {/* What drink2 members who made it thought, in stars. */}
    {compact ? null : <View accessible accessibilityLabel={rating?.count ? `Rated ${rating.average.toFixed(1)} out of 5 by ${rating.count} ${rating.count === 1 ? 'person' : 'people'}` : 'Not rated yet'} style={s.cardStars}>
      <RatingStars value={rating?.average ?? 0} size={11} gap={1.5} />
    </View>}
    <View style={s.cardFill} />
    {/* With an empty bar every drink "needs" everything, so the pill says nothing useful: leave it out. */}
    {empty ? null : <View style={[s.status, compact && s.statusCompact, !missing.length && s.statusReady]}>
      {!missing.length ? <Ionicons name="checkmark" size={11} color={colors.inverse} /> : null}
      <Text style={[s.statusText, !missing.length && s.statusTextReady]}>{status}</Text>
    </View>}
  </SpringPressable>;
});

export function CocktailGrid({ items, width, subtitles, onOpen }: { items: Suggestion[]; width: number; subtitles?: Record<string, string>; onOpen: (key: string) => void }) {
  return <View style={s.grid}>
    {items.map((suggestion) => <CocktailCard key={suggestion.cocktail.key} suggestion={suggestion} width={width} subtitle={subtitles?.[suggestion.cocktail.key]} onOpen={onOpen} />)}
  </View>;
}

/** Header for the pages inside Mix: back on the left, actions on the right, then a big title. */
export function MyBarHeader({ title, subtitle, onBack, right }: { title: string; subtitle?: ReactNode; onBack: () => void; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={{ paddingTop: insets.top }}>
    <View style={s.headerRow}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} onPress={onBack} style={s.headerButton}>
        <Ionicons name="chevron-back" size={24} color={colors.ink} />
      </Pressable>
      <View style={s.headerRight}>{right}</View>
    </View>
    <Text accessibilityRole="header" style={s.bigTitle}>{title}</Text>
    {subtitle ? typeof subtitle === 'string' ? <Text style={s.subtitle}>{subtitle}</Text> : subtitle : null}
  </View>;
}

export function HeaderIcon({ name, label, onPress }: { name: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress} style={s.headerButton}>
    <Ionicons name={name} size={22} color={colors.ink} />
  </Pressable>;
}

// Big titles get a line height of about 1.3x: any tighter and Manrope's descenders ("Shopping") are sliced off.
export const cocktailCardStyles = StyleSheet.create({
  bigTitle: { paddingHorizontal: MY_BAR_GUTTER, color: colors.ink, fontFamily: fonts.bold, fontSize: 34, lineHeight: 44, letterSpacing: -1.3 },
});

const s = StyleSheet.create({
  thumb: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: MY_BAR_GAP, paddingHorizontal: MY_BAR_GUTTER },
  card: { flexGrow: 1, borderRadius: 24, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14 },
  cardFill: { flexGrow: 1 },
  cardArt: { height: 112, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  cardCompact: { borderRadius: 20, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12 },
  cardArtCompact: { height: 84, marginBottom: 4 },
  statusCompact: { marginTop: 8 },
  cardName: { color: colors.ink, fontFamily: fonts.bold, fontSize: 15, letterSpacing: -.3 },
  cardTaste: { marginTop: 2, color: colors.muted, fontFamily: fonts.medium, fontSize: 12 },
  cardStars: { marginTop: 8 },
  status: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10, minHeight: 24, maxWidth: '100%', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, backgroundColor: '#FFFFFFB3' },
  statusReady: { backgroundColor: colors.ink },
  statusText: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  statusTextReady: { color: colors.inverse },
  headerRow: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  bigTitle: { paddingHorizontal: MY_BAR_GUTTER, marginTop: 2, color: colors.ink, fontFamily: fonts.bold, fontSize: 34, lineHeight: 44, letterSpacing: -1.3 },
  subtitle: { paddingHorizontal: MY_BAR_GUTTER, marginTop: 4, color: colors.muted, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
});
