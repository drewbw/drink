import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, Keyboard, KeyboardAvoidingView, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SuccessTick } from '../components/SuccessTick';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SpringPressable } from '../components/Motion';
import { SheetGrip, SmoothModal } from '../components/SmoothModal';
import { MarketLineChart } from '../components/MarketLineChart';
import { PlatinumBadge } from '../components/PlatinumBadge';
import { PriceProductImage as ProductImage } from '../components/PriceProductImage';
import { FlagImage } from '../components/ProfileFlag';
import {
  bestOffer, bottleSize, catalogueOffer, getPriceCatalogue, getPriceMarket, marketPriceSeries, money, savePriceWatch, targetFromInput,
  type MarketProduct, type PricePoint, type MarketSnapshot, type PriceAlertMode, type PriceWatch,
} from '../lib/priceMarket';
import { PLATINUM_FALLBACK_PRICE, usePlatinum } from '../lib/platinum';
import { PRICE_COUNTRIES, setPriceCountry, type PriceCountry } from '../lib/priceMarket';
import { registerPushNotifications } from '../lib/notifications';
import { getPreferences } from '../lib/preferences';
import { stopRing } from '../lib/sounds';
import { previewPriceRing } from '../lib/priceRing';
import { AppAlert } from '../lib/dialogs';
import { FLOATING_HOST, FLOATING_SHEET, SHEET_EDGE, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';
import type { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'PriceMarket'>;
const empty: MarketSnapshot = { products: [], watches: [], enabled: false, suggested: [] };

/** Market semantics for a buyer: a falling price is good news. */
const DOWN = '#0A7D55';
const UP = '#C6403F';
const GUTTER = 20;
const GAP = 12;

const ageLabel = (at: string | null | undefined, now: number) => {
  if (!at) return 'Awaiting first check';
  const hours = Math.max(0, Math.floor((now - Date.parse(at)) / 3600000));
  return hours < 1 ? 'Updated just now' : hours < 24 ? `Updated ${hours}h ago` : `Updated ${Math.floor(hours / 24)}d ago`;
};

export function PriceMarketScreen({ navigation, route }: Props) {
  const insets = useSafeAreaInsets();
  const { platinum } = usePlatinum();
  const unlocked = platinum?.active === true;
  const [snapshot, setSnapshot] = useState<MarketSnapshot>(empty);
  const [catalogue, setCatalogue] = useState<MarketProduct[]>([]);
  const [loading, setLoading] = useState(true), [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(''), [catalogueError, setCatalogueError] = useState('');
  const [catalogueLoading, setCatalogueLoading] = useState(false);
  const [setup, setSetup] = useState(false), [selected, setSelected] = useState<MarketProduct | null>(null);
  const [search, setSearch] = useState(''), [category, setCategory] = useState('All'), [busy, setBusy] = useState(false);
  const mounted = useRef(true), version = useRef(0), catalogueVersion = useRef(0), catalogueCountry = useRef<PriceCountry | null>(null), busyRef = useRef(false), openedProduct = useRef<string | undefined>(undefined);
  const [now, setNow] = useState(Date.now());
  const [success, setSuccess] = useState<MonitorSuccessInfo | null>(null), [successOpen, setSuccessOpen] = useState(false);
  const pendingSuccess = useRef<MonitorSuccessInfo | null>(null);
  const { width } = useWindowDimensions();
  const contentWidth = Math.min(width, 640) - GUTTER * 2;
  const cell = Math.floor(contentWidth / 2);
  const tileWidth = (Math.min(width - SHEET_EDGE * 2, 480) - 48 - 20) / 3;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; version.current++; catalogueVersion.current++; }; }, []);
  const [askCountry, setAskCountry] = useState(false), [savingCountry, setSavingCountry] = useState<PriceCountry | null>(null);
  const chooseCountry = async (country: PriceCountry) => {
    if (savingCountry) return;
    setSavingCountry(country);
    try {
      await setPriceCountry(country);
      if (!mounted.current) return;
      // A catalogue fetch still in flight belongs to the old country: drop it.
      catalogueVersion.current++; catalogueCountry.current = null;
      setAskCountry(false); setCatalogue([]); setCatalogueLoading(false); setLoading(true);
      void load();
    } catch (e) { AppAlert.alert('Could not save', e instanceof Error ? e.message : 'Please try again.'); }
    finally { if (mounted.current) setSavingCountry(null); }
  };
  const load = useCallback(async (refresh = false) => {
    if (busyRef.current) return;
    const ticket = ++version.current;
    if (refresh) setRefreshing(true);
    try {
      const next = await getPriceMarket();
      if (mounted.current && version.current === ticket) {
        setSnapshot(next); setError(''); setNow(Date.now());
        // First visit: ask where they shop before showing any shelves.
        if (next.platinum && next.country_chosen === false) setAskCountry(true);
      }
    } catch (e) { if (mounted.current && version.current === ticket) setError(e instanceof Error ? e.message : 'Could not load the market.'); }
    finally { if (mounted.current && version.current === ticket) { setLoading(false); setRefreshing(false); } }
  }, []);
  useFocusEffect(useCallback(() => {
    if (!unlocked) return;
    void load();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void load(); }, 120000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void load(); });
    return () => { clearInterval(timer); subscription.remove(); version.current++; };
  }, [load, unlocked]));

  // Notifications and the history screen open a bottle here (history or the monitor editor).
  useEffect(() => {
    const id = route.params?.productId;
    const intent = `${id}:${route.params?.editMonitor ? 'edit' : 'history'}:${route.params?.requestKey ?? 0}`;
    if (!unlocked || !id || openedProduct.current === intent) return;
    let active = true;
    const matches = (p: MarketProduct) => p.id === id || p.alias_ids?.includes(id);
    const open = (p: MarketProduct) => { if (active) { openedProduct.current = intent; if (route.params?.editMonitor) { setSelected(p); setSetup(true); } else navigation.navigate('PriceHistory', { productId: p.id }); } };
    const known = [...snapshot.products, ...(snapshot.suggested ?? []), ...catalogue].find(matches);
    if (known) open(known);
    else if (!loading) {
      const catalogueTicket = catalogueVersion.current;
      // Not on this market's shelves: it may be a monitor from the member's other country (its alerts keep
      // coming after a country change), so look there before calling it gone.
      const here: PriceCountry = snapshot.country ?? 'NZ';
      const other: PriceCountry = here === 'AU' ? 'NZ' : 'AU';
      void (async () => {
        const shelf = await getPriceCatalogue(here);
        if (!active) return;
        if (catalogueVersion.current === catalogueTicket) { setCatalogue(shelf); catalogueCountry.current = here; }
        const p = shelf.find(matches) ?? (await getPriceCatalogue(other)).find(matches);
        if (!active) return;
        if (p) open(p); else { openedProduct.current = intent; setError('This bottle is no longer available.'); }
      })().catch(() => { if (active) { openedProduct.current = intent; setError('Could not open this bottle. Please try search.'); } });
    }
    return () => { active = false; };
  }, [route.params?.productId, route.params?.editMonitor, route.params?.requestKey, snapshot.products, snapshot.suggested, snapshot.country, loading, catalogue, navigation, unlocked]);

  const loadCatalogue = async () => {
    const ticket = ++catalogueVersion.current;
    const country = snapshot.country ?? null;
    setCatalogueLoading(true); setCatalogueError('');
    try { const next = await getPriceCatalogue(country ?? undefined); if (mounted.current && catalogueVersion.current === ticket) { setCatalogue(next); catalogueCountry.current = country; setNow(Date.now()); } }
    catch (e) { if (mounted.current && catalogueVersion.current === ticket) setCatalogueError(e instanceof Error ? e.message : 'Could not load drinks.'); }
    finally { if (mounted.current && catalogueVersion.current === ticket) setCatalogueLoading(false); }
  };
  // The add list is the member's current market; reload it if the country changed (e.g. in Settings) since it was fetched.
  const openSetup = () => { setSelected(null); setSearch(''); setCategory('All'); setSetup(true); if (!catalogue.length || catalogueCountry.current !== (snapshot.country ?? null)) void loadCatalogue(); };
  const openEditor = (product: MarketProduct) => { setSelected(product); setSetup(true); };
  const closeSetup = () => { if (!busyRef.current) { setSetup(false); setSelected(null); } };

  const watches = useMemo(() => new Map(snapshot.watches.map((watch) => [watch.product_id, watch])), [snapshot.watches]);
  const monitors = snapshot.products.filter((p) => watches.has(p.id));
  const suggested = snapshot.suggested ?? [];
  const showingSuggestions = !monitors.length;
  const cards = showingSuggestions ? suggested : monitors;
  const triggered = monitors.filter((p) => { const offer = bestOffer(p, now); const target = watches.get(p.id)?.target_cents; return offer && target != null && offer.cents! < target; }).length;

  const categories = useMemo(() => {
    const seen = new Map<string, number>();
    catalogue.forEach((p) => seen.set(p.category, (seen.get(p.category) ?? 0) + 1));
    const order = ['Spirits', 'Beer', 'RTDs', 'Wine'];
    return ['All', ...[...seen.keys()].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))];
  }, [catalogue]);
  const results = useMemo(() => {
    const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return catalogue.filter((p) => (category === 'All' || p.category === category) && terms.every((term) => `${p.name} ${p.category} ${bottleSize(p)}`.toLocaleLowerCase().includes(term)));
  }, [catalogue, search, category]);

  const save = async (product: MarketProduct, target: number, mode: PriceAlertMode) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); version.current++;
    const added = !watches.has(product.id);
    try {
      await savePriceWatch(product.id, { target_cents: target, alerts: true, alert_mode: mode });
      if (!mounted.current) return;
      setSnapshot((current) => ({ ...current, products: current.products.some((p) => p.id === product.id) ? current.products : [product, ...current.products], watches: [...current.watches.filter((w) => w.product_id !== product.id), { product_id: product.id, target_cents: target, alerts: true, alert_mode: mode }] }));
      setSetup(false); setSelected(null);
      // The confirmation sheet rises once the setup sheet has fully gone (see its onDismiss).
      const key = Date.now();
      pendingSuccess.current = { key, added, product, target };
      setTimeout(showPendingSuccess, 900);
      const note = (text: string) => {
        if (pendingSuccess.current?.key === key) pendingSuccess.current = { ...pendingSuccess.current, note: text };
        setSuccess((current) => current?.key === key ? { ...current, note: text } : current);
      };
      const preferences = getPreferences();
      if (!preferences.push_enabled || !preferences.price_drops) note('Turn on price alerts in Settings to get a push.');
      else {
        const device = await registerPushNotifications(true);
        if (mounted.current && !device.registered) note(device.reason ?? 'Enable notifications on this phone to get a push.');
      }
    } catch (e) { if (mounted.current) AppAlert.alert('Could not save monitor', e instanceof Error ? e.message : 'Please try again.'); }
    finally { busyRef.current = false; if (mounted.current) { setBusy(false); void load(); } }
  };
  const showPendingSuccess = () => {
    const next = pendingSuccess.current;
    if (!next || !mounted.current) return;
    pendingSuccess.current = null;
    setSuccess(next); setSuccessOpen(true);
  };
  const remove = async (product: MarketProduct) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); version.current++;
    try {
      await savePriceWatch(product.id, null);
      if (mounted.current) { setSnapshot((current) => ({ ...current, watches: current.watches.filter((w) => w.product_id !== product.id), products: current.products.filter((p) => p.id !== product.id) })); setSetup(false); setSelected(null); }
    } catch (e) { if (mounted.current) AppAlert.alert('Could not remove monitor', e instanceof Error ? e.message : 'Please try again.'); }
    finally { busyRef.current = false; if (mounted.current) { setBusy(false); void load(); } }
  };

  const header = <View style={s.header}>
    <SpringPressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home')} style={s.iconButton}><Ionicons name="arrow-back" size={22} color={colors.ink} /></SpringPressable>
    <View style={s.headerCopy}><Text accessibilityRole="header" style={s.headerTitle}>{platinum && !unlocked ? 'Price market' : 'Market'}</Text></View>
    {unlocked ? <SpringPressable accessibilityRole="button" accessibilityLabel="New price monitor" onPress={openSetup} style={s.iconButton}><Ionicons name="add" size={25} color={colors.ink} /></SpringPressable> : <View style={s.iconButton} />}
  </View>;

  if (platinum && !unlocked) {
    return <SafeAreaView edges={['top', 'bottom']} style={s.screen}>
      {header}
      <View style={s.locked}>
        <View style={s.lockMark}><PlatinumBadge size={34} /></View>
        <Text style={s.lockEyebrow}>DRINK2 PLATINUM</Text>
        <Text style={s.lockTitle}>Never overpay for a bottle</Text>
        <Text style={s.lockMessage}>Track bottle prices across New Zealand and Australian stores and get a push the moment one drops below your price.</Text>
        <SpringPressable accessibilityRole="button" onPress={() => navigation.navigate('Platinum')} containerStyle={{ alignSelf: 'stretch' }} style={s.lockButton}>
          <Text style={s.lockButtonText}>Become a Platinum member</Text>
        </SpringPressable>
        <Text style={s.lockPrice}>{PLATINUM_FALLBACK_PRICE} a month · cancel anytime</Text>
      </View>
    </SafeAreaView>;
  }

  return <SafeAreaView edges={['top', 'bottom']} style={s.screen}>
    {header}
    <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.ink} />}>
      {error ? <SpringPressable accessibilityRole="button" onPress={() => void load(true)} style={s.error}><Ionicons name="alert-circle-outline" size={18} color={colors.ink} /><Text style={s.errorText}>{error} Tap to retry.</Text></SpringPressable> : null}

      {loading || platinum === null ? <View style={s.loadingBox}><ActivityIndicator color={colors.ink} /></View> : <>
        <Animated.View entering={FadeIn.duration(320)} style={s.intro}>
          <Text accessibilityRole="header" style={s.introTitle}>{showingSuggestions ? 'Popular bottles' : 'Watchlist'}</Text>
          <Text style={s.introSub}>{showingSuggestions
            ? `${PRICE_COUNTRIES[snapshot.country ?? 'NZ'].name} · tap a bottle to set an alert`
            : `${monitors.length} ${monitors.length === 1 ? 'bottle' : 'bottles'}${triggered ? ` · ${triggered} below your price` : ''}`}</Text>
        </Animated.View>

        <View style={s.grid}>
          {cards.map((product, index) => <Animated.View key={product.id} entering={FadeIn.delay(60 + index * 50).duration(360)}
            style={[s.cell, index % 2 === 0 && s.cellLeft, index >= 2 && s.cellBelow, { width: '50%' }]}>
            <StockCard
              product={product}
              watch={watches.get(product.id)}
              suggested={showingSuggestions}
              now={now}
              onPress={() => showingSuggestions ? openEditor(product) : navigation.navigate('PriceHistory', { productId: product.id })}
              onLongPress={() => openEditor(product)}
            />
          </Animated.View>)}
        </View>

        <SpringPressable accessibilityRole="button" accessibilityLabel="Add a bottle to monitor" onPress={openSetup} scaleTo={.97} style={s.add}>
          <Ionicons name="add" size={18} color={colors.ink} />
          <Text style={s.addText}>{showingSuggestions ? 'Choose another bottle' : 'Add a bottle'}</Text>
        </SpringPressable>

        <Text style={s.footnote}>Shelf prices from {PRICE_COUNTRIES[snapshot.country ?? 'NZ'].stores}, checked daily.</Text>
      </>}
    </ScrollView>

    <SmoothModal visible={setup} onRequestClose={() => selected ? setSelected(null) : closeSetup()} onDismiss={showPendingSuccess} transparent motion="sheet"><KeyboardAvoidingView style={s.scrim} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><View style={[s.sheet, { marginBottom: sheetGap(insets.bottom) }]}>
      <View style={s.grabber} />
      {selected ? <MonitorEditor key={selected.id} product={snapshot.products.find((p) => p.id === selected.id) ?? selected} watch={watches.get(selected.id)} busy={busy} now={now} onBack={() => { setSelected(null); if (!catalogue.length) void loadCatalogue(); }} onClose={closeSetup} onSave={(target, mode) => void save(selected, target, mode)} onRemove={() => void remove(selected)} /> : <>
        <View style={s.sheetHeader}>
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={s.sheetTitle}>New price monitor</Text>
            <Text style={s.sheetSub}>Pick a bottle to watch</Text>
          </View>
          <SpringPressable accessibilityRole="button" accessibilityLabel="Close" onPress={closeSetup} style={s.closeButton}><Ionicons name="close" size={20} color={colors.ink} /></SpringPressable>
        </View>
        <View style={s.search}><Ionicons name="search" size={18} color={colors.muted} /><TextInput accessibilityLabel="Search drinks" placeholder="Search bottles" placeholderTextColor={colors.faint} value={search} onChangeText={setSearch} autoCorrect={false} style={s.searchInput} returnKeyType="search" />{search ? <SpringPressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')} style={s.clear}><Ionicons name="close-circle" size={18} color={colors.faint} /></SpringPressable> : null}</View>
        {categories.length > 2 ? <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.chips} style={s.chipScroll}>
          {categories.map((value) => <SpringPressable key={value} accessibilityRole="tab" accessibilityState={{ selected: category === value }} onPress={() => setCategory(value)} style={[s.chip, category === value && s.chipOn]}>
            <Text style={[s.chipText, category === value && s.chipTextOn]}>{value === 'All' ? 'Most popular' : value}</Text>
          </SpringPressable>)}
        </ScrollView> : null}
        {catalogueLoading ? <ActivityIndicator color={colors.ink} style={{ padding: 40 }} /> : catalogueError ? <SpringPressable accessibilityRole="button" onPress={() => void loadCatalogue()} style={s.error}><Text style={s.errorText}>{catalogueError} Tap to retry.</Text></SpringPressable>
          : <FlatList
            data={results}
            key="grid3"
            numColumns={3}
            keyExtractor={(p) => p.id}
            style={s.results}
            columnWrapperStyle={s.tileRow}
            contentContainerStyle={s.tileContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            initialNumToRender={15}
            maxToRenderPerBatch={15}
            windowSize={7}
            renderItem={({ item }) => <BottleTile product={item} width={tileWidth} monitored={watches.has(item.id)} now={now} onPress={() => { Keyboard.dismiss(); setSelected(item); }} />}
            ListEmptyComponent={<Text style={s.noResults}>No bottles found.</Text>}
          />}
      </>}
    </View></KeyboardAvoidingView></SmoothModal>

    <SmoothModal visible={askCountry} onRequestClose={() => navigation.canGoBack() ? navigation.goBack() : setAskCountry(false)} transparent motion="sheet" dragToDismiss={false}>
      <View style={s.scrim}>
        <View style={[s.countrySheet, { marginBottom: sheetGap(insets.bottom) }]}>
          <SheetGrip style={s.grabber} />
          <Text accessibilityRole="header" style={s.countryTitle}>Where do you shop?</Text>
          <Text style={s.countryBody}>We’ll track prices at the stores in your country. You can change this any time in Settings.</Text>
          {(['NZ', 'AU'] as const).map((code, index) => <Animated.View key={code} entering={FadeInDown.delay(80 + index * 70).duration(380)}>
            <SpringPressable accessibilityRole="button" accessibilityLabel={PRICE_COUNTRIES[code].name} disabled={savingCountry !== null} onPress={() => void chooseCountry(code)} scaleTo={.97} style={s.countryOption}>
              <FlagImage code={code} height={26} />
              <View style={{ flex: 1 }}>
                <Text style={s.countryName}>{PRICE_COUNTRIES[code].name}</Text>
                <Text numberOfLines={2} style={s.countryStores}>{PRICE_COUNTRIES[code].stores}</Text>
              </View>
              {savingCountry === code ? <ActivityIndicator color={colors.ink} /> : <Ionicons name="chevron-forward" size={18} color={colors.faint} />}
            </SpringPressable>
          </Animated.View>)}
        </View>
      </View>
    </SmoothModal>

    <SmoothModal visible={successOpen && !!success} onRequestClose={() => setSuccessOpen(false)} onDismiss={() => setSuccess(null)} transparent motion="sheet">
      <View style={s.scrim}>
        <Pressable accessibilityLabel="Dismiss" onPress={() => setSuccessOpen(false)} style={StyleSheet.absoluteFill} />
        {success ? <MonitorSuccessSheet key={success.key} info={success} onDone={() => setSuccessOpen(false)} /> : null}
      </View>
    </SmoothModal>
  </SafeAreaView>;
}

