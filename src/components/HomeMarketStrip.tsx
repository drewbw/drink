import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Text, View, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { SpringPressable } from './Motion';
import { PriceProductImage } from './PriceProductImage';
import { MarketSparkline } from './MarketSparkline';
import { bestOffer, homeDealKey as dealKey, getHomePriceMarket, homeSaleOffer, isGreatDeal, money, offerPriceSeries, priceMovement, retailerWebsite, type HomePriceMarket, type MarketProduct } from '../lib/priceMarket';
import { AppAlert } from '../lib/dialogs';
import { fonts } from '../theme';
import { getSessionUser } from '../lib/supabase';

export function HomeMarketStrip({ onOpen, onVisibilityChange }: { onOpen: (id: string) => void; onVisibilityChange?: (visible: boolean) => void }) {
  const [market, setMarket] = useState<HomePriceMarket>({ drops: [], sales: [] });
  const [now, setNow] = useState(Date.now());
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [storageKey, setStorageKey] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useFocusEffect(useCallback(() => {
    let active = true, loading = false, initialized = false;
    const refresh = async () => {
      if (loading) return;
      loading = true;
      try {
        const [data, session] = await Promise.all([getHomePriceMarket(), getSessionUser()]);
        const key = session.data.user?.id ? `drink2-market-dismissed:${session.data.user.id}` : null;
        let saved: string[] = [];
        if (!initialized && key) {
          try { const parsed = JSON.parse((await AsyncStorage.getItem(key)) ?? '[]'); if (Array.isArray(parsed)) saved = parsed.filter((v): v is string => typeof v === 'string').slice(-200); } catch { /* Treat unavailable local storage as no saved dismissals. */ }
        }
        if (active) { if (!initialized) { setDismissed(saved); setStorageKey(key); initialized = true; } setMarket(data); setNow(Date.now()); setReady(true); }
      }
      catch { if (active) setNow(Date.now()); }
      finally { loading = false; }
    };
    void refresh();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 60000);
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => { active = false; clearInterval(timer); listener.remove(); };
  }, []));
  const drops = market.drops.filter((p) => priceMovement(p, now, 24 * 3600000).direction === 'down' && bestOffer(p, now));
  const allDeals = [...drops.map((product) => ({ product, sale: false })), ...market.sales.filter((product) => homeSaleOffer(product, now)).map((product) => ({ product, sale: true }))];
  const availableDeals = allDeals.filter(({ product, sale }) => { const key = dealKey(product, sale, now); return key && !dismissed.includes(key); });
  const picked = availableDeals.filter((item) => !item.sale).slice(0, 1);
  for (const { product } of availableDeals.filter((item) => item.sale)) {
    if (picked.length >= 2) break;
    if (!picked.some((p) => p.product.id === product.id) && homeSaleOffer(product, now)) picked.push({ product, sale: true });
  }
  const visible = ready && picked.length > 0;
  useEffect(() => { onVisibilityChange?.(visible); return () => onVisibilityChange?.(false); }, [visible, onVisibilityChange]);
  if (!visible) return null;
  const clear = () => {
    const keys = allDeals.map(({ product, sale }) => dealKey(product, sale, now)).filter((key): key is string => Boolean(key));
    const next = [...new Set([...dismissed, ...keys])].slice(-200);
    setDismissed(next);
    if (storageKey) void AsyncStorage.setItem(storageKey, JSON.stringify(next)).catch(() => AppAlert.alert('Could not save', 'The market may return when you reopen the app.'));
  };
  return <View style={s.section}><Text style={s.heading}>Market</Text>{picked.map(({ product, sale }) => <HomeQuote key={product.id} product={product} sale={sale} now={now} onOpen={onOpen} />)}<SpringPressable accessibilityRole="button" accessibilityLabel="Clear market from home" onPress={clear} containerStyle={{ alignSelf: 'flex-end' }} style={s.clear}><Text style={s.clearText}>Clear</Text></SpringPressable></View>;
}
function HomeQuote({ product, sale, now, onOpen }: { product: MarketProduct; sale: boolean; now: number; onOpen: (id: string) => void }) {
  const offer = sale ? homeSaleOffer(product, now) : bestOffer(product, now);
  if (!offer) return null;
  const movement = priceMovement(product, now, 24 * 3600000), saving = sale ? offer.reference_cents! - offer.cents! : 0;
  const points = sale ? offerPriceSeries(offer, now) : movement.points;
  const delta = sale ? offer.cents! - (points[0]?.cents ?? offer.cents!) : movement.cents;
  const color = delta > 0 ? '#C43E42' : delta < 0 || sale ? '#087F5B' : '#7D8781';
  const great = isGreatDeal(product, offer, now);
  const open = async () => {
    if (!sale) { onOpen(product.id); return; }
    try {
      const url = retailerWebsite(offer);
      if (!url) throw new Error('Invalid retailer website');
      await Linking.openURL(url);
    } catch { AppAlert.alert('Could not open retailer', 'Please try again.'); }
  };
  return <SpringPressable accessibilityRole={sale ? 'link' : 'button'} accessibilityLabel={`${sale ? 'On sale' : 'Your price drop'}: ${product.name}, ${money(offer.cents)} at ${offer.retailer}${great ? ', Great deal' : ''}`} onPress={() => void open()} style={s.quote}>
    <View style={s.row}><PriceProductImage product={product} size={42} /><View style={s.name}><Text numberOfLines={2} style={s.product}>{product.name}</Text><Text numberOfLines={1} style={s.retailer}>{sale ? 'On sale' : 'Your monitor'} · {offer.retailer}</Text></View><View style={s.amount}><Text style={s.price}>{money(offer.cents)}</Text><View style={s.change}><Ionicons name={delta > 0 ? 'trending-up' : 'trending-down'} size={14} color={color} /><Text style={[s.delta, { color }]}>{sale ? `Save ${money(saving)}` : `−${movement.percent.toFixed(1)}%`}</Text></View></View></View>
    <MarketSparkline points={points} color={color} height={44} />
    {great ? <View style={s.dealRow}><View style={s.deal}><Ionicons name="sparkles" color="#087F5B" size={11} /><Text style={s.dealText}>Great deal</Text></View><Ionicons name={sale ? 'arrow-up-right-box-outline' : 'chevron-forward'} color="#738079" size={15} /></View> : null}
  </SpringPressable>;
}
const s = StyleSheet.create({
  section: { paddingTop: 18, paddingBottom: 4 }, heading: { fontFamily: fonts.semibold, fontSize: 15, color: '#12251E', marginBottom: 8 },
  quote: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#E9EEE9', gap: 4 }, row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flex: 1, gap: 4 }, product: { fontFamily: fonts.semibold, fontSize: 14, color: '#12251E', letterSpacing: -.3 }, retailer: { fontFamily: fonts.medium, fontSize: 12, color: '#738079' },
  amount: { alignItems: 'flex-end', gap: 4 }, price: { fontFamily: fonts.semibold, fontSize: 20, color: '#12251E', letterSpacing: -.8 }, change: { flexDirection: 'row', alignItems: 'center', gap: 4 }, delta: { fontFamily: fonts.semibold, fontSize: 12 },
  dealRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, deal: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 7, backgroundColor: '#EAF5EE' }, dealText: { color: '#087F5B', fontFamily: fonts.semibold, fontSize: 11 },
  clear: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }, clearText: { fontFamily: fonts.semibold, fontSize: 12, color: '#738079' },
});
