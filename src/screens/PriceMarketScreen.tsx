import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, Keyboard, KeyboardAvoidingView, Linking, Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { PriceProductImage as ProductImage } from '../components/PriceProductImage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SpringPressable } from '../components/Motion';
import { SmoothModal } from '../components/SmoothModal';
import { MarketSparkline } from '../components/MarketSparkline';
import { marketColors as c } from '../components/PriceChart';
import { bestOffer, catalogueOffer, getPriceCatalogue, getPriceMarket, money, bottleSize, priceMovement, savePriceWatch, targetFromInput, type MarketProduct, type MarketSnapshot, type PriceAlertMode, type PriceWatch } from '../lib/priceMarket';
import { registerPushNotifications } from '../lib/notifications';
import { getPreferences } from '../lib/preferences';
import { playSound } from '../lib/sounds';
import { AppAlert } from '../lib/dialogs';
import { fonts } from '../theme';
import type { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'PriceMarket'>;
const empty: MarketSnapshot = { products: [], watches: [], enabled: false };

export function PriceMarketScreen({ navigation, route }: Props) {
  const [snapshot, setSnapshot] = useState<MarketSnapshot>(empty);
  const [catalogue, setCatalogue] = useState<MarketProduct[]>([]);
  const [loading, setLoading] = useState(true), [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(''), [catalogueError, setCatalogueError] = useState('');
  const [catalogueLoading, setCatalogueLoading] = useState(false);
  const [setup, setSetup] = useState(false), [selected, setSelected] = useState<MarketProduct | null>(null);
  const [search, setSearch] = useState(''), [busy, setBusy] = useState(false);
  const mounted = useRef(true), version = useRef(0), catalogueVersion = useRef(0), busyRef = useRef(false), openedProduct = useRef<string | undefined>(undefined);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; version.current++; catalogueVersion.current++; }; }, []);
  const load = useCallback(async (refresh = false) => {
    if (busyRef.current) return;
    const ticket = ++version.current;
    if (refresh) setRefreshing(true);
    try {
      const next = await getPriceMarket();
      if (mounted.current && version.current === ticket) { setSnapshot(next); setError(''); setNow(Date.now()); }
    } catch (e) { if (mounted.current && version.current === ticket) setError(e instanceof Error ? e.message : 'Could not load monitors.'); }
    finally { if (mounted.current && version.current === ticket) { setLoading(false); setRefreshing(false); } }
  }, []);
  useFocusEffect(useCallback(() => {
    void load();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void load(); }, 60000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void load(); });
    return () => { clearInterval(timer); subscription.remove(); version.current++; };
  }, [load]));
  useEffect(() => {
    const id = route.params?.productId;
    const intent = `${id}:${route.params?.editMonitor ? 'edit' : 'history'}:${route.params?.requestKey ?? 0}`;
    if (!id || openedProduct.current === intent) return;
    let active = true;
    const matches = (p: MarketProduct) => p.id === id || p.alias_ids?.includes(id);
    const open = (p: MarketProduct) => { if (active) { openedProduct.current = intent; if (route.params?.editMonitor) { setSelected(p); setSetup(true); } else navigation.navigate('PriceHistory', { productId: p.id }); } };
    const known = [...snapshot.products, ...catalogue].find(matches);
    if (known) open(known);
    else if (!loading) {
      void getPriceCatalogue().then((products) => { if (!active) return; setCatalogue(products); const p = products.find(matches); if (p) open(p); else { openedProduct.current = intent; setError('This bottle is no longer available.'); } }).catch(() => { if (active) { openedProduct.current = intent; setError('Could not open this bottle. Please try search.'); } });
    }
    return () => { active = false; };
  }, [route.params?.productId, route.params?.editMonitor, route.params?.requestKey, snapshot.products, loading, catalogue, navigation]);
  const loadCatalogue = async () => {
    const ticket = ++catalogueVersion.current;
    setCatalogueLoading(true); setCatalogueError('');
    try { const next = await getPriceCatalogue(); if (mounted.current && catalogueVersion.current === ticket) { setCatalogue(next); setNow(Date.now()); } }
    catch (e) { if (mounted.current && catalogueVersion.current === ticket) setCatalogueError(e instanceof Error ? e.message : 'Could not load drinks.'); }
    finally { if (mounted.current && catalogueVersion.current === ticket) setCatalogueLoading(false); }
  };
  const openSetup = () => { setSelected(null); setSearch(''); setSetup(true); void loadCatalogue(); };
  const closeSetup = () => { if (!busyRef.current) { setSetup(false); setSelected(null); } };
  const watches = useMemo(() => new Map(snapshot.watches.map((watch) => [watch.product_id, watch])), [snapshot.watches]);
  const monitors = snapshot.products.filter((p) => watches.has(p.id));
  const results = useMemo(() => {
    const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return catalogue.filter((p) => terms.every((term) => `${p.name} ${p.category} ${bottleSize(p)}`.toLocaleLowerCase().includes(term)));
  }, [catalogue, search]);
  const save = async (product: MarketProduct, target: number, mode: PriceAlertMode) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); version.current++;
    try {
      await savePriceWatch(product.id, { target_cents: target, alerts: true, alert_mode: mode });
      if (!mounted.current) return;
      setSnapshot((current) => ({ ...current, products: current.products.some((p) => p.id === product.id) ? current.products : [...current.products, product], watches: [...current.watches.filter((w) => w.product_id !== product.id), { product_id: product.id, target_cents: target, alerts: true, alert_mode: mode }] }));
      setSetup(false); setSelected(null);
      const preferences = getPreferences();
      if (!preferences.push_enabled || !preferences.price_drops) AppAlert.alert('Monitor saved', 'Enable price alerts in Settings to receive notifications.');
      else {
        const device = await registerPushNotifications(true);
        if (mounted.current && !device.registered) AppAlert.alert('Monitor saved', device.reason ?? 'Enable notifications on this phone.');
      }
    } catch (e) { if (mounted.current) AppAlert.alert('Could not save monitor', e instanceof Error ? e.message : 'Please try again.'); }
    finally { busyRef.current = false; if (mounted.current) { setBusy(false); void load(); } }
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
  return <SafeAreaView edges={['top', 'bottom']} style={s.screen}>
    <View style={s.header}><SpringPressable accessibilityRole="button" accessibilityLabel="Back to home" onPress={() => navigation.navigate('Home')} style={s.iconButton}><Ionicons name="arrow-back" size={23} color={c.ink} /></SpringPressable><Text accessibilityRole="header" style={s.headerTitle}>Price monitors</Text><View style={s.iconButton} /></View>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content, !monitors.length && s.emptyContent]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={c.green} />}>
      {error ? <SpringPressable accessibilityRole="button" onPress={() => void load(true)} style={s.error}><Text style={s.errorText}>{error} Tap to retry.</Text></SpringPressable> : null}
      {loading ? <ActivityIndicator color={c.green} style={{ padding: 40 }} /> : error && !monitors.length ? null : !monitors.length ? <View style={s.empty}><Ionicons name="cash-outline" size={38} color={c.green} /><Text style={s.emptyTitle}>No monitors yet.</Text><SpringPressable accessibilityRole="button" accessibilityLabel="Set up price monitor" onPress={openSetup} style={s.primary}><Ionicons name="add" color="#fff" size={19} /><Text style={s.primaryText}>Set up price monitor</Text></SpringPressable></View> : <>
        {monitors.map((product) => <MonitorRow key={product.id} product={product} watch={watches.get(product.id)!} now={now} onPress={() => navigation.navigate('PriceHistory', { productId: product.id })} />)}
        <SpringPressable accessibilityRole="button" accessibilityLabel="Set up price monitor" onPress={openSetup} containerStyle={s.addMonitorContainer} style={[s.primary, s.addMonitor]}><Ionicons name="add" color="#fff" size={19} /><Text style={s.primaryText}>Set up price monitor</Text></SpringPressable>
      </>}
    </ScrollView>
    <SmoothModal visible={setup} onRequestClose={() => selected ? setSelected(null) : closeSetup()} transparent motion="sheet"><KeyboardAvoidingView style={s.scrim} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><SafeAreaView edges={['bottom']} style={s.sheet}>
      {selected ? <MonitorEditor key={selected.id} product={snapshot.products.find((p) => p.id === selected.id) ?? selected} watch={watches.get(selected.id)} busy={busy} now={now} onBack={() => { setSelected(null); if (!catalogue.length) void loadCatalogue(); }} onClose={closeSetup} onSave={(target, mode) => void save(selected, target, mode)} onRemove={() => void remove(selected)} /> : <>
        <View style={s.sheetHeader}><Text accessibilityRole="header" style={s.sheetTitle}>Set up price monitor</Text><SpringPressable accessibilityRole="button" accessibilityLabel="Close setup" onPress={closeSetup} style={s.iconButton}><Ionicons name="close" size={23} color={c.ink} /></SpringPressable></View>
        <View style={s.search}><Ionicons name="search-outline" size={20} color={c.muted} /><TextInput autoFocus accessibilityLabel="Search alcohol products" placeholder="Search drinks" placeholderTextColor={c.muted} value={search} onChangeText={setSearch} autoCorrect={false} style={s.searchInput} returnKeyType="search" />{search ? <SpringPressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')} style={s.iconButton}><Ionicons name="close" size={18} color={c.muted} /></SpringPressable> : null}</View>
        {catalogueLoading ? <ActivityIndicator color={c.green} style={{ padding: 40 }} /> : catalogueError ? <SpringPressable accessibilityRole="button" onPress={() => void loadCatalogue()} style={s.error}><Text style={s.errorText}>{catalogueError} Tap to retry.</Text></SpringPressable> : <FlatList data={results} keyExtractor={(p) => p.id} style={s.results} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" initialNumToRender={12} maxToRenderPerBatch={12} windowSize={5} renderItem={({ item }) => <CatalogueRow product={item} monitored={watches.has(item.id)} now={now} onPress={() => { Keyboard.dismiss(); setSetup(false); navigation.navigate('PriceHistory', { productId: item.id }); }} />} ListEmptyComponent={<Text style={s.noResults}>No drinks found.</Text>} />}
      </>}
    </SafeAreaView></KeyboardAvoidingView></SmoothModal>
  </SafeAreaView>;
}

function CatalogueRow({ product, monitored, now, onPress }: { product: MarketProduct; monitored: boolean; now: number; onPress: () => void }) {
  const { offer, current } = catalogueOffer(product, now);
  return <SpringPressable accessibilityRole="button" accessibilityLabel={`Price history for ${product.name}`} accessibilityHint={offer ? `${current ? 'Lowest verified price' : 'Last seen price'} ${money(offer.cents)}` : 'Price not yet verified'} onPress={onPress} style={s.searchRow}>
    <ProductImage product={product} size={48} />
    <View style={{ flex: 1, gap: 3 }}><Text style={s.searchName}>{product.name}</Text><Text style={s.searchSize}>{bottleSize(product)}</Text></View>
    <View style={s.searchQuote}><Text style={s.searchPrice}>{money(offer?.cents ?? null)}</Text><Text style={s.searchCaption}>{current ? 'Lowest' : offer ? 'Last seen' : 'Pending'}</Text></View>
    {monitored ? <Ionicons name="checkmark-circle" color={c.green} size={17} /> : null}
  </SpringPressable>;
}
function MonitorRow({ product, watch, now, onPress }: { product: MarketProduct; watch: PriceWatch; now: number; onPress: () => void }) {
  const offer = bestOffer(product, now);
  const last = [...product.offers].filter((o) => o.checked_at).sort((a, b) => Date.parse(b.checked_at!) - Date.parse(a.checked_at!))[0];
  const trend = priceMovement(product, now);
  const points = trend.points.length ? trend.points : offer ? [{ at: offer.checked_at!, cents: offer.cents! }] : [];
  const color = trend.direction === 'up' ? '#C43E42' : trend.direction === 'down' ? c.green : '#7D8781';
  return <SpringPressable accessibilityRole="button" accessibilityLabel={`Price history for ${product.name}`} onPress={onPress} style={s.monitor}>
    <View style={s.monitorHead}><View style={s.bottleTile}><ProductImage product={product} size={50} /></View><View style={{ flex: 1, gap: 4 }}><Text style={s.quoteName}>{product.name}</Text><Text style={s.quoteMeta}>{bottleSize(product)} · NZD</Text></View><Ionicons name="arrow-forward-outline" size={21} color="#84908A" /></View>
    <View style={s.priceBlock}><Text style={s.currentPrice}>{money(offer?.cents ?? null)}</Text><View style={s.changeLine}><Ionicons name={trend.direction === 'up' ? 'arrow-up' : trend.direction === 'down' ? 'arrow-down' : 'remove'} color={color} size={20} /><Text style={[s.threshold, { color }]}>{money(Math.abs(trend.cents))} ({trend.direction === 'down' ? '−' : trend.direction === 'up' ? '+' : ''}{trend.percent.toFixed(1)}%)</Text></View></View>
    {!offer ? <Text style={s.secondaryText}>{last && !last.available ? 'Currently unavailable' : last ? 'Price update pending' : 'Awaiting first check'}</Text> : null}
    <Text style={s.quoteMeta}>{offer ? `${offer.retailer} · ` : ''}Alert below {money(watch.target_cents)}</Text>
    <MarketSparkline points={points} color={color} height={105} fillOpacity={.08} />
  </SpringPressable>;
}
function MonitorEditor({ product, watch, busy, now, onBack, onClose, onSave, onRemove }: { product: MarketProduct; watch?: PriceWatch; busy: boolean; now: number; onBack: () => void; onClose: () => void; onSave: (target: number, mode: PriceAlertMode) => void; onRemove: () => void }) {
  const [target, setTarget] = useState(watch?.target_cents != null ? (watch.target_cents / 100).toFixed(2) : '');
  const [mode, setMode] = useState<PriceAlertMode>(watch?.alert_mode ?? 'notification');
  const [validation, setValidation] = useState('');
  const offer = bestOffer(product, now), lastSeen = catalogueOffer(product, now).offer, listed = offer?.cents ?? lastSeen?.cents ?? null;
  const save = () => { try { const cents = targetFromInput(target); if (cents == null) throw new Error('Enter the price you want to be alerted below.'); setValidation(''); onSave(cents, mode); } catch (e) { setValidation((e as Error).message); } };
  const openRetailer = async () => { const url = bestOffer(product, now)?.url ?? product.offers[0]?.url; if (!url) return; try { if (new URL(url).protocol !== 'https:') throw new Error(); await Linking.openURL(url); } catch { AppAlert.alert('Could not open retailer', 'Please try again.'); } };
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.editor}>
    <View style={s.sheetHeader}><SpringPressable accessibilityRole="button" accessibilityLabel="Back to drink search" disabled={busy} onPress={onBack} style={s.iconButton}><Ionicons name="arrow-back" size={22} color={c.ink} /></SpringPressable><Text accessibilityRole="header" style={s.sheetTitle}>Price monitor</Text><SpringPressable accessibilityRole="button" accessibilityLabel="Close setup" disabled={busy} onPress={onClose} style={s.iconButton}><Ionicons name="close" size={22} color={c.ink} /></SpringPressable></View>
    <View style={s.identity}><ProductImage product={product} size={112} /><Text style={s.drinkTitle}>{product.name}</Text><Text style={s.secondaryText}>{bottleSize(product)}</Text></View>
    <View style={{ alignItems: 'center', marginBottom: 28, gap: 5 }}><Text style={[s.currentPrice, { color: '#111110' }]}>{money(listed)}</Text><Text style={s.secondaryText}>{offer ? 'Lowest current price' : listed != null ? 'Last seen price' : 'Price update pending'}</Text></View>
    <Text style={s.rule}>Alert me if the price drops below</Text>
    <View style={s.targetField}><Text style={s.currency}>NZ$</Text><TextInput accessibilityLabel="Alert below price in New Zealand dollars" placeholder="0.00" placeholderTextColor="#AFB7B1" value={target} onChangeText={(value) => { setTarget(value); if (validation) setValidation(''); }} keyboardType="decimal-pad" maxLength={7} editable={!busy} style={s.targetInput} /></View>
    {validation ? <Text accessibilityRole="alert" style={s.validation}>{validation}</Text> : null}
    <Text style={[s.rule, { marginTop: 28, marginBottom: 14 }]}>Alert me with</Text>
    <View accessibilityRole="radiogroup" style={s.modeRow}>{(['ringtone', 'notification'] as const).map((value) => <SpringPressable key={value} accessibilityRole="radio" accessibilityState={{ checked: mode === value, disabled: busy }} accessibilityLabel={value === 'ringtone' ? 'Ringtone' : 'Notification'} disabled={busy} containerStyle={{ flex: 1 }} style={[s.mode, mode === value && s.modeSelected]} onPress={() => { setMode(value); if (value === 'ringtone') playSound('bell'); }}><Ionicons name={value === 'ringtone' ? 'volume-high-outline' : 'notifications-outline'} size={21} color={mode === value ? c.green : c.muted} /><Text style={[s.modeText, mode === value && { color: c.green }]}>{value === 'ringtone' ? 'Ringtone' : 'Notification'}</Text></SpringPressable>)}</View>
    <SpringPressable accessibilityRole="button" onPress={save} disabled={busy} style={[s.primary, { marginTop: 30 }, busy && { opacity: .5 }]}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>{watch ? 'Save monitor' : 'Start monitoring'}</Text>}</SpringPressable>
    {watch ? <SpringPressable accessibilityRole="button" disabled={busy} onPress={onRemove} style={s.textButton}><Text style={s.secondaryText}>Remove monitor</Text></SpringPressable> : null}
    {product.offers.some((o) => o.scope.toLowerCase().includes('advertised')) ? <Text style={s.scope}>Advertised prices can vary by store.</Text> : null}
    {product.offers.length ? <SpringPressable accessibilityRole="link" onPress={() => void openRetailer()} style={s.textButton}><Text style={s.link}>View lowest price</Text><Ionicons name="arrow-up-right-box-outline" size={16} color={c.muted} /></SpringPressable> : null}
  </ScrollView>;
}

