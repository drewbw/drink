import { TabSwap } from './LiquidPager';
import { SuccessTick } from './SuccessTick';
import { MotionSurface } from './MotionSurface';
import { AnimatedDisclosure } from './AnimatedDisclosure';
import { ProfileAvatar } from './ProfileAvatar';
import { SheetGrip, SmoothModal as Modal } from './SmoothModal';
import { AppAlert as Alert } from '../lib/dialogs';
import { LimitedDrinkComposer } from './LimitedDrinkComposer';
import { BartenderRoundComposer } from './BartenderRoundComposer';
import { pauseServiceNotices } from '../lib/serviceNoticePause';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
  LayoutAnimation,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Entrance, IconButton, SpringPressable, WiggleIcon } from './Motion';
import { CocktailArtwork } from './DrinkArtwork';
import { CocktailTile, IngredientTile } from './DrinkMenu';
import { CoffeeClosed, CoffeeCup, CoffeeGrid, CoffeeOptions, coffeeFor, coffeeMenuOpen, defaultCoffee, describeCoffee, fitCoffee, type CoffeeState } from './CoffeeMenu';
import { LiquidSegmentedControl } from './LiquidSegmentedControl';
import { useKeyboardInset } from './useKeyboardInset';
import { buildBarMenu, coffeeStock, getEventBar, ICE, inStock, isReorderable, mixerLimitFor, nameBuiltDrink, tintFor, type BarItem, type MenuDrink } from '../lib/bar';
import { cancelDrinkRequest, createDrinkRequest, getMyRecentDrinks, newOrderKey, type DrinkRequest, type ManualServeDetails } from '../lib/drinks';
import { RecentOrders, recentOrderKey, type RecentOrder } from './RecentOrders';
import { FulfilmentPicker } from './FulfilmentPicker';
import { StrengthSlider } from './StrengthSlider';
import { HOUSE_STRENGTH_PERCENT, percentForStrength, ratioForPercent, strengthForPercent } from '../lib/drinkStrength';
import type { FulfilmentMode } from '../lib/drinks';
import { BASE_PRIORITY, MIXER_PRIORITY, sortOrderOptions, useOrderMemory } from '../lib/orderMemory';
import { errorText } from '../lib/errors';
import { supabase } from '../lib/supabase';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';
import { withTimeout } from '../lib/network';
import { createCoalescedRefresh } from '../lib/refresh';
import { playSound } from '../lib/sounds';
import { useReducedMotion } from '../lib/motionPreferences';
import { nativeMotionAvailable } from '../lib/nativeMotion';

type Props = {
  eventId: string;
  initialStock?: BarItem[];
  onClose: () => void;
  onCreated: () => void;
  /** Tonight's tickets, so the lists sort by what this room is actually drinking. */
  requests: DrinkRequest[];
  runnerMode?: boolean;
  unrestricted: boolean;
  visible: boolean;
};

const AnimatedSheet = Animated.createAnimatedComponent(MotionSurface);

type Mode = 'booze' | 'cocktails' | 'coffee';
type Pending = {
  name: string;
  alcohol: string | null;
  mixer: string | null;
  /** Optional second mixer; a built drink takes up to two. */
  mixer2?: string | null;
  /** Built from the base + mixer shelves, so its mixers can still be changed on this step. */
  built?: boolean;
  strengthPercent: number;
  strengthAdjusted?: boolean;
  tint: string;
  ice: ManualServeDetails['ice'];
  glass: ManualServeDetails['glass'];
  /** Set for coffee orders; the name and notes are generated from it. */
  coffee?: CoffeeState;
};
type Success = { id: string; name: string };
const SUCCESS_MS = 880;
const DEFAULT_STRENGTH_PERCENT = HOUSE_STRENGTH_PERCENT;
const ICE_OPTIONS: Array<{ value: ManualServeDetails['ice']; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'light', label: 'Light' },
  { value: 'regular', label: 'Regular' },
  { value: 'extra', label: 'Extra' },
];
const GLASS_OPTIONS: Array<{ value: ManualServeDetails['glass']; label: string }> = [
  { value: 'auto', label: 'House' },
  { value: 'rocks', label: 'Short' },
  { value: 'highball', label: 'Tall' },
  { value: 'wine', label: 'Wine' },
];
/**
 * A cocktail night stays a cocktail night. Kept outside the component so the choice survives the
 * screen unmounting — reopening the sheet should never drop the bartender back on the wrong side.
 */
let lastMode: Mode = 'booze';
const MODE_OPTIONS = [{ value: 'booze', label: 'Build a drink' }, { value: 'cocktails', label: 'Cocktails' }, { value: 'coffee', label: 'Coffee' }] as const satisfies readonly { value: Mode; label: string }[];

/**
 * A walk-up: base, top, name, done. The ticket goes to the whole bar rather than one bartender, and
 * if the name belongs to somebody at the event the order becomes theirs, so the live status lands on
 * their phone instead of the bartender's.
 */
