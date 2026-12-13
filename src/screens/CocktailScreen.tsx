import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, {
  Easing, FadeIn, FadeInDown, FadeInRight, FadeOutLeft, useAnimatedStyle, useSharedValue, withDelay, withTiming,
} from 'react-native-reanimated';
import { CocktailGlass } from '../components/CocktailGlass';
import { LiquidProgress } from '../components/LiquidProgress';
import { SafeMakeStage } from '../components/make/MakeStage';
import { STAGE_H, STAGE_W } from '../components/make/contract';
import { ShelfArtwork } from '../components/ShelfArtwork';
import { isLiquidBottle, LiquidBottle } from '../components/LiquidBottle';
import { RatingStars, STAR_GOLD } from '../components/RatingStars';
import { SmoothModal } from '../components/SmoothModal';
import { SpringPressable } from '../components/Motion';
import { useReducedMotion } from '../lib/motionPreferences';
import { categoryOf, COCKTAIL_BY_KEY, DIFFICULTY, hasIngredient, missingFor, VARIANTS, wash, type Cocktail, type Flavour, type Ingredient } from '../lib/cocktails';
import { logMade, MY_BAR_ITEMS, setInMyBar, toggleSaved, useMyBar, useBarEmpty } from '../lib/myBar';
import { rateCocktail, useCocktailRatings } from '../lib/cocktailRatings';
import { useScrollMotionHold } from '../lib/motionActivity';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Cocktail'>;
const GUTTER = 20;
/** How far the page has scrolled once the hero's glass is off the top. */
const HERO_GONE = 340;
/** Height of the guided mode's art area. */
const ART_H = 236;
const TASTES: { key: keyof Flavour; label: string; emoji: string }[] = [
  { key: 'sweet', label: 'Sweet', emoji: '🍬' }, { key: 'sour', label: 'Sour', emoji: '🍋' }, { key: 'bitter', label: 'Bitter', emoji: '🌿' },
  { key: 'boozy', label: 'Boozy', emoji: '🔥' }, { key: 'fresh', label: 'Fresh', emoji: '🧊' },
];
const TASTE_WORDS = ['None', 'A hint', 'A little', 'Some', 'Lots', 'Loads'];
const STAPLE_EMOJI: [RegExp, string][] = [[/ice/i, '🧊'], [/salt/i, '🧂'], [/hot water/i, '♨️'], [/hot sauce|tabasco/i, '🌶️'], [/sugar/i, '🍬'], [/egg/i, '🥚']];
const GARNISH_EMOJI: [RegExp, string][] = [
  [/mint/i, '🌿'], [/coffee/i, '☕'], [/cherry/i, '🍒'], [/pineapple/i, '🍍'], [/orange|grapefruit/i, '🍊'], [/celery/i, '🥬'], [/olive/i, '🫒'], [/lemon|lime/i, '🍋'],
];
const EMPTY_STAR = '#11110F1F';

const luminance = (hex: string) => {
  const value = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16));
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};
/** The drink's colour where it shows up on white; very pale drinks (gin and tonic, a martini) use ink instead. */
const strongTint = (tint: string) => luminance(tint) > .78 ? colors.ink : tint;
/** Ink or white, whichever reads on top of a colour. */
const textOn = (fill: string) => luminance(fill) > .58 ? colors.ink : colors.inverse;
/** Amounts and timings in a step ("50 ml", "2 dashes", "12 seconds"), so they can stand out from the words around them. */
const MEASURE = /(\d+(?:[.,]\d+)?(?:\s?(?:ml|cl|oz|dash(?:es)?|barspoons?|teaspoons?|tsp|tablespoons?|tbsp|leaves|leaf|slices?|chunks?|wedges?|cubes?|drops?|pinch(?:es)?|seconds?|minutes?|strawberries|raspberries|blackberries|egg whites?|whole eggs?|cups?|scoops?)\b)?)/gi;
function Measured({ text, style }: { text: string; style: object }) {
  return <>{text.split(MEASURE).map((part, index) => index % 2 ? <Text key={index} style={style}>{part}</Text> : part)}</>;
}
const listNames = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** A guided step's type: as big as fits between the glass and the buttons, stepping down for long steps so they never run under them. */
function stepType(text: string, width: number, height: number, scale: number) {
  for (const size of [30, 27, 24, 22, 20]) {
    const lineHeight = Math.ceil(size * 1.3);
    // Manrope ExtraBold runs a little under half an em a character; the .88 allows for ragged line ends.
    const lines = Math.ceil(text.length / (Math.max(1, Math.floor(width / (size * scale * .5))) * .88));
    if (!height || lines * lineHeight * scale <= height) return { fontSize: size, lineHeight, letterSpacing: -size / 30 };
  }
  return { fontSize: 20, lineHeight: 26, letterSpacing: -.6 };
}

