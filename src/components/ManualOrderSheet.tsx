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
  Modal,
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

import { IconButton, SpringPressable, WiggleIcon } from './Motion';
import { CocktailArtwork } from './DrinkArtwork';
import { CocktailTile, IngredientTile } from './DrinkMenu';
import { useKeyboardInset } from './useKeyboardInset';
import { buildBarMenu, getEventBar, ICE, isReorderable, nameBuiltDrink, tintFor, type BarItem, type MenuDrink } from '../lib/bar';
import { cancelDrinkRequest, createDrinkRequest, getMyRecentDrinks, newOrderKey, type DrinkRequest, type DrinkStrength, type ManualServeDetails } from '../lib/drinks';
import { RecentOrders, recentOrderKey, type RecentOrder } from './RecentOrders';
import { FulfilmentPicker } from './FulfilmentPicker';
import type { FulfilmentMode } from '../lib/drinks';
import { BASE_PRIORITY, MIXER_PRIORITY, sortOrderOptions, useOrderMemory } from '../lib/orderMemory';
import { errorText } from '../lib/errors';
import { supabase } from '../lib/supabase';
import { colors, fonts } from '../theme';
import { withTimeout } from '../lib/network';
import { createCoalescedRefresh } from '../lib/refresh';
import { playSound } from '../lib/sounds';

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

type Mode = 'booze' | 'cocktails';
type Pending = {
  name: string;
  alcohol: string | null;
  mixer: string | null;
  strengthLevel: number;
  tint: string;
  ice: ManualServeDetails['ice'];
  glass: ManualServeDetails['glass'];
};
type Success = { id: string; name: string };
const SUCCESS_MS = 880;
const DEFAULT_STRENGTH_LEVEL = 36;
const ICE_OPTIONS: Array<{ value: ManualServeDetails['ice']; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'light', label: 'Light' },
  { value: 'regular', label: 'Regular' },
  { value: 'extra', label: 'Extra' },
];
const GLASS_OPTIONS: Array<{ value: ManualServeDetails['glass']; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'rocks', label: 'Rocks' },
  { value: 'highball', label: 'Highball' },
  { value: 'wine', label: 'Wine' },
];
/**
 * A cocktail night stays a cocktail night. Kept outside the component so the choice survives the
 * screen unmounting — reopening the sheet should never drop the bartender back on the wrong side.
 */
let lastMode: Mode = 'booze';

/**
 * A walk-up: base, top, name, done. The ticket goes to the whole bar rather than one bartender, and
 * if the name belongs to somebody at the event the order becomes theirs, so the live status lands on
 * their phone instead of the bartender's.
 */
