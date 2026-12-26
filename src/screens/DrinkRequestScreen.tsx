import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActivityIndicator, AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { AppAlert as Alert } from '../lib/dialogs';
import { CocktailArtwork } from '../components/DrinkArtwork';
import { CocktailTile, IngredientTile } from '../components/DrinkMenu';
import { LiquidSegmentedControl } from '../components/LiquidSegmentedControl';
import { TabSwap } from '../components/LiquidPager';
import { ORDER_SENT_MS, OrderSentMoment } from '../components/OrderSentMoment';
import { CoffeeBuilder, coffeeAvailable, coffeeFor, coffeeMenuOpen, defaultCoffee, describeCoffee, fitCoffee, type CoffeeState } from '../components/CoffeeMenu';
import { DrinkOptionsSheet, type DrinkGlass } from '../components/DrinkOptionsSheet';
import { Entrance, IconButton, WiggleIcon } from '../components/Motion';
import { LoadFailure } from '../components/LoadFailure';
import { buildBarMenu, coffeeStock, getCachedEventBar, getEventBar, ICE, inStock, drinkSpec, isReorderable, mixerLimitFor, nameBuiltDrink, tintFor, TOP_POUR_KEYS, type BarItem } from '../lib/bar';
import { createDrinkRequest, getMyRecentDrinks, getSavedDrinks, newOrderKey, saveDrink, type DrinkStrength, type FulfilmentMode } from '../lib/drinks';
import { getGuestFullMenu } from '../lib/events';
import { supabase } from '../lib/supabase';
import { withTimeout } from '../lib/network';
import { createCoalescedRefresh } from '../lib/refresh';
import { getPreferences } from '../lib/preferences';
import { errorText } from '../lib/errors';
import { playSound } from '../lib/sounds';
import { getBartenderRound, roundIsOpen, type BartenderRound } from '../lib/bartenderRounds';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { percentForStrength, ratioForPercent } from '../lib/drinkStrength';

type Props = NativeStackScreenProps<RootStackParamList, 'DrinkRequest'>;
type Mode = 'build' | 'cocktails' | 'coffee' | 'recent';
const MENU_TABS = [{ value: 'build', label: 'Your mix' }, { value: 'cocktails', label: 'Cocktails' }, { value: 'coffee', label: 'Coffee' }, { value: 'recent', label: 'Recent' }] as const;
type Recipe = { name: string; alcohol: string | null; mixer: string | null; mixer2?: string | null; strength: DrinkStrength };
const POUR_RANK = new Map<string, number>(TOP_POUR_KEYS.map((key, index) => [key, index]));
// Guests reach for these first, so the mixer shelf runs left to right in this order.
const MIXER_ORDER = ['coke', 'lemonade', 'still-water', 'diet-coke', 'tonic-water', 'sparkling-water', 'soda-water', 'ginger-beer', 'ginger-ale', 'orange-juice', 'apple-juice', 'cranberry-juice', 'pineapple-juice'];
const MIXER_RANK = new Map<string, number>(MIXER_ORDER.map((key, index) => [key, index]));
export const recipeKey = (item: Recipe) => JSON.stringify([item.name, item.alcohol, item.mixer, item.strength, ...(item.mixer2 ? [item.mixer2] : [])]);

/** A notification can re-point this route at another event in place; remount so no menu or pick carries over. */
export function DrinkRequestScreen(props: Props) {
  return <DrinkRequestContent key={props.route.params.eventId} {...props} />;
}

