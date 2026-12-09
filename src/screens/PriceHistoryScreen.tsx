import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SpringPressable } from '../components/Motion';
import { PriceProductImage } from '../components/PriceProductImage';
import { PriceChart } from '../components/PriceChart';
import { bestOffer, bottleSize, catalogueOffer, getBottlePriceHistory, money, type BottlePriceHistory, type PriceHistoryPeriod } from '../lib/priceMarket';
import { fonts } from '../theme';
import type { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'PriceHistory'>;
const periods: { value: PriceHistoryPeriod; label: string }[] = [{ value: 'all', label: 'All' }, { value: '1d', label: '1D' }, { value: '1w', label: '1W' }, { value: '1m', label: '1M' }, { value: '3m', label: '3M' }, { value: '1y', label: '1Y' }];
const colors = ['#087F5B', '#3478F6', '#8B68B0', '#B27D38', '#697B86'];
const dateFormat = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('en-NZ', { hour: 'numeric', minute: '2-digit' });
const observedDate = (value: string) => dateFormat.format(new Date(value));
const observedTime = (value: string) => timeFormat.format(new Date(value));

export function PriceHistoryScreen({ navigation, route }: Props) {
  const [period, setPeriod] = useState<PriceHistoryPeriod>('all');
  const [offerId, setOfferId] = useState<string | null>(null);
  const [data, setData] = useState<BottlePriceHistory | null>(null);
  const [loading, setLoading] = useState(true), [refreshing, setRefreshing] = useState(false), [more, setMore] = useState(false);
  const [error, setError] = useState(''), [moreError, setMoreError] = useState('');
  const version = useRef(0), paging = useRef(false);
  const load = useCallback(async (refresh = false) => {
    const ticket = ++version.current; paging.current = false; setMore(false); setMoreError('');
    if (refresh) setRefreshing(true); else setLoading(true);
    try {
      const next = await getBottlePriceHistory(route.params.productId, { period, offerId });
      if (version.current === ticket) { setData(next); setError(''); }
    } catch (e) { if (version.current === ticket) setError(e instanceof Error ? e.message : 'Could not load history.'); }
    finally { if (version.current === ticket) { setLoading(false); setRefreshing(false); } }
  }, [route.params.productId, period, offerId]);
  useFocusEffect(useCallback(() => { void load(); return () => { version.current++; }; }, [load]));
  const loadMore = async () => {
    if (!data?.next || !matches || paging.current || loading || refreshing) return;
    const ticket = version.current, snapshot = data; paging.current = true; setMore(true); setMoreError('');
    try {
      const next = await getBottlePriceHistory(route.params.productId, { period, offerId, cursor: snapshot.next, asOf: snapshot.as_of });
      if (version.current === ticket) setData((current) => current ? { ...current, observations: [...current.observations, ...next.observations], next: next.next } : current);
    } catch (e) { if (version.current === ticket) setMoreError(e instanceof Error ? e.message : 'Could not load older prices.'); }
    finally { if (version.current === ticket) { paging.current = false; setMore(false); } }
  };
  const product = data?.product;
  const matches = data?.period === period && (offerId === null ? data.series.length === data.product.offers.length : data.series.length === 1 && data.series[0].offer_id === offerId);
  const pricedProduct = product && offerId ? { ...product, offers: product.offers.filter((offer) => offer.id === offerId) } : product;
  const live = pricedProduct ? bestOffer(pricedProduct) : undefined;
  const quote = live ?? (pricedProduct ? catalogueOffer(pricedProduct).offer : undefined);
  const lastSeen = !live;
  const series = data?.series.map((entry) => ({ ...entry, color: colors[Math.max(0, product!.offers.findIndex((o) => o.id === entry.offer_id)) % colors.length] })) ?? [];
  const manage = () => navigation.popTo('PriceMarket', { productId: product?.id ?? route.params.productId, editMonitor: true, requestKey: Date.now() });
  const header = product && data ? <View>
    <View style={s.identity}><PriceProductImage product={product} size={62} /><View style={s.nameBlock}><Text accessibilityRole="header" style={s.name}>{product.name}</Text><Text style={s.metadata}>{bottleSize(product)} · {product.currency || 'NZD'}</Text></View></View>
    <View style={s.quote}><Text style={s.price}>{money(quote?.cents ?? null)}</Text><Text style={s.metadata}>{lastSeen ? 'Last seen price' : offerId ? 'Current retailer price' : 'Lowest current price'}</Text></View>
    <View accessibilityRole="tablist" style={s.periods}>{periods.map((option) => <SpringPressable key={option.value} accessibilityRole="tab" accessibilityState={{ selected: period === option.value }} accessibilityLabel={`${option.label} price history`} containerStyle={{ flex: 1 }} onPress={() => setPeriod(option.value)} style={[s.period, option.value === period && s.activePeriod]}><Text style={[s.periodText, option.value === period && s.activePeriodText]}>{option.label}</Text></SpringPressable>)}</View>
    {loading || !matches ? <View style={{ height: 263, justifyContent: 'center', alignItems: 'center', gap: 12 }}>{loading ? <ActivityIndicator color="#087F5B" /> : <><Text style={s.metadata}>{error || 'History unavailable.'}</Text><SpringPressable accessibilityRole="button" onPress={() => void load()} style={s.retry}><Text style={s.retryText}>Try again</Text></SpringPressable></>}</View> : <PriceChart series={series} height={236} />}
    <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.retailers}>
      <SpringPressable accessibilityRole="button" accessibilityLabel="All retailers" accessibilityState={{ selected: offerId === null }} style={[s.retailer, offerId === null && s.retailerSelected]} onPress={() => setOfferId(null)}><Text style={s.retailerText}>All retailers</Text></SpringPressable>
      {product.offers.map((offer, index) => <SpringPressable key={offer.id} accessibilityRole="button" accessibilityLabel={`History from ${offer.retailer}`} accessibilityState={{ selected: offerId === offer.id }} onPress={() => setOfferId(offer.id)} style={[s.retailer, offerId === offer.id && s.retailerSelected]}><View style={[s.dot, { backgroundColor: colors[index % colors.length] }]} /><Text style={s.retailerText}>{offer.retailer}</Text></SpringPressable>)}
    </ScrollView>
    <View style={s.summary}><View style={s.stat}><Text style={s.statLabel}>Lowest recorded</Text><Text style={s.statValue}>{money(matches && !loading ? data.summary.low_cents : null)}</Text></View><View style={s.stat}><Text style={s.statLabel}>Highest recorded</Text><Text style={s.statValue}>{money(matches && !loading ? data.summary.high_cents : null)}</Text></View></View>
    <View style={s.logHeading}><Text style={s.logTitle}>Price history</Text><Text style={s.metadata}>{matches && !loading ? `${data.summary.count.toLocaleString()} ${data.summary.count === 1 ? 'record' : 'records'}` : 'Loading history'}</Text></View>
    {matches && data.summary.first_at ? <Text style={s.since}>Recorded since {observedDate(data.summary.first_at)}</Text> : null}
  </View> : null;
  return <SafeAreaView edges={['top', 'bottom']} style={s.screen}>
    <View style={s.header}><SpringPressable accessibilityRole="button" accessibilityLabel="Back to price monitors" onPress={() => navigation.popTo('PriceMarket')} style={s.icon}><Ionicons name="arrow-back" size={23} color="#111110" /></SpringPressable><Text style={s.headerTitle}>Price history</Text><View style={s.icon} /></View>
    {loading && !data ? <View style={s.loading}><ActivityIndicator color="#087F5B" /></View> : error && !data ? <View style={s.failure}><Text style={s.metadata}>{error}</Text><SpringPressable accessibilityRole="button" onPress={() => void load()} style={s.retry}><Text style={s.retryText}>Try again</Text></SpringPressable></View> : <FlatList keyboardShouldPersistTaps="handled"
      data={matches && !loading ? data?.observations ?? [] : []} keyExtractor={(row) => `${row.offer_id}:${row.at}`} contentContainerStyle={s.content} ListHeaderComponent={header ?? undefined}
      onEndReached={() => { if (!moreError) void loadMore(); }} onEndReachedThreshold={.35}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor="#087F5B" />} showsVerticalScrollIndicator={false}
      renderItem={({ item }) => <View style={s.observation}><View style={s.observationName}><Text style={s.recordDate}>{observedDate(item.at)} <Text style={s.recordTime}>{observedTime(item.at)}</Text></Text><Text style={s.recordRetailer}>{item.retailer}{!item.available ? ' · Out of stock' : ''}</Text></View><Text style={[s.recordPrice, !item.available && s.unavailable]}>{money(item.cents)}</Text></View>}
      ListEmptyComponent={!loading && matches ? <Text style={s.empty}>No recorded prices in this period.</Text> : undefined}
      ListFooterComponent={<View style={s.footer}>{matches && !loading && data?.next ? <SpringPressable accessibilityRole="button" accessibilityLabel="Load older prices" disabled={more} onPress={() => void loadMore()} style={s.loadMore}>{more ? <ActivityIndicator color="#087F5B" /> : <Text style={s.retryText}>{moreError ? 'Retry older prices' : 'Load older prices'}</Text>}</SpringPressable> : null}{moreError ? <Text accessibilityRole="alert" style={s.metadata}>{moreError}</Text> : null}</View>}
    />}
    {product ? <View style={s.bottom}><SpringPressable accessibilityRole="button" accessibilityLabel="Set price alert" onPress={manage} containerStyle={{ alignSelf: 'center' }} style={s.pill}><Ionicons name="notifications-outline" color="#fff" size={18} /><Text style={s.pillText}>Set price alert</Text></SpringPressable></View> : null}
  </SafeAreaView>;
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' }, header: { paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, headerTitle: { fontFamily: fonts.semibold, flexShrink: 1, fontSize: 17, color: '#111110', letterSpacing: -.4 },
  content: { paddingHorizontal: 24, paddingBottom: 20, width: '100%', maxWidth: 720, alignSelf: 'center' }, identity: { flexDirection: 'row', gap: 16, alignItems: 'center', paddingTop: 10 }, nameBlock: { flex: 1, gap: 4 }, name: { fontFamily: fonts.semibold, fontSize: 21, lineHeight: 29, letterSpacing: -.7, color: '#111110' }, metadata: { fontFamily: fonts.medium, fontSize: 12, color: '#738079', lineHeight: 19 },
  quote: { marginTop: 24, gap: 3 }, price: { fontFamily: fonts.bold, fontSize: 48, lineHeight: 67, letterSpacing: -2, color: '#111110' }, periods: { flexDirection: 'row', alignItems: 'center', marginTop: 26, marginBottom: 24, gap: 4 }, period: { minHeight: 37, alignItems: 'center', justifyContent: 'center', borderRadius: 99 }, activePeriod: { backgroundColor: '#111110' }, periodText: { fontFamily: fonts.semibold, fontSize: 12, color: '#738079' }, activePeriodText: { color: '#fff' },
  retailers: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 22, paddingBottom: 22 }, retailer: { minHeight: 34, borderRadius: 99, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8, borderWidth: 1, borderColor: '#E7EDE9' }, retailerSelected: { backgroundColor: '#F2F6F3', borderColor: '#D3DED6' }, retailerText: { fontFamily: fonts.medium, fontSize: 11, color: '#12251E' }, dot: { width: 6, height: 6, borderRadius: 3 },
  summary: { flexDirection: 'row', gap: 30, paddingVertical: 22, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#E7EDE9' }, stat: { flex: 1, gap: 8 }, statLabel: { fontFamily: fonts.medium, fontSize: 11, color: '#738079' }, statValue: { fontFamily: fonts.semibold, fontSize: 23, letterSpacing: -.8, color: '#111110' }, logHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 28, marginBottom: 4 }, logTitle: { fontFamily: fonts.semibold, fontSize: 18, color: '#111110', letterSpacing: -.5 }, since: { fontFamily: fonts.medium, fontSize: 11, color: '#738079', marginBottom: 16 },
  observation: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: '#EEF1EE', paddingVertical: 12 }, observationName: { flex: 1, gap: 4 }, recordDate: { fontFamily: fonts.semibold, fontSize: 12, color: '#12251E' }, recordTime: { fontFamily: fonts.medium, fontSize: 11, color: '#738079' }, recordRetailer: { fontFamily: fonts.medium, fontSize: 11, color: '#738079' }, recordPrice: { fontFamily: fonts.semibold, fontSize: 17, color: '#111110', letterSpacing: -.4 }, unavailable: { color: '#8B948F' }, empty: { fontFamily: fonts.medium, fontSize: 13, color: '#738079', paddingVertical: 24 },
  bottom: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 12, backgroundColor: '#fff' }, pill: { backgroundColor: '#111110', minHeight: 52, borderRadius: 99, paddingHorizontal: 26, flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'center' }, pillText: { color: '#fff', fontFamily: fonts.semibold, fontSize: 14 }, loading: { flex: 1, alignItems: 'center', justifyContent: 'center' }, failure: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30, gap: 18 }, retry: { padding: 18 }, retryText: { fontFamily: fonts.semibold, fontSize: 13, color: '#12251E' }, footer: { paddingVertical: 16, alignItems: 'center', gap: 12 }, loadMore: { paddingHorizontal: 24, minHeight: 48, justifyContent: 'center' },
});