export function ManualOrderSheet({ eventId, initialStock, onClose, onCreated, requests, runnerMode = false, unrestricted, visible }: Props) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = useKeyboardInset();
  const reducedMotion = useReducedMotion();
  const [stock, setStock] = useState<BarItem[]>(initialStock ?? []);
  const [recent, setRecent] = useState<RecentOrder[]>([]);
  const { pins, togglePin, ready: memoryReady } = useOrderMemory();
  const [mode, setMode] = useState<Mode>(lastMode);
  const [customBase, setCustomBase] = useState('');
  const [customMixer, setCustomMixer] = useState('');
  const [editingMixer, setEditingMixer] = useState(false);
  const [baseKey, setBaseKey] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [guestName, setGuestName] = useState('');
  const [fulfilment, setFulfilment] = useState<FulfilmentMode>('delivery');
  const [limitedOpen, setLimitedOpen] = useState(false);
  const [roundOpen, setRoundOpen] = useState(false);
  useEffect(() => { pauseServiceNotices(visible); return () => pauseServiceNotices(false); }, [visible]);
  const avatarCache = useRef(new Map<string, string | null>());
  const [selectedHandle, setSelectedHandle] = useState<string | null>(null);
  const [people, setPeople] = useState<Array<{ user_id: string; display_name: string; handle: string; avatar_url?: string | null }>>([]);
  useEffect(() => {
    if (!visible || !pending || !guestName.trim() || guestName === selectedHandle || !supabase) { setPeople([]); return; }
    let active = true;
    const timer = setTimeout(() => { void withTimeout(supabase!.rpc('search_event_order_people', { target_event_id: eventId, search_term: guestName.replace(/^@/, '') })).then(async ({ data, error }) => {
      if (!active) return;
      const rows: Array<{ user_id: string; display_name: string; handle: string; avatar_url?: string | null }> = error ? [] : data ?? [];
      setPeople(rows);
      // Respect the existing profile visibility policy and keep names available if a photo fails.
      // One read for every photo not already known, instead of a whole profile per search result.
      const missing = rows.map((person) => person.user_id).filter((id) => !avatarCache.current.has(id));
      if (missing.length) {
        try {
          const { data: photos } = await withTimeout(supabase!.from('profiles').select('id,avatar_url').in('id', missing));
          for (const row of (photos ?? []) as Array<{ id: string; avatar_url: string | null }>) avatarCache.current.set(row.id, row.avatar_url);
        } catch { /* Names stay; photos fall back to initials. */ }
      }
      if (active) setPeople(rows.map((person) => avatarCache.current.has(person.user_id) ? { ...person, avatar_url: avatarCache.current.get(person.user_id) } : person));
    }).catch(() => { if (active) setPeople([]); }); }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [eventId, guestName, Boolean(pending), selectedHandle, visible]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [success, setSuccess] = useState<Success | null>(null);
  const [loading, setLoading] = useState(initialStock === undefined);
  const [loadError, setLoadError] = useState(false);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const orderAction = useRef<{ signature: string; key: string } | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialStockRef = useRef(initialStock);
  initialStockRef.current = initialStock;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const loadVersion = useRef(0);
  const orderGeneration = useRef(0);
  const successAnim = useRef(new Animated.Value(0)).current;
  const sheetY = useRef(new Animated.Value(0)).current;

  const readyForNext = useCallback(() => {
    orderGeneration.current++;
    busy.current = false;
    setSending(false);
    setBaseKey(null);
    setPending(null);
    setGuestName(''); setSelectedHandle(null); setFulfilment('delivery'); setPeople([]);
    setLimitedOpen(false);
    setRoundOpen(false);
    setSettingsOpen(false);
    setSuccess(null);
    successAnim.setValue(0);
  }, [successAnim]);

  const dismissSheet = useCallback(() => { Keyboard.dismiss(); onClose(); }, [onClose]);

  const drag = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, gesture) => gesture.dy > 4 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderMove: (_, gesture) => sheetY.setValue(Math.max(0, gesture.dy)),
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dy > 72 || gesture.vy > 0.85) {
        dismissSheet();
        return;
      }
      Animated.spring(sheetY, { toValue: 0, damping: 20, stiffness: 220, mass: .75, useNativeDriver: true }).start();
    },
    onPanResponderTerminate: () => {
      Animated.spring(sheetY, { toValue: 0, damping: 20, stiffness: 220, mass: .75, useNativeDriver: true }).start();
    },
  }), [dismissSheet, sheetY]);

  const loadNow = useCallback(async () => {
    if (!visibleRef.current) return;
    const version = ++loadVersion.current;
    setLoadError(false);
    try {
      const [nextStock, rows] = await Promise.all([
        withTimeout(getEventBar(eventId)),
        getMyRecentDrinks(8, eventId).catch(() => []),
      ]);
      if (version !== loadVersion.current || !visibleRef.current) return;
      setStock(nextStock);
      setRecent(rows.map((row) => ({ name: row.drink_name, alcohol: row.alcohol, mixer: row.mixer, mixer2: row.mixer_2 ?? null, strength: row.strength })));
    } catch {
      if (version === loadVersion.current && visibleRef.current) setLoadError(true);
    } finally {
      if (version === loadVersion.current && visibleRef.current) setLoading(false);
    }
  }, [eventId]);
  const refresh = useMemo(() => createCoalescedRefresh(loadNow, 500), [loadNow]);
  const load = refresh.run;

  useEffect(() => {
    if (!visible && initialStock) { setStock(initialStock); setLoading(false); }
  }, [initialStock, visible]);

  useEffect(() => {
    if (!visible) { loadVersion.current += 1; orderGeneration.current++; refresh.cancelPending(); if (closeTimer.current) clearTimeout(closeTimer.current); return; }
    if (closeTimer.current) clearTimeout(closeTimer.current);
    readyForNext();
    sheetY.setValue(0);
    if (initialStockRef.current) {
      setStock(initialStockRef.current);
      setLoading(false);
    }
  }, [load, readyForNext, refresh, sheetY, visible]);

  useEffect(() => {
    if (!visible || !supabase) return;
    const client = supabase;
    const channel = client
      .channel(`manual-bar-${eventId}-${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_bar_items', filter: `event_id=eq.${eventId}` }, () => refresh.schedule())
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [eventId, refresh, visible]);

  useEffect(() => () => {
    loadVersion.current += 1;
    orderGeneration.current++;
    refresh.cancelPending();
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, [refresh]);

  const menu = useMemo(() => buildBarMenu(stock, unrestricted), [stock, unrestricted]);

  /**
   * Ranked once, off tonight's tickets. Nothing below re-sorts as the bartender taps: a list that
   * rearranges under a thumb mid-order is how the wrong drink gets queued.
   */
  const tally = useMemo(() => {
    const counts = new Map<string, number>();
    const bump = (value: string | null) => {
      if (!value) return;
      counts.set(value.toLowerCase(), (counts.get(value.toLowerCase()) ?? 0) + 1);
    };
    for (const request of requests) {
      bump(request.drink_name);
      bump(request.alcohol);
      bump(request.mixer);
    }
    return counts;
  }, [requests]);
  const rank = useCallback((name: string) => tally.get(name.toLowerCase()) ?? 0, [tally]);

  const bases = useMemo(() => sortOrderOptions(menu.pours, (item) => item.item_key, pins, BASE_PRIORITY), [menu.pours, pins]);
  const tops = useMemo(() => sortOrderOptions([...menu.mixers, ...menu.waters], (item) => item.item_key, pins, MIXER_PRIORITY), [menu.mixers, menu.waters, pins]);
  const cocktails = useMemo(() => [...menu.cocktails].sort((a, b) => rank(b.name) - rank(a.name) || a.name.localeCompare(b.name)), [menu.cocktails, rank]);
  const base = baseKey === 'custom-other-base' ? { item_key: 'custom-other-base', name: customBase.trim() } as BarItem : baseKey ? bases.find((item) => item.item_key === baseKey) ?? null : null;

  const swap = (next: Mode) => {
    if (next === mode) return;
    void Haptics.selectionAsync();
    Keyboard.dismiss(); setEditingMixer(false);
    lastMode = next;
    setMode(next);
    setBaseKey(null);
  };

  const changeOrderStep = (draft: Pending | null) => {
    if (!nativeMotionAvailable && !reducedMotion) LayoutAnimation?.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setPending(draft);
  };

  const pickBase = (item: BarItem) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (item.item_key === 'beer') {
      setBaseKey(null);
      changeOrderStep({ name: item.name, alcohol: item.name, mixer: null, strengthPercent: DEFAULT_STRENGTH_PERCENT,
        tint: tintFor(item.item_key), ice: 'none', glass: 'highball' });
      return;
    }
    setBaseKey(item.item_key);
  };
  const pickTop = (item: BarItem | null) => {
    if (baseKey === 'custom-other-base' && !customBase.trim()) return;
    if (!base && !item) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    changeOrderStep({
      name: nameBuiltDrink(base?.name ?? null, item?.name ?? null, item?.item_key),
      alcohol: base?.name ?? null,
      mixer: item?.item_key === ICE ? null : item?.name ?? null,
      mixer2: null,
      built: Boolean(item && item.item_key !== ICE),
      strengthPercent: base ? DEFAULT_STRENGTH_PERCENT : 0,
      tint: base ? tintFor(base.item_key) : item ? tintFor(item.item_key) : colors.line,
      ice: !item ? 'none' : 'regular',
      glass: 'rocks',
    });
  };
  const pickCocktail = (drink: MenuDrink) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    changeOrderStep({
      name: drink.name,
      alcohol: drink.alcohol,
      mixer: drink.mixer,
      strengthPercent: percentForStrength(drink.strength),
      tint: drink.tint,
      ice: 'regular',
      glass: drink.alcohol?.toLowerCase().includes('wine') ? 'wine' : 'auto',
    });
  };

  // The review step's mixer shelf: the first pick (even a typed-in one) plus everything else behind the bar.
  const mixerChoices = useMemo(() => {
    const shelf = tops.filter((item) => item.item_key !== ICE && (unrestricted || inStock(item)));
    const custom = [pending?.mixer, pending?.mixer2].filter((name): name is string => Boolean(name) && !shelf.some((item) => item.name.toLowerCase() === name!.toLowerCase()));
    return [...custom.map((name) => ({ item_key: `custom-${name.toLowerCase()}`, name } as BarItem)), ...shelf];
  }, [tops, unrestricted, pending?.mixer, pending?.mixer2]);
  const [mixerHint, setMixerHint] = useState(false);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (hintTimer.current) clearTimeout(hintTimer.current); }, []);
  /** Same rules as the guest builder: most spirits take one mixer (a tap swaps it); a few, and alcohol free, take two (a third swaps the oldest). */
  const toggleMixer = (name: string) => {
    if (!pending?.built) return;
    const current = [pending.mixer, pending.mixer2].filter((value): value is string => Boolean(value));
    let next: string[];
    if (current.some((value) => value.toLowerCase() === name.toLowerCase())) {
      next = current.filter((value) => value.toLowerCase() !== name.toLowerCase());
      // A built drink keeps at least one mixer here; Back goes to Neat or On the rocks.
      if (!next.length) { void Haptics.selectionAsync(); return; }
    } else if (mixerLimitFor(pending.alcohol) === 1) next = [name];
    else if (current.length >= 2) {
      next = [current[1], name];
      if (hintTimer.current) clearTimeout(hintTimer.current);
      setMixerHint(true);
      hintTimer.current = setTimeout(() => setMixerHint(false), 1800);
    } else next = [...current, name];
    void Haptics.selectionAsync();
    setPending((draft) => draft ? { ...draft, mixer: next[0], mixer2: next[1] ?? null, name: nameBuiltDrink(draft.alcohol, next[0], undefined, next[1] ?? null) } : draft);
  };
  const coffeeShelf = useMemo(() => coffeeStock(stock, unrestricted), [stock, unrestricted]);
  const pickCoffee = (key: string) => {
    const coffee = fitCoffee(defaultCoffee(key, coffeeShelf), coffeeShelf);
    changeOrderStep({ name: describeCoffee(coffee).name, alcohol: null, mixer: null, strengthPercent: 0, tint: coffeeFor(key).liquid, ice: 'none', glass: 'auto', coffee });
  };
  // Keep an open coffee order valid if a milk/syrup runs out while the sheet is open.
  useEffect(() => { setPending((current) => current?.coffee ? { ...current, coffee: fitCoffee(current.coffee, coffeeShelf), name: describeCoffee(fitCoffee(current.coffee, coffeeShelf)).name } : current); }, [coffeeShelf]);
  const setCoffee = (coffee: CoffeeState) => setPending((current) => current ? { ...current, coffee, name: describeCoffee(coffee).name, tint: coffeeFor(coffee.drink).liquid } : current);

  const send = async () => {
    const forName = guestName.trim() || 'Walk-up';
    if (!pending || busy.current) return;
    busy.current = true;
    setSending(true);
    const generation = orderGeneration.current;
    try {
      const { strengthPercent, strengthAdjusted, coffee, built: _built, ...order } = pending;
      const coffeeNotes = coffee ? describeCoffee(coffee).notes : undefined;
      const ratio = pending.alcohol ? pending.mixer ? ratioForPercent(strengthPercent) : '1:0' : '0:1';
      const signature = JSON.stringify([pending, forName, fulfilment]);
      if (orderAction.current?.signature !== signature) orderAction.current = { signature, key: newOrderKey() };
      const attempt = orderAction.current;
      const created = await createDrinkRequest(eventId, {
        clientOrderKey: attempt.key,
        ...order,
        strength: pending.alcohol ? strengthForPercent(strengthPercent) : 'none',
        forName,
        unassigned: true,
        fulfilmentMode: fulfilment,
        notes: coffeeNotes,
        serve: { ice: pending.ice, glass: pending.glass, ratio, strengthAdjusted: strengthAdjusted === true },
      });
      if (orderAction.current === attempt) orderAction.current = null;
      // The ticket is already committed. A failed parent refresh must never offer to submit it again.
      try { onCreated(); } catch { /* The next realtime refresh will reconcile the queue. */ }
      if (generation !== orderGeneration.current || !visibleRef.current) return;
      const last: RecentOrder = { name: pending.name, alcohol: pending.alcohol, mixer: pending.mixer, mixer2: pending.mixer2 ?? null, strength: pending.alcohol ? strengthForPercent(strengthPercent) : 'none' };
      setRecent((current) => [last, ...current.filter((item) => recentOrderKey(item) !== recentOrderKey(last))].slice(0, 8));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Keyboard.dismiss();
      setSending(false);
      setSuccess({ id: created.request_id, name: pending.name });
      playSound('success');
      successAnim.setValue(0);
      Animated.timing(successAnim, { toValue: 1, duration: 560, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      closeTimer.current = setTimeout(runnerMode ? readyForNext : dismissSheet, SUCCESS_MS);
    } catch (error) {
      if (generation !== orderGeneration.current || !visibleRef.current) {
        Alert.alert('Order could not be sent', `For ${forName}: ${errorText(error)}`);
        return;
      }
      busy.current = false;
      setSending(false);
      Alert.alert('Could not add the order', errorText(error));
    }
  };

  const undoing = useRef(false);
  const undo = async () => {
    if (!success || undoing.current) return;
    undoing.current = true;
    if (closeTimer.current) clearTimeout(closeTimer.current);
    try {
      await cancelDrinkRequest(success.id);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      onCreated();
      busy.current = false;
      setSuccess(null);
      setSending(false);
      successAnim.setValue(0);
    } catch (error) {
      Alert.alert('Could not undo', errorText(error));
      closeTimer.current = setTimeout(onClose, 300);
    } finally {
      undoing.current = false;
    }
  };

  const menuHeight = Math.max(160, Math.min(490, windowHeight - insets.top - sheetGap(insets.bottom) - 224 - (recent.length && !(mode === 'cocktails' && !cocktails.length) ? 92 : 0)));
  const noCocktails = mode === 'cocktails' && !cocktails.length;
  const canMix = Boolean(baseKey === 'custom-other-base' ? customBase.trim() : baseKey || !bases.length);

  return (
    <Modal onRequestClose={dismissSheet} onEntered={() => { void load(); }} statusBarTranslucent transparent visible={visible}>
      <View style={styles.backdrop}>
        {/* Tap-to-close lives behind the sheet, so nothing above the sheet's scroll views can claim a drag. */}
        <Pressable accessible={false} onPress={dismissSheet} style={StyleSheet.absoluteFill} />
        {/* The surface owns its bottom alignment and its size so both animate together. */}
        <AnimatedSheet accessible={false} style={[styles.sheet, {
          marginBottom: keyboard + sheetGap(insets.bottom, keyboard),
          transform: [{ translateY: sheetY }],
        }]}>
            {/* With native motion the modal's own UI-thread drag (follows the finger, springs off or back with its speed) owns the handle too. */}
            <View accessibilityLabel="Swipe down to close" accessibilityRole="adjustable" {...(nativeMotionAvailable && !reducedMotion ? {} : drag.panHandlers)} style={styles.dragHandle}>
              <SheetGrip style={styles.grip} />
            </View>

            {loadError ? <View style={{ padding: 28, alignItems: 'center', gap: 20 }}><Text style={{ color: colors.ink, fontFamily: fonts.medium }}>Menu unavailable.</Text><SpringPressable onPress={() => { setLoading(true); void load(); }}><Text style={{ color: colors.ink, fontFamily: fonts.semibold }}>Try again</Text></SpringPressable></View> : success ? <SuccessMoment animation={successAnim} name={success.name} onUndo={() => void undo()} /> : pending ? <Entrance distance={12} duration={240}><ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled bounces={false} style={{ maxHeight: Math.max(180, windowHeight - insets.top - insets.bottom - keyboard - 100) }} showsVerticalScrollIndicator={false}>
              <View style={styles.head}>
                <View style={styles.headCopy}>
                  <View style={styles.pendingRow}>
                    {pending.coffee ? <CoffeeCup liquid={pending.tint} shape={describeCoffee(pending.coffee).shape} milky={describeCoffee(pending.coffee).milky} height={66} /> : <CocktailArtwork name={pending.name} tint={pending.tint} height={66} ice={pending.ice !== 'none'} />}
                    <Text style={styles.pendingName}>{pending.name}</Text>
                  </View>
                </View>
                <IconButton accessibilityLabel="Back" color={colors.ink} name="arrow-back" onPress={() => { Keyboard.dismiss(); changeOrderStep(null); }} size={19} style={styles.close} />
              </View>

              <TextInput
                autoCapitalize="words"
                autoCorrect={false}
                maxLength={40}
                onChangeText={(value) => { setSelectedHandle(null); setGuestName(value); }}
                onSubmitEditing={() => void send()}
                placeholder="Name or @handle"
                placeholderTextColor={colors.faint}
                returnKeyType="done"
                selectionColor={colors.ink}
                style={styles.input}
                value={guestName}
              />
              {people.length ? <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 10 }}>{people.map((person) => <Pressable key={person.user_id} accessibilityRole="button" accessibilityLabel={`Order for ${person.display_name}, @${person.handle}`} onPress={() => { setSelectedHandle('@' + person.handle); setGuestName('@' + person.handle); setPeople([]); Keyboard.dismiss(); }} style={({ pressed }) => [styles.personCard, pressed && { opacity: .7 }]}><ProfileAvatar name={person.display_name} uri={person.avatar_url} size={38} /><View style={{ maxWidth: 150 }}><Text numberOfLines={1} style={styles.personName}>{person.display_name}</Text><Text numberOfLines={1} style={styles.personHandle}>@{person.handle}</Text></View></Pressable>)}</ScrollView> : null}
              <View style={{ marginTop: 12 }}><FulfilmentPicker value={fulfilment} onChange={setFulfilment} disabled={sending} /></View>
              {pending.coffee ? <View style={styles.coffeePanel}><CoffeeOptions value={pending.coffee} onChange={setCoffee} stock={coffeeShelf} /></View> : <>
              {pending.built && pending.mixer ? <View style={styles.mixerBlock}>
                <View style={styles.mixerHead}><Text style={styles.optionLabel}>MIXERS</Text><Text style={styles.mixerHint}>{mixerHint ? 'Up to 2 mixers' : pending.mixer2 ? `${pending.mixer} & ${pending.mixer2.toLowerCase()}` : mixerLimitFor(pending.alcohol) === 1 ? 'Tap to swap' : 'Add a second, up to 2'}</Text></View>
                <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mixerShelf}>
                  {mixerChoices.map((item) => { const picks = [pending.mixer, pending.mixer2].filter(Boolean).map((name) => name!.toLowerCase()); const pick = picks.indexOf(item.name.toLowerCase()); return <IngredientTile compact multi key={item.item_key} label={item.name} itemKey={item.item_key} tint={tintFor(item.item_key)} selected={pick >= 0} order={pending.mixer2 && pick >= 0 ? pick + 1 : undefined} disabled={sending} onPress={() => toggleMixer(item.name)} />; })}
                </ScrollView>
              </View> : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Serving details"
                accessibilityState={{ expanded: settingsOpen }}
                onPress={() => { Keyboard.dismiss(); setSettingsOpen((current) => !current); }}
                style={styles.settingsToggle}
              >
                <View>
                  <Text style={styles.settingsToggleTitle}>Serving details</Text>
                  <Text style={styles.settingsToggleMeta}>{serviceSummary(pending)}</Text>
                </View>
                <WiggleIcon color={colors.faint} name={settingsOpen ? 'chevron-up' : 'chevron-down'} size={15} />
              </Pressable>
              <AnimatedDisclosure open={settingsOpen}><View style={styles.settingsPanel}>
                <OptionRow
                  label="ICE"
                  onChange={(ice) => setPending((current) => current ? { ...current, ice } : current)}
                  options={ICE_OPTIONS}
                  value={pending.ice}
                />
                <OptionRow
                  label="GLASS"
                  onChange={(glass) => setPending((current) => current ? { ...current, glass } : current)}
                  options={GLASS_OPTIONS}
                  value={pending.glass}
                />
                {pending.alcohol && pending.mixer && pending.alcohol.toLowerCase() !== 'beer' ? <StrengthSlider
                  disabled={sending}
                  onChange={(strengthPercent) => setPending((current) => current ? { ...current, strengthPercent, strengthAdjusted: true } : current)}
                  value={pending.strengthPercent}
                /> : null}
              </View></AnimatedDisclosure>
              </>}
              <MotionSurface><SpringPressable disabled={sending} onPress={() => void send()} style={[styles.queue, sending && styles.dimmed]}>
                <Text style={styles.queueText}>{sending ? 'Adding' : guestName.trim() ? `Add order for ${guestName.trim()}` : 'Add to bar'}</Text>
                {sending ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={19} />}
              </SpringPressable></MotionSurface>
            </ScrollView></Entrance> : limitedOpen ? <LimitedDrinkComposer eventId={eventId} menu={menu} onBack={() => setLimitedOpen(false)} onCreated={onCreated} /> : roundOpen ? <BartenderRoundComposer eventId={eventId} onBack={() => setRoundOpen(false)} onCreated={onCreated} /> : <>
              <View style={styles.modes}>
                <LiquidSegmentedControl accessibilityLabel="Order type" haptic={false} height={40} fontSize={11} style={{ flex: 1 }} options={MODE_OPTIONS} value={mode} onChange={swap} />
                <IconButton accessibilityLabel="Close" color={colors.ink} name="close" onPress={dismissSheet} size={18} style={styles.close} />
              </View>
              {!noCocktails && !loading && !loadError ? <RecentOrders orders={recent.filter((item) => (item.alcohol || item.mixer) && isReorderable({ drink_name: item.name, alcohol: item.alcohol, mixer: item.mixer, mixer_2: item.mixer2 }, menu))} onPick={(item) => changeOrderStep({ ...item, strengthPercent: percentForStrength(item.strength), tint: tintFor(bases.find((base) => base.name === item.alcohol)?.item_key ?? ''), ice: item.alcohol?.toLowerCase() === 'beer' ? 'none' : 'regular', glass: 'auto' })} /> : null}

              {loading ? <View style={[styles.menuFrame, { height: menuHeight }]}><ActivityIndicator color={colors.ink} style={styles.loader} /></View> : <MotionSurface style={[styles.menuFrame, { height: menuHeight }]}><TabSwap fill index={MODE_OPTIONS.findIndex((option) => option.value === mode)}>
                {mode === 'booze' ? <View style={styles.fastColumns}>
                  <View style={styles.fastColumn}><Text style={styles.fastLabel}>BASE</Text><ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.fastShelf}>
                    {bases.map((item) => <IngredientTile row key={item.item_key} label={item.name} itemKey={item.item_key} tint={tintFor(item.item_key)} selected={baseKey === item.item_key} pinned={pins.includes(item.item_key)} onLongPress={memoryReady ? () => void togglePin(item.item_key).catch(() => Alert.alert('Could not save pin', 'Try again.')) : undefined} onPress={() => pickBase(item)} />)}
                    <IngredientTile row label="Other base" itemKey="other" tint="#B3AAA0" selected={baseKey === 'custom-other-base'} onPress={() => setBaseKey('custom-other-base')} />
                    {baseKey === 'custom-other-base' ? <TextInput accessibilityLabel="Other base name" placeholder="Base name" value={customBase} onChangeText={setCustomBase} maxLength={60} style={[styles.input, { marginTop: 0, minHeight: 50, paddingHorizontal: 10, fontSize: 13 }]} /> : null}
                    <IngredientTile row label="Alcohol free" itemKey="soft" tint="#D8D8CF" selected={baseKey === 'soft'} onPress={() => setBaseKey('soft')} />
                  </ScrollView></View>
                  <View style={styles.fastColumn}><Text style={styles.fastLabel}>MIXER</Text><ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.fastShelf}>
                    {tops.filter((item) => item.item_key !== ICE).map((item) => <IngredientTile row key={item.item_key} label={item.name} itemKey={item.item_key} tint={tintFor(item.item_key)} disabled={!canMix} onPress={() => pickTop(item)} />)}
                    <IngredientTile row label="Other mixer" itemKey="other" tint="#B3AAA0" disabled={!canMix} onPress={() => setEditingMixer(true)} />
                    {editingMixer ? <View><TextInput accessibilityLabel="Other mixer name" placeholder="Mixer name" value={customMixer} onChangeText={setCustomMixer} maxLength={60} onSubmitEditing={() => { if (canMix && customMixer.trim()) pickTop({ item_key: 'custom-other-mixer', name: customMixer.trim() } as BarItem); }} style={[styles.input, { marginTop: 0, minHeight: 50, paddingHorizontal: 10, fontSize: 13 }]} /><Pressable accessibilityRole="button" accessibilityLabel="Use other mixer" disabled={!canMix || !customMixer.trim()} onPress={() => pickTop({ item_key: 'custom-other-mixer', name: customMixer.trim() } as BarItem)} style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center' }}><Text style={styles.secondaryText}>Use mixer</Text></Pressable></View> : null}
                    <IngredientTile row label="On the rocks" itemKey="ice" tint={tintFor(base?.item_key ?? '')} disabled={!base?.name?.trim()} onPress={() => pickTop({ item_key: ICE, name: 'Ice' } as BarItem)} />
                    <IngredientTile row label="Neat" itemKey="neat" tint={tintFor(base?.item_key ?? '')} disabled={!base?.name?.trim()} onPress={() => pickTop(null)} />
                  </ScrollView></View>
                </View> : mode === 'coffee' ? <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.illustratedGrid} style={styles.illustratedScroll}>{coffeeMenuOpen(coffeeShelf) ? <CoffeeGrid compact stock={coffeeShelf} onPick={pickCoffee} tileStyle={styles.cocktailCard} /> : <CoffeeClosed />}</ScrollView> : <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={[styles.illustratedGrid, !cocktails.length && { flexGrow: 1 }]} style={styles.illustratedScroll}>
                  {cocktails.map((drink) => <CocktailTile compact key={drink.key} name={drink.name} alcohol={drink.alcohol} mixer={drink.mixer} tint={drink.tint} onPress={() => pickCocktail(drink)} style={styles.cocktailCard} />)}
                  {!cocktails.length ? <View style={styles.cocktailEmpty}>
                    <View style={styles.emptyIllustration}><View style={styles.emptyOrbit} /><View style={{ zIndex: 1 }}><CocktailArtwork name="Spritz" tint="#C9BCAB" height={124} ice={false} /></View><View style={styles.emptySpark}><WiggleIcon name="sparkles-outline" size={20} color={colors.ink} /></View></View>
                    <Text accessibilityRole="header" style={styles.cocktailEmptyTitle}>No cocktails can be made</Text>
                    <Pressable accessibilityRole="button" onPress={() => swap('booze')} style={styles.buildInstead}><Text style={styles.buildInsteadText}>Build a drink</Text><WiggleIcon name="arrow-forward" size={17} color={colors.ink} /></Pressable>
                  </View> : null}
                </ScrollView>}
              </TabSwap></MotionSurface>}
              {!noCocktails ? <View style={styles.secondaryActions}>
                {!runnerMode ? <SpringPressable accessibilityRole="button" accessibilityLabel="New bartender round" containerStyle={styles.secondarySlot} onPress={() => setRoundOpen(true)} style={styles.secondaryAction}>
                  <WiggleIcon color={colors.ink} name="people-outline" size={19} /><Text style={styles.secondaryText}>New bartender round</Text>
                </SpringPressable> : null}
              </View> : null}
            </>}
        </AnimatedSheet>
      </View>
    </Modal>
  );
}

function SuccessMoment({ animation, name, onUndo }: { animation: Animated.Value; name: string; onUndo: () => void }) {
  const copy = animation.interpolate({ inputRange: [0, .35, 1], outputRange: [0, 0, 1] });
  return <View style={styles.success}>
    <View style={styles.successStage}>
      {/* The shared drop-and-draw tick in the original New Order colours: white disc, hairline border, ink check. */}
      <SuccessTick size={76} tickScale={30 / 76} color={colors.inverse} borderColor={colors.line} tickColor={colors.ink} />
    </View>
    <Animated.Text style={[styles.successName, { opacity: copy, transform: [{ translateY: copy.interpolate({ inputRange: [0, 1], outputRange: [9, 0] }) }] }]}>{name}</Animated.Text>
    <Animated.Text style={[styles.successCaption, { opacity: copy }]}>On the board</Animated.Text>
    <Animated.View style={{ opacity: copy }}><Pressable accessibilityRole="button" accessibilityLabel={`Undo order for ${name}`} hitSlop={14} onPress={onUndo}><Text style={styles.successUndo}>Undo</Text></Pressable></Animated.View>
  </View>;
}


function OptionRow<T extends string>({ label, onChange, options, value }: { label: string; onChange: (value: T) => void; options: Array<{ value: T; label: string }>; value: T }) {
  return <View style={styles.optionBlock}>
    <Text style={styles.optionLabel}>{label}</Text>
    <LiquidSegmentedControl accessibilityLabel={label} height={42} fontSize={11} options={options} value={value} onChange={(next) => { void Haptics.selectionAsync(); onChange(next); }} />
  </View>;
}

function serviceSummary(pending: Pending) {
  const strength = pending.alcohol && pending.mixer ? `${pending.strengthPercent}% base` : null;
  const text = [pending.ice === 'none' ? 'No ice' : `${pending.ice} ice`, pending.glass === 'auto' ? 'House glass' : pending.glass === 'highball' ? 'Tall glass' : pending.glass === 'rocks' ? 'Short glass' : 'Wine glass', strength].filter(Boolean).join('  ·  ');
  // Sentence case only: textTransform 'capitalize' turned this into 'House Glass  ·  40% Base'.
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const styles = StyleSheet.create({
  backdrop: { ...FLOATING_HOST, backgroundColor: colors.scrim },
  // No percentage max-height: the sheet is exactly as tall as its content, so a short bar does not
  // open a half-screen slab with a flat empty bottom.
  sheet: { ...FLOATING_SHEET, overflow: 'hidden', backgroundColor: colors.canvas, paddingHorizontal: 20, paddingTop: 3, paddingBottom: 18 },
  dragHandle: { height: 28, marginHorizontal: -20, alignItems: 'center', justifyContent: 'center' },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: colors.line },

  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginTop: 16 },
  headCopy: { flex: 1, marginRight: 12 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 31, lineHeight: 43, letterSpacing: -1.5 },
  caption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, marginTop: 6 },
  close: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },

  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  coffeePanel: { marginTop: 4 },
  mixerBlock: { marginTop: 14 }, mixerHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  mixerHint: { flexShrink: 1, color: colors.muted, fontFamily: fonts.medium, fontSize: 11, textAlign: 'right' }, mixerShelf: { gap: 8, paddingTop: 8, paddingBottom: 2 },
  coffeeMenu: { padding: 12 },
  pendingName: { flex: 1, color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 41, letterSpacing: -1.3 },

  modes: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 0 },
  secondaryActions: { flexDirection: 'row', gap: 10, paddingTop: 14, paddingBottom: 4 }, secondarySlot: { flex: 1, minWidth: 0 }, secondaryAction: { minHeight: 58, paddingHorizontal: 10, paddingVertical: 12, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, secondaryText: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 11, lineHeight: 16, color: colors.ink, textAlign: 'center' },
  fastColumns: { flex: 1, flexDirection: 'row', gap: 10, paddingTop: 12 }, fastColumn: { flex: 1, minWidth: 0 }, fastLabel: { fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.3, color: colors.muted, marginBottom: 10 }, fastShelf: { gap: 6, paddingBottom: 4 },
  modeTab: { minHeight: 44, borderBottomWidth: 2, borderBottomColor: 'transparent', justifyContent: 'center', marginBottom: -1 }, modeTabOn: { borderBottomColor: colors.ink }, modeTabText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12 }, modeTabTextOn: { color: colors.ink, fontFamily: fonts.bold },
  menuSectionHead: { minHeight: 45, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }, menuHeading: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 12 }, menuHint: { fontFamily: fonts.regular, color: colors.muted, fontSize: 10 }, changeBase: { flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 44, flexShrink: 1 },
  illustratedScroll: { flex: 1 }, illustratedGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 4 }, ingredientCard: { width: '31.2%', minHeight: 136 }, cocktailCard: { width: '48%' },

  menuFrame: { height: 318, overflow: 'hidden' },
  personCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 18, backgroundColor: colors.surface }, personName: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink }, personHandle: { fontFamily: fonts.regular, fontSize: 10, color: colors.muted, marginTop: 3 },
  cocktailEmpty: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center', paddingVertical: 24, paddingHorizontal: 16 }, emptyIllustration: { width: 160, height: 145, alignItems: 'center', justifyContent: 'center', marginBottom: 20 }, emptyOrbit: { position: 'absolute', zIndex: 0, width: 138, height: 138, borderRadius: 69, backgroundColor: colors.surface }, emptySpark: { position: 'absolute', zIndex: 2, right: 10, top: 8, width: 36, height: 36, borderRadius: 18, backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center' }, cocktailEmptyTitle: { fontFamily: fonts.medium, fontSize: 24, lineHeight: 34, letterSpacing: -.8, color: colors.ink, textAlign: 'center' }, buildInstead: { minHeight: 48, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 22, borderRadius: 24, backgroundColor: colors.surface, marginTop: 22 }, buildInsteadText: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 12, color: colors.ink },
  columnEmpty: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 17 },



  input: { minHeight: 64, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 20, marginTop: 24, color: colors.ink, fontFamily: fonts.medium, fontSize: 17 },
  settingsToggle: { minHeight: 54, paddingHorizontal: 4, marginTop: 8, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  settingsToggleTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  settingsToggleMeta: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 16, marginTop: 4 },
  settingsPanel: { borderRadius: 20, backgroundColor: colors.surface, padding: 14, marginTop: 8, gap: 16 },
  optionBlock: { gap: 8 },
  optionLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.2 },
  optionRow: { flexDirection: 'row', gap: 4 },
  option: { flex: 1, minHeight: 44, borderRadius: 11, backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center' },
  optionOn: { backgroundColor: colors.ink },
  optionText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11 },
  optionTextOn: { color: colors.inverse },
  queue: { minHeight: 64, borderRadius: 21, backgroundColor: colors.ink, paddingHorizontal: 20, marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  queueText: { flex: 1, marginRight: 12, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13.5 },
  dimmed: { opacity: .45 },

  success: { minHeight: 290, alignItems: 'center', justifyContent: 'center', paddingTop: 28, paddingBottom: 8 },
  successStage: { width: 112, height: 112, alignItems: 'center', justifyContent: 'center' },
  successHalo: { position: 'absolute', width: 82, height: 82, borderRadius: 41, backgroundColor: colors.ink },
  successRay: { position: 'absolute', top: 48, width: 3, height: 13, borderRadius: 2, backgroundColor: colors.ink, transformOrigin: '1.5px 8px' },
  successTick: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.inverse, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  successName: { maxWidth: 290, color: colors.ink, fontFamily: fonts.medium, fontSize: 27, lineHeight: 38, letterSpacing: -1.2, textAlign: 'center', marginTop: 8 },
  successCaption: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.4, textTransform: 'uppercase', marginTop: 6 },
  successUndo: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10.5, textDecorationLine: 'underline', marginTop: 16 },

  loader: { marginVertical: 90 },
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 },
  emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, marginTop: 12 },
});