type MonitorSuccessInfo = { key: number; added: boolean; product: MarketProduct; target: number; note?: string };

/** The confirmation sheet after saving a monitor: the app's drawn-on check and what we are watching for. */
function MonitorSuccessSheet({ info, onDone }: { info: MonitorSuccessInfo; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const copy = useSharedValue(0);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    copy.value = withDelay(420, withTiming(1, { duration: 440, easing: Easing.bezier(.22, 1, .36, 1) }));
  }, [copy]);
  useEffect(() => {
    // Closes itself; a late push-permission note gets more reading time.
    const timer = setTimeout(() => done.current(), info.note ? 5200 : 3400);
    return () => clearTimeout(timer);
  }, [info.note]);
  const text = useAnimatedStyle(() => ({ opacity: copy.value, transform: [{ translateY: 10 * (1 - copy.value) }] }));
  return <View style={[s.successSheet, { marginBottom: sheetGap(insets.bottom) }]}>
    <SheetGrip style={s.grabber} />
    <View accessibilityLiveRegion="polite" style={s.successInner}>
      <SuccessTick size={78} delay={260} color={colors.ink} tickColor={colors.inverse} haptic />
      <Animated.View style={[s.successCopy, text]}>
        <Text style={s.successTitle}>{info.added ? 'Monitor added' : 'Monitor saved'}</Text>
        <Text style={s.successBody}>We’ll send you a push the moment it drops below {money(info.target)}.</Text>
        <View style={s.successChip}>
          <View style={s.successThumb}><ProductImage product={info.product} size={34} /></View>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={s.successName}>{info.product.name}</Text>
            <Text style={s.successMeta}>{bottleSize(info.product)} · checked daily</Text>
          </View>
          <View style={s.successTarget}><Text style={s.successTargetLabel}>UNDER</Text><Text style={s.successTargetValue}>{money(info.target)}</Text></View>
        </View>
        {info.note ? <Text style={s.successNote}>{info.note}</Text> : null}
        <SpringPressable accessibilityRole="button" onPress={onDone} containerStyle={{ alignSelf: 'stretch' }} style={[s.primary, { marginTop: 22 }]}>
          <Text style={s.primaryText}>Done</Text>
        </SpringPressable>
      </Animated.View>
    </View>
  </View>;
}