export function ManualOrderSheet({ eventId, initialStock, onClose, onCreated, requests, runnerMode = false, unrestricted, visible }: Props) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = useKeyboardInset();
  const [stock, setStock] = useState<BarItem[]>([]);
  const [recent, setRecent] = useState<RecentOrder[]>([]);
  const { pins, togglePin, ready: memoryReady } = useOrderMemory();
  const [mode, setMode] = useState<Mode>(lastMode);
  const [baseKey, setBaseKey] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [guestName, setGuestName] = useState('');
  const [fulfilment, setFulfilment] = useState<FulfilmentMode>('delivery');
  const [limitedOpen, setLimitedOpen] = useState(false);
  const [roundOpen, setRoundOpen] = useState(false);
  useEffect(() => { pauseServiceNotices(visible); return () => pauseServiceNotices(false); }, [visible]);
  const [people, setPeople] = useState<Array<{ user_id: string; display_name: string; handle: string }>>([]);
  useEffect(() => {
    if (!visible || !pending || !guestName.trim() || !supabase) { setPeople([]); return; }
    let active = true;
    const timer = setTimeout(() => { void withTimeout(supabase!.rpc('search_event_order_people', { target_event_id: eventId, search_term: guestName.replace(/^@/, '') })).then(({ data, error }) => { if (active) setPeople(error ? [] : data ?? []); }).catch(() => { if (active) setPeople([]); }); }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [eventId, guestName, pending, visible]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [success, setSuccess] = useState<Success | null>(null);
  const [loading, setLoading] = useState(true);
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
  const modeAnim = useRef(new Animated.Value(1)).current;
  const sheetY = useRef(new Animated.Value(0)).current;

  const readyForNext = useCallback(() => {
    orderGeneration.current++;
    busy.current = false;
    setSending(false);
    setBaseKey(null);
    setPending(null);
    setGuestName(''); setFulfilment('delivery'); setPeople([]);
    setLimitedOpen(false);
    setRoundOpen(false);
    setSettingsOpen(false);
    setSuccess(null);
    successAnim.setValue(0);
  }, [successAnim]);

  const dismissSheet = useCallback(() => {
    Keyboard.dismiss();
    Animated.timing(sheetY, {
      toValue: 620,
      duration: 210,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      sheetY.setValue(0);
      onClose();
    });
  }, [onClose, sheetY]);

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
      setRecent(rows.map((row) => ({ name: row.drink_name, alcohol: row.alcohol, mixer: row.mixer, strength: row.strength })));
    } catch {
      if (version === loadVersion.current && visibleRef.current) setLoadError(true);
    } finally {
      if (version === loadVersion.current && visibleRef.current) setLoading(false);
    }
  }, [eventId]);
  const refresh = useMemo(() => createCoalescedRefresh(loadNow, 500), [loadNow]);
  const load = refresh.run;

  useEffect(() => {
    if (!visible) { loadVersion.current += 1; orderGeneration.current++; refresh.cancelPending(); if (closeTimer.current) clearTimeout(closeTimer.current); return; }
    if (closeTimer.current) clearTimeout(closeTimer.current);
    readyForNext();
    sheetY.setValue(0);
    if (initialStockRef.current) {
      setStock(initialStockRef.current);
      setLoading(false);
    }
    void load();
  }, [load, readyForNext, refresh, sheetY, visible]);

  useEffect(() => {
    if (!visible || !supabase) return;
    const client = supabase;
    const channel = client
      .channel(`manual-bar-${eventId}`)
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
  const base = baseKey ? bases.find((item) => item.item_key === baseKey) ?? null : null;

  const swap = (next: Mode) => {
    if (next === mode) return;
    void Haptics.selectionAsync();
    modeAnim.stopAnimation();
    lastMode = next;
    setMode(next);
    setBaseKey(null);
    modeAnim.setValue(.72);
    Animated.timing(modeAnim, { toValue: 1, duration: 135, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };

  const pickBase = (item: BarItem) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (item.item_key === 'beer') {
      setBaseKey(null);
      setPending({ name: item.name, alcohol: item.name, mixer: null, strengthLevel: DEFAULT_STRENGTH_LEVEL,
        tint: tintFor(item.item_key), ice: 'none', glass: 'highball' });
      return;
    }
    setBaseKey(item.item_key);
  };
  const pickTop = (item: BarItem | null) => {
    if (!base && !item) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setPending({
      name: nameBuiltDrink(base?.name ?? null, item?.name ?? null, item?.item_key),
      alcohol: base?.name ?? null,
      mixer: item?.item_key === ICE ? null : item?.name ?? null,
      strengthLevel: base ? DEFAULT_STRENGTH_LEVEL : 0,
      tint: base ? tintFor(base.item_key) : item ? tintFor(item.item_key) : colors.line,
      ice: !item ? 'none' : 'regular',
      glass: 'rocks',
    });
  };
  const pickCocktail = (drink: MenuDrink) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setPending({
      name: drink.name,
      alcohol: drink.alcohol,
      mixer: drink.mixer,
      strengthLevel: levelForStrength(drink.strength),
      tint: drink.tint,
      ice: 'regular',
      glass: drink.alcohol?.toLowerCase().includes('wine') ? 'wine' : 'auto',
    });
  };

  const send = async () => {
    const forName = guestName.trim() || 'Walk-up';
    if (!pending || busy.current) return;
    busy.current = true;
    setSending(true);
    const generation = orderGeneration.current;
    try {
      const { strengthLevel, ...order } = pending;
      const ratio = pending.alcohol ? pending.mixer ? ratioForLevel(strengthLevel) : '1:0' : '0:1';
      const signature = JSON.stringify([pending, forName, fulfilment]);
      if (orderAction.current?.signature !== signature) orderAction.current = { signature, key: newOrderKey() };
      const attempt = orderAction.current;
      const created = await createDrinkRequest(eventId, {
        clientOrderKey: attempt.key,
        ...order,
        strength: pending.alcohol ? strengthForLevel(strengthLevel) : 'none',
        forName,
        unassigned: true,
        fulfilmentMode: fulfilment,
        serve: { ice: pending.ice, glass: pending.glass, ratio },
      });
      if (orderAction.current === attempt) orderAction.current = null;
      // The ticket is already committed. A failed parent refresh must never offer to submit it again.
      try { onCreated(); } catch { /* The next realtime refresh will reconcile the queue. */ }
      if (generation !== orderGeneration.current || !visibleRef.current) return;
      const last: RecentOrder = { name: pending.name, alcohol: pending.alcohol, mixer: pending.mixer, strength: pending.alcohol ? strengthForLevel(strengthLevel) : 'none' };
      setRecent((current) => [last, ...current.filter((item) => recentOrderKey(item) !== recentOrderKey(last))].slice(0, 8));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Keyboard.dismiss();
      setSending(false);
      setSuccess({ id: created.request_id, name: pending.name });
      playSound('success');
      successAnim.setValue(0);
      Animated.timing(successAnim, { toValue: 1, duration: 560, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      closeTimer.current = setTimeout(runnerMode ? readyForNext : onClose, SUCCESS_MS);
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

  const undo = async () => {
    if (!success) return;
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
    }
  };

  const nothing = !menu.pours.length && !menu.mixers.length && !menu.waters.some((item) => item.item_key !== ICE) && !menu.cocktails.length;
  const menuHeight = Math.max(160, Math.min(490, windowHeight - insets.top - insets.bottom - 220 - (recent.length ? 70 : 0)));
  const canMix = Boolean(baseKey || !bases.length);

  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible={visible}>
      <Pressable accessible={false} onPress={onClose} style={styles.backdrop}>
        {/* The sheet lifts itself: KeyboardAvoidingView is inert inside an Android Modal. */}
        <Animated.View style={{ transform: [{ translateY: sheetY }] }}>
          <Pressable accessible={false} style={[styles.sheet, { paddingBottom: 14 + (keyboard ? 0 : insets.bottom), marginBottom: keyboard }]}>
            <View accessibilityLabel="Swipe down to close" accessibilityRole="adjustable" {...drag.panHandlers} style={styles.dragHandle}>
              <View style={styles.grip} />
            </View>

            {loadError ? <View style={{ padding: 28, alignItems: 'center', gap: 20 }}><Text style={{ color: colors.ink, fontFamily: fonts.medium }}>Menu unavailable.</Text><SpringPressable onPress={() => { setLoading(true); void load(); }}><Text style={{ color: colors.ink, fontFamily: fonts.semibold }}>Try again</Text></SpringPressable></View> : success ? <SuccessMoment animation={successAnim} name={success.name} onUndo={() => void undo()} /> : pending ? <ScrollView keyboardShouldPersistTaps="handled" bounces={false} style={{ maxHeight: Math.max(180, windowHeight - insets.top - insets.bottom - keyboard - 100) }} showsVerticalScrollIndicator={false}>
              {/* Both picks are in. One field, one button, and the keyboard is already up. */}
              <View style={styles.head}>
                <View style={styles.headCopy}>
                  <View style={styles.pendingRow}>
                    <CocktailArtwork name={pending.name} tint={pending.tint} height={66} ice={pending.ice !== 'none'} />
                    <Text numberOfLines={2} style={styles.pendingName}>{pending.name}</Text>
                  </View>
                </View>
                <IconButton accessibilityLabel="Back" color={colors.ink} name="arrow-back" onPress={() => { Keyboard.dismiss(); setPending(null); }} size={19} style={styles.close} />
              </View>

              <TextInput
                autoCapitalize="words"
                autoCorrect={false}
                maxLength={40}
                onChangeText={setGuestName}
                onSubmitEditing={() => void send()}
                placeholder="Name or @handle"
                placeholderTextColor={colors.faint}
                returnKeyType="done"
                selectionColor={colors.ink}
                style={styles.input}
                value={guestName}
              />
              {people.length ? <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 10 }}>{people.map((person) => <Pressable key={person.user_id} onPress={() => { setGuestName('@' + person.handle); setPeople([]); Keyboard.dismiss(); }} style={{ padding: 12, borderRadius: 12, backgroundColor: colors.surface }}><Text style={{ fontFamily: fonts.medium, fontSize: 11, color: colors.ink }}>{person.display_name}</Text><Text style={{ fontFamily: fonts.regular, fontSize: 9, color: colors.muted }}>@{person.handle}</Text></Pressable>)}</ScrollView> : null}
              <View style={{ marginTop: 12 }}><FulfilmentPicker value={fulfilment} onChange={setFulfilment} disabled={sending} /></View>
              <Pressable
                accessibilityRole="button"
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
              {settingsOpen ? <View style={styles.settingsPanel}>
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
                {pending.alcohol && pending.alcohol.toLowerCase() !== 'beer' ? <StrengthSlider
                  onChange={(strengthLevel) => setPending((current) => current ? { ...current, strengthLevel } : current)}
                  value={pending.strengthLevel}
                /> : null}
              </View> : null}
              <SpringPressable disabled={sending} onPress={() => void send()} style={[styles.queue, sending && styles.dimmed]}>
                <Text style={styles.queueText}>{sending ? 'Adding' : guestName.trim() ? `Add order for ${guestName.trim()}` : 'Add to bar'}</Text>
                {sending ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={19} />}
              </SpringPressable>
            </ScrollView> : limitedOpen ? <LimitedDrinkComposer eventId={eventId} menu={menu} onBack={() => setLimitedOpen(false)} onCreated={onCreated} /> : roundOpen ? <BartenderRoundComposer eventId={eventId} onBack={() => setRoundOpen(false)} onCreated={onCreated} /> : <>
              <View style={styles.modes}>
                <ModeTile mode="booze" on={mode === 'booze'} onPress={() => swap('booze')} />
                <ModeTile mode="cocktails" on={mode === 'cocktails'} onPress={() => swap('cocktails')} />
                <View style={{ flex: 1 }} /><IconButton accessibilityLabel="Close" color={colors.ink} name="close" onPress={onClose} size={18} style={styles.close} />
              </View>
              <RecentOrders orders={recent.filter((item) => isReorderable({ drink_name: item.name, alcohol: item.alcohol, mixer: item.mixer }, menu))} onPick={(item) => setPending({ ...item, strengthLevel: levelForStrength(item.strength), tint: tintFor(bases.find((base) => base.name === item.alcohol)?.item_key ?? ''), ice: item.alcohol?.toLowerCase() === 'beer' ? 'none' : 'regular', glass: 'auto' })} />

              {loading ? <View style={[styles.menuFrame, { height: menuHeight }]}><ActivityIndicator color={colors.ink} style={styles.loader} /></View> : nothing ? <View style={[styles.menuFrame, styles.emptyState, { height: menuHeight }]}>
                <WiggleIcon color={colors.muted} name="wine-outline" size={24} />
                <Text style={styles.emptyTitle}>Nothing stocked yet</Text>
              </View> : <Animated.View style={[styles.menuFrame, { height: menuHeight }]}>
                {mode === 'booze' ? <View style={styles.fastColumns}>
                  <View style={styles.fastColumn}><Text style={styles.fastLabel}>BASE</Text><ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.fastShelf}>
                    {bases.map((item) => <IngredientTile row key={item.item_key} label={item.name} itemKey={item.item_key} tint={tintFor(item.item_key)} selected={baseKey === item.item_key} pinned={pins.includes(item.item_key)} onLongPress={memoryReady ? () => void togglePin(item.item_key).catch(() => Alert.alert('Could not save pin', 'Try again.')) : undefined} onPress={() => pickBase(item)} />)}
                    <IngredientTile row label="Alcohol free" itemKey="soft" tint="#D8D8CF" selected={baseKey === 'soft'} onPress={() => setBaseKey('soft')} />
                  </ScrollView></View>
                  <View style={styles.fastColumn}><Text style={styles.fastLabel}>MIXER</Text><ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.fastShelf}>
                    {tops.filter((item) => item.item_key !== ICE).map((item) => <IngredientTile row key={item.item_key} label={item.name} itemKey={item.item_key} tint={tintFor(item.item_key)} disabled={!canMix} onPress={() => pickTop(item)} />)}
                    <IngredientTile row label="On the rocks" itemKey="ice" tint={tintFor(base?.item_key ?? '')} disabled={!base} onPress={() => pickTop({ item_key: ICE, name: 'Ice' } as BarItem)} />
                    <IngredientTile row label="Neat" itemKey="neat" tint={tintFor(base?.item_key ?? '')} disabled={!base} onPress={() => pickTop(null)} />
                  </ScrollView></View>
                </View> : <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.illustratedGrid} style={styles.illustratedScroll}>
                  {cocktails.map((drink) => <CocktailTile compact key={drink.key} name={drink.name} alcohol={drink.alcohol} mixer={drink.mixer} tint={drink.tint} onPress={() => pickCocktail(drink)} style={styles.cocktailCard} />)}
                  {!cocktails.length ? <Text style={styles.columnEmpty}>No cocktails are makeable from what is stocked.</Text> : null}
                </ScrollView>}
              </Animated.View>}
              <Pressable accessibilityRole="button" onPress={() => setLimitedOpen(true)} style={{ minHeight: 42, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }}><Text style={{ fontFamily: fonts.medium, color: colors.muted, fontSize: 10 }}>Other</Text><WiggleIcon color={colors.faint} name="ellipsis-horizontal" size={14} /></Pressable>
              {!runnerMode ? <Pressable accessibilityRole="button" onPress={() => setRoundOpen(true)} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 }}><WiggleIcon color={colors.muted} name="people-outline" size={15} /><Text style={{ fontFamily: fonts.medium, color: colors.muted, fontSize: 11 }}>New bartender round</Text></Pressable> : null}
            </>}
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