/** One cocktail, made fun and clear: the drink, what it's like, what goes in, and a guided "let's make it". */
export function CocktailScreen({ navigation, route }: Props) {
  const cocktail = COCKTAIL_BY_KEY.get(route.params.key);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const { bar, saved } = useMyBar();
  const community = useCocktailRatings().ratings[route.params.key];
  const [making, setMaking] = useState(false);
  // The hero's liquid only moves while this page is the one showing (not under another recipe, or behind the guide).
  const focused = useIsFocused();
  const [rated, setRated] = useState<number | null>(null);
  // Switching to another version of the drink starts its rating fresh.
  useEffect(() => { setRated(null); }, [route.params.key]);
  if (!cocktail) return <View style={[s.screen, s.center]}><Text style={s.muted}>This cocktail isn’t available.</Text></View>;

  const missing = missingFor(cocktail, bar);
  const ready = missing.length === 0;
  const barEmpty = useBarEmpty();
  const isSaved = saved.has(cocktail.key);
  const tint = cocktail.liquid;
  const accent = strongTint(tint);
  const missingNames = missing.map((item) => (item.key ? MY_BAR_ITEMS.get(item.key)?.name ?? item.name : item.name));
  // Ingredient cards two to a row, or one on narrow phones, where two would split names like "Strawberries" mid-word.
  const tile = width >= 380 ? (Math.min(width, 640) - GUTTER * 2 - 10) / 2 : Math.min(width, 640) - GUTTER * 2;
  const enter = (index: number) => reduced ? undefined : FadeInDown.duration(420).delay(120 + index * 80);
  const garnishEmoji = cocktail.garnish ? GARNISH_EMOJI.find(([pattern]) => pattern.test(cocktail.garnish ?? ''))?.[1] ?? '✨' : null;
  const rate = (stars: number) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setRated(stars);
    logMade(cocktail.key, stars);
    void rateCocktail(cocktail.key, stars);
  };

  const scrollHold = useScrollMotionHold();
  // Scrolled out of view, the hero's liquid stops: a drawing that can't be seen still costs a repaint a frame.
  const [heroGone, setHeroGone] = useState(false);
  const scrolled = useMemo(() => {
    const seen = (event: NativeSyntheticEvent<NativeScrollEvent>) => setHeroGone(event.nativeEvent.contentOffset.y > HERO_GONE);
    return {
      ...scrollHold,
      onScrollEndDrag: (event: NativeSyntheticEvent<NativeScrollEvent>) => { seen(event); scrollHold.onScrollEndDrag(); },
      onMomentumScrollEnd: (event: NativeSyntheticEvent<NativeScrollEvent>) => { seen(event); scrollHold.onMomentumScrollEnd(); },
    };
  }, [scrollHold]);
  return <View style={s.screen}>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 116 }} {...scrolled}>
      {/* The drink, big and floating, on its own colour. */}
      <LinearGradient colors={[wash(tint, .55), wash(tint, .24), colors.canvas]} locations={[0, .62, 1]} style={[s.hero, { paddingTop: insets.top + 50 }]}>
        <Reanimated.View entering={reduced ? undefined : FadeIn.duration(500)} style={s.glass}>
          <CocktailGlass cocktail={cocktail} height={262} live paused={!focused || making || heroGone} />
        </Reanimated.View>
        <Text accessibilityRole="header" style={s.name}>{cocktail.name}</Text>
        <View style={s.chips}>
          {cocktail.taste.split(' · ').map((word) => <View key={word} style={s.chip}><Text style={s.chipText}>{word}</Text></View>)}
        </View>
        <View accessible accessibilityLabel={community?.count ? `Rated ${community.average.toFixed(1)} out of 5 by ${community.count} drink2 ${community.count === 1 ? 'member' : 'members'}` : 'No ratings yet'} style={s.rating}>
          <RatingStars value={community?.average ?? 0} size={20} gap={4} animate delay={500} empty={EMPTY_STAR} />
          <Text style={s.ratingText}>{community?.count
            ? <><Text style={s.ratingScore}>{community.average.toFixed(1)}</Text>{`  ·  ${community.count} ${community.count === 1 ? 'rating' : 'ratings'}`}</>
            : 'No ratings yet'}</Text>
        </View>
      </LinearGradient>

      {/* Can I make it right now? Only worth saying once there's something in the bar: with nothing, it would list everything. */}
      {barEmpty ? null : <Reanimated.View entering={enter(0)} style={[s.ready, ready ? s.readyOn : s.readyOff]}>
        <View style={[s.readyIcon, ready && s.readyIconOn]}><Ionicons name={ready ? 'checkmark' : 'basket-outline'} size={17} color={ready ? colors.inverse : colors.ink} /></View>
        <Text style={[s.readyText, ready && s.readyTextOn]}>{ready ? 'You’ve got everything for this' : `You need ${listNames(missingNames)}`}</Text>
      </Reanimated.View>}

      <Reanimated.Text entering={enter(1)} style={s.lead}>{cocktail.description}</Reanimated.Text>

      {/* Make it your way: the same drink with another milk, syrup or boost. Switching swaps the page in place. */}
      {(() => {
        const family = VARIANTS.get(cocktail.variantOf ?? cocktail.key) ?? [];
        if (family.length < 2) return null;
        return <View style={s.variants}>
          <Text style={s.variantsLabel}>Make it your way</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.variantRow}>
            {family.map((option) => {
              const on = option.key === cocktail.key;
              return <Pressable key={option.key} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={option.name}
                onPress={() => { if (on) return; void Haptics.selectionAsync().catch(() => undefined); navigation.setParams({ key: option.key }); }}
                style={[s.variant, on && s.variantOn]}>
                <Text style={[s.variantText, on && s.variantTextOn]}>{option.variant ?? 'Classic'}</Text>
              </Pressable>;
            })}
          </ScrollView>
        </View>;
      })()}

      <Reanimated.View entering={enter(2)} style={s.glance}>
        <Glance label="Time" value={`${cocktail.minutes} min`}><Ionicons name="time-outline" size={24} color={accent} /></Glance>
        <Glance label="Difficulty" value={DIFFICULTY[cocktail.difficulty]}><Dots level={cocktail.difficulty} tint={accent} /></Glance>
        {cocktail.flavour.boozy === 0
          ? <Glance label="Strength" value="Alcohol-free"><Ionicons name="leaf-outline" size={22} color={accent} /></Glance>
          : <Glance label="Strength" value={cocktail.strength}><Meter level={cocktail.strength === 'Light' ? 1 : cocktail.strength === 'Medium' ? 2 : 3} tint={accent} /></Glance>}
      </Reanimated.View>

      <Reanimated.View entering={enter(3)} style={s.section}>
        <Text accessibilityRole="header" style={s.heading}>How it tastes</Text>
        <View style={s.tasteCard}>
          {TASTES.filter((taste) => taste.key !== 'boozy' || categoryOf(cocktail) === 'cocktail').map((taste, index) => <TasteRow key={taste.key} emoji={taste.emoji} label={taste.label} value={cocktail.flavour[taste.key]} tint={accent} delay={420 + index * 90} reduced={reduced} />)}
        </View>
      </Reanimated.View>

      <Reanimated.View entering={enter(4)} style={s.section}>
        <Text accessibilityRole="header" style={s.heading}>What goes in</Text>
        <View style={s.ingredients}>
          {cocktail.ingredients.map((ingredient, index) => <IngredientCard key={`${ingredient.name}-${index}`} ingredient={ingredient} bar={bar} width={tile} />)}
        </View>
        {cocktail.garnish ? <View style={s.garnish}>
          <Text style={s.garnishEmoji}>{garnishEmoji}</Text>
          <Text style={s.garnishText}>Finish with <Text style={s.garnishName}>{cocktail.garnish.toLowerCase()}</Text></Text>
        </View> : null}
      </Reanimated.View>

      {cocktail.prep?.length ? <View style={s.section}>
        <Text accessibilityRole="header" style={s.heading}>Before you start</Text>
        <View style={s.noteCard}>
          {cocktail.prep.map((item, index) => <View key={index} style={[s.prepRow, index > 0 && s.twistRule]}>
            <Ionicons name="checkmark-circle-outline" size={20} color={accent} style={s.tipIcon} />
            <Text style={s.prepText}><Measured text={item} style={s.stepAmount} /></Text>
          </View>)}
        </View>
      </View> : null}

      <Reanimated.View entering={enter(5)} style={s.section}>
        <Text accessibilityRole="header" style={s.heading}>How to make it</Text>
        <View style={s.glassRow}>
          <Ionicons name="wine-outline" size={17} color={colors.muted} />
          <Text style={s.glassText}>Grab a {cocktail.glass.toLowerCase()}</Text>
        </View>
        {cocktail.method.map((step, index) => <View key={index} style={s.step}>
          <View style={[s.stepNumber, { backgroundColor: accent }]}><Text maxFontSizeMultiplier={1.5} style={[s.stepNumberText, { color: textOn(accent) }]}>{index + 1}</Text></View>
          <Text style={s.stepText}><Measured text={step} style={s.stepAmount} /></Text>
        </View>)}
      </Reanimated.View>

      {cocktail.tips?.length ? <View style={s.section}>
        <Text accessibilityRole="header" style={s.heading}>Bartender tips</Text>
        {cocktail.tips.map((tip, index) => <View key={index} style={[s.tip, { backgroundColor: wash(tint, .16) }]}>
          <Ionicons name="bulb-outline" size={19} color={accent} style={s.tipIcon} />
          <Text style={s.tipText}><Measured text={tip} style={s.stepAmount} /></Text>
        </View>)}
      </View> : null}

      {cocktail.twists?.length ? <View style={s.section}>
        <Text accessibilityRole="header" style={s.heading}>Try a twist</Text>
        <View style={s.noteCard}>
          {cocktail.twists.map((twist, index) => {
            const split = twist.indexOf(': ');
            return <View key={index} style={[s.twist, index > 0 && s.twistRule]}>
              {split > 0 ? <><Text style={s.twistName}>{twist.slice(0, split)}</Text><Text style={s.twistText}>{twist.slice(split + 2)}</Text></>
                : <Text style={s.twistText}>{twist}</Text>}
            </View>;
          })}
        </View>
      </View> : null}

      {cocktail.batch ? <View style={s.section}>
        <Text accessibilityRole="header" style={s.heading}>Make a batch</Text>
        <View style={[s.noteCard, s.pairing, { backgroundColor: wash(tint, .16) }]}>
          <Ionicons name="people-outline" size={21} color={accent} style={s.tipIcon} />
          <Text style={s.pairingText}><Measured text={cocktail.batch} style={s.stepAmount} /></Text>
        </View>
      </View> : null}

      {cocktail.story ? <View style={s.section}>
        <Text accessibilityRole="header" style={s.heading}>The story</Text>
        <View style={s.noteCard}><Text style={s.storyText}>{cocktail.story}</Text></View>
      </View> : null}

      {cocktail.pairing ? <View style={s.section}>
        <Text accessibilityRole="header" style={s.heading}>Enjoy it with</Text>
        <View style={[s.noteCard, s.pairing]}>
          <Text style={s.pairingEmoji}>🍽️</Text>
          <Text style={s.pairingText}>{cocktail.pairing}</Text>
        </View>
      </View> : null}

      {/* Made it already? One tap to rate it for everyone. */}
      <View style={[s.madeCard, { backgroundColor: wash(tint, .2) }]}>
        <Text style={s.madeTitle}>{rated ? 'Cheers! Thanks for rating' : 'Made it? Rate it'}</Text>
        <Stars value={rated} size={36} onRate={rate} />
      </View>
    </ScrollView>

    {/* Floating controls. */}
    <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} onPress={() => navigation.goBack()} style={[s.float, { top: insets.top + 6, left: 14 }]}>
      <Ionicons name="chevron-back" size={22} color={colors.ink} />
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={isSaved ? 'Remove from saved' : 'Save cocktail'} accessibilityState={{ selected: isSaved }} hitSlop={8}
      onPress={() => { void Haptics.selectionAsync().catch(() => undefined); toggleSaved(cocktail.key); }} style={[s.float, { top: insets.top + 6, right: 14 }]}>
      <Ionicons name={isSaved ? 'bookmark' : 'bookmark-outline'} size={19} color={colors.ink} />
    </Pressable>

    <LinearGradient pointerEvents="box-none" colors={['#FFFFFF00', '#FFFFFFF2', '#FFFFFF']} locations={[0, .4, 1]} style={[s.dock, { paddingBottom: insets.bottom + 14 }]}>
      <SpringPressable accessibilityLabel={`Let’s make a ${cocktail.name}, step by step`} scaleTo={.97} onPress={() => setMaking(true)} style={s.make}>
        <Text style={s.makeText}>Let’s make it</Text>
        <Ionicons name="arrow-forward" size={19} color={colors.inverse} />
      </SpringPressable>
    </LinearGradient>

    <MakeMode cocktail={cocktail} visible={making} onClose={() => setMaking(false)} onRate={rate} />
  </View>;
}