/** The lowest recorded shelf price over time, carried in from before the window so the line starts at its edge. */
function chartSeries(product: MarketProduct, now: number, ms: number): PricePoint[] {
  // A day's checks land seconds apart; fold each batch into its settled lowest price so the line never spikes.
  let all = marketPriceSeries(product, now).reduce<PricePoint[]>((out, p) => {
    const prev = out.at(-1);
    if (prev && !p.breakBefore && Date.parse(p.at) - Date.parse(prev.at) < 2 * 3600000) out[out.length - 1] = { ...p, breakBefore: prev.breakBefore };
    else out.push(p);
    return out;
  }, []);
  if (!all.length) {
    const seen = catalogueOffer(product, now).offer;
    all = seen?.checked_at && seen.cents ? [{ at: seen.checked_at, cents: seen.cents }] : [];
  }
  if (!Number.isFinite(ms) || !all.length) return all;
  const start = now - ms;
  const inside = all.filter((p) => Date.parse(p.at) >= start);
  const before = [...all].reverse().find((p) => Date.parse(p.at) < start);
  if (!before) return inside;
  const carry = { at: new Date(start).toISOString(), cents: before.cents };
  return inside.length ? [carry, { ...inside[0], breakBefore: false }, ...inside.slice(1)] : [carry, { at: new Date(now).toISOString(), cents: before.cents }];
}