function SuccessMoment({ animation, name, onUndo }: { animation: Animated.Value; name: string; onUndo: () => void }) {
  const scale = animation.interpolate({ inputRange: [0, .55, 1], outputRange: [.7, 1.08, 1] });
  const copy = animation.interpolate({ inputRange: [0, .35, 1], outputRange: [0, 0, 1] });
  return <View style={styles.success}>
    <View style={styles.successStage}>
      <Animated.View style={[styles.successHalo, { opacity: animation.interpolate({ inputRange: [0, .5, 1], outputRange: [0, .32, 0] }), transform: [{ scale: animation.interpolate({ inputRange: [0, 1], outputRange: [.4, 1.7] }) }] }]} />
      {Array.from({ length: 8 }, (_, index) => <Animated.View
        key={index}
        style={[styles.successRay, {
          opacity: animation.interpolate({ inputRange: [0, .4, 1], outputRange: [0, 1, 0] }),
          transform: [{ rotate: `${index * 45}deg` }, { translateY: animation.interpolate({ inputRange: [0, 1], outputRange: [-25, -42] }) }, { scaleY: animation }],
        }]}
      />)}
      <Animated.View style={[styles.successTick, { transform: [{ scale }] }]}><WiggleIcon color={colors.ink} name="checkmark" size={30} /></Animated.View>
    </View>
    <Animated.Text numberOfLines={1} style={[styles.successName, { opacity: copy, transform: [{ translateY: copy.interpolate({ inputRange: [0, 1], outputRange: [9, 0] }) }] }]}>{name}</Animated.Text>
    <Animated.Text style={[styles.successCaption, { opacity: copy }]}>On the board</Animated.Text>
    <Animated.View style={{ opacity: copy }}><Pressable accessibilityRole="button" hitSlop={14} onPress={onUndo}><Text style={styles.successUndo}>Undo</Text></Pressable></Animated.View>
  </View>;
}

