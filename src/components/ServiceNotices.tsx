import { MotionSurface } from './MotionSurface';
import { SmoothModal as Modal } from './SmoothModal';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CocktailArtwork } from './DrinkArtwork';
import { WiggleIcon } from './Motion';
import { UberEatsLogo } from './UberEatsLogo';
import { type ActivityItem, markActivityRead } from '../lib/activity';
import { claimDrinkDrop, getDrinkDrop, type DrinkDrop } from '../lib/drinkDrops';
import { type DeliveryProvider, installedDeliveryProviders, openDeliveryProvider, openUberRide, uberRideLink } from '../lib/deliveryLinks';
import { createCoalescedRefresh } from '../lib/refresh';
import { supabase } from '../lib/supabase';
import { withTimeout } from '../lib/network';
import { errorText } from '../lib/errors';
import { colors, fonts } from '../theme';
import { useServiceNoticesPaused } from '../lib/serviceNoticePause';
import { getBartenderRound, roundIsOpen, type BartenderRound } from '../lib/bartenderRounds';

export function ServiceNotices({ userId, enabled, onVisibleChange, onOrderRound }: { userId: string; enabled: boolean; onVisibleChange: (visible: boolean) => void; onOrderRound?: (eventId: string, eventTitle: string, roundId: string) => void }) {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const paused = useServiceNoticesPaused();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const allow = useRef(enabled); allow.current = enabled;
  const callbacks = useRef(onVisibleChange); callbacks.current = onVisibleChange;
  const [hidden, setHidden] = useState(new Set<string>());
  const selected = items.find((item) => !hidden.has(item.id));
  useEffect(() => {
    let active = true;
    const refresh = createCoalescedRefresh(async () => {
      if (!supabase || AppState.currentState !== 'active') return;
      try { const { data, error } = await withTimeout(supabase.rpc('get_service_notices')); if (!error && active) setItems(data ?? []); } catch { /* Durable notices are retried on foreground/reconnect. */ }
    }, 400);
    void refresh.run();
    const state = AppState.addEventListener('change', (next) => { setForeground(next === 'active'); if (next === 'active') refresh.schedule(); });
    const channel = supabase?.channel(`service-notices-${userId}-${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { schema: 'public', table: 'activity_notifications', event: '*', filter: `recipient=eq.${userId}` }, () => refresh.schedule())
      .on('postgres_changes', { schema: 'public', table: 'event_drink_drops', event: 'UPDATE' }, () => refresh.schedule())
      .on('postgres_changes', { schema: 'public', table: 'bartender_rounds', event: 'UPDATE' }, () => refresh.schedule())
      .subscribe((status) => { if (status === 'SUBSCRIBED') refresh.schedule(); });
    const poll = setInterval(() => { if (allow.current) refresh.schedule(); }, 30_000);
    return () => { active = false; clearInterval(poll); state.remove(); refresh.cancelPending(); if (channel) void supabase?.removeChannel(channel); callbacks.current(false); };
  }, [userId]);
  const visible = enabled && !paused && foreground && Boolean(selected);
  useEffect(() => { callbacks.current(visible); }, [visible]);
  const dismiss = useCallback(async (ids: string[]) => {
    // Keep the modal available on a failed acknowledgement rather than silently losing it.
    await markActivityRead(ids);
    setHidden((previous) => new Set([...previous, ...ids]));
  }, []);
  if (!selected) return <Modal motion="popup" visible={false} scrimColor={colors.scrim} />;
  const related = selected.kind === 'stock-empty' ? items.filter((item) => item.kind === 'stock-empty' && item.data.eventId === selected.data.eventId && !hidden.has(item.id)) : [selected];
  return <Modal motion="popup" visible={visible} scrimColor={colors.scrim} transparent animationType="fade" onRequestClose={() => undefined} statusBarTranslucent>{selected.kind === 'bartender-round' ? <RoundNoticeCard key={selected.id} item={selected} dismiss={dismiss} onOrder={onOrderRound} /> : <NoticeCard key={selected.id} item={selected} related={related} dismiss={dismiss} />}</Modal>;
}

function RoundNoticeCard({ item, dismiss, onOrder }: { item: ActivityItem; dismiss: (ids: string[]) => Promise<void>; onOrder?: (eventId: string, eventTitle: string, roundId: string) => void }) {
  const [round, setRound] = useState<BartenderRound | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const roundId = typeof item.data.roundId === 'string' ? item.data.roundId : '';
  useEffect(() => {
    let active = true;
    const load = async () => { try { const next = await getBartenderRound(roundId); if (active) { setRound(next); setLoaded(true); setError(''); } } catch (cause) { if (active) setError(errorText(cause)); } };
    void load(); const timer = setInterval(() => { if (AppState.currentState === 'active') void load(); }, 15_000);
    return () => { active = false; clearInterval(timer); };
  }, [roundId]);
  const run = async (order: boolean) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      await dismiss([item.id]);
      if (order && round) onOrder?.(round.event_id, typeof item.data.eventTitle === 'string' ? item.data.eventTitle : 'Event bar', round.id);
    } catch (cause) { setError(errorText(cause)); }
    finally { lock.current = false; setBusy(false); }
  };
  const open = roundIsOpen(round);
  return <View style={[styles.backdrop, { backgroundColor: 'transparent' }]}><MotionSurface accessibilityViewIsModal style={[styles.card, { padding: 18 }]}><View style={styles.top}><Text style={styles.eyebrow}>BARTENDER ROUND</Text><WiggleIcon name="people-outline" size={20} color={colors.muted} /></View><Text accessibilityRole="header" style={styles.title}>The bar is taking orders.</Text><Text style={styles.body}>{item.data.eventTitle ? String(item.data.eventTitle) : 'Choose your drink from the event menu.'}</Text><Text style={styles.spots}>{!loaded ? 'Checking the round…' : open ? `${round!.max_drinks - round!.ordered_drinks} of ${round!.max_drinks} ${round!.max_drinks === 1 ? 'drink' : 'drinks'} left · one per person` : 'This round has finished.'}</Text>{error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}<Pressable accessibilityRole="button" disabled={busy || !open || !onOrder} onPress={() => void run(true)} style={[styles.action, (busy || !open) && styles.disabled]}>{busy ? <ActivityIndicator color={colors.inverse} /> : <Text style={styles.actionText}>Order drink</Text>}</Pressable><Pressable accessibilityRole="button" disabled={busy} onPress={() => void run(false)} style={styles.later}><Text style={styles.laterText}>Maybe later</Text></Pressable></MotionSurface></View>;
}

function NoticeCard({ item, related, dismiss }: { item: ActivityItem; related: ActivityItem[]; dismiss: (ids: string[]) => Promise<void> }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [drop, setDrop] = useState<DrinkDrop | null>(null);
  const [dropLoaded, setDropLoaded] = useState(false);
  const [providers, setProviders] = useState<DeliveryProvider[]>([]);
  const [provider, setProvider] = useState<DeliveryProvider>('Uber Eats');
  const [claimed, setClaimed] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [dropAttempt, setDropAttempt] = useState(0);
  const lock = useRef(false);
  const isDrop = item.kind === 'limited-drink';
  const isStock = item.kind === 'stock-empty';
  const isRide = item.kind === 'safe-ride';
  const isUberEats = isStock && provider === 'Uber Eats';
  const actionInk = isUberEats ? colors.ink : colors.inverse;
  useEffect(() => { let active = true; void installedDeliveryProviders().then((next) => { if (active) { setProviders(next); setProvider(next[0] ?? 'Uber Eats'); } }); return () => { active = false; }; }, []);
  const dropId = isDrop && typeof item.data.dropId === 'string' ? item.data.dropId : null;
  useEffect(() => {
    if (!dropId) return;
    let active = true;
    const refresh = createCoalescedRefresh(async () => { try { const next = await getDrinkDrop(dropId); if (active) { setDrop(next); setDropLoaded(true); setError(''); } } catch (cause) { if (active) { setDropLoaded(true); setError(errorText(cause)); } } }, 250);
    void refresh.run();
    const channel = supabase?.channel(`drop-notice-${dropId}-${Math.random().toString(36).slice(2, 10)}`).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'event_drink_drops', filter: `id=eq.${dropId}` }, () => refresh.schedule()).subscribe();
    const timer = setInterval(() => { if (AppState.currentState !== 'active') return; setNow(Date.now()); refresh.schedule(); }, 15_000);
    return () => { active = false; clearInterval(timer); refresh.cancelPending(); if (channel) void supabase?.removeChannel(channel); };
  }, [dropId, dropAttempt]);
  const run = async (task: () => Promise<void>) => { if (lock.current) return; lock.current = true; setBusy(true); setError(''); try { await task(); } catch (cause) { setError(errorText(cause)); } finally { lock.current = false; setBusy(false); } };
  const ids = related.map((notice) => notice.id);
  const remaining = drop ? Math.max(0, drop.total_spots - drop.claimed_spots) : 0;
  const expired = !drop || Date.parse(drop.expires_at) <= now;
  const title = claimed ? 'Yours. Coming right up.' : isDrop ? drop?.name ?? 'A little something special' : isStock ? 'Order more.' : isRide ? 'Get home safely.' : 'A moment for you.';
  const stockNames = [...new Set(related.map((notice) => String(notice.data.itemName ?? 'Stock')))];
  const body = claimed ? 'Your claim is on the order board. We’ll notify you when it’s delivered.' : isDrop ? drop?.description || 'A limited pour, made for this event.' : isStock ? `${stockNames.join(', ')} ${stockNames.length === 1 ? 'is' : 'are'} empty. Time to restock the bar.` : item.body;
  return <View style={[styles.backdrop, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, backgroundColor: 'transparent' }]}><MotionSurface accessibilityViewIsModal style={[styles.card, { maxHeight: Math.max(100, height - insets.top - insets.bottom - 48), flexShrink: 1 }]}><ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 18 }}>
    <View style={styles.top}><Text style={styles.eyebrow}>{isDrop ? 'LIMITED DROP' : isStock ? 'BEHIND THE BAR' : 'LOOK AFTER YOURSELF'}</Text><WiggleIcon name={isDrop ? 'sparkles-outline' : isStock ? 'bag-handle-outline' : 'heart-outline'} color={colors.muted} size={18} /></View>
    {isDrop ? <View style={styles.art}><CocktailArtwork name={drop?.name ?? 'Special'} tint="#BDA2CF" height={132} ice={drop?.ice} /></View> : null}
    <Text accessibilityRole="header" style={styles.title}>{title}</Text><Text style={styles.body}>{body}</Text>
    {isDrop && drop && !claimed ? <Text style={styles.note}>{[drop.alcohol, drop.mixer, drop.alcohol ? 'Contains alcohol' : 'Alcohol free'].filter(Boolean).join(' · ')}</Text> : null}
    {isDrop && !claimed ? <Text style={styles.spots}>{dropLoaded ? expired ? 'This drop has ended' : remaining ? `${remaining} of ${drop?.total_spots} ${drop?.total_spots === 1 ? 'spot' : 'spots'} left · one per person` : 'All spots claimed' : 'Checking available spots…'}</Text> : null}
    {!isDrop && !isStock ? <Text style={styles.note}>Based on drinks marked served, not a blood alcohol reading. If you drink, don’t drive.</Text> : null}
    {isStock && (providers.length > 1 || !providers.length) ? <View style={styles.providers}>{(['Uber Eats', 'DoorDash'] as const).map((name) => <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: name === provider, disabled: busy }} disabled={busy} onPress={() => setProvider(name)} style={[styles.provider, name === provider && styles.providerOn]}><Text style={[styles.providerText, name === provider && { color: colors.inverse }]}>{name}</Text></Pressable>)}</View> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {isDrop && dropLoaded && !drop && error ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setDropLoaded(false); setError(''); setDropAttempt((value) => value + 1); }} style={styles.later}><Text style={styles.laterText}>Try again</Text></Pressable> : null}
    {claimed ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run(() => dismiss(ids))} style={styles.action}><Text style={styles.actionText}>Lovely</Text></Pressable> : isDrop ? <Pressable accessibilityRole="button" disabled={busy || !dropLoaded || expired || !remaining} onPress={() => void run(async () => { if (!dropId) return; await claimDrinkDrop(dropId); setClaimed(true); })} style={[styles.action, (busy || !dropLoaded || expired || !remaining) && styles.disabled]}>{busy ? <ActivityIndicator color={colors.inverse} /> : <Text style={styles.actionText}>Claim</Text>}</Pressable> : isStock || isRide ? <Pressable accessibilityRole="button" accessibilityLabel={isStock ? `Order more with ${provider}` : 'Get an Uber'} disabled={busy} onPress={() => void run(async () => { if (isStock) await openDeliveryProvider(provider); else await openUberRide(); await dismiss(ids); })} style={[styles.action, isUberEats && styles.uberAction]}>{busy ? <ActivityIndicator color={actionInk} /> : isUberEats ? <><Text style={[styles.actionText, { color: colors.ink }]}>Order more with</Text><UberEatsLogo /></> : <Text style={styles.actionText}>{isStock ? `Order more with ${provider}` : 'Get an Uber'}</Text>}<WiggleIcon name="arrow-up-outline" color={actionInk} size={18} /></Pressable> : <Pressable disabled={busy} onPress={() => void run(() => dismiss(ids))} style={styles.action}><Text style={styles.actionText}>I’ll take a break</Text></Pressable>}
    {isRide && uberRideLink(process.env.EXPO_PUBLIC_UBER_AFFILIATE_URL).affiliate ? <Text style={styles.note}>Affiliate link · drink2 may earn a commission.</Text> : null}
    {!claimed && (isDrop || isStock || isRide) ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run(() => dismiss(ids))} style={styles.later}><Text style={styles.laterText}>{isDrop ? 'Maybe later' : isRide ? 'I have a safe way home' : 'Later'}</Text></Pressable> : null}
  </ScrollView></MotionSurface></View>;
}
const styles = StyleSheet.create({ backdrop: { flex: 1, justifyContent: 'center', paddingHorizontal: 24, backgroundColor: colors.scrim }, card: { backgroundColor: colors.canvas, borderRadius: 30 }, top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }, eyebrow: { color: colors.muted, fontFamily: fonts.medium, fontSize: 8, letterSpacing: 1.5 }, title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 28, lineHeight: 39, letterSpacing: -1 }, body: { fontFamily: fonts.regular, color: colors.muted, fontSize: 12, lineHeight: 20, marginTop: 12 }, art: { alignItems: 'center', paddingBottom: 12 }, spots: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 11, marginTop: 16, marginBottom: 3 }, note: { fontFamily: fonts.regular, color: colors.muted, fontSize: 9, lineHeight: 15, marginTop: 12 }, providers: { flexDirection: 'row', gap: 10, marginTop: 16 }, provider: { borderWidth: 1, borderColor: colors.line, padding: 10, borderRadius: 18 }, providerOn: { borderColor: colors.ink, backgroundColor: colors.ink }, providerText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11 }, action: { minHeight: 56, marginTop: 24, borderRadius: 18, backgroundColor: colors.ink, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12, paddingHorizontal: 16 }, uberAction: { backgroundColor: '#06C167' }, actionText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 }, later: { alignItems: 'center', paddingTop: 18, paddingBottom: 3 }, laterText: { fontFamily: fonts.medium, fontSize: 11, color: colors.muted }, error: { color: '#9E403A', fontFamily: fonts.medium, fontSize: 11, lineHeight: 17, marginTop: 16 }, disabled: { opacity: .4 } });