const toneFor = (cents: number) => cents < 0 ? DOWN : cents > 0 ? UP : colors.ink;

/** One cell of the market grid: the bottle, its price, how it has moved, and a hairline of its history. */
function StockCard({ product, watch, suggested, now, onPress, onLongPress }: { product: MarketProduct; watch?: PriceWatch; suggested: boolean; now: number; onPress: () => void; onLongPress: () => void }) {
  const live = bestOffer(product, now);
  const shown = live ?? catalogueOffer(product, now).offer;
  const series = useMemo(() => chartSeries(product, now, Number.POSITIVE_INFINITY), [product, now]);
  const change = series.length > 1 ? series.at(-1)!.cents - series[0].cents : 0;
  const percent = change ? Math.abs(change) / series[0].cents * 100 : 0;
  const tone = toneFor(change);
  const target = watch?.target_cents ?? null;
  const below = !!live && target != null && live.cents! < target;
  return <SpringPressable
    accessibilityRole="button"
    accessibilityLabel={`${product.name}, ${money(shown?.cents ?? null)}${change ? `, ${change < 0 ? 'down' : 'up'} ${percent.toFixed(1)} percent` : ''}${target != null ? `, alert below ${money(target)}` : ''}`}
    accessibilityHint={suggested ? 'Set a price alert' : 'Open price history. Long press to edit the alert'}
    onPress={onPress}
    onLongPress={onLongPress}
    scaleTo={.97}
    style={s.stock}
  >
    <View style={s.stockArt}><ProductImage product={product} size={58} /></View>
    <Text numberOfLines={2} style={s.stockName}>{product.name.replace(/\s+\d+(\.\d+)?\s?(ml|l|L)$/i, '')}</Text>
    <Text numberOfLines={1} style={s.stockSize}>{bottleSize(product)}</Text>
    <Text adjustsFontSizeToFit numberOfLines={1} style={[s.stockPrice, below && { color: DOWN }]}>{money(shown?.cents ?? null)}</Text>
    <View style={s.stockStats}>
      <Text style={[s.stockChange, { color: change ? tone : colors.faint }]}>{change ? `${change < 0 ? '▼' : '▲'} ${percent.toFixed(1)}%` : 'No change'}</Text>
      {target != null ? <Text numberOfLines={1} style={[s.stockAlert, below && { color: DOWN }]}>{below ? 'Below alert' : `Alert ${money(target)}`}</Text> : null}
    </View>
    <View style={s.stockChart}><MarketLineChart compact bleed points={series} height={30} color={change ? tone : colors.faint} animateKey={product.id} /></View>
  </SpringPressable>;
}