function ModeTile({ mode, on, onPress }: { mode: Mode; on: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="tab" accessibilityLabel={mode === 'booze' ? 'Build a drink' : 'Cocktails'} accessibilityState={{ selected: on }} onPress={onPress} style={[styles.modeTab, on && styles.modeTabOn]}><Text style={[styles.modeTabText, on && styles.modeTabTextOn]}>{mode === 'booze' ? 'Build a drink' : 'Cocktails'}</Text></Pressable>;
}

function OptionRow<T extends string>({ label, onChange, options, value }: { label: string; onChange: (value: T) => void; options: Array<{ value: T; label: string }>; value: T }) {
  return <View style={styles.optionBlock}>
    <Text style={styles.optionLabel}>{label}</Text>
    <View style={styles.optionRow}>{options.map((option) => {
      const selected = option.value === value;
      return <Pressable accessibilityRole="button" accessibilityState={{ selected }} key={option.value} onPress={() => { void Haptics.selectionAsync(); onChange(option.value); }} style={[styles.option, selected && styles.optionOn]}>
        <Text style={[styles.optionText, selected && styles.optionTextOn]}>{option.label}</Text>
      </Pressable>;
    })}</View>
  </View>;
}

function StrengthSlider({ onChange, value }: { onChange: (value: number) => void; value: number }) {
  const [width, setWidth] = useState(0);
  const update = (locationX: number) => onChange(Math.max(0, Math.min(100, Math.round((locationX / Math.max(1, width)) * 100))));
  return <View style={styles.strengthBlock}>
    <View style={styles.strengthHead}><Text style={styles.optionLabel}>STRENGTH</Text><Text style={styles.ratio}>{ratioForLevel(value)}</Text></View>
    <View
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      accessibilityLabel={`Strength ${ratioForLevel(value)}`}
      accessibilityRole="adjustable"
      accessibilityValue={{ min: 0, max: 100, now: value }}
      onAccessibilityAction={(event) => onChange(Math.max(0, Math.min(100, value + (event.nativeEvent.actionName === 'increment' ? 5 : -5))))}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(event) => update(event.nativeEvent.locationX)}
      onResponderMove={(event) => update(event.nativeEvent.locationX)}
      onResponderRelease={() => { void Haptics.selectionAsync(); }}
      onStartShouldSetResponder={() => true}
      style={styles.slider}
    >
      <View style={styles.sliderRail} />
      <View style={[styles.sliderFill, { width: `${value}%` }]} />
      <View style={[styles.sliderThumb, { left: `${value}%` }]} />
      <View style={styles.sliderLabels}><Text style={styles.sliderLabel}>1:8</Text><Text style={[styles.sliderLabel, styles.sliderHouse]}>HOUSE</Text><Text style={styles.sliderLabel}>6:1</Text></View>
    </View>
  </View>;
}