const s = StyleSheet.create({
  quoteName: { color: '#111110', fontFamily: fonts.bold, fontSize: 21, lineHeight: 29, letterSpacing: -.6 }, quoteMeta: { color: '#788781', fontFamily: fonts.medium, fontSize: 13, lineHeight: 19 },
  addMonitorContainer: { alignSelf: 'center', maxWidth: '100%', marginTop: 12 }, addMonitor: { minHeight: 52, paddingHorizontal: 24 }, priceBlock: { gap: 4 }, changeLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  searchName: { color: c.ink, fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21, letterSpacing: -.3 }, searchSize: { color: c.muted, fontFamily: fonts.medium, fontSize: 12, lineHeight: 18 }, searchQuote: { alignItems: 'flex-end', gap: 3 }, searchPrice: { fontFamily: fonts.semibold, color: '#111110', fontSize: 17, letterSpacing: -.5 }, searchCaption: { color: c.muted, fontFamily: fonts.medium, fontSize: 11, lineHeight: 16 }, bottleTile: { width: 60, height: 60, borderRadius: 30, overflow: 'hidden', borderWidth: 1, borderColor: '#E2E8E2', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' }, alertIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' }, changePill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 9, paddingHorizontal: 9, paddingVertical: 7, marginBottom: 4 }, monitorFooter: { borderTopWidth: 1, borderTopColor: '#E5EAE4', paddingTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }, monitorTarget: { color: c.ink, fontFamily: fonts.semibold, fontSize: 12 }, footerSource: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  screen: { flex: 1, backgroundColor: '#fff' }, header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 18 }, iconButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }, headerTitle: { color: c.ink, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 20, letterSpacing: -.6 }, content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 36, width: '100%', maxWidth: 600, alignSelf: 'center' }, emptyContent: { flexGrow: 1, justifyContent: 'center' }, empty: { alignItems: 'center', gap: 24, paddingBottom: 90 }, emptyTitle: { color: c.ink, fontFamily: fonts.regular, fontSize: 26, letterSpacing: -.9 }, primary: { backgroundColor: '#111110', borderRadius: 999, minHeight: 56, paddingHorizontal: 23, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10 }, primaryText: { color: '#fff', fontFamily: fonts.semibold, flexShrink: 1, fontSize: 15 }, error: { padding: 16, borderRadius: 12, backgroundColor: '#F5F5F2', marginVertical: 14 }, errorText: { color: c.ink, fontFamily: fonts.medium, fontSize: 14, lineHeight: 21 }, monitor: { paddingTop: 14, paddingBottom: 16, marginBottom: 6, borderBottomWidth: 1, borderBottomColor: '#E6EAE6', gap: 7 }, monitorHead: { flexDirection: 'row', alignItems: 'center', gap: 12 }, productName: { color: c.ink, fontFamily: fonts.semibold, fontSize: 16, lineHeight: 23, letterSpacing: -.3 }, secondaryText: { color: c.muted, fontFamily: fonts.medium, fontSize: 14, lineHeight: 21 }, priceRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }, currentPrice: { color: c.ink, fontFamily: fonts.bold, fontSize: 38, lineHeight: 53, letterSpacing: -1.5 }, threshold: { color: c.green, fontFamily: fonts.semibold, fontSize: 17, letterSpacing: -.5 }, scrim: { flex: 1, backgroundColor: '#12251E55', justifyContent: 'flex-end' }, sheet: { backgroundColor: '#fff', borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 24, paddingTop: 14, height: '93%', maxWidth: 600, width: '100%', alignSelf: 'center' }, sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18, gap: 8 }, sheetTitle: { fontFamily: fonts.semibold, fontSize: 20, letterSpacing: -.5, color: c.ink, flexShrink: 1 }, search: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F3F5F3', borderRadius: 14, paddingLeft: 15, marginBottom: 16 }, searchInput: { flex: 1, minHeight: 54, paddingHorizontal: 11, color: c.ink, fontFamily: fonts.medium, fontSize: 16 }, results: { flex: 1 }, searchRow: { minHeight: 88, borderBottomWidth: 1, borderBottomColor: c.line, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }, noResults: { paddingVertical: 35, textAlign: 'center', fontFamily: fonts.medium, fontSize: 16, color: c.muted }, editor: { paddingBottom: 28 }, identity: { alignItems: 'center', paddingTop: 4, paddingBottom: 32, gap: 9 }, drinkTitle: { fontFamily: fonts.medium, fontSize: 24, color: c.ink, letterSpacing: -.8, lineHeight: 34, textAlign: 'center', marginTop: 9 }, rule: { fontFamily: fonts.regular, fontSize: 21, color: c.ink, lineHeight: 30, letterSpacing: -.5 }, rulePrice: { fontFamily: fonts.semibold }, targetField: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1.5, borderBottomColor: c.green, marginTop: 12 }, currency: { color: c.green, fontSize: 20, fontFamily: fonts.medium, marginRight: 10 }, targetInput: { flex: 1, minHeight: 66, color: c.green, fontSize: 38, fontFamily: fonts.regular, letterSpacing: -1.4, paddingVertical: 8 }, modeRow: { flexDirection: 'row', gap: 10 }, mode: { minHeight: 65, borderWidth: 1, borderColor: c.line, borderRadius: 14, justifyContent: 'center', alignItems: 'center', gap: 6, padding: 10 }, modeSelected: { borderColor: c.green, backgroundColor: '#F0F7F3' }, modeText: { color: c.muted, fontFamily: fonts.semibold, fontSize: 14 }, validation: { color: '#AD342E', fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, marginTop: 10 }, textButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }, link: { color: c.muted, fontFamily: fonts.medium, fontSize: 14 }, scope: { color: c.muted, fontFamily: fonts.medium, fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 16 },
});