function Glance({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
  return <View accessible accessibilityLabel={`${label}: ${value}`} style={s.glanceTile}>
    <View style={s.glanceIcon}>{children}</View>
    {/* "Alcohol-free" is wider than a third of a small phone: it eases down a touch rather than cutting off. */}
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.7} style={s.glanceValue}>{value}</Text>
    <Text style={s.glanceLabel}>{label}</Text>
  </View>;
}

function Dots({ level, tint }: { level: number; tint: string }) {
  return <View style={s.dots}>{[1, 2, 3].map((dot) => <View key={dot} style={[s.dot, { backgroundColor: dot <= level ? tint : colors.line }]} />)}</View>;
}

function Meter({ level, tint }: { level: number; tint: string }) {
  return <View style={s.meter}>{[1, 2, 3].map((step) => <View key={step} style={[s.meterBar, { height: 7 + step * 5, backgroundColor: step <= level ? tint : colors.line }]} />)}</View>;
}

function Stars({ value, size, onRate }: { value: number | null; size: number; onRate: (stars: number) => void }) {
  return <View accessibilityRole="radiogroup" style={s.stars}>
    {[1, 2, 3, 4, 5].map((star) => {
      const lit = value !== null && star <= value;
      return <Pressable key={star} accessibilityRole="radio" accessibilityLabel={`${star} out of 5`} accessibilityState={{ checked: value === star }} hitSlop={4}
        onPress={() => onRate(star)} style={({ pressed }) => [{ width: size + 14, height: size + 14 }, s.star, pressed && s.pressed]}>
        <Ionicons name={lit ? 'star' : 'star-outline'} size={size} color={lit ? STAR_GOLD : colors.faint} />
      </Pressable>;
    })}
  </View>;
}