function serviceSummary(pending: Pending) {
  const ratio = pending.alcohol && pending.mixer ? ratioForLevel(pending.strengthLevel) : null;
  return [pending.ice === 'none' ? 'No ice' : `${pending.ice} ice`, pending.glass === 'auto' ? 'Auto glass' : pending.glass, ratio].filter(Boolean).join('  ·  ');
}

function levelForStrength(strength: DrinkStrength) {
  if (strength === 'light') return 15;
  if (strength === 'strong') return 40;
  if (strength === 'none') return 0;
  return DEFAULT_STRENGTH_LEVEL;
}

function strengthForLevel(level: number): DrinkStrength {
  if (level < 20) return 'light';
  if (level < 40) return 'standard';
  return 'strong';
}

function ratioForLevel(level: number) {
  const alcoholToMixer = .125 * Math.pow(48, Math.max(0, Math.min(100, level)) / 100);
  const clean = (part: number) => {
    const rounded = Math.round(part * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  };
  return alcoholToMixer < 1 ? `1:${clean(1 / alcoholToMixer)}` : `${clean(alcoholToMixer)}:1`;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  // No percentage max-height: the sheet is exactly as tall as its content, so a short bar does not
  // open a half-screen slab with a flat empty bottom.
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: colors.canvas, paddingHorizontal: 20, paddingTop: 3 },
  dragHandle: { height: 28, marginHorizontal: -20, alignItems: 'center', justifyContent: 'center' },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: colors.line },

  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginTop: 17 },
  headCopy: { flex: 1, marginRight: 12 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 31, lineHeight: 38, letterSpacing: -1.5 },
  caption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, marginTop: 6 },
  close: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },

  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pendingName: { flex: 1, color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 34, letterSpacing: -1.3 },

  modes: { flexDirection: 'row', alignItems: 'center', gap: 24, marginTop: 0, borderBottomWidth: 1, borderBottomColor: colors.line },
  fastColumns: { flex: 1, flexDirection: 'row', gap: 10, paddingTop: 12 }, fastColumn: { flex: 1, minWidth: 0 }, fastLabel: { fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.3, color: colors.muted, marginBottom: 10 }, fastShelf: { gap: 6, paddingBottom: 4 },
  modeTab: { minHeight: 44, borderBottomWidth: 2, borderBottomColor: 'transparent', justifyContent: 'center', marginBottom: -1 }, modeTabOn: { borderBottomColor: colors.ink }, modeTabText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12 }, modeTabTextOn: { color: colors.ink, fontFamily: fonts.bold },
  menuSectionHead: { minHeight: 45, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }, menuHeading: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 12 }, menuHint: { fontFamily: fonts.regular, color: colors.muted, fontSize: 10 }, changeBase: { flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 44, flexShrink: 1 },
  illustratedScroll: { flex: 1 }, illustratedGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 5 }, ingredientCard: { width: '31.2%', minHeight: 136 }, cocktailCard: { width: '48%' },

  menuFrame: { height: 318, overflow: 'hidden' },
  columnEmpty: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 17 },



  input: { height: 64, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 19, marginTop: 24, color: colors.ink, fontFamily: fonts.medium, fontSize: 17 },
  settingsToggle: { minHeight: 54, paddingHorizontal: 4, marginTop: 8, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  settingsToggleTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10.5 },
  settingsToggleMeta: { color: colors.faint, fontFamily: fonts.regular, fontSize: 8.5, marginTop: 3, textTransform: 'capitalize' },
  settingsPanel: { borderRadius: 20, backgroundColor: colors.surface, padding: 14, marginTop: 8, gap: 15 },
  optionBlock: { gap: 8 },
  optionLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.2 },
  optionRow: { flexDirection: 'row', gap: 5 },
  option: { flex: 1, height: 34, borderRadius: 11, backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center' },
  optionOn: { backgroundColor: colors.ink },
  optionText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8.5 },
  optionTextOn: { color: colors.inverse },
  strengthBlock: { gap: 8 },
  strengthHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ratio: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 15, letterSpacing: -.5 },
  slider: { height: 48, justifyContent: 'flex-end' },
  sliderRail: { position: 'absolute', left: 0, right: 0, top: 11, height: 4, borderRadius: 2, backgroundColor: colors.line },
  sliderFill: { position: 'absolute', left: 0, top: 11, height: 4, borderRadius: 2, backgroundColor: colors.ink },
  sliderThumb: { position: 'absolute', top: -3, width: 32, height: 32, marginLeft: -16, borderRadius: 16, backgroundColor: colors.ink, borderWidth: 6, borderColor: colors.surface },
  sliderLabels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sliderLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: .7 },
  sliderHouse: { position: 'absolute', left: '36%', transform: [{ translateX: -16 }] },
  queue: { height: 64, borderRadius: 21, backgroundColor: colors.ink, paddingHorizontal: 20, marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  queueText: { flex: 1, marginRight: 12, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13.5 },
  dimmed: { opacity: .45 },

  success: { minHeight: 290, alignItems: 'center', justifyContent: 'center', paddingTop: 28, paddingBottom: 8 },
  successStage: { width: 112, height: 112, alignItems: 'center', justifyContent: 'center' },
  successHalo: { position: 'absolute', width: 82, height: 82, borderRadius: 41, backgroundColor: colors.ink },
  successRay: { position: 'absolute', top: 48, width: 3, height: 13, borderRadius: 2, backgroundColor: colors.ink, transformOrigin: '1.5px 8px' },
  successTick: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.inverse, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  successName: { maxWidth: 290, color: colors.ink, fontFamily: fonts.medium, fontSize: 27, lineHeight: 33, letterSpacing: -1.2, textAlign: 'center', marginTop: 9 },
  successCaption: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.4, textTransform: 'uppercase', marginTop: 6 },
  successUndo: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10.5, textDecorationLine: 'underline', marginTop: 17 },

  loader: { marginVertical: 90 },
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 },
  emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, marginTop: 13 },
});