function BottleTile({ product, width, monitored, now, onPress }: { product: MarketProduct; width: number; monitored: boolean; now: number; onPress: () => void }) {
  const { offer } = catalogueOffer(product, now);
  return <SpringPressable accessibilityRole="button" accessibilityLabel={`${product.name}, ${money(offer?.cents ?? null)}`} onPress={onPress} scaleTo={.95} containerStyle={{ width }} style={s.tile}>
    <View style={s.tileImage}>
      <ProductImage product={product} size={Math.min(76, width - 24)} />
      {monitored ? <View style={s.tileCheck}><Ionicons name="checkmark" size={11} color="#fff" /></View> : null}
    </View>
    <Text numberOfLines={2} style={s.tileName}>{product.name}</Text>
    <Text style={s.tilePrice}>{money(offer?.cents ?? null)}</Text>
  </SpringPressable>;
}

function MonitorEditor({ product, watch, busy, now, onBack, onClose, onSave, onRemove }: { product: MarketProduct; watch?: PriceWatch; busy: boolean; now: number; onBack: () => void; onClose: () => void; onSave: (target: number, mode: PriceAlertMode) => void; onRemove: () => void }) {
  const [target, setTarget] = useState(watch?.target_cents != null ? (watch.target_cents / 100).toFixed(2) : '');
  const [mode, setMode] = useState<PriceAlertMode>(watch?.alert_mode ?? 'notification');
  // The ringtone preview stops when the editor closes.
  useEffect(() => stopRing, []);
  const [validation, setValidation] = useState('');
  const offer = bestOffer(product, now), lastSeen = catalogueOffer(product, now).offer, listed = offer?.cents ?? lastSeen?.cents ?? null;
  const suggestions = listed ? [0.95, 0.9, 0.85].map((f) => Math.floor(listed * f / 100) * 100 - 1).filter((v, i, a) => v >= 100 && a.indexOf(v) === i) : [];
  const save = () => { try { const cents = targetFromInput(target); if (cents == null) throw new Error('Enter the price you want to be alerted below.'); setValidation(''); onSave(cents, mode); } catch (e) { setValidation((e as Error).message); } };
  const openRetailer = async () => { const url = bestOffer(product, now)?.url ?? product.offers[0]?.url; if (!url) return; try { if (new URL(url).protocol !== 'https:') throw new Error(); await Linking.openURL(url); } catch { AppAlert.alert('Could not open retailer', 'Please try again.'); } };
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.editor} showsVerticalScrollIndicator={false}>
    <View style={s.sheetHeader}>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Back to bottles" disabled={busy} onPress={onBack} style={s.closeButton}><Ionicons name="arrow-back" size={19} color={colors.ink} /></SpringPressable>
      <Text accessibilityRole="header" style={[s.sheetTitle, { flex: 1, textAlign: 'center' }]}>{watch ? 'Edit monitor' : 'Price monitor'}</Text>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Close" disabled={busy} onPress={onClose} style={s.closeButton}><Ionicons name="close" size={20} color={colors.ink} /></SpringPressable>
    </View>
    <View style={s.identity}>
      <View style={s.identityImage}><ProductImage product={product} size={120} /></View>
      <Text style={s.drinkTitle}>{product.name}</Text>
      <Text style={s.drinkMeta}>{bottleSize(product)} · {offer ? `Lowest today ${money(listed)}` : listed != null ? `Last seen ${money(listed)}` : 'Price update pending'}</Text>
    </View>
    <Text style={s.rule}>Alert me when it drops below</Text>
    <View style={s.targetField}><Text style={s.currency}>NZ$</Text><TextInput accessibilityLabel="Alert below price in New Zealand dollars" placeholder="0.00" placeholderTextColor={colors.faint} value={target} onChangeText={(value) => { setTarget(value); if (validation) setValidation(''); }} keyboardType="decimal-pad" maxLength={7} editable={!busy} style={s.targetInput} /></View>
    {suggestions.length ? <View style={s.quickRow}>{suggestions.map((cents) => <SpringPressable key={cents} accessibilityRole="button" accessibilityLabel={`Alert below ${money(cents)}`} disabled={busy} onPress={() => { setTarget((cents / 100).toFixed(2)); setValidation(''); }} style={[s.quick, target === (cents / 100).toFixed(2) && s.quickOn]}><Text style={[s.quickText, target === (cents / 100).toFixed(2) && s.quickTextOn]}>{money(cents)}</Text></SpringPressable>)}</View> : null}
    {validation ? <Text accessibilityRole="alert" style={s.validation}>{validation}</Text> : null}
    <Text style={[s.rule, { marginTop: 26, marginBottom: 12 }]}>Alert me with</Text>
    <View accessibilityRole="radiogroup" style={s.modeRow}>{(['notification', 'ringtone'] as const).map((value) => <SpringPressable key={value} accessibilityRole="radio" accessibilityState={{ checked: mode === value, disabled: busy }} accessibilityLabel={value === 'ringtone' ? 'Ringtone' : 'Notification'} disabled={busy} containerStyle={{ flex: 1 }} style={[s.mode, mode === value && s.modeSelected]} onPress={() => { setMode(value); if (value === 'ringtone') previewPriceRing(); else stopRing(); }}><Ionicons name={value === 'ringtone' ? 'volume-high-outline' : 'notifications-outline'} size={20} color={mode === value ? colors.inverse : colors.muted} /><Text style={[s.modeText, mode === value && { color: colors.inverse }]}>{value === 'ringtone' ? 'Ringtone' : 'Notification'}</Text></SpringPressable>)}</View>
    <SpringPressable accessibilityRole="button" onPress={save} disabled={busy} style={[s.primary, { marginTop: 28 }, busy && { opacity: .5 }]}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>{watch ? 'Save monitor' : 'Start monitoring'}</Text>}</SpringPressable>
    {watch ? <SpringPressable accessibilityRole="button" disabled={busy} onPress={onRemove} style={s.textButton}><Text style={s.removeText}>Remove monitor</Text></SpringPressable> : null}
    {product.offers.length ? <SpringPressable accessibilityRole="link" onPress={() => void openRetailer()} style={s.textButton}><Text style={s.link}>View at retailer</Text><Ionicons name="open-outline" size={14} color={colors.muted} /></SpringPressable> : null}
  </ScrollView>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 0, paddingBottom: 4 },
  headerCopy: { flex: 1, alignItems: 'center' },
  headerTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 16, letterSpacing: -.3 },
  content: { paddingHorizontal: GUTTER, paddingBottom: 44, width: '100%', maxWidth: 640, alignSelf: 'center' },
  successTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 21, letterSpacing: -.6 },
  successBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 20, textAlign: 'center', marginTop: 6, maxWidth: 280 },
  successNote: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 14 },
  countrySheet: { ...FLOATING_SHEET, backgroundColor: colors.canvas, paddingHorizontal: 24, paddingTop: 10, paddingBottom: 14 },
  countryTitle: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 26, letterSpacing: -.9, marginTop: 4 },
  countryBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 20, marginTop: 6, marginBottom: 18 },
  countryOption: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 76, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingHorizontal: 16, marginBottom: 10 },
  countryName: { color: colors.ink, fontFamily: fonts.bold, fontSize: 16, letterSpacing: -.3 },
  countryStores: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, marginTop: 2 },
  successSheet: { ...FLOATING_SHEET, backgroundColor: colors.canvas, paddingHorizontal: 24, paddingTop: 10, paddingBottom: 10 },
  successInner: { alignItems: 'center', paddingTop: 14, paddingBottom: 12 },
  successCopy: { alignItems: 'center', alignSelf: 'stretch', marginTop: 20 },
  successChip: { flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch', borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, padding: 12, marginTop: 22 },
  successThumb: { width: 46, height: 46, borderRadius: 13, backgroundColor: '#FFFFFF', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  successName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, letterSpacing: -.2 },
  successMeta: { color: colors.muted, fontFamily: fonts.medium, fontSize: 11.5, marginTop: 2 },
  successTarget: { alignItems: 'flex-end' },
  successTargetLabel: { color: colors.faint, fontFamily: fonts.bold, fontSize: 9, letterSpacing: 1.2 },
  successTargetValue: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 16, letterSpacing: -.5, marginTop: 1, fontVariant: ['tabular-nums'] },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  intro: { paddingTop: 6, paddingBottom: 18 },
  introTitle: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 26, letterSpacing: -.9 },
  introSub: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13, marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  cell: { borderColor: colors.line },
  cellLeft: { borderRightWidth: StyleSheet.hairlineWidth },
  cellBelow: { borderTopWidth: StyleSheet.hairlineWidth },
  stock: { paddingTop: 20, paddingBottom: 16, paddingHorizontal: 16, overflow: 'hidden' },
  stockArt: { width: 58, height: 58, alignItems: 'flex-start', justifyContent: 'center', marginBottom: 16 },
  stockName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14.5, lineHeight: 19, letterSpacing: -.3, minHeight: 38 },
  stockSize: { color: colors.faint, fontFamily: fonts.medium, fontSize: 12, marginTop: 3 },
  stockPrice: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 23, letterSpacing: -1, marginTop: 16, fontVariant: ['tabular-nums'] },
  stockStats: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3, minHeight: 17 },
  stockChange: { fontFamily: fonts.bold, fontSize: 12, fontVariant: ['tabular-nums'] },
  stockAlert: { flexShrink: 1, color: colors.muted, fontFamily: fonts.medium, fontSize: 12, fontVariant: ['tabular-nums'] },
  stockChart: { marginTop: 14, marginHorizontal: -16, marginBottom: -16 },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 56, marginTop: 6 },
  addText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 },
  footnote: { color: colors.faint, fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 17, textAlign: 'center', paddingHorizontal: 24 },
  loadingBox: { paddingVertical: 80, alignItems: 'center' },
  error: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, backgroundColor: colors.surface, marginVertical: 10 },
  errorText: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19 },
  locked: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingBottom: 60 },
  lockMark: { width: 72, height: 72, borderRadius: 24, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  lockEyebrow: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 1.8, marginTop: 22 },
  lockTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 22, letterSpacing: -.6, marginTop: 8, textAlign: 'center' },
  lockMessage: { maxWidth: 300, color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 8 },
  lockButton: { minHeight: 56, borderRadius: 999, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 28 },
  lockButtonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 15 },
  lockPrice: { color: colors.faint, fontFamily: fonts.medium, fontSize: 11, marginTop: 12 },
  scrim: { ...FLOATING_HOST, backgroundColor: colors.scrim },
  sheet: { ...FLOATING_SHEET, overflow: 'hidden', backgroundColor: colors.canvas, paddingHorizontal: 24, paddingTop: 10, height: '86%' },
  grabber: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: colors.line, marginBottom: 14 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 },
  sheetTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 19, letterSpacing: -.4 },
  sheetSub: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12.5, marginTop: 1 },
  closeButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 16, paddingLeft: 14 },
  searchInput: { flex: 1, minHeight: 50, paddingHorizontal: 10, color: colors.ink, fontFamily: fonts.medium, fontSize: 15 },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  chipScroll: { flexGrow: 0, marginHorizontal: -24, marginTop: 12 },
  chips: { gap: 8, paddingHorizontal: 24, paddingBottom: 4 },
  chip: { minHeight: 34, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingHorizontal: 14, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12.5 },
  chipTextOn: { color: colors.inverse },
  results: { flex: 1, marginTop: 12 },
  tileContent: { paddingBottom: 24 },
  tileRow: { gap: 10, marginBottom: 10 },
  tile: { borderRadius: 18, backgroundColor: colors.canvas, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, padding: 8, paddingBottom: 10 },
  tileImage: { height: 88, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', marginBottom: 6 },
  tileCheck: { position: 'absolute', top: 0, right: 0, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  tileName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11.5, lineHeight: 15, minHeight: 30 },
  tilePrice: { color: colors.muted, fontFamily: fonts.bold, fontSize: 12, marginTop: 4 },
  noResults: { paddingVertical: 36, textAlign: 'center', fontFamily: fonts.medium, fontSize: 14, color: colors.muted },
  editor: { paddingBottom: 28 },
  identity: { alignItems: 'center', paddingBottom: 26, gap: 6 },
  identityImage: { width: 150, height: 150, borderRadius: 30, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', marginBottom: 8 },
  drinkTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 21, lineHeight: 27, letterSpacing: -.6, textAlign: 'center' },
  drinkMeta: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13, textAlign: 'center' },
  rule: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, letterSpacing: -.2 },
  targetField: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1.5, borderBottomColor: colors.ink, marginTop: 6 },
  currency: { color: colors.muted, fontSize: 18, fontFamily: fonts.semibold, marginRight: 8 },
  targetInput: { flex: 1, minHeight: 64, color: colors.ink, fontSize: 36, fontFamily: fonts.bold, letterSpacing: -1.2, paddingVertical: 6 },
  quickRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  quick: { minHeight: 34, borderRadius: 999, backgroundColor: colors.surface, paddingHorizontal: 12, justifyContent: 'center' },
  quickOn: { backgroundColor: colors.ink },
  quickText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12.5 },
  quickTextOn: { color: colors.inverse },
  validation: { color: '#AD342E', fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, marginTop: 10 },
  modeRow: { flexDirection: 'row', gap: 10 },
  mode: { minHeight: 62, borderRadius: 16, backgroundColor: colors.surface, justifyContent: 'center', alignItems: 'center', gap: 4, padding: 10 },
  modeSelected: { backgroundColor: colors.ink },
  modeText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 13 },
  primary: { backgroundColor: colors.ink, borderRadius: 999, minHeight: 56, paddingHorizontal: 24, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10 },
  primaryText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 15 },
  textButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  removeText: { color: '#C6403F', fontFamily: fonts.semibold, fontSize: 13.5 },
  link: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13 },
});