/** Five pills that fill in the drink's colour, one after another. */
function TasteRow({ emoji, label, value, tint, delay, reduced }: { emoji: string; label: string; value: number; tint: string; delay: number; reduced: boolean }) {
  return <View accessible accessibilityLabel={`${label}: ${TASTE_WORDS[value] ?? value}`} style={s.taste}>
    <Text style={s.tasteEmoji}>{emoji}</Text>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.6} style={s.tasteLabel}>{label}</Text>
    <View style={s.pills}>{[1, 2, 3, 4, 5].map((pill) => <Pill key={pill} on={pill <= value} tint={tint} delay={delay + pill * 60} reduced={reduced} />)}</View>
  </View>;
}

function Pill({ on, tint, delay, reduced }: { on: boolean; tint: string; delay: number; reduced: boolean }) {
  const fill = useSharedValue(on && reduced ? 1 : 0);
  useEffect(() => {
    if (!on) return;
    fill.value = reduced ? 1 : withDelay(delay, withTiming(1, { duration: 340, easing: Easing.out(Easing.cubic) }));
  }, [delay, fill, on, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: fill.value, transform: [{ scaleX: .3 + fill.value * .7 }] }));
  return <View style={s.pill}>{on ? <Reanimated.View style={[StyleSheet.absoluteFill, s.pillFill, { backgroundColor: tint }, style]} /> : null}</View>;
}