function DrinkRequestContent({ navigation, route }: Props) {
  const { eventId, eventTitle } = route.params;
  const roundId = route.params.roundId;
  const [round, setRound] = useState<BartenderRound | null>(null);
  const [roundError, setRoundError] = useState(false);
  const [stock, setStock] = useState<BarItem[]>(() => getCachedEventBar(eventId) ?? []);
  const [fullMenu, setFullMenu] = useState(route.params.fullMenu ?? false);
  const [recent, setRecent] = useState<Recipe[]>([]);
  const [saved, setSaved] = useState<Recipe[]>([]);
  const [mode, setMode] = useState<Mode>('build');
  const [baseKey, setBaseKey] = useState<string | null>(null);
  /** Nothing is picked until the guest picks it: no base (null) and no mixer ([]). Oldest pick first. */
  const [mixerPicks, setMixerPicks] = useState<string[]>([]);
  const [mixerHint, setMixerHint] = useState(false);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (hintTimer.current) clearTimeout(hintTimer.current); }, []);
  const [strength, setStrength] = useState<DrinkStrength>('standard');
  const [ice, setIce] = useState(true);
  const [glass, setGlass] = useState<DrinkGlass>('rocks');
  const [fulfilment, setFulfilment] = useState<FulfilmentMode>('delivery');
  const [selected, setSelected] = useState<Recipe | null>(null);
  const [coffee, setCoffee] = useState<CoffeeState>(() => defaultCoffee());
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [loading, setLoading] = useState(() => getCachedEventBar(eventId) === undefined);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ name: string; detail: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const active = useRef(true);
  const version = useRef(0);
  const submitting = useRef(false);
  const confirming = useRef(false);
  const action = useRef<{ signature: string; key: string } | null>(null);
  const sentOnce = useRef(false);
  /** Once a menu is on screen, a failed background refresh keeps it instead of swapping the page for an error. */
  const menuShown = useRef(getCachedEventBar(eventId) !== undefined);
  useEffect(() => { active.current = true; return () => { active.current = false; version.current++; }; }, []);
  const load = useCallback(async () => {
    const epoch = ++version.current;
    setFailed(false);
    try {
      const [bar, unrestricted] = await withTimeout(Promise.all([getEventBar(eventId), getGuestFullMenu(eventId)]));
      if (epoch !== version.current) return;
      menuShown.current = true;
      setStock(bar); setFullMenu(unrestricted); setLoading(false);
      const [history, kept] = await Promise.allSettled([getMyRecentDrinks(20, eventId), getSavedDrinks()]);
      if (epoch !== version.current) return;
      if (history.status === 'fulfilled') setRecent(history.value.map((item) => ({ name: item.drink_name, alcohol: item.alcohol, mixer: item.mixer, mixer2: item.mixer_2 ?? null, strength: item.strength })));
      if (kept.status === 'fulfilled') setSaved(kept.value.map((item) => ({ name: item.name, alcohol: item.alcohol, mixer: item.mixer, mixer2: item.mixer_2 ?? null, strength: item.strength })));
    } catch { if (epoch === version.current && !menuShown.current) setFailed(true); }
    finally { if (epoch === version.current) setLoading(false); }
  }, [eventId]);
  useEffect(() => {
    if (!roundId) { setRound(null); return; }
    let live = true;
    const refreshRound = async () => { try { const value = await getBartenderRound(roundId); if (live) { setRound(value); setRoundError(false); } } catch { if (live) setRoundError(true); } };
    void refreshRound();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refreshRound(); }, 15_000);
    const channel = supabase?.channel(`request-round-${roundId}-${Math.random().toString(36).slice(2, 10)}`).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'bartender_rounds', filter: `id=eq.${roundId}` }, () => { void refreshRound(); }).subscribe();
    return () => { live = false; clearInterval(timer); if (channel) void supabase?.removeChannel(channel); };
  }, [roundId]);
  useFocusEffect(useCallback(() => { void load(); return () => { version.current++; }; }, [load]));
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    // Every drink poured at a busy bar changes a stock row: a burst of them is one menu read, not one each.
    const refresh = createCoalescedRefresh(() => load(), 400);
    const channel = client.channel(`guest-menu-${eventId}-${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_bar_items', filter: 'event_id=eq.' + eventId }, () => refresh.schedule())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'events', filter: 'id=eq.' + eventId }, () => refresh.schedule()).subscribe();
    return () => { refresh.cancelPending(); void client.removeChannel(channel); };
  }, [eventId, load]);
  const menu = useMemo(() => buildBarMenu(stock, fullMenu, true), [stock, fullMenu]);
  const pours = useMemo(() => [...menu.pours].sort((a, b) => (POUR_RANK.get(a.item_key) ?? 100) - (POUR_RANK.get(b.item_key) ?? 100)), [menu.pours]);
  const base = baseKey && baseKey !== 'soft' ? menu.pours.find((item) => item.item_key === baseKey) ?? null : null;
  const soft = baseKey === 'soft';
  // Most spirits take one mixer (a tap swaps it); a few, and alcohol free, take two (a third swaps the oldest).
  const mixerLimit = mixerLimitFor(base?.item_key);
  const beer = base?.item_key === 'beer';
  // One tile per mixer: the same one can be stocked as a mixer and as a water, or added twice.
  const mixers = useMemo(() => {
    const seen = new Set<string>();
    return [...menu.mixers, ...menu.waters.filter((item) => item.item_key !== ICE)].filter((item) => {
      const keys = [item.item_key, item.name.trim().toLowerCase()];
      if (keys.some((key) => seen.has(key))) return false;
      keys.forEach((key) => seen.add(key));
      return true;
    })
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (MIXER_RANK.get(a.item.item_key) ?? 100 + a.index) - (MIXER_RANK.get(b.item.item_key) ?? 100 + b.index))
    .map(({ item }) => item);
  }, [menu]);
  const chosenMixers = [...new Set(mixerPicks)].map((key) => mixers.find((item) => item.item_key === key)).filter((item): item is BarItem => Boolean(item)).slice(-mixerLimit);
  const mixer = chosenMixers[0] ?? null;
  const mixer2 = chosenMixers[1] ?? null;
  const pickBase = (key: string) => {
    setBaseKey(key);
    // Picking a base never picks a mixer; it only drops the older one when the new base takes just one.
    setMixerPicks((keys) => keys.slice(-mixerLimitFor(key === 'soft' ? null : key)));
    void Haptics.selectionAsync();
  };
  const toggleMixer = (key: string) => {
    const current = chosenMixers.map((item) => item.item_key);
    let next: string[];
    if (current.includes(key)) next = current.filter((item) => item !== key);
    else if (mixerLimit === 1) next = [key];
    else if (current.length >= mixerLimit) {
      next = [...current.slice(current.length - mixerLimit + 1), key];
      if (hintTimer.current) clearTimeout(hintTimer.current);
      setMixerHint(true);
      hintTimer.current = setTimeout(() => setMixerHint(false), 1800);
    } else next = [...current, key];
    setMixerPicks(next);
    void Haptics.selectionAsync();
  };
  const built: Recipe | null = base || mixer ? { name: beer ? base!.name : base && !mixer && ice ? `${base.name}, on the rocks` : nameBuiltDrink(base?.name ?? null, mixer?.name ?? null, mixer?.item_key, mixer2?.name ?? null), alcohol: base?.name ?? null, mixer: beer ? null : mixer?.name ?? null, mixer2: beer ? null : mixer2?.name ?? null, strength: base ? (beer ? 'standard' : strength) : 'none' } : null;
  const coffeeShelf = useMemo(() => coffeeStock(stock, fullMenu), [stock, fullMenu]);
  // Keep the coffee choice valid whenever stock changes (a milk runs out, syrups go on).
  useEffect(() => { setCoffee((current) => fitCoffee(current, coffeeShelf)); }, [coffeeShelf]);
  const coffeeReady = coffeeMenuOpen(coffeeShelf) && coffeeAvailable(coffeeFor(coffee.drink), coffeeShelf);
  const coffeeOrder = useMemo(() => describeCoffee(coffee), [coffee]);
  // Coffee is made to order and never draws on bar stock.
  const order: Recipe | null = mode === 'coffee' ? !coffeeReady ? null : { name: coffeeOrder.name, alcohol: null, mixer: null, strength: 'none' } : mode === 'build' ? built : selected;
  const canMake = (recipe: Recipe) => isReorderable({ drink_name: recipe.name, alcohol: recipe.alcohol, mixer: recipe.mixer, mixer_2: recipe.mixer2 }, menu);
  const outOfStock = mode !== 'coffee' && Boolean(order && !canMake(order));
  const available = Boolean(order && !outOfStock && (!roundId || (round?.event_id === eventId && roundIsOpen(round))));
  const currentOrder = useRef({ order, available });
  currentOrder.current = { order, available };
  const choices = useMemo(() => {
    const seen = new Set<string>();
    // Coffee (no spirit or mixer) is ordered from the Coffee tab, where its full spec is rebuilt.
    return [...recent, ...saved].filter((item) => { if (!item.alcohol && !item.mixer) return false; const key = recipeKey(item); if (seen.has(key)) return false; seen.add(key); return true; });
  }, [recent, saved]);
  const query = search.trim().toLowerCase();
  const listed = (mode === 'cocktails' ? menu.cocktails : choices).filter((item) => [item.name, item.alcohol, item.mixer, (item as Recipe).mixer2].join(' ').toLowerCase().includes(query));
  const orderBeer = order?.alcohol?.toLowerCase() === 'beer' && !order.mixer;
  const isCoffee = mode === 'coffee';
  // Built drinks go in the glass the guest picked; cocktails keep the glass their recipe calls for.
  const orderGlass = mode === 'build' ? glass : 'auto';
  const recipeTint = (recipe: Recipe) => menu.cocktails.find((item) => recipeKey(item) === recipeKey(recipe))?.tint
    ?? tintFor([...mixers, ...menu.pours].find((item) => item.name === (recipe.mixer || recipe.alcohol))?.item_key ?? 'bourbon');
  const isSelected = (item: Recipe) => Boolean(selected && selected.name === item.name && selected.alcohol === item.alcohol && selected.mixer === item.mixer && (selected.mixer2 ?? null) === (item.mixer2 ?? null));
  const send = async (confirmed = false) => {
    if (!active.current || !order || !available || submitting.current) return;
    if (confirmed && (!currentOrder.current.available || !currentOrder.current.order || recipeKey(currentOrder.current.order) !== recipeKey(order))) return;
    if (sentOnce.current) return;
    if (!confirmed && getPreferences().confirm_orders) {
      if (confirming.current) return;
      confirming.current = true;
      const release = () => { confirming.current = false; };
      Alert.alert('Send order?', order.name, [{ text: 'Keep editing', style: 'cancel', onPress: release }, { text: 'Send order', onPress: () => { release(); void send(true); } }], { onDismiss: release }); return;
    }
    submitting.current = true; setSending(true);
    const orderNotes = [isCoffee ? coffeeOrder.notes : null, notes.trim()].filter(Boolean).join('\n');
    const signature = JSON.stringify([recipeKey(order), ice, fulfilment, orderNotes, orderGlass]);
    if (action.current?.signature !== signature) action.current = { signature, key: newOrderKey() };
    try {
      await createDrinkRequest(eventId, { ...order, roundId, clientOrderKey: action.current.key, fulfilmentMode: fulfilment, notes: orderNotes, serve: { ice: ice && !orderBeer && !isCoffee ? 'regular' : 'none', glass: orderGlass, ratio: order.alcohol && order.mixer ? (order.strength === 'strong' ? ratioForPercent(percentForStrength('strong')) : order.strength === 'light' ? '1:6' : '1:4') : order.alcohol ? '1:0' : '0:1' } });
      // The order is in; the page leaves after the sent moment, so no second tap can file it again.
      sentOnce.current = true;
      action.current = null; playSound('success'); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (active.current) {
        setSent({ name: order.name, detail: fulfilment === 'pickup' ? 'We’ll let you know when it’s ready to collect.' : 'It’s on its way to the bar. We’ll bring it to you.' });
        setTimeout(() => { if (active.current) navigation.popTo('EventDetails', { eventId, openTab: 'orders' }); }, ORDER_SENT_MS);
      }
    } catch (error) { if (active.current) Alert.alert('Order could not be sent', errorText(error)); }
    finally { submitting.current = false; if (active.current) setSending(false); }
  };
  const keep = async () => {
    if (!order || saving || isCoffee) return;
    setSaving(true);
    try { await saveDrink(order); if (active.current) { setSaved((current) => [...current.filter((item) => item.name !== order.name), order]); Alert.alert('Drink saved', 'Find it in Recent & saved.'); } }
    catch (error) { if (active.current) Alert.alert('Could not save drink', errorText(error)); }
    finally { if (active.current) setSaving(false); }
  };
  if (failed) return <LoadFailure onBack={() => goBackSafely(navigation)} onRetry={() => { setLoading(true); void load(); }} />;
  return <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <IconButton name="arrow-back" size={21} color={colors.ink} accessibilityLabel="Go back" onPress={() => goBackSafely(navigation)} style={styles.iconButton} />
        <Text numberOfLines={1} style={styles.event}>{eventTitle}</Text>
        <IconButton name="bookmark-outline" size={20} color={order && !saving && mode !== 'coffee' ? colors.ink : colors.faint} accessibilityLabel="Save this drink" onPress={() => { void keep(); }} style={styles.iconButton} />
      </View>
      <View style={styles.intro}><Text accessibilityRole="header" style={styles.title}>Request a drink</Text></View>
      {roundId ? <Text accessibilityLiveRegion="polite" style={[styles.meta, { marginHorizontal: 24, marginBottom: 12 }]}>{roundError ? 'Round status unavailable. Retrying…' : !round ? 'Checking round…' : roundIsOpen(round) ? `Bartender round · ${Math.max(0, round.max_drinks - round.ordered_drinks)} ${Math.max(0, round.max_drinks - round.ordered_drinks) === 1 ? 'drink' : 'drinks'} left · one per person` : 'This bartender round has finished.'}</Text> : null}
      <View style={styles.tabs}>
        <LiquidSegmentedControl accessibilityLabel="Drink menu" height={44} fontSize={11} options={MENU_TABS}
          value={mode} onChange={(next) => { if (next === mode) return; setMode(next); setSearch(''); setSelected(null); }} />
      </View>
      {loading ? <View style={styles.loading}><ActivityIndicator color={colors.ink} /></View> : <Entrance distance={8} style={styles.menuReveal}><TabSwap fill index={MENU_TABS.findIndex((tab) => tab.value === mode)}><ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {mode === 'coffee' ? <CoffeeBuilder value={coffee} onChange={setCoffee} stock={coffeeShelf} /> : mode === 'build' ? <>
          <View style={styles.preview}>
            <View style={styles.previewCopy}><Text style={styles.previewLabel}>YOUR MIX</Text><Text style={styles.drinkName}>{order?.name ?? 'Start with a favourite'}</Text><Text style={styles.meta}>{beer ? 'Served on its own' : `${ice ? 'Over ice' : 'No ice'} · ${glass === 'highball' ? 'Tall glass' : 'Short glass'}`}</Text></View>
            <CocktailArtwork name={order?.name} shape={beer ? 'beer' : glass} height={126} tint={built ? recipeTint(built) : '#C69A59'} ice={ice && !beer} />
          </View>
          <SectionHeading title="Choose your base" detail="Swipe to explore" />
          <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf} style={styles.shelfViewport}>
            {pours.map((item) => <IngredientTile key={item.item_key} label={item.name} itemKey={item.item_key} tint={tintFor(item.item_key)} selected={base?.item_key === item.item_key} outOfStock={!inStock(item)} onPress={() => pickBase(item.item_key)} />)}
            <IngredientTile label="Alcohol free" itemKey="soft" tint="#D8D8CF" selected={soft || (!baseKey && Boolean(mixer))} onPress={() => pickBase('soft')} />
          </ScrollView>
          {!beer ? <>
            <SectionHeading title="Add a mixer" detail={mixerHint ? 'Up to 2 mixers' : mixer ? [mixer.name, mixer2?.name].filter(Boolean).join(' & ') : base ? (mixerLimit === 1 ? 'Pick one, or none' : 'Up to 2, or none') : 'Pick up to 2'} />
            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf} style={styles.shelfViewport}>
              {base ? <IngredientTile compact label="No mixer" itemKey={ice ? 'ice' : 'neat'} tint={tintFor(base.item_key)} selected={!mixer} onPress={() => { setMixerPicks([]); void Haptics.selectionAsync(); }} /> : null}
              {mixers.map((item) => { const pick = chosenMixers.findIndex((chosen) => chosen.item_key === item.item_key); return <IngredientTile compact multi={mixerLimit > 1} key={item.item_key} label={item.name} itemKey={item.item_key} tint={tintFor(item.item_key)} selected={pick >= 0} order={mixer2 && pick >= 0 ? pick + 1 : undefined} outOfStock={!inStock(item)} onPress={() => toggleMixer(item.item_key)} />; })}
            </ScrollView>
          </> : null}
        </> : <>
          <View style={styles.searchRow}><WiggleIcon name="search-outline" size={18} color={colors.muted} /><TextInput accessibilityLabel="Search drinks" placeholder={mode === 'recent' ? 'Search recent & saved drinks' : 'Search cocktails or ingredients'} placeholderTextColor={colors.muted} style={styles.search} value={search} onChangeText={setSearch} autoCorrect={false} /></View>
          <SectionHeading title={mode === 'recent' ? 'Your recently ordered' : 'The cocktail menu'} detail={`${listed.length} ${listed.length === 1 ? 'drink' : 'drinks'}`} />
          {mode === 'cocktails' ? <View style={styles.cocktailGrid}>{listed.map((item) => <CocktailTile key={recipeKey(item)} name={item.name} alcohol={item.alcohol} mixer={item.mixer} tint={recipeTint(item)} selected={isSelected(item)} outOfStock={!canMake(item)} onPress={() => { setSelected(item); void Haptics.selectionAsync(); }} />)}</View>
            : listed.map((item) => <Pressable accessibilityRole="radio" accessibilityLabel={canMake(item) ? item.name : `${item.name}, out of stock`} disabled={!canMake(item)} accessibilityState={{ selected: isSelected(item), checked: isSelected(item), disabled: !canMake(item) }} key={recipeKey(item)} onPress={() => { setSelected(item); void Haptics.selectionAsync(); }} style={styles.recipe}>
              <View style={styles.recentArt}><CocktailArtwork name={item.name} tint={recipeTint(item)} height={64} /></View><View style={styles.recipeCopy}><Text style={styles.recipeName}>{item.name}</Text><Text style={styles.meta}>{canMake(item) ? drinkSpec({ alcohol: item.alcohol, mixer: item.mixer, mixer_2: (item as Recipe).mixer2 }) : 'Out of stock'}</Text></View><View style={[styles.radio, isSelected(item) && styles.radioOn]} />
            </Pressable>)}
          {!listed.length ? <View style={styles.empty}><Text style={styles.recipeName}>{query ? 'No matching drinks' : mode === 'recent' ? 'Find your new usual.' : 'No cocktails available yet'}</Text><Text style={styles.meta}>{mode === 'recent' ? 'Your recent orders and saved drinks will be here.' : 'Choose Your mix to see what’s behind the bar.'}</Text></View> : null}
        </>}
        <View style={styles.footer}>
        <Pressable accessibilityRole="button" accessibilityLabel="Customise drink" accessibilityState={{ expanded: detailsOpen, disabled: !order || sending }} disabled={!order || sending} onPress={() => setDetailsOpen(true)} style={styles.orderOptions}><Text style={styles.optionsLabel}>Order options</Text><View style={styles.optionsSummary}><Text style={styles.optionsValue}>{[fulfilment === 'pickup' ? 'Pickup' : 'Delivery', !orderBeer && !isCoffee && ice ? 'Ice' : null, mode === 'build' && !orderBeer ? (glass === 'highball' ? 'Tall glass' : 'Short glass') : null, notes.trim() ? 'Note added' : null].filter(Boolean).join(' · ')}</Text><WiggleIcon name="chevron-down" size={14} color={colors.muted} /></View></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Send order" accessibilityState={{ disabled: sending || loading || !available, busy: sending }} disabled={sending || loading || !available} onPress={() => { void send(); }} style={({ pressed }) => [styles.send, (sending || loading || (!available && !outOfStock)) && styles.disabled, pressed && styles.pressed]}>
          <View style={styles.sendCopy}><Text style={styles.sendText}>{sending ? 'Requesting…' : outOfStock ? 'Out of stock' : isCoffee ? 'Order coffee' : 'Request drink'}</Text></View>
          {sending ? <ActivityIndicator color={colors.ink} /> : outOfStock ? null : <View style={styles.sendArrow}><WiggleIcon name="arrow-forward" size={20} color={colors.ink} /></View>}
        </Pressable>
      </View>
      </ScrollView></TabSwap></Entrance>}
      <DrinkOptionsSheet visible={detailsOpen} onClose={() => setDetailsOpen(false)} beer={orderBeer || isCoffee} alcoholic={Boolean(order?.alcohol)} ice={ice} onIce={setIce} strength={order?.strength ?? 'standard'} onStrength={(next) => { if (mode === 'build') setStrength(next); else setSelected((current) => current ? { ...current, strength: next } : current); }} fulfilment={fulfilment} onFulfilment={setFulfilment} notes={notes} onNotes={setNotes} glass={mode === 'build' ? glass : undefined} onGlass={setGlass} />
    </KeyboardAvoidingView>
    {sent ? <OrderSentMoment name={sent.name} detail={sent.detail} /> : null}
  </SafeAreaView>;
}

function SectionHeading({ title, detail }: { title: string; detail?: string }) {
  return <View style={styles.sectionHeading}><Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>{detail ? <Text style={styles.sectionDetail}>{detail}</Text> : null}</View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas }, header: { minHeight: 54, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 }, iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, event: { flex: 1, textAlign: 'center', fontFamily: fonts.medium, fontSize: 11, color: colors.muted, paddingHorizontal: 10 },
  intro: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 18 }, title: { color: colors.ink, fontFamily: fonts.medium, fontSize: 30, lineHeight: 42, letterSpacing: -1.3 }, subtitle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, marginTop: 4 },
  tabs: { marginHorizontal: 24, marginBottom: 2 }, tab: { minHeight: 43, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1, paddingHorizontal: 1 }, tabOn: { borderBottomColor: colors.ink }, tabText: { fontFamily: fonts.medium, color: colors.muted, fontSize: 12 }, tabTextOn: { color: colors.ink, fontFamily: fonts.bold },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' }, menuReveal: { flex: 1 }, content: { paddingHorizontal: 24, paddingTop: 18, paddingBottom: 20 },
  preview: { minHeight: 145, flexDirection: 'row', alignItems: 'center', backgroundColor: '#F2F1E9', borderRadius: 22, paddingHorizontal: 20, overflow: 'hidden', gap: 2 }, previewCopy: { flex: 1, paddingVertical: 16 }, previewLabel: { fontFamily: fonts.semibold, color: '#727567', fontSize: 8, letterSpacing: 1.5, marginBottom: 8 }, drinkName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 23, letterSpacing: -.9, lineHeight: 32 }, meta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, lineHeight: 16, marginTop: 4 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 24, marginBottom: 12 }, sectionTitle: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 13, letterSpacing: -.2 }, sectionDetail: { fontFamily: fonts.regular, color: colors.muted, fontSize: 9 }, shelfViewport: { marginHorizontal: -24 }, shelf: { paddingHorizontal: 24, gap: 8, paddingBottom: 2 },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 46, borderRadius: 13, backgroundColor: colors.surface, paddingHorizontal: 12 }, search: { flex: 1, minHeight: 46, fontFamily: fonts.regular, fontSize: 11, color: colors.ink, paddingVertical: 0 }, cocktailGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' },
  recipe: { minHeight: 87, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, gap: 12 }, recentArt: { width: 65, height: 70, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F6F5F0' }, recipeCopy: { flex: 1, paddingVertical: 12 }, recipeName: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 13, letterSpacing: -.2 }, radio: { width: 19, height: 19, borderRadius: 10, borderWidth: 1, borderColor: '#BABCB3' }, radioOn: { borderWidth: 6, borderColor: colors.ink }, empty: { paddingVertical: 44, gap: 6 },
  orderOptions: { minHeight: 42, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }, optionsLabel: { fontFamily: fonts.medium, fontSize: 11, color: colors.ink }, optionsSummary: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }, optionsValue: { fontFamily: fonts.regular, color: colors.muted, fontSize: 10, flexShrink: 1 },
  footer: { marginTop: 26, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }, send: { minHeight: 65, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'space-between', flexDirection: 'row', gap: 12 }, sendCopy: { flex: 1 }, sendText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.ink }, sendMeta: { fontFamily: fonts.regular, color: '#B5B9AA', fontSize: 10, marginTop: 4 }, sendArrow: { height: 34, width: 34, borderRadius: 17, backgroundColor: colors.inverse, alignItems: 'center', justifyContent: 'center' }, footerHint: { fontFamily: fonts.regular, color: colors.muted, fontSize: 9, textAlign: 'center', marginTop: 8, marginBottom: 2 }, disabled: { opacity: .4 }, pressed: { opacity: .75 },
});