/** An ingredient as a card: its bottle (full when it's in your bar), the amount, and one tap to add it if you're missing it. */
function IngredientCard({ ingredient, bar, width }: { ingredient: Ingredient; bar: Set<string>; width: number }) {
  const barEmpty = useBarEmpty();
  const inBar = hasIngredient(ingredient, bar);
  // With nothing in the bar yet, don't mark everything as missing: show each ingredient plainly, bottles full.
  const owned = inBar || barEmpty;
  const staple = ingredient.key === null;
  // Show the bottle you actually have when a stand-in covers it.
  const shown = ingredient.key ? [ingredient.key, ...(ingredient.alt ?? [])].find((key) => bar.has(key)) ?? ingredient.key : null;
  const item = shown ? MY_BAR_ITEMS.get(shown) : undefined;
  const emoji = staple || !item ? STAPLE_EMOJI.find(([pattern]) => pattern.test(ingredient.name))?.[1] ?? '🥄' : null;
  const addable = !owned && !!item;
  // A very long word ("Worcestershire") steps the name down a size rather than splitting mid-word. The card's chrome beside the
  // name is 70 (padding, bottle and gap); Manrope Bold runs about .57em a letter.
  const { fontScale } = useWindowDimensions();
  const longest = Math.max(...ingredient.name.split(/\s+/).map((word) => word.length));
  const fit = Math.floor(Math.max(12, Math.min(14.5, (width - 70) / (longest * .57 * fontScale))) * 2) / 2;
  const nameSize = fit < 14.5 ? { fontSize: fit, lineHeight: Math.ceil(fit * 1.31) } : null;
  const body = <>
    <View style={s.ingredientArt}>
      {emoji ? <Text style={s.stapleEmoji}>{emoji}</Text>
        : item && isLiquidBottle(item.key) ? <LiquidBottle itemKey={item.key} tint={item.tint} height={60} full={owned} />
          : item ? <View style={!owned && s.faded}><ShelfArtwork itemKey={item.key} tint={item.tint} height={54} /></View> : null}
    </View>
    <View style={s.ingredientCopy}>
      <Text style={[s.ingredientName, nameSize]}>{ingredient.name}</Text>
      <Text style={s.amount}>{ingredient.optional ? `${ingredient.amount} · optional` : ingredient.amount}</Text>
    </View>
    {/* On the card's corner, so the name keeps the card's full width. */}
    {addable ? <View style={s.addBadge}><Ionicons name="add" size={14} color={colors.inverse} /></View> : null}
  </>;
  const style = [s.ingredient, { width }, owned && item ? { backgroundColor: wash(item.tint, .24) } : addable ? s.ingredientMissing : s.ingredientStaple];
  if (!addable) return <View accessible accessibilityLabel={`${ingredient.amount} ${ingredient.name}${inBar && item ? ', in your bar' : ''}`} style={style}>{body}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={`${ingredient.amount} ${ingredient.name}. Not in your bar. Add ${item.name} to your bar`}
    onPress={() => { void Haptics.selectionAsync().catch(() => undefined); setInMyBar([item.key], true); }} style={({ pressed }) => [...style, pressed && s.pressed]}>
    {body}
  </Pressable>;
}

/** Guided mode: one big step at a time, then "Cheers! How was it?". */
function MakeMode({ cocktail, visible, onClose, onRate }: { cocktail: Cocktail; visible: boolean; onClose: () => void; onRate: (stars: number) => void }) {
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const reduced = useReducedMotion();
  const steps = cocktail.method;
  const [index, setIndex] = useState(0);
  const [rated, setRated] = useState<number | null>(null);
  const [room, setRoom] = useState(0);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { if (visible) { setIndex(0); setRated(null); } }, [visible]);
  useEffect(() => () => { if (closing.current) clearTimeout(closing.current); }, []);
  const done = index >= steps.length;
  const tint = cocktail.liquid;
  const accent = strongTint(tint);
  const go = (next: number) => setIndex(Math.max(0, Math.min(steps.length, next)));
  const rate = (stars: number) => {
    if (rated !== null) return;
    setRated(stars);
    onRate(stars);
    closing.current = setTimeout(onClose, 900);
  };

  return <SmoothModal visible={visible} motion="screen" onRequestClose={onClose}>
    <LinearGradient colors={[wash(tint, .5), wash(tint, .16), colors.canvas]} locations={[0, .45, .8]} style={[s.makeScreen, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 18 }]}>
      <View style={s.makeTop}>
        <LiquidProgress count={steps.length} index={done ? steps.length : index} colour={accent} track="#11110F1A" />
        <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={onClose} style={s.makeClose}><Ionicons name="close" size={22} color={colors.ink} /></Pressable>
      </View>

      {/* The stage is wider than it is tall: it takes the art area's height unless the screen is too narrow for it. Its
          tools and bottles reach up into the space above, so it sits beneath the top bar. */}
      <View style={s.makeArt}><SafeMakeStage key={cocktail.key} cocktail={cocktail} step={index} active={visible} height={Math.min(ART_H, (width - GUTTER * 2) * STAGE_H / STAGE_W)} /></View>

      {/* Long steps take a smaller size to fit above the buttons; anything still too long scrolls instead of running under them. */}
      <View style={s.makeBody} onLayout={(event) => setRoom(event.nativeEvent.layout.height)}>
        {done ? <Reanimated.View key="done" entering={reduced ? undefined : FadeInDown.duration(380)} style={StyleSheet.absoluteFill}>
          <ScrollView alwaysBounceVertical={false} showsVerticalScrollIndicator={false} style={s.makeScroll} contentContainerStyle={s.makeScrollContent}>
            <Text style={s.makeKicker}>{cocktail.name}</Text>
            <Text style={s.makeStep}>Cheers! How was it?</Text>
            <Stars value={rated} size={40} onRate={rate} />
          </ScrollView>
        </Reanimated.View> : <Reanimated.View key={index} entering={reduced ? undefined : FadeInRight.duration(300)} exiting={reduced ? undefined : FadeOutLeft.duration(180)} style={StyleSheet.absoluteFill}>
          <ScrollView alwaysBounceVertical={false} showsVerticalScrollIndicator={false} style={s.makeScroll} contentContainerStyle={s.makeScrollContent}>
            <View style={s.makeKickerRow}>
              <View style={[s.makeKickerDot, { backgroundColor: accent }]}><Text maxFontSizeMultiplier={1.5} style={[s.makeKickerNumber, { color: textOn(accent) }]}>{index + 1}</Text></View>
              <Text style={s.makeKicker}>Step {index + 1} of {steps.length}</Text>
            </View>
            <Text style={[s.makeStep, stepType(steps[index], width - GUTTER * 2, room && room - 52, fontScale)]}><Measured text={steps[index]} style={{ color: accent }} /></Text>
          </ScrollView>
        </Reanimated.View>}
      </View>

      {done ? <Pressable accessibilityRole="button" onPress={onClose} style={s.skip}><Text style={s.skipText}>Not now</Text></Pressable>
        : <View style={s.makeNav}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous step" disabled={index === 0} onPress={() => go(index - 1)} style={[s.makeBack, index === 0 && s.disabled]}>
            <Ionicons name="arrow-back" size={22} color={colors.ink} />
          </Pressable>
          <SpringPressable accessibilityLabel={index === steps.length - 1 ? 'Done' : 'Next step'} scaleTo={.97} onPress={() => go(index + 1)} containerStyle={s.makeNextSlot} style={s.makeNext}>
            <Text style={s.makeNextText}>{index === steps.length - 1 ? 'Done' : 'Next'}</Text>
            <Ionicons name={index === steps.length - 1 ? 'checkmark' : 'arrow-forward'} size={19} color={colors.inverse} />
          </SpringPressable>
        </View>}
    </LinearGradient>
  </SmoothModal>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  center: { alignItems: 'center', justifyContent: 'center' },
  muted: { color: colors.muted, fontFamily: fonts.medium, fontSize: 14 },
  pressed: { opacity: .7 },
  disabled: { opacity: .3 },

  hero: { alignItems: 'center', paddingHorizontal: 24, paddingBottom: 28 },
  glass: { height: 266, justifyContent: 'center' },
  // Line heights stay at about 1.3x the size: tighter, and Manrope's descenders (g, y, p) are sliced off the last line. The name is
  // stretched, with a little padding, so the last letter of a full line (pulled out by the tight tracking) isn't cut at the edge.
  name: { alignSelf: 'stretch', marginTop: 8, marginHorizontal: -4, paddingHorizontal: 4, color: colors.ink, fontFamily: fonts.extraBold, fontSize: 40, lineHeight: 52, letterSpacing: -1.4, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 12 },
  chip: { minHeight: 32, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, justifyContent: 'center', backgroundColor: '#FFFFFFC7' },
  chipText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5 },
  rating: { alignItems: 'center', gap: 8, marginTop: 18 },
  ratingText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13 },
  ratingScore: { color: colors.ink, fontFamily: fonts.bold },

  ready: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: GUTTER, paddingVertical: 14, paddingHorizontal: 14, borderRadius: 22 },
  readyOn: { backgroundColor: colors.ink },
  readyOff: { backgroundColor: colors.surface },
  readyIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  readyIconOn: { backgroundColor: '#FFFFFF26' },
  readyText: { flex: 1, color: colors.ink, fontFamily: fonts.bold, fontSize: 15, lineHeight: 20, letterSpacing: -.2 },
  readyTextOn: { color: colors.inverse },

  lead: { marginHorizontal: GUTTER + 4, marginTop: 22, color: colors.ink, fontFamily: fonts.medium, fontSize: 17, lineHeight: 26, letterSpacing: -.2 },

  glance: { flexDirection: 'row', gap: 10, marginHorizontal: GUTTER, marginTop: 24 },
  variants: { marginTop: 22 },
  variantsLabel: { marginHorizontal: GUTTER + 4, marginBottom: 10, color: colors.muted, fontFamily: fonts.semibold, fontSize: 13 },
  variantRow: { gap: 8, paddingHorizontal: GUTTER },
  variant: { minHeight: 36, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, justifyContent: 'center', backgroundColor: colors.surface },
  variantOn: { backgroundColor: colors.ink },
  variantText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  variantTextOn: { color: colors.inverse },
  glanceTile: { flex: 1, alignItems: 'center', paddingTop: 18, paddingBottom: 16, paddingHorizontal: 6, borderRadius: 22, backgroundColor: colors.surface },
  glanceIcon: { height: 26, alignItems: 'center', justifyContent: 'center' },
  glanceValue: { marginTop: 10, color: colors.ink, fontFamily: fonts.extraBold, fontSize: 16, letterSpacing: -.3 },
  glanceLabel: { marginTop: 2, color: colors.muted, fontFamily: fonts.medium, fontSize: 12.5 },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 11, height: 11, borderRadius: 6 },
  meter: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 22 },
  meterBar: { width: 7, borderRadius: 3.5 },

  section: { marginTop: 38, marginHorizontal: GUTTER },
  heading: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 24, letterSpacing: -.8, marginBottom: 14 },

  tasteCard: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 24, backgroundColor: colors.surface },
  taste: { flexDirection: 'row', alignItems: 'center', minHeight: 42 },
  tasteEmoji: { width: 32, fontSize: 19 },
  tasteLabel: { width: 72, color: colors.ink, fontFamily: fonts.bold, fontSize: 15 },
  pills: { flex: 1, flexDirection: 'row', gap: 6 },
  pill: { flex: 1, height: 12, borderRadius: 6, backgroundColor: colors.line, overflow: 'hidden' },
  pillFill: { borderRadius: 6 },

  ingredients: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  ingredient: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 88, paddingLeft: 8, paddingRight: 10, paddingVertical: 12, borderRadius: 22 },
  ingredientMissing: { backgroundColor: colors.canvas, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line },
  ingredientStaple: { backgroundColor: colors.surface },
  ingredientArt: { width: 44, height: 62, alignItems: 'center', justifyContent: 'center' },
  stapleEmoji: { fontSize: 30 },
  faded: { opacity: .4 },
  ingredientCopy: { flex: 1, minWidth: 0 },
  ingredientName: { color: colors.ink, fontFamily: fonts.bold, fontSize: 14.5, lineHeight: 19, letterSpacing: -.2 },
  amount: { marginTop: 3, color: colors.muted, fontFamily: fonts.semibold, fontSize: 13 },
  addBadge: { position: 'absolute', top: -6, right: -6, width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: colors.canvas, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  garnish: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, paddingHorizontal: 16, paddingVertical: 10, minHeight: 56, borderRadius: 20, backgroundColor: colors.surface },
  garnishEmoji: { fontSize: 22 },
  garnishText: { flex: 1, color: colors.muted, fontFamily: fonts.medium, fontSize: 15 },
  garnishName: { color: colors.ink, fontFamily: fonts.bold },

  glassRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -4, marginBottom: 14 },
  glassText: { flexShrink: 1, color: colors.muted, fontFamily: fonts.semibold, fontSize: 14.5 },
  step: { flexDirection: 'row', gap: 14, marginBottom: 10, padding: 16, borderRadius: 22, backgroundColor: colors.surface },
  stepNumber: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  stepNumberText: { fontFamily: fonts.extraBold, fontSize: 16 },
  stepText: { flex: 1, paddingTop: 6, color: colors.ink, fontFamily: fonts.medium, fontSize: 16, lineHeight: 24 },
  stepAmount: { fontFamily: fonts.extraBold },

  tip: { flexDirection: 'row', gap: 12, marginBottom: 10, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 22 },
  tipIcon: { marginTop: 2 },
  tipText: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 15.5, lineHeight: 23 },
  noteCard: { paddingHorizontal: 18, paddingVertical: 16, borderRadius: 24, backgroundColor: colors.surface },
  twist: { paddingVertical: 10 },
  twistRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  twistName: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 15.5, letterSpacing: -.2 },
  twistText: { marginTop: 3, color: colors.muted, fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 21 },
  prepRow: { flexDirection: 'row', gap: 12, paddingVertical: 10 },
  prepText: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 15.5, lineHeight: 23 },
  storyText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 15.5, lineHeight: 24 },
  pairing: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  pairingEmoji: { fontSize: 22, marginTop: 1 },
  pairingText: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 15.5, lineHeight: 23 },

  madeCard: { alignItems: 'center', marginHorizontal: GUTTER, marginTop: 30, paddingTop: 22, paddingBottom: 14, borderRadius: 26 },
  madeTitle: { alignSelf: 'stretch', paddingHorizontal: 16, color: colors.ink, fontFamily: fonts.extraBold, fontSize: 20, letterSpacing: -.5, textAlign: 'center' },
  stars: { flexDirection: 'row', marginTop: 8 },
  star: { alignItems: 'center', justifyContent: 'center' },

  float: { position: 'absolute', width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFFE6',
    shadowColor: '#000', shadowOpacity: .08, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 36, paddingHorizontal: GUTTER },
  make: { minHeight: 60, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: colors.ink },
  makeText: { flexShrink: 1, color: colors.inverse, fontFamily: fonts.bold, fontSize: 17, letterSpacing: -.2 },

  makeScreen: { flex: 1, paddingHorizontal: GUTTER },
  makeTop: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 48, zIndex: 2, elevation: 0 },
  makeClose: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFFC7' },
  // No negative zIndex: on Android it sends the stage behind the screen's gradient. The top bar sits above it instead.
  makeArt: { alignItems: 'center', justifyContent: 'flex-end', height: ART_H, marginTop: 8 },
  makeBody: { flex: 1, marginTop: 26 },
  // Wider than the text by a little, so the last letter of a full line isn't cut at the scroll view's edge.
  makeScroll: { marginHorizontal: -8 },
  makeScrollContent: { paddingHorizontal: 8, paddingBottom: 12 },
  makeKickerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  makeKickerDot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  makeKickerNumber: { fontFamily: fonts.extraBold, fontSize: 14 },
  makeKicker: { color: colors.muted, fontFamily: fonts.bold, fontSize: 13, letterSpacing: 1.1, textTransform: 'uppercase' },
  makeStep: { marginTop: 14, marginHorizontal: -4, paddingHorizontal: 4, color: colors.ink, fontFamily: fonts.extraBold, fontSize: 30, lineHeight: 39, letterSpacing: -1 },
  makeNav: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  makeBack: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  makeNextSlot: { flex: 1 },
  makeNext: { minHeight: 60, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: colors.ink },
  makeNextText: { flexShrink: 1, color: colors.inverse, fontFamily: fonts.bold, fontSize: 17 },
  skip: { alignSelf: 'center', paddingVertical: 16, paddingHorizontal: 24 },
  skipText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 15 },
});
