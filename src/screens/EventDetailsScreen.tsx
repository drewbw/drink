import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Alert, Animated, AppState, Easing, Modal, PanResponder, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Bottle } from '../components/Bottle';
import { IceBag } from '../components/IceBag';
import { InvitePoster } from '../components/InvitePoster';
import { ManualOrderSheet } from '../components/ManualOrderSheet';
import { Entrance, IconButton, SpringPressable, WiggleIcon, WigglePressable } from '../components/Motion';
import { errorSays, errorText } from '../lib/errors';
import { bottleCountsReady, buildBarMenu, getEventBar, ICE, inStock, setBarQuantity, tintFor, TOP_POUR_KEYS, type BarItem, type BarMenu } from '../lib/bar';
import { cancelDrinkRequest, completeDrinkRequest, getEventDrinkRequests, getRecentCompletedDrinkRequest, manualServeDetails, nudgeDrinkRequest, reopenDrinkRequest, type DrinkRequest } from '../lib/drinks';
import { endEvent, EVENT_TYPES, getEvent, getEventDashboard, getEventDrinkServers, leaveEvent, ROLE_LABELS, type DrinkEvent, type EventDashboard, type EventPerson, type EventRole } from '../lib/events';
import { exportEventGallery, getEventPhotos, type EventPhoto } from '../lib/gallery';
import { copyInviteLink, createInviteUrl, getEventInvites, type EventInvite } from '../lib/invites';
import { showDeliveredDrinkNotification, showLocalDrinkNotification } from '../lib/notifications';
import { LoadFailure } from '../components/LoadFailure';
import { withTimeout } from '../lib/network';
import { getPreferences } from '../lib/preferences';
import { supabase } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'EventDetails'>;
type DashboardTab = 'overview' | 'orders' | 'gallery' | 'top' | 'stock';
type DashboardPerson = EventPerson & { avatar_url?: string | null };
type BartenderStat = { id: string; name: string; avatarUrl: string | null; serves: number; pending: boolean };
type RankedBartender = BartenderStat & { place: number };

type TabSpec = { value: DashboardTab; label: string; icon: keyof typeof Ionicons.glyphMap };
const TABS: TabSpec[] = [
  { value: 'overview', label: 'Overview', icon: 'grid-outline' },
  { value: 'orders', label: 'Orders', icon: 'wine-outline' },
  { value: 'gallery', label: 'Gallery', icon: 'images-outline' },
  { value: 'top', label: 'Top bar', icon: 'trophy-outline' },
];
/** Only the people pouring get the stock tab, so a guest's dashboard stays four tabs wide. */
const STOCK_TAB: TabSpec = { value: 'stock', label: 'Stock', icon: 'beer-outline' };
/** How many bottles the meter can express before it just shows the number. */
const PIPS = 10;
const ROLES: EventRole[] = ['host', 'bartender', 'guest'];
const TAB_INSET = 4;

export function EventDetailsScreen({ navigation, route }: Props) {
  const [event, setEvent] = useState<DrinkEvent | null>(null);
  const [people, setPeople] = useState<DashboardPerson[]>([]);
  const [bartenderStats, setBartenderStats] = useState<BartenderStat[]>([]);
  const [dashboard, setDashboard] = useState<EventDashboard | null>(null);
  const [invites, setInvites] = useState<EventInvite[]>([]);
  const [requests, setRequests] = useState<DrinkRequest[]>([]);
  const [bar, setBar] = useState<BarItem[]>([]);
  const [photos, setPhotos] = useState<EventPhoto[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [tab, setTab] = useState<DashboardTab>(route.params.openTab ?? 'overview');
  const [inviteRole, setInviteRole] = useState<EventRole | null>(route.params.showInviteRole ?? null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const loadVersion = useRef(0);
  const [ending, setEnding] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [nudging, setNudging] = useState(false);
  const [nudgedId, setNudgedId] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [runnerMode, setRunnerMode] = useState(() => getPreferences().runner_mode);
  const stockWrites = useRef(new Map<string, Promise<void>>());
  const pendingStock = useRef(new Map<string, number>());
  const [posterOpen, setPosterOpen] = useState(false);
  const knownRequests = useRef<Set<string>>(new Set());
  // Requests mid-delivery-animation. The queue holds still so a card is never yanked out from under it.
  const serving = useRef<Set<string>>(new Set());
  const tabDefaulted = useRef(Boolean(route.params.openTab));

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoadError(false);
    try {
      const [eventResult, stats, eventRequests] = await withTimeout(Promise.all([
        getEvent(route.params.eventId),
        getEventDashboard(route.params.eventId),
        getEventDrinkRequests(route.params.eventId),
      ]));
      if (version !== loadVersion.current) return;
      const recent = stats.viewer_role === 'guest' && eventResult.currentUserId
        ? await getRecentCompletedDrinkRequest(route.params.eventId, eventResult.currentUserId).catch(() => null)
        : null;
      if (version !== loadVersion.current) return;
      setEvent(eventResult.event);
      setPeople(eventResult.people);
      setCurrentUserId(eventResult.currentUserId);
      setDashboard(stats);
      if (!serving.current.size) setRequests(recent ? [...eventRequests, recent] : eventRequests);
      knownRequests.current = new Set(eventRequests.map((request) => request.request_id));
      if (!tabDefaulted.current) {
        tabDefaulted.current = true;
        if (stats.viewer_role === 'bartender') setTab('orders');
      }
      setLoading(false);
      setRefreshing(false);
      const pendingBartendersPromise = supabase
        ? supabase.from('bartender_requests').select('id,invitee_id,status').eq('event_id', route.params.eventId).eq('status', 'pending')
        : Promise.resolve({ data: [] });
      const [invitesResult, photosResult, barResult, pendingResult] = await withTimeout(Promise.allSettled([
        getEventInvites(route.params.eventId),
        getEventPhotos(route.params.eventId, 18),
        getEventBar(route.params.eventId),
        pendingBartendersPromise,
      ]));
      if (version !== loadVersion.current) return;
      if (invitesResult.status === 'fulfilled') setInvites(invitesResult.value);
      else setLoadError(true);
      if (photosResult.status === 'fulfilled') setPhotos(photosResult.value);
      else setLoadError(true);
      if (barResult.status === 'fulfilled') setBar(barResult.value.map((row) => pendingStock.current.has(row.id) ? { ...row, quantity: pendingStock.current.get(row.id)! } : row));
      else setLoadError(true);

      let enrichedPeople: DashboardPerson[] = eventResult.people;
      let nextBartenders: BartenderStat[] = eventResult.people
        .filter((person) => person.role === 'bartender')
        .map((person) => ({ id: person.id, name: person.name, avatarUrl: null, serves: 0, pending: false }));

      if (supabase) {
        const client = supabase;
        const pendingBartenders = pendingResult.status === 'fulfilled' && !('error' in pendingResult.value && pendingResult.value.error)
          ? pendingResult.value.data ?? [] : [];
        if (pendingResult.status === 'rejected' || ('error' in pendingResult.value && pendingResult.value.error)) setLoadError(true);
        const userIds = [...new Set([
          ...eventResult.people.flatMap((person) => person.user_id ? [person.user_id] : []),
          ...pendingBartenders.map((request) => request.invitee_id),
        ])];
        const [profilePages, drinksResult] = await Promise.all([
          Promise.all(Array.from({ length: Math.ceil(userIds.length / 100) }, (_, page) =>
            client.from('profiles').select('id,display_name,avatar_url').in('id', userIds.slice(page * 100, (page + 1) * 100)))),
          getEventDrinkServers(route.params.eventId),
        ]);
        if (version !== loadVersion.current) return;
        const profileError = profilePages.find((page) => page.error)?.error;
        if (profileError) throw profileError;
        const profiles = profilePages.flatMap((page) => page.data ?? []);
        const avatarById = new Map(profiles.map((profile) => [profile.id as string, profile.avatar_url as string | null]));
        const servesById = new Map<string, number>();
        for (const serverId of drinksResult) {
          servesById.set(serverId, (servesById.get(serverId) ?? 0) + 1);
        }
        enrichedPeople = eventResult.people.map((person) => ({
          ...person,
          avatar_url: person.user_id ? avatarById.get(person.user_id) ?? null : null,
        }));
        nextBartenders = enrichedPeople
          .filter((person) => person.role === 'bartender')
          .map((person) => ({
            id: person.id,
            name: person.name,
            avatarUrl: person.avatar_url ?? null,
            serves: person.user_id ? servesById.get(person.user_id) ?? 0 : 0,
            pending: false,
          }))
          .concat(pendingBartenders
            .filter((request) => !enrichedPeople.some((person) => person.role === 'bartender' && person.user_id === request.invitee_id))
            .map((request) => ({
              id: request.id,
               name: profiles.find((profile) => profile.id === request.invitee_id)?.display_name as string | undefined ?? 'Invited bartender',
              avatarUrl: avatarById.get(request.invitee_id) ?? null,
              serves: 0,
              pending: true,
            })))
          .sort((a, b) => b.serves - a.serves || a.name.localeCompare(b.name));
      }

      setPeople(enrichedPeople);
      setBartenderStats(nextBartenders);
    } catch {
      if (version === loadVersion.current) setLoadError(true);
    } finally {
      if (version === loadVersion.current) { setLoading(false); setRefreshing(false); }
    }
  }, [navigation, route.params.eventId]);

  const refreshRequests = useCallback(async (notify = false) => {
    const version = loadVersion.current;
    try {
      const [next, recent] = await Promise.all([
        getEventDrinkRequests(route.params.eventId),
        dashboard?.viewer_role === 'guest' && currentUserId
          ? getRecentCompletedDrinkRequest(route.params.eventId, currentUserId).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (version !== loadVersion.current) return;
      if (notify && dashboard?.viewer_role === 'bartender') {
        const fresh = next.find((request) => request.request_status === 'assigned' && !knownRequests.current.has(request.request_id));
        if (fresh) void showLocalDrinkNotification('New drink request', `${fresh.requester_name} - ${fresh.drink_name}`, route.params.eventId, fresh.request_id).catch(() => undefined);
      }
      knownRequests.current = new Set(next.map((request) => request.request_id));
      if (!serving.current.size) setRequests(recent ? [...next, recent] : next);
    } catch { /* Preserve the current queue during a transient refresh failure. */ }
  }, [currentUserId, dashboard?.viewer_role, route.params.eventId]);

  useFocusEffect(useCallback(() => { void load(); return () => { loadVersion.current += 1; }; }, [load]));
  useEffect(() => {
    if (route.params.openTab) setTab(route.params.openTab);
  }, [route.params.galleryRefreshKey, route.params.openTab]);
  /**
   * Subscribes once per event and never re-subscribes. Keying the effect on the callbacks used to
   * tear the channel down and rebuild it under the same topic on every render that changed one of
   * them — and because removeChannel resolves asynchronously, supabase-js handed back the channel it
   * was still closing, which refuses `.on()` after `subscribe()` and left the dashboard blind.
   */
  const live = useRef({ load, refreshRequests });
  live.current = { load, refreshRequests };
  useFocusEffect(useCallback(() => {
    if (!supabase) return;
    const client = supabase;
    const eventId = route.params.eventId;
    let reloadTimer: ReturnType<typeof setTimeout> | undefined;
    const reload = () => { clearTimeout(reloadTimer); reloadTimer = setTimeout(() => void live.current.load(), 350); };
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') reload(); });
    const channel = client.channel(`event-live-${eventId}-${route.key}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'drink_requests', filter: `event_id=eq.${eventId}` }, () => void live.current.refreshRequests(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_photos', filter: `event_id=eq.${eventId}` }, () => void getEventPhotos(eventId, 18).then(setPhotos).catch(() => undefined))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_bar_items', filter: `event_id=eq.${eventId}` }, () => void getEventBar(eventId).then((rows) => setBar(rows.map((row) => pendingStock.current.has(row.id) ? { ...row, quantity: pendingStock.current.get(row.id)! } : row))).catch(() => undefined))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bartender_requests', filter: `event_id=eq.${eventId}` }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_people', filter: `event_id=eq.${eventId}` }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_drinks', filter: `event_id=eq.${eventId}` }, reload)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'events', filter: `id=eq.${eventId}` }, reload)
      .subscribe((status) => { if (status === 'SUBSCRIBED') reload(); });
    // Recover missed queue messages while the socket reconnects after a network change.
    const poll = setInterval(() => { if (AppState.currentState === 'active') void live.current.refreshRequests(); }, 30_000);
    return () => { clearTimeout(reloadTimer); clearInterval(poll); foreground.remove(); void client.removeChannel(channel); };
  }, [route.params.eventId, route.key]));

  /**
   * When the bar marks a guest's drink delivered it should land on their dashboard, not just vanish
   * from the queue. Held for a few seconds, then the overview goes back to normal.
   */
  const [delivered, setDelivered] = useState<{ id: string; drink: string } | null>(null);
  const celebrated = useRef<string | null>(null);
  useEffect(() => {
    const fresh = requests.find((request) => request.request_status === 'completed'
      && request.requester_id === currentUserId
      && request.logged_by !== currentUserId
      && request.completed_at
      && Date.now() - new Date(request.completed_at).getTime() < 90000);
    if (!fresh || celebrated.current === fresh.request_id) return;
    celebrated.current = fresh.request_id;
    setDelivered({ id: fresh.request_id, drink: fresh.drink_name });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [currentUserId, requests]);
  useEffect(() => {
    if (!delivered) return;
    const timer = setTimeout(() => setDelivered(null), 10000);
    return () => clearTimeout(timer);
  }, [delivered?.id]);

  const eventType = useMemo(() => EVENT_TYPES.find((item) => item.value === event?.event_type), [event?.event_type]);
  const menu = useMemo(() => buildBarMenu(bar, event?.guests_can_order_anything === true), [bar, event?.guests_can_order_anything]);
  const openBar = useCallback(() => {
    if (event) navigation.navigate('BarStock', { eventId: event.id, eventTitle: event.title });
  }, [event, navigation]);
  const commitBottles = useCallback((item: BarItem, next: number) => {
    const clamped = Math.max(0, Math.min(999, next));
    pendingStock.current.set(item.id, clamped);
    setBar((current) => current.map((row) => (row.id === item.id ? { ...row, quantity: clamped } : row)));
    const previous = stockWrites.current.get(item.id) ?? Promise.resolve();
    const write = previous.catch(() => undefined).then(() => setBarQuantity(item.id, clamped)).then(() => undefined);
    stockWrites.current.set(item.id, write);
    void write.catch((error: unknown) => {
      if (stockWrites.current.get(item.id) === write) Alert.alert('Could not update the bar', errorText(error));
    }).finally(() => {
      if (stockWrites.current.get(item.id) === write) {
        stockWrites.current.delete(item.id); pendingStock.current.delete(item.id); void load();
      }
    });
  }, [load]);
  const complete = async (requestId: string) => {
    try {
      await completeDrinkRequest(requestId);
      if (dashboard?.viewer_role === 'bartender') {
        const drinkName = requests.find((request) => request.request_id === requestId)?.drink_name ?? 'Drink';
        void showDeliveredDrinkNotification(drinkName, route.params.eventId).catch(() => undefined);
      }
      return true;
    } catch (error) {
      // Say what actually went wrong. A hardcoded "only the assigned bartender" line hid every
      // other failure behind a reason that had long since stopped being true.
      Alert.alert('Could not complete', errorText(error));
      return false;
    }
  };
  const serveStart = (requestId: string) => { serving.current.add(requestId); };
  const serveEnd = (requestId: string) => {
    serving.current.delete(requestId);
    void load();
  };
  const takeBack = async (requestId: string) => {
    try { await reopenDrinkRequest(requestId); return true; }
    catch (error) { Alert.alert('Could not undo', errorText(error)); return false; }
  };
  const cancel = async (requestId: string) => {
    try { await cancelDrinkRequest(requestId); await refreshRequests(); }
    catch (error) { Alert.alert('Could not cancel', errorText(error)); }
  };
  const confirmCancel = (requestId: string) => Alert.alert('Cancel this order?', 'The bartender will see it drop off the queue.', [
    { text: 'Keep waiting', style: 'cancel' },
    { text: 'Cancel order', style: 'destructive', onPress: () => void cancel(requestId) },
  ]);
  const nudge = async (requestId: string) => {
    setNudging(true);
    try {
      await nudgeDrinkRequest(requestId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setNudgedId(requestId);
    } catch { Alert.alert('Could not nudge', 'Your bartender could not be reached right now.'); }
    finally { setNudging(false); }
  };
  const finish = async () => {
    if (!event) return;
    setEnding(true);
    try { await endEvent(event.id); await load(); navigation.replace('EventWrapped', { eventId: event.id }); }
    catch (error) { Alert.alert('Could not end event', errorText(error)); }
    finally { setEnding(false); }
  };
  const confirmEnd = () => Alert.alert('End this event?', 'The dashboard and gallery stay available.', [
    { text: 'Keep going', style: 'cancel' },
    { text: 'End event', style: 'destructive', onPress: () => void finish() },
  ]);
  const isOwner = Boolean(event && event.owner_id === currentUserId);
  /**
   * Mirrors leave_event: hosts, then bartenders, then whoever else has been here longest. Roster
   * entries with no account are names a host typed in and cannot inherit anything.
   */
  const others = useMemo(
    () => people.filter((person) => person.user_id && person.user_id !== currentUserId),
    [currentUserId, people],
  );
  const successor = useMemo(() => {
    const rank = { host: 0, bartender: 1, guest: 2 } as const;
    return [...others].sort((a, b) => rank[a.role] - rank[b.role])[0] ?? null;
  }, [others]);
  const alone = others.length === 0;

  const depart = async () => {
    setLeaving(true);
    try { await leaveEvent(route.params.eventId); navigation.popToTop(); }
    catch (error) {
      Alert.alert('Could not leave', errorSays(error, 'end it instead')
        ? 'Nobody else can run this event. End it instead.'
        : errorText(error));
    }
    finally { setLeaving(false); }
  };
  const confirmLeave = () => {
    if (!isOwner) {
      Alert.alert('Leave this event?', 'You can rejoin with the code or QR while it is still running.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave event', style: 'destructive', onPress: () => void depart() },
      ]);
      return;
    }
    // Someone has to be left holding the bar, so the owner's exit is a handover or a closing.
    if (!successor) {
      Alert.alert('You are the last one here', 'Leaving closes the event. The dashboard and gallery stay available to you afterwards.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave and close', style: 'destructive', onPress: () => void depart() },
      ]);
      return;
    }
    Alert.alert('Leave and hand it over?', `${successor.name} becomes the owner and keeps the event running. You can rejoin with the code or QR.`, [
      { text: 'Stay', style: 'cancel' },
      { text: 'Hand over and leave', style: 'destructive', onPress: () => void depart() },
    ]);
  };
  const refresh = async () => {
    setRefreshing(true);
    try { await load(); } finally { setRefreshing(false); }
  };

  if (loading) return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;
  if (!event || !dashboard) return <LoadFailure message={loadError ? 'This event could not be loaded. Check your connection or event access.' : undefined} onBack={() => navigation.goBack()} onRetry={() => { setLoading(true); void load(); }} />;

  const tabs = dashboard.can_manage ? [...TABS, STOCK_TAB] : TABS;
  const guestInvite = invites.find((item) => item.role === 'guest');
  const guestInviteUrl = guestInvite ? createInviteUrl(guestInvite.token, 'guest') : null;
  const openCount = requests.filter((request) => request.request_status === 'assigned').length;
  // A bartender keying in a walk-up must never see it as their own drink arriving. The note prefix
  // keeps that true on projects that have not run the walk-up migration yet.
  const incoming = requests.find((request) => request.request_status === 'assigned'
    && request.requester_id === currentUserId
    && request.logged_by !== currentUserId
    && !isWalkUp(request)) ?? null;
  const startLabel = new Intl.DateTimeFormat('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(event.starts_at));

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      {loadError ? <Pressable onPress={() => void load()} style={{ padding: 12 }}><Text style={{ color: colors.muted, fontFamily: fonts.medium, fontSize: 12, textAlign: 'center' }}>Some details couldn’t refresh. Tap to retry.</Text></Pressable> : null}
      <InviteSheet canManage={dashboard.can_manage} event={event} invite={invites.find((item) => item.role === inviteRole) ?? null} onClose={() => setInviteRole(null)} onPoster={() => setPosterOpen(true)} onRole={setInviteRole} role={inviteRole} />
      {/* A sign on a wall always hands out the guest role, never host or bartender. */}
      <InvitePoster code={event.join_code} event={event} onClose={() => setPosterOpen(false)} url={guestInviteUrl} visible={posterOpen} />
      <ManualOrderSheet eventId={event.id} initialStock={bar} onClose={() => setManualOpen(false)} onCreated={() => void refreshRequests()} requests={requests} runnerMode={runnerMode} unrestricted={event.guests_can_order_anything === true} visible={manualOpen} />
      <Entrance delay={20}><View style={styles.header}>
        <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => navigation.goBack()} size={21} style={styles.headerButton} />
        <Text style={styles.wordmark}>EVENT</Text>
        <View style={styles.headerActions}>
          <IconButton accessibilityLabel="Show the invite QR code" color={colors.ink} name="qr-code-outline" onPress={() => setInviteRole('guest')} size={19} style={styles.headerButton} />
          <IconButton accessibilityLabel="Go home" color={colors.ink} name="home-outline" onPress={() => navigation.popToTop()} size={19} style={styles.headerButton} />
        </View>
      </View></Entrance>

      <Entrance delay={55}><View style={styles.eventHead}>
        <View style={styles.eventMeta}><Ionicons color={colors.muted} name={(eventType?.icon ?? 'ellipsis-horizontal-outline') as keyof typeof Ionicons.glyphMap} size={13} /><Text style={styles.eventMetaText}>{eventType?.label ?? 'Event'} - {startLabel}</Text></View>
        <Text numberOfLines={1} style={styles.title}>{event.title}</Text>
      </View></Entrance>

      <Entrance delay={95}><TabBar onChange={setTab} tab={tab} tabs={tabs} /></Entrance>

      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl onRefresh={() => void refresh()} refreshing={refreshing} tintColor={colors.ink} />} showsVerticalScrollIndicator={false}>
        <Entrance key={`${tab}-${route.params.galleryRefreshKey ?? 0}`} distance={12} duration={330}>
        {tab === 'overview' ? <OverviewTab bartenders={bartenderStats} canEnd={dashboard.can_manage || alone} dashboard={dashboard} ending={ending} event={event} incoming={incoming} delivered={delivered} isOwner={event.owner_id === currentUserId} leaving={leaving} menu={menu} nudged={Boolean(incoming && nudgedId === incoming.request_id)} nudging={nudging} onBarTab={() => setTab('stock')} onCancelOrder={() => { if (incoming) confirmCancel(incoming.request_id); }} onEnd={confirmEnd} onGallery={() => setTab('gallery')} onLeave={confirmLeave} onNudge={() => { if (incoming) void nudge(incoming.request_id); }} onOrders={() => setTab('orders')} onRequest={() => navigation.navigate('DrinkRequest', { eventId: event.id, eventTitle: event.title, fullMenu: event.guests_can_order_anything })} onTop={() => setTab('top')} onWrapped={() => navigation.navigate('EventWrapped', { eventId: event.id })} openCount={openCount} people={people} photos={photos} /> : null}
        {tab === 'orders' ? <OrdersTab runnerMode={runnerMode} onRunner={() => setRunnerMode((value) => !value)} currentUserId={currentUserId} dashboard={dashboard} event={event} onBar={openBar} onUndo={takeBack} onCancel={confirmCancel} onComplete={complete} onManual={() => setManualOpen(true)} onRequest={() => navigation.navigate('DrinkRequest', { eventId: event.id, eventTitle: event.title, fullMenu: event.guests_can_order_anything })} onServeEnd={serveEnd} onServeStart={serveStart} requests={requests} /> : null}
        {tab === 'gallery' ? <GalleryTab canUpload={event.status !== 'completed'} event={event} navigation={navigation} photos={photos} /> : null}
        {tab === 'top' ? <TopTab bartenders={bartenderStats} canInvite={dashboard.can_manage && event.status !== 'completed'} onInvite={() => setInviteRole('bartender')} /> : null}
        {tab === 'stock' ? <StockTab bar={bar} menu={menu} onCommit={commitBottles} onEdit={openBar} unrestricted={event.guests_can_order_anything} /> : null}
        </Entrance>
      </ScrollView>
    </SafeAreaView>
  );
}

/** The white highlight rides between tabs on a spring rather than cutting across. */
function TabBar({ onChange, tab, tabs }: { onChange: (tab: DashboardTab) => void; tab: DashboardTab; tabs: TabSpec[] }) {
  const [trackWidth, setTrackWidth] = useState(0);
  const slide = useRef(new Animated.Value(0)).current;
  const segment = trackWidth ? (trackWidth - TAB_INSET * 2) / tabs.length : 0;
  const index = tabs.findIndex((item) => item.value === tab);

  useEffect(() => {
    if (!segment) return;
    Animated.spring(slide, { toValue: index * segment, damping: 19, stiffness: 190, mass: .75, useNativeDriver: true }).start();
  }, [index, segment, slide]);

  return <View accessibilityRole="tablist" onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)} style={styles.tabs}>
    {segment ? <Animated.View style={[styles.tabHighlight, { width: segment, transform: [{ translateX: slide }] }]} /> : null}
    {tabs.map((item) => {
      const selected = tab === item.value;
      return <WigglePressable accessibilityRole="tab" accessibilityState={{ selected }} key={item.value} onPress={() => { if (!selected) void Haptics.selectionAsync(); onChange(item.value); }} style={styles.tab}>
        <WiggleIcon color={selected ? colors.ink : colors.faint} name={item.icon} size={14} />
        <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{item.label}</Text>
      </WigglePressable>;
    })}
  </View>;
}

type OverviewProps = {
  bartenders: BartenderStat[];
  /** The bar team, or whoever is the last account left in the room. */
  canEnd: boolean;
  dashboard: EventDashboard;
  delivered: { id: string; drink: string } | null;
  ending: boolean;
  event: DrinkEvent;
  incoming: DrinkRequest | null;
  isOwner: boolean;
  leaving: boolean;
  menu: BarMenu;
  nudged: boolean;
  nudging: boolean;
  onBarTab: () => void;
  onCancelOrder: () => void;
  onEnd: () => void;
  onGallery: () => void;
  onLeave: () => void;
  onNudge: () => void;
  onOrders: () => void;
  onRequest: () => void;
  onTop: () => void;
  onWrapped: () => void;
  openCount: number;
  people: DashboardPerson[];
  photos: EventPhoto[];
};

/** The tick springs in and rings once, so a delivery reads as an event rather than a state change. */
function LandedTick() {
  const pop = useRef(new Animated.Value(0)).current;
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.parallel([
      Animated.spring(pop, { toValue: 1, damping: 12, stiffness: 170, mass: .7, useNativeDriver: true }),
      Animated.sequence([
        Animated.delay(120),
        Animated.timing(ring, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    ]).start();
  }, [pop, ring]);
  return <View style={styles.landedStage}>
    <Animated.View style={[styles.landedRing, {
      opacity: ring.interpolate({ inputRange: [0, .1, 1], outputRange: [0, .3, 0] }),
      transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 2.3] }) }],
    }]} />
    <Animated.View style={[styles.landedTick, { transform: [{ scale: pop }] }]}>
      <Ionicons color={colors.inverse} name="checkmark" size={30} />
    </Animated.View>
  </View>;
}

/** A slow breathing dot: the drink is being worked on right now. */
function PulseDot() {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return <Animated.View style={[styles.comingPip, { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [.28, 1] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [.8, 1.15] }) }] }]} />;
}

/** An indeterminate sweep — progress you can feel without pretending to know how long it takes. */
function SweepBar() {
  const [width, setWidth] = useState(0);
  const sweep = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!width) return;
    const loop = Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 1650, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [sweep, width]);
  return <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.sweepTrack}>
    {width ? <Animated.View style={[styles.sweepFill, { width: width * .38, transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: [-width * .38, width] }) }] }]} /> : null}
  </View>;
}

function OverviewTab({ bartenders, canEnd, dashboard, delivered, ending, event, incoming, isOwner, leaving, menu, nudged, nudging, onBarTab, onCancelOrder, onEnd, onGallery, onLeave, onNudge, onOrders, onRequest, onTop, onWrapped, openCount, people, photos }: OverviewProps) {
  const [visiblePeople, setVisiblePeople] = useState<Record<EventRole, number>>({ host: 24, bartender: 24, guest: 24 });
  const live = event.status !== 'completed';
  const ordering = dashboard.viewer_role === 'guest' && live;
  const leader = bartenders.filter((person) => !person.pending && person.serves > 0).sort((a, b) => b.serves - a.serves)[0];
  const peek = photos.slice(0, 3);
  const groups = ROLES.map((role) => ({ role, members: people.filter((person) => person.role === role).sort((a, b) => a.name.localeCompare(b.name)) })).filter((group) => group.members.length);
  return <>
    {live && delivered ? <Entrance distance={14} duration={420}>
      <View style={styles.landed}>
        <LandedTick />
        <Text numberOfLines={2} style={styles.landedDrink}>{delivered.drink}</Text>
        <Text style={styles.landedWord}>Delivered</Text>
      </View>
    </Entrance> : null}

    {live && incoming ? <>
      <View style={styles.hero}>
        <View style={styles.comingHead}><PulseDot /><Text style={styles.comingKicker}>BEING MADE NOW</Text></View>
        <Text numberOfLines={2} style={styles.heroHeadline}>{incoming.drink_name}</Text>
        <Text style={styles.heroBody}>{incoming.assigned_bartender_name === 'Event bar' ? 'Sitting in the bar queue' : `${incoming.assigned_bartender_name} is on it`} · ordered {formatWait(incoming.created_at)} ago</Text>
        <SweepBar />
      </View>
      <View style={styles.comingActions}>
        <SpringPressable containerStyle={styles.comingActionWrap} disabled={nudging || nudged} onPress={onNudge} style={[styles.nudge, (nudging || nudged) && styles.nudgeDone]}>
          {nudging ? <ActivityIndicator color={colors.inverse} /> : <><WiggleIcon color={colors.inverse} name={nudged ? 'checkmark' : 'flash'} size={16} /><Text style={styles.nudgeText}>{nudged ? 'Nudged' : 'Hurry them up'}</Text></>}
        </SpringPressable>
        <SpringPressable containerStyle={styles.comingActionWrap} onPress={onCancelOrder} style={styles.cancelOrderButton}>
          <Text style={styles.cancelOrderButtonText}>Cancel order</Text>
        </SpringPressable>
      </View>
    </> : live ? <>
      <View style={styles.hero}>
        <Text style={styles.heroHeadline}>{ordering ? `What are you\ndrinking?` : openCount ? `${openCount} ${openCount === 1 ? 'drink' : 'drinks'}\nwaiting.` : `The bar\nis clear.`}</Text>
      </View>
      <SpringPressable onPress={ordering ? onRequest : onOrders} style={styles.heroAction}>
        <Text style={styles.heroActionText}>{ordering ? 'Request a drink' : 'Open the queue'}</Text>
        <WiggleIcon color={colors.inverse} name="arrow-forward" size={19} />
      </SpringPressable>
    </> : <SpringPressable onPress={onWrapped} style={styles.wrappedCard}>
      <Text style={styles.wrappedKicker}>EVENT WRAPPED</Text>
      <Text style={styles.wrappedTitle}>See the final story</Text>
      <Text style={styles.wrappedBody}>Every pour, every photo, every name from the night.</Text>
      <View style={styles.wrappedAction}><Text style={styles.wrappedActionText}>Open the recap</Text><WiggleIcon color={colors.ink} name="arrow-forward" size={19} /></View>
    </SpringPressable>}

    {/* Until someone says what alcohol is on site, the guest menu is water and mixers only — so
        this is the loudest thing on the page for the bar team, and a quiet stat line after. */}
    {dashboard.can_manage && live ? <SpringPressable containerStyle={styles.barWrap} onPress={onBarTab} style={[styles.barCard, !menu.pours.length && styles.barCardEmpty]}>
      <View style={[styles.barIcon, !menu.pours.length && styles.barIconEmpty]}><WiggleIcon color={menu.pours.length ? colors.inverse : colors.ink} name="beer-outline" size={17} /></View>
      <Text numberOfLines={1} style={[styles.promptTitle, styles.promptCopy, !menu.pours.length && styles.onInkTitle]}>{menu.pours.length ? 'The bar' : 'Stock the bar'}</Text>
      <WiggleIcon color={menu.pours.length ? colors.faint : colors.onInk} name="chevron-forward" size={17} />
    </SpringPressable> : null}

    <View style={styles.blockHead}><Text style={styles.sectionTitle}>Who is here</Text><Text style={styles.sectionCount}>{people.length}</Text></View>
    {groups.map((group, groupIndex) => <View key={group.role} style={[styles.crowdGroup, groupIndex ? styles.crowdGroupDivided : null]}>
      <View style={styles.crowdGroupHead}>
        <Text style={styles.crowdGroupLabel}>{(group.members.length === 1 ? ROLE_LABELS[group.role].singular : ROLE_LABELS[group.role].plural).toUpperCase()}</Text>
        <Text style={styles.crowdGroupCount}>{group.members.length}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.crowdList} horizontal showsHorizontalScrollIndicator={false}>{group.members.slice(0, visiblePeople[group.role]).map((person, index) => <Entrance delay={Math.min(groupIndex * 60 + index * 35, 260)} key={person.id} style={styles.crowdPerson}>
        <Avatar name={person.name} size={52} uri={person.avatar_url} />
        <Text numberOfLines={1} style={styles.crowdName}>{person.name}</Text>
      </Entrance>)}</ScrollView>
      {group.members.length > visiblePeople[group.role] ? <Pressable accessibilityRole="button" onPress={() => setVisiblePeople((current) => ({ ...current, [group.role]: current[group.role] + 24 }))} style={styles.morePeople}>
        <Text style={styles.morePeopleText}>Show more {ROLE_LABELS[group.role].plural.toLowerCase()} · {group.members.length - visiblePeople[group.role]} remaining</Text>
      </Pressable> : null}
    </View>)}

    {peek.length ? <>
      <View style={styles.blockHead}><Text style={styles.sectionTitle}>Tonight</Text><WigglePressable onPress={onGallery} style={styles.linkRow}><Text style={styles.linkText}>All photos</Text><WiggleIcon color={colors.ink} name="arrow-forward" size={13} /></WigglePressable></View>
      <View style={styles.peekRow}>{peek.map((photo, index) => <Entrance delay={index * 55} key={photo.id} style={styles.peekWrap}>
        <Image accessibilityLabel={`Event photo ${index + 1}`} cachePolicy="none" contentFit="cover" recyclingKey={`${photo.id}-${photo.signed_url}`} source={{ uri: photo.signed_url }} style={styles.peekPhoto} transition={220} />
      </Entrance>)}</View>
    </> : null}

    {leader ? <WigglePressable onPress={onTop} style={styles.leaderPeek}>
      <View style={styles.leaderBadge}><WiggleIcon color={colors.inverse} name="trophy" size={14} /></View>
      <View style={styles.promptCopy}><Text numberOfLines={1} style={styles.promptTitle}>{leader.name} is leading the bar</Text><Text style={styles.promptCaption}>{leader.serves} {leader.serves === 1 ? 'drink' : 'drinks'} poured tonight</Text></View>
      <WiggleIcon color={colors.faint} name="chevron-forward" size={17} />
    </WigglePressable> : null}

    {/* Everyone can walk out, owner included — an owner's exit hands the bar over rather than
        ending the night for the whole room. */}
    <View style={styles.exits}>
      {canEnd && live ? <SpringPressable containerStyle={styles.exitWrap} disabled={ending} onPress={onEnd} style={[styles.exit, ending && styles.exitBusy]}>
        {ending ? <ActivityIndicator color={colors.muted} size="small" /> : <WiggleIcon color={colors.muted} name="stop-circle-outline" size={14} />}
        <Text style={styles.exitText}>End event</Text>
      </SpringPressable> : null}
      <SpringPressable containerStyle={styles.exitWrap} disabled={leaving} onPress={onLeave} style={[styles.exit, leaving && styles.exitBusy]}>
        {leaving ? <ActivityIndicator color={colors.muted} size="small" /> : <WiggleIcon color={colors.muted} name="exit-outline" size={14} />}
        <Text style={styles.exitText}>Leave event</Text>
      </SpringPressable>
    </View>
  </>;
}

function OrdersTab({ runnerMode, onRunner, currentUserId, dashboard, event, onBar, onCancel, onComplete, onManual, onRequest, onServeEnd, onServeStart, onUndo, requests }: { runnerMode: boolean; onRunner: () => void; currentUserId: string | null; dashboard: EventDashboard; event: DrinkEvent; onBar: () => void; onCancel: (id: string) => void; onComplete: (id: string) => Promise<boolean>; onManual: () => void; onRequest: () => void; onServeEnd: (id: string) => void; onServeStart: (id: string) => void; onUndo: (id: string) => Promise<boolean>; requests: DrinkRequest[] }) {
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [visibleCount, setVisibleCount] = useState(60);
  const guest = dashboard.viewer_role === 'guest';
  // Mirrors complete_drink_request: whoever picks the ticket up finishes it.
  const canComplete = () => dashboard.can_manage;
  const open = requests.filter((request) => request.request_status === 'assigned');
  const visible = open.slice(0, visibleCount);
  return <>
    <View style={styles.ordersIntro}>
      {/* Siblings, not a Text inside a Text: a nested Text drops width, height and radius. */}
      <View style={styles.ordersIntroCopy}>
        <Text style={styles.sectionTitle}>{guest ? 'Your orders' : 'Live queue'}</Text>
        {open.length ? <View style={styles.queueCount}><Text style={styles.queueCountText}>{open.length}</Text></View> : null}
      </View>
    </View>

    <View style={[styles.orderViewRow, guest && styles.orderViewRowGuest]}>
      <View accessibilityLabel="Orders view" style={styles.orderViewToggle}>
        {(['list', 'grid'] as const).map((option) => <Pressable
          accessibilityLabel={`${option === 'list' ? 'List' : 'Grid'} view`}
          accessibilityRole="button"
          accessibilityState={{ selected: view === option }}
          key={option}
          onPress={() => setView(option)}
          style={[styles.orderViewOption, view === option && styles.orderViewSelected]}
        ><Ionicons color={view === option ? colors.inverse : colors.muted} name={option === 'list' ? 'list-outline' : 'grid-outline'} size={16} /></Pressable>)}
      </View>
      {!guest && event.status !== 'completed' ? <View style={styles.ordersActions}>
        <SpringPressable accessibilityLabel={runnerMode ? 'Turn runner mode off' : 'Turn runner mode on'} accessibilityRole="switch" accessibilityState={{ checked: runnerMode }} containerStyle={styles.addOrderWrap} onPress={onRunner} scaleTo={.9} style={runnerMode ? styles.addOrder : styles.editBar}><WiggleIcon color={runnerMode ? colors.inverse : colors.ink} name="walk-outline" size={20} /></SpringPressable>
        <SpringPressable accessibilityLabel="Edit what the bar has" containerStyle={styles.addOrderWrap} onPress={onBar} scaleTo={.9} style={styles.editBar}><WiggleIcon color={colors.ink} name="beer-outline" size={19} /></SpringPressable>
        <SpringPressable accessibilityLabel="Add a walk-up order" containerStyle={styles.addOrderWrap} onPress={onManual} scaleTo={.9} style={styles.addOrder}><WiggleIcon color={colors.inverse} name="add" size={21} /></SpringPressable>
      </View> : null}
    </View>

    {open.length ? <View style={view === 'grid' ? styles.orderGrid : styles.orderList}>{visible.map((request, index) => <OrderCard
      canComplete={!guest && canComplete() && event.status !== 'completed' && event.status !== 'cancelled'}
      compact={view === 'grid'}
      guest={guest}
      index={index}
      key={request.request_id}
      onCancel={() => onCancel(request.request_id)}
      onComplete={() => onComplete(request.request_id)}
      onServeEnd={() => onServeEnd(request.request_id)}
      onServeStart={() => onServeStart(request.request_id)}
      onUndo={() => onUndo(request.request_id)}
      request={request}
    />)}</View> : <EmptyState icon="checkmark-circle-outline" title="All clear" />}
    {visibleCount < open.length ? <Pressable accessibilityRole="button" onPress={() => setVisibleCount((count) => count + 60)} style={styles.moreOrders}>
      <Text style={styles.moreOrdersText}>Show more orders · {open.length - visibleCount} remaining</Text>
    </Pressable> : null}

    {guest && event.status !== 'completed' ? <SpringPressable containerStyle={styles.orderAgainWrap} onPress={onRequest} style={styles.orderAgain}>
      <Text style={styles.orderAgainText}>{open.length ? 'Order another drink' : 'Request a drink'}</Text>
      <WiggleIcon color={colors.ink} name="add" size={19} />
    </SpringPressable> : null}

  </>;
}

type OrderCardProps = {
  canComplete: boolean;
  compact: boolean;
  guest: boolean;
  index: number;
  onCancel: () => void;
  onComplete: () => Promise<boolean>;
  onServeEnd: () => void;
  onServeStart: () => void;
  onUndo: () => Promise<boolean>;
  request: DrinkRequest;
};

/**
 * Delivering a drink is the whole job, so it gets the whole moment: ink floods up the card, a tick
 * lands on it, then the ticket folds itself away and the queue closes the gap.
 */
function OrderCard({ canComplete, compact, guest, index, onCancel, onComplete, onServeEnd, onServeStart, onUndo, request }: OrderCardProps) {
  const [phase, setPhase] = useState<'idle' | 'serving' | 'held' | 'undoing'>('idle');
  const [collapsing, setCollapsing] = useState(false);
  const height = useRef(0);
  const cel = useRef(createCelebration()).current;
  const finish = useRef(onServeEnd);
  finish.current = onServeEnd;

  useEffect(() => {
    if (!collapsing) return;
    Animated.parallel([
      // Height cannot ride the native driver, so it lives on its own view away from the fade.
      Animated.timing(cel.collapse, { toValue: 0, duration: 430, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }),
      Animated.timing(cel.fade, { toValue: 0, duration: 330, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(({ finished }) => { if (finished) finish.current(); });
  }, [cel, collapsing]);

  const serve = async () => {
    if (phase !== 'idle') return;
    setPhase('serving');
    onServeStart();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const landed = setTimeout(() => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), 260);
    const reveal = new Promise<void>((resolve) => {
      Animated.parallel([
        Animated.timing(cel.wash, { toValue: 1, duration: 440, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.sequence([Animated.delay(170), Animated.spring(cel.tick, { toValue: 1, damping: 11, stiffness: 190, mass: .7, useNativeDriver: true })]),
        Animated.sequence([Animated.delay(340), Animated.timing(cel.label, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true })]),
      ]).start(() => resolve());
    });

    const [confirmed] = await Promise.all([onComplete(), reveal]);
    clearTimeout(landed);
    if (!confirmed) {
      setPhase('idle');
      onServeEnd();
      Animated.parallel([
        Animated.timing(cel.wash, { toValue: 0, duration: 240, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
        Animated.timing(cel.tick, { toValue: .4, duration: 200, useNativeDriver: true }),
        Animated.timing(cel.label, { toValue: 0, duration: 180, useNativeDriver: true }),
      ]).start();
      return;
    }
    // The card holds itself open on the delivered state so the way back is right where the thumb
    // already is. The draining line is the countdown; when it runs out the ticket folds away.
    setPhase('held');
    Animated.timing(cel.hold, { toValue: 1, duration: 2400, easing: Easing.linear, useNativeDriver: true })
      .start(({ finished }) => {
        if (!finished) return;
        cel.collapse.setValue(height.current || 240);
        setCollapsing(true);
      });
  };

  const takeBack = async () => {
    if (phase !== 'held') return;
    setPhase('undoing');
    cel.hold.stopAnimation();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const reverted = await onUndo();
    if (!reverted) {
      cel.collapse.setValue(height.current || 240);
      setCollapsing(true);
      return;
    }
    Animated.parallel([
      Animated.timing(cel.wash, { toValue: 0, duration: 320, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(cel.tick, { toValue: .4, duration: 240, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(cel.label, { toValue: 0, duration: 200, useNativeDriver: true }),
      Animated.timing(cel.hold, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(() => {
      setPhase('idle');
      onServeEnd();
    });
  };

  // A zero-proof order has no pour to call out, so 'none' never reaches the ticket.
  const spec = [request.alcohol, request.mixer].filter(Boolean).join('  ·  ');
  const service = manualServeDetails(request.notes);

  // A guest is watching one drink arrive; the bar is working a queue. Same data, different shape.
  if (guest) return <Entrance delay={Math.min(index * 60, 240)} style={compact && styles.orderGridItem}>
    <View style={[styles.guestCard, compact && styles.guestCardCompact]}>
      <View style={styles.guestStatus}>
        <View style={styles.guestStatusLeft}><PulseDot /><Text style={styles.guestStatusText}>BEING MADE</Text></View>
        <Text style={styles.guestWait}>{formatWait(request.created_at)}</Text>
      </View>

      <Text numberOfLines={2} style={[styles.guestDrink, compact && styles.guestDrinkCompact]}>{request.drink_name}</Text>
      {spec ? <Text numberOfLines={1} style={styles.guestSpec}>{spec}</Text> : null}
      {service ? <ServiceSpec serve={service} /> : null}


    </View>
    <WigglePressable onPress={onCancel} style={styles.cancelOrder}><Text style={styles.cancelOrderText}>Cancel this order</Text></WigglePressable>
  </Entrance>;

  return <Entrance delay={Math.min(index * 60, 240)} style={compact && styles.orderGridItem}>
    <Animated.View style={collapsing ? { height: cel.collapse, overflow: 'hidden' } : undefined}>
      <Animated.View style={cel.fadeStyle}>
        <View onLayout={(event) => { height.current = event.nativeEvent.layout.height; }} style={[styles.orderCard, compact && styles.orderCardCompact]}>
          <View style={styles.orderHeader}>
            <View style={styles.orderWho}>
              {!compact ? <Avatar name={orderFor(request)} size={44} /> : null}
              <View style={compact ? styles.orderWhoCopyCompact : styles.orderWhoCopy}>
                {!compact ? <Text style={styles.orderForLabel}>{isWalkUp(request) ? 'WALK-UP' : 'ORDER FOR'}</Text> : null}
                <Text numberOfLines={1} style={[styles.orderForName, compact && styles.orderForNameCompact]}>{orderFor(request)}</Text>
              </View>
            </View>
            <View style={styles.orderTiming}>{!compact ? <Text style={styles.orderSequence}>#{String(index + 1).padStart(2, '0')}</Text> : null}<Text style={styles.orderWait}>{formatWait(request.created_at)}</Text></View>
          </View>

          <Text numberOfLines={2} style={[styles.orderName, compact && styles.orderNameCompact]}>{request.drink_name}</Text>
          {spec ? <Text numberOfLines={1} style={styles.orderMeta}>{spec}</Text> : null}
          {service ? <ServiceSpec serve={service} /> : null}

          {canComplete ? <SpringPressable disabled={phase !== 'idle'} onPress={() => void serve()} style={[styles.doneOrder, compact && styles.doneOrderCompact]}>
            <Text style={[styles.doneOrderText, compact && styles.doneOrderTextCompact]}>{compact ? 'Delivered' : 'Mark as delivered'}</Text><WiggleIcon color={colors.inverse} name="checkmark" size={compact ? 14 : 18} />
          </SpringPressable> : null}

          <Animated.View pointerEvents="none" style={[styles.orderWash, cel.washStyle]} />
          <Animated.View pointerEvents={phase === 'held' ? 'auto' : 'none'} style={[styles.orderServed, cel.servedStyle]}>
            <Animated.View style={[styles.orderServedTick, cel.tickStyle]}><Ionicons color={colors.ink} name="checkmark" size={26} /></Animated.View>
            <Animated.View style={cel.labelStyle}><Text style={styles.orderServedText}>Delivered</Text></Animated.View>
            <Animated.View style={[styles.undoWrap, cel.labelStyle]}>
              <Pressable disabled={phase !== 'held'} hitSlop={16} onPress={() => void takeBack()}>
                <Text style={styles.undoInline}>{phase === 'undoing' ? 'Undoing' : 'Undo'}</Text>
              </Pressable>
              <View style={styles.undoTrack}><Animated.View style={[styles.undoDrain, cel.holdStyle]} /></View>
            </Animated.View>
          </Animated.View>
        </View>
      </Animated.View>
    </Animated.View>
  </Entrance>;
}

function ServiceSpec({ serve }: { serve: NonNullable<ReturnType<typeof manualServeDetails>> }) {
  const ice = serve.ice === 'none' ? 'No ice' : `${serve.ice} ice`;
  const glass = serve.glass === 'auto' ? 'House glass' : serve.glass;
  return <View style={styles.serveSpec}>
    <View style={styles.ratioBadge}><Text style={styles.ratioBadgeText}>{serve.ratio}</Text></View>
    <Text numberOfLines={1} style={styles.serveSpecText}>{ice}  ·  {glass}</Text>
  </View>;
}

function createCelebration() {
  const wash = new Animated.Value(0);
  const tick = new Animated.Value(.4);
  const label = new Animated.Value(0);
  const fade = new Animated.Value(1);
  const collapse = new Animated.Value(0);
  const hold = new Animated.Value(0);
  return {
    wash, tick, label, fade, collapse, hold,
    washStyle: { opacity: wash, transform: [{ scaleY: wash }] },
    servedStyle: { opacity: wash },
    tickStyle: { transform: [{ scale: tick }] },
    labelStyle: { opacity: label, transform: [{ translateY: label.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] },
    fadeStyle: { opacity: fade },
    holdStyle: { transform: [{ scaleX: hold.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }] },
  };
}

function GalleryTab({ canUpload, event, navigation, photos }: { canUpload: boolean; event: DrinkEvent; navigation: Props['navigation']; photos: EventPhoto[] }) {
  const [exporting, setExporting] = useState(false);

  const downloadGallery = async () => {
    if (!photos.length || exporting) return;
    setExporting(true);
    try {
      const fresh = await getEventPhotos(event.id);
      if (!fresh.length) {
        Alert.alert('Gallery changed', 'There are no photos to download now.');
        return;
      }
      const total = await exportEventGallery(fresh, event.title);
      Alert.alert('Gallery downloaded', `${total} ${total === 1 ? 'photo was' : 'photos were'} saved with their capture timestamps.`);
    } catch {
      Alert.alert('Could not download gallery', 'Allow photo access, check your connection, and try again.');
    } finally {
      setExporting(false);
    }
  };

  return <>
    <View style={styles.sectionHead}>
      <Text style={styles.sectionTitle}>Tonight</Text>
      <View style={styles.galleryHeadActions}>
        {photos.length ? <SpringPressable accessibilityLabel="Download gallery" disabled={exporting} onPress={() => void downloadGallery()} scaleTo={.9} style={[styles.downloadMini, exporting && styles.exitBusy]}>
          {exporting ? <ActivityIndicator color={colors.ink} size="small" /> : <WiggleIcon color={colors.ink} name="download-outline" size={18} />}
        </SpringPressable> : null}
        {canUpload ? <SpringPressable accessibilityLabel="Take photo" containerStyle={styles.cameraMiniWrap} onPress={() => navigation.navigate('EventCamera', { eventId: event.id })} scaleTo={.9} style={styles.cameraMini}><WiggleIcon color={colors.inverse} name="camera" size={18} /></SpringPressable> : null}
      </View>
    </View>
    {photos.length ? <View style={styles.photoGrid}>{photos.map((photo, index) => <Entrance delay={Math.min(index * 35, 210)} key={photo.id} style={styles.photoWrap}><Image accessibilityLabel={`Event photo ${index + 1}`} cachePolicy="none" contentFit="cover" recyclingKey={`${photo.id}-${photo.signed_url}`} source={{ uri: photo.signed_url }} style={styles.photo} transition={220} /></Entrance>)}</View> : <EmptyState icon="images-outline" title="No moments yet" />}
    {photos.length ? <SpringPressable onPress={() => navigation.navigate('EventGallery', { eventId: event.id, eventTitle: event.title, canUpload })} style={styles.viewAllPhotos}><Text style={styles.viewAllPhotosText}>View full gallery</Text><WiggleIcon color={colors.ink} name="arrow-forward" size={17} /></SpringPressable> : null}
  </>;
}

function TopTab({ bartenders, canInvite, onInvite }: { bartenders: BartenderStat[]; canInvite: boolean; onInvite: () => void }) {
  const pouring = bartenders.filter((person) => !person.pending);
  const waiting = bartenders.filter((person) => person.pending);
  const ranked = rankBartenders(pouring);
  const podium = ranked.slice(0, 3);
  const rest = ranked.slice(3);
  const leadServes = ranked[0]?.serves ?? 0;
  const podiumOrder = [1, 0, 2].flatMap((tier) => podium[tier] ? [{ person: podium[tier], tier }] : []);
  return <>
    <View style={styles.topHead}><Text style={styles.sectionTitle}>Top bartenders</Text></View>

    {podium.length ? <View style={styles.podium}>{podiumOrder.map((item) => <PodiumColumn key={item.person.id} person={item.person} tier={item.tier} />)}</View> : null}

    {rest.length ? <View style={styles.rankTable}>
      <View style={styles.rankHead}><Text style={styles.rankHeadPlace}>#</Text><Text style={styles.rankHeadName}>BARTENDER</Text><Text style={styles.rankHeadServes}>POURED</Text></View>
      {rest.map((person, index) => <Entrance delay={230 + index * 50} key={person.id}><View style={styles.rankRow}>
        <Text style={styles.rankPlace}>{person.place}</Text>
        <Avatar name={person.name} size={40} uri={person.avatarUrl} />
        <View style={styles.rankIdentity}>
          <Text numberOfLines={1} style={styles.rankName}>{person.name}</Text>
          <View style={styles.rankBarTrack}><View style={[styles.rankBarFill, { width: `${leadServes ? Math.max(4, Math.round((person.serves / leadServes) * 100)) : 4}%` }]} /></View>
        </View>
        <View style={styles.serveCopy}><Text style={styles.serveNumber}>{person.serves}</Text><Text style={styles.serveLabel}>served</Text></View>
      </View></Entrance>)}
    </View> : null}

    {waiting.length ? <>
      <Text style={styles.waitingLabel}>NOT POURING YET</Text>
      {waiting.map((person) => <View key={person.id} style={styles.waitingRow}>
        <Avatar name={person.name} size={38} uri={person.avatarUrl} />
        <View style={styles.rankIdentity}><Text numberOfLines={1} style={styles.rankName}>{person.name}</Text><Text style={styles.rankPending}>Invite pending</Text></View>
        <View style={styles.pendingDot} />
      </View>)}
    </> : null}

    {!bartenders.length ? <><EmptyState icon="trophy-outline" title="No pours yet" />{canInvite ? <SpringPressable onPress={onInvite} style={styles.barEdit}><Text style={styles.barEditText}>Invite bartender</Text><WiggleIcon color={colors.inverse} name="arrow-forward" size={19} /></SpringPressable> : null}</> : null}
  </>;
}

/**
 * The bartender's shelf, mid-service. Each spirit is the same bottle they stocked it with, draining
 * as the night goes: the level in the glass IS the meter reading, so the shelf can be read at arm's
 * length without parsing a single number. Drag across the pips to set a count, let go to save.
 */
function StockTab({ bar, menu, onCommit, onEdit, unrestricted }: {
  bar: BarItem[];
  menu: BarMenu;
  onCommit: (item: BarItem, next: number) => void;
  onEdit: () => void;
  unrestricted: boolean;
}) {
  // Ice sits above the spirits and is never filtered away: a bar always has ice, it just runs out.
  const ice = bar.find((item) => item.item_key === ICE) ?? null;
  const pours = bar
    .filter((item) => item.kind === 'alcohol' && item.available)
    .sort((a, b) => {
      const aPriority = TOP_POUR_KEYS.indexOf(a.item_key as typeof TOP_POUR_KEYS[number]);
      const bPriority = TOP_POUR_KEYS.indexOf(b.item_key as typeof TOP_POUR_KEYS[number]);
      return Number(inStock(b)) - Number(inStock(a))
        || Number(bPriority >= 0) - Number(aPriority >= 0)
        || (aPriority >= 0 && bPriority >= 0 ? aPriority - bPriority : a.name.localeCompare(b.name));
    });

  return <>
    <View style={styles.stockHead}>
      <Text style={styles.sectionTitle}>Stock</Text>
    </View>

    {/* Silent degradation is worse than a plain sentence when the schema is a migration behind. */}
    {bottleCountsReady() ? null : <View style={styles.barNotice}>
      <WiggleIcon color={colors.muted} name="information-circle-outline" size={15} />
      <Text style={styles.barNoticeText}>Bottle counts are off until the latest database migration is pushed.</Text>
    </View>}

    <View style={styles.stockList}>
      {ice ? <Entrance><StockRow item={ice} onCommit={onCommit} /></Entrance> : null}
      {pours.map((item, index) => (
        <Entrance delay={Math.min(60 + index * 40, 260)} key={item.id}>
          <StockRow item={item} onCommit={onCommit} />
        </Entrance>
      ))}
    </View>

    {pours.length || unrestricted ? null : <View style={styles.barEmpty}>
      <WiggleIcon color={colors.muted} name="beer-outline" size={26} />
      <Text style={styles.barEmptyTitle}>No alcohol listed</Text>
    </View>}

    <SpringPressable onPress={onEdit} style={styles.barEdit}>
      <Text style={styles.barEditText}>{unrestricted ? 'View the full menu' : pours.length ? 'Add or remove bottles' : 'Stock the bar'}</Text>
      <WiggleIcon color={colors.inverse} name="arrow-forward" size={19} />
    </SpringPressable>

    <View style={styles.barSummary}>
      <BarStat label="MIXERS" value={menu.mixers.length} />
      <BarStat label="WATERS" value={menu.waters.length} />
      <BarStat label="COCKTAILS" value={menu.cocktails.length} last />
    </View>
  </>;
}

function unitFor(item: BarItem) {
  return item.item_key === ICE ? 'bag' : 'bottle';
}

function StockRow({ item, onCommit }: { item: BarItem; onCommit: (item: BarItem, next: number) => void }) {
  /**
   * The dragged value stays local. Pushing every pip up to the screen re-rendered the whole
   * dashboard mid-gesture, which is what made the meter stutter; the parent only hears about it
   * when the thumb lifts.
   */
  const [draft, setDraft] = useState<{ base: number; value: number } | null>(null);
  const stored = item.quantity !== null ? Math.min(PIPS, item.quantity) : PIPS;
  const value = draft?.base === stored ? draft.value : stored;
  const live = value > 0;

  return <View style={[styles.stockRow, !live && styles.stockRowOut]}>
    {item.item_key === ICE
      ? <IceBag level={value / PIPS} />
      : <Bottle level={value / PIPS} tint={tintFor(item.item_key)} />}
    <View style={styles.stockCopy}>
      <View style={styles.stockNameRow}>
        <Text numberOfLines={1} style={styles.stockName}>{item.name}</Text>
        {!live ? <View style={styles.outPill}><Text style={styles.outPillText}>OUT</Text></View>
          : value <= 2 ? <View style={styles.lowPill}><Text style={styles.pillText}>LOW</Text></View>
          : null}
      </View>
      <BottleMeter onChange={(next) => setDraft({ base: stored, value: next })} onSettle={(next) => onCommit(item, next)} value={value} />
    </View>
  </View>;
}

/**
 * Relative horizontal dragging avoids jumps on touch-down and lets vertical touches scroll.
 */
export function BottleMeter({ onChange, onSettle, value }: { onChange: (next: number) => void; onSettle: (next: number) => void; value: number }) {
  const [width, setWidth] = useState(0);
  const live = useRef({ width, value, onChange, onSettle, origin: 0 });
  live.current = { ...live.current, width, value, onChange, onSettle };

  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    // Claim sideways movement only, so a vertical flick still scrolls the page under it.
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.8,
    onPanResponderTerminationRequest: () => true,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: () => {
      live.current.origin = live.current.value;
    },
    // Tracking the gesture's own delta rather than locationX: mid-drag locationX is reported
    // against whichever pip is under the finger, which made the value jump around.
    onPanResponderMove: (_event, gesture) => settle(live.current.origin + gesture.dx / Math.max(24, live.current.width / PIPS)),
    onPanResponderRelease: () => live.current.onSettle(live.current.value),
    onPanResponderTerminate: () => { live.current.value = live.current.origin; live.current.onChange(live.current.origin); },
  })).current;

  function settle(x: number) {
    const { width: track, value: current } = live.current;
    if (!track) return;
    const next = Math.max(0, Math.min(PIPS, Math.round(x)));
    if (next === current) return;
    void Haptics.impactAsync(next === 0 ? Haptics.ImpactFeedbackStyle.Rigid : Haptics.ImpactFeedbackStyle.Light);
    live.current.value = next;
    live.current.onChange(next);
  }

  return <View accessible accessibilityRole="adjustable" accessibilityLabel="Bottles in stock" accessibilityValue={{ min: 0, max: PIPS, now: value }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={({ nativeEvent }) => { settle(live.current.value + (nativeEvent.actionName === 'increment' ? 1 : -1)); live.current.onSettle(live.current.value); }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.meter} {...pan.panHandlers}>
    {Array.from({ length: PIPS }, (_, at) => (
      <View key={at} style={[styles.pip, at < value && styles.pipOn, at === value - 1 && styles.pipEdge]} />
    ))}
  </View>;
}

function BarStat({ label, last = false, value }: { label: string; last?: boolean; value: number }) {
  return <View style={[styles.barStat, !last && styles.barStatDivided]}>
    <Text style={styles.barStatValue}>{value}</Text>
    <Text style={styles.barStatLabel}>{label}</Text>
  </View>;
}

function PodiumColumn({ person, tier }: { person: RankedBartender; tier: number }) {
  const top = tier === 0;
  const height = tier === 0 ? 108 : tier === 1 ? 82 : 62;
  return <Entrance delay={60 + tier * 70} distance={22} duration={520} style={styles.podiumColumn}>
    <View style={styles.podiumTop}>
      {top && person.serves > 0 ? <View style={styles.crown}><Ionicons color={colors.inverse} name="trophy" size={12} /></View> : null}
      <View style={[styles.podiumRing, top && styles.podiumRingFirst]}><Avatar name={person.name} size={top ? 62 : 48} uri={person.avatarUrl} /></View>
      <Text numberOfLines={1} style={[styles.podiumName, top && styles.podiumNameFirst]}>{person.name}</Text>
      <Text style={[styles.podiumServeNumber, top && styles.podiumServeNumberFirst]}>{person.serves}</Text>
      <Text style={styles.podiumServeLabel}>served</Text>
    </View>
    {top
      ? <LinearGradient colors={['#2F2F2A', '#11110F']} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={[styles.pedestal, { height }]}><Text style={styles.pedestalNumberFirst}>{person.place}</Text></LinearGradient>
      : <View style={[styles.pedestal, styles.pedestalRest, { height }]}><Text style={styles.pedestalNumber}>{person.place}</Text></View>}
  </Entrance>;
}

function rankBartenders(list: BartenderStat[]): RankedBartender[] {
  const sorted = [...list].sort((a, b) => b.serves - a.serves || a.name.localeCompare(b.name));
  let place = 0;
  let previous = -1;
  return sorted.map((person, index) => {
    if (person.serves !== previous) {
      place = index + 1;
      previous = person.serves;
    }
    return { ...person, place };
  });
}

function Avatar({ name, size = 45, uri }: { name: string; size?: number; uri?: string | null }) {
  return <View style={[styles.avatar, { width: size, height: size, borderRadius: Math.round(size * .38) }]}>{uri ? <Image contentFit="cover" source={{ uri }} style={styles.avatarImage} transition={120} /> : <Text style={[styles.avatarInitial, { fontSize: Math.round(size * .29) }]}>{name.charAt(0).toUpperCase()}</Text>}</View>;
}

function InviteSheet({ canManage, event, invite, onClose, onPoster, onRole, role }: { canManage: boolean; event: DrinkEvent; invite: EventInvite | null; onClose: () => void; onPoster: () => void; onRole: (role: EventRole) => void; role: EventRole | null }) {
  const url = invite && role ? createInviteUrl(invite.token, role) : null;
  const [copied, setCopied] = useState(false);
  const [roleTrackWidth, setRoleTrackWidth] = useState(0);
  const roleSlide = useRef(new Animated.Value(Math.max(0, ROLES.indexOf(role ?? ROLES[0])))).current;
  const roleIndex = Math.max(0, ROLES.indexOf(role ?? ROLES[0]));
  const roleThumbWidth = Math.max(0, (roleTrackWidth - 8) / ROLES.length);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1900);
    return () => clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    roleSlide.stopAnimation();
    Animated.spring(roleSlide, {
      toValue: roleIndex,
      damping: 18,
      stiffness: 185,
      mass: 0.72,
      useNativeDriver: true,
    }).start();
  }, [roleIndex, roleSlide]);
  const copy = (link: string) => {
    copyInviteLink(link);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(true);
  };
  const selectRole = (nextRole: EventRole) => {
    if (nextRole === role) return;
    void Haptics.selectionAsync();
    onRole(nextRole);
  };
  return <Modal animationType="slide" onRequestClose={onClose} transparent visible={Boolean(role)}><View style={styles.modalBackdrop}><View style={styles.inviteSheet}>
    <View style={styles.sheetHead}><Text style={styles.sheetTitle}>Scan to join.</Text><IconButton accessibilityLabel="Close" color={colors.ink} name="close" onPress={onClose} size={19} style={styles.sheetClose} /></View>
    {/* Only the bar team hands out host and bartender roles; a guest can still bring friends in. */}
    {canManage ? <View onLayout={(layout) => setRoleTrackWidth(layout.nativeEvent.layout.width)} style={styles.roleSwitch}>
      {roleTrackWidth ? <Animated.View pointerEvents="none" style={[styles.roleSwitchThumb, { width: roleThumbWidth, transform: [{ translateX: roleSlide.interpolate({ inputRange: [0, ROLES.length - 1], outputRange: [0, roleThumbWidth * (ROLES.length - 1)] }) }] }]} /> : null}
      {ROLES.map((item, index) => <Pressable accessibilityRole="tab" accessibilityState={{ selected: role === item }} key={item} onPress={() => selectRole(item)} style={styles.roleSwitchItem}><View style={styles.roleSwitchLabel}><Text style={styles.roleSwitchText}>{ROLE_LABELS[item].singular}</Text><Animated.Text style={[styles.roleSwitchTextSelected, { opacity: roleSlide.interpolate({ inputRange: [index - 1, index, index + 1], outputRange: [0, 1, 0], extrapolate: 'clamp' }) }]}>{ROLE_LABELS[item].singular}</Animated.Text></View></Pressable>)}
    </View> : null}
    {url ? <>
      <View style={styles.qr}><QRCode backgroundColor={colors.inverse} color={colors.ink} quietZone={10} size={205} value={url} /></View>
      <View style={styles.inviteActions}>
        <SpringPressable containerStyle={styles.inviteActionWrap} onPress={() => copy(url)} style={styles.copyLink}><WiggleIcon color={colors.ink} name={copied ? 'checkmark' : 'link-outline'} size={17} /><Text style={styles.copyLinkText}>{copied ? 'Copied' : 'Copy link'}</Text></SpringPressable>
        <SpringPressable containerStyle={styles.inviteActionWrap} onPress={() => void Share.share({ message: `Join ${event.title} as ${role}: ${url}` })} style={styles.share}><WiggleIcon color={colors.inverse} name="share-outline" size={17} /><Text style={styles.shareText}>Share</Text></SpringPressable>
      </View>
      <SpringPressable onPress={onPoster} style={styles.posterAction}>
        <Text style={styles.posterTitle}>Printable sign</Text>
        <WiggleIcon color={colors.ink} name="print-outline" size={19} />
      </SpringPressable>
    </> : <View style={styles.qrFallback}>
      {/* Every member can read the event row, so the join code always works even when the
          token invite is out of reach. Never leave a spinner running on a dead end. */}
      <WiggleIcon color={colors.faint} name="qr-code-outline" size={26} />
      <Text style={styles.qrFallbackTitle}>QR unavailable</Text>
      <Text style={styles.qrFallbackText}>This event&apos;s scan code is not available to you. Share the event code instead — anyone can join with it.</Text>
      <Text style={styles.qrFallbackCode}>{event.join_code}</Text>
      <SpringPressable onPress={() => copy(event.join_code)} style={styles.copyLink}><WiggleIcon color={colors.ink} name={copied ? 'checkmark' : 'copy-outline'} size={17} /><Text style={styles.copyLinkText}>{copied ? 'Copied' : 'Copy code'}</Text></SpringPressable>
    </View>}
  </View></View></Modal>;
}

function EmptyState({ icon, text, title }: { icon: keyof typeof Ionicons.glyphMap; text?: string; title: string }) {
  return <View style={styles.empty}><Ionicons color={colors.muted} name={icon} size={23} /><Text style={styles.emptyTitle}>{title}</Text>{text ? <Text style={styles.emptyText}>{text}</Text> : null}</View>;
}

/** Walk-ups are flagged by the migration; the note prefix covers projects still waiting on it. */
function isWalkUp(request: DrinkRequest) {
  return Boolean(request.walk_up) || (request.notes ?? '').startsWith('Walk-up');
}

/** Who the drink is for. A walk-up shows the typed name, never whoever keyed it in. */
function orderFor(request: DrinkRequest) {
  const typed = (request.notes ?? '').match(/^(?:Walk-up for|For) ([^\n]+)/);
  return typed?.[1]?.trim() || request.requester_name;
}

function formatWait(createdAt: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000));
  return minutes < 1 ? 'now' : `${minutes}m`;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 58, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  headerButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  // Absolutely centred so the wordmark stays put whether the header carries one action or two.
  wordmark: { position: 'absolute', left: 0, right: 0, color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.8, textAlign: 'center' },
  eventHead: { paddingHorizontal: 23, paddingTop: 15, paddingBottom: 19 },
  eventMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  eventMetaText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 8, letterSpacing: .5 },
  title: { color: colors.ink, fontFamily: fonts.medium, fontSize: 28, lineHeight: 34, letterSpacing: -1.2, marginTop: 8 },
  tabs: { marginHorizontal: 20, height: 51, padding: TAB_INSET, borderRadius: 18, backgroundColor: colors.surface, flexDirection: 'row' },
  tabHighlight: { position: 'absolute', left: TAB_INSET, top: TAB_INSET, bottom: TAB_INSET, borderRadius: 14, backgroundColor: colors.canvas },
  tab: { flex: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabText: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7 },
  tabTextSelected: { color: colors.ink },
  content: { paddingHorizontal: 23, paddingTop: 24, paddingBottom: 56 },
  landed: { alignItems: 'center', paddingTop: 18, paddingBottom: 30 },
  landedStage: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center' },
  landedRing: { position: 'absolute', width: 72, height: 72, borderRadius: 36, borderWidth: 1, borderColor: colors.ink },
  landedTick: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  landedDrink: { color: colors.ink, fontFamily: fonts.regular, fontSize: 30, lineHeight: 37, letterSpacing: -1.4, textAlign: 'center', marginTop: 22 },
  landedWord: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 1.4, marginTop: 10, textTransform: 'uppercase' },
  hero: { paddingTop: 4, paddingBottom: 26 },
  heroHeadline: { color: colors.ink, fontFamily: fonts.regular, fontSize: 33, lineHeight: 41, letterSpacing: -1.6 },
  heroBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, maxWidth: 268, marginTop: 13 },
  heroAction: { height: 60, borderRadius: 20, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroActionText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  heroSecondary: { height: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  heroSecondaryText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11 },
  comingHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  comingPip: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.ink },
  comingKicker: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.6 },
  sweepTrack: { height: 2, borderRadius: 1, backgroundColor: colors.line, marginTop: 22, overflow: 'hidden' },
  sweepFill: { height: 2, borderRadius: 1, backgroundColor: colors.ink },
  comingActions: { flexDirection: 'row', gap: 9 },
  comingActionWrap: { flex: 1 },
  nudge: { height: 58, borderRadius: 19, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  nudgeDone: { opacity: .5 },
  nudgeText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  cancelOrderButton: { height: 58, borderRadius: 19, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  cancelOrderButtonText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 12 },
  wrappedCard: { borderRadius: 25, backgroundColor: colors.ink, paddingHorizontal: 19, paddingVertical: 17 },
  wrappedKicker: { color: colors.onInk, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.5 },
  wrappedTitle: { color: colors.inverse, fontFamily: fonts.regular, fontSize: 25, lineHeight: 30, letterSpacing: -1.1, marginTop: 7 },
  wrappedBody: { color: colors.onInk, fontFamily: fonts.regular, fontSize: 10, lineHeight: 15, marginTop: 5, maxWidth: 290 },
  wrappedAction: { height: 46, borderRadius: 15, backgroundColor: colors.inverse, paddingHorizontal: 15, marginTop: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrappedActionText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  blockHead: { marginTop: 34, marginBottom: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
  linkText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: .6 },
  crowdGroup: { paddingBottom: 18 },
  crowdGroupDivided: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 18 },
  crowdGroupHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 13 },
  crowdGroupLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.3 },
  crowdGroupCount: { color: colors.faint, fontFamily: fonts.medium, fontSize: 7 },
  crowdList: { gap: 15, paddingRight: 20 },
  morePeople: { alignSelf: 'flex-start', minHeight: 36, marginTop: 10, justifyContent: 'center' },
  morePeopleText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10 },
  crowdPerson: { width: 60, alignItems: 'center' },
  crowdName: { width: 66, color: colors.ink, fontFamily: fonts.medium, fontSize: 8, textAlign: 'center', marginTop: 8 },
  promptCopy: { flex: 1, marginLeft: 13, marginRight: 10 },
  promptTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  promptCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 4 },
  peekRow: { flexDirection: 'row', gap: 6 },
  peekWrap: { flex: 1, aspectRatio: .82 },
  peekPhoto: { width: '100%', height: '100%', borderRadius: 16, backgroundColor: colors.surface },
  stockHead: { marginBottom: 22 },
  barNotice: { flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 16, backgroundColor: colors.surface, paddingHorizontal: 14, paddingVertical: 13, marginBottom: 16 },
  barNoticeText: { flex: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 16 },
  stockList: { gap: 9 },
  stockRow: { borderRadius: 26, borderWidth: 1, borderColor: colors.line, paddingLeft: 18, paddingRight: 18, paddingVertical: 15, flexDirection: 'row', alignItems: 'center' },
  stockRowOut: { backgroundColor: colors.surface, borderColor: colors.surface },
  stockCopy: { flex: 1, marginLeft: 18 },
  stockNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stockName: { flexShrink: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 17, letterSpacing: -.6 },
  lowPill: { height: 20, paddingHorizontal: 8, borderRadius: 7, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  outPill: { height: 20, paddingHorizontal: 8, borderRadius: 7, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  pillText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: .9 },
  outPillText: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: .9 },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 44, marginTop: 10 },
  pip: { flex: 1, height: 26, borderRadius: 6, backgroundColor: colors.line },
  pipOn: { backgroundColor: colors.ink },
  // The last full pip is the level line, so the eye lands on where the count actually stops.
  pipEdge: { height: 32, borderRadius: 7 },
  barEmpty: { borderRadius: 26, backgroundColor: colors.surface, paddingHorizontal: 28, paddingVertical: 34, alignItems: 'center', marginTop: 14 },
  barEmptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, marginTop: 14 },
  barEdit: { height: 60, borderRadius: 20, backgroundColor: colors.ink, paddingHorizontal: 20, marginTop: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  barEditText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  barSummary: { flexDirection: 'row', marginTop: 26, paddingVertical: 4 },
  barStat: { flex: 1, alignItems: 'center' },
  barStatDivided: { borderRightWidth: 1, borderRightColor: colors.line },
  barStatValue: { color: colors.ink, fontFamily: fonts.medium, fontSize: 22, letterSpacing: -.9 },
  barStatLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.1, marginTop: 5 },
  barWrap: { marginTop: 26 },
  barCard: { minHeight: 72, borderRadius: 22, backgroundColor: colors.surface, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' },
  barCardEmpty: { backgroundColor: colors.ink },
  barIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  barIconEmpty: { backgroundColor: colors.inverse },
  onInkTitle: { color: colors.inverse },
  leaderPeek: { minHeight: 72, borderRadius: 22, backgroundColor: colors.surface, paddingHorizontal: 14, marginTop: 12, flexDirection: 'row', alignItems: 'center' },
  leaderBadge: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 45, height: 45, borderRadius: 17, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarInitial: { color: colors.ink, fontFamily: fonts.bold, fontSize: 12 },
  exits: { flexDirection: 'row', marginTop: 34, paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.line },
  exitWrap: { flex: 1 },
  exit: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  exitBusy: { opacity: .5 },
  exitText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 10.5 },
  ordersIntro: { marginBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ordersIntroCopy: { flex: 1, marginRight: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  queueCount: { minWidth: 30, height: 30, borderRadius: 11, paddingHorizontal: 8, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  queueCountText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13, letterSpacing: -.2 },
  addOrderWrap: { alignSelf: 'auto' },
  addOrder: { width: 48, height: 48, borderRadius: 17, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  ordersActions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginLeft: 10 },
  editBar: { width: 48, height: 48, borderRadius: 17, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  orderViewRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  orderViewRowGuest: { justifyContent: 'flex-end' },
  orderViewToggle: { flexDirection: 'row', padding: 3, gap: 2, borderRadius: 12, backgroundColor: colors.surface },
  orderViewOption: { width: 32, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  orderViewSelected: { backgroundColor: colors.ink },
  sectionHead: { minHeight: 55, marginBottom: 16, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  sectionTitle: { color: colors.ink, fontFamily: fonts.medium, fontSize: 20, letterSpacing: -.7 },
  sectionSubtitle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8, marginTop: 5 },
  sectionCount: { minWidth: 28, height: 28, borderRadius: 10, backgroundColor: colors.surface, color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, textAlign: 'center', textAlignVertical: 'center', paddingTop: 8 },
  orderList: { gap: 12 },
  orderGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  orderGridItem: { width: '48.5%' },
  moreOrders: { minHeight: 48, marginTop: 14, borderRadius: 15, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  moreOrdersText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  orderCard: { borderRadius: 28, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 18, overflow: 'hidden' },
  orderCardCompact: { borderRadius: 19, paddingHorizontal: 12, paddingTop: 13, paddingBottom: 12, minHeight: 173 },
  orderHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  orderWho: { flex: 1, flexDirection: 'row', alignItems: 'center', marginRight: 12 },
  orderWhoCopy: { flex: 1, marginLeft: 11 },
  orderWhoCopyCompact: { flex: 1 },
  orderForLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.1 },
  orderForName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 17, letterSpacing: -.5, marginTop: 3 },
  orderForNameCompact: { fontSize: 11, marginTop: 0 },
  orderLogged: { color: colors.faint, fontFamily: fonts.regular, fontSize: 9, marginTop: 4 },
  undoWrap: { alignItems: 'center', marginTop: 16 },
  undoInline: { color: colors.onInk, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: .4, textDecorationLine: 'underline' },
  undoTrack: { width: 74, height: 2, borderRadius: 1, backgroundColor: colors.onInkLine, marginTop: 10, overflow: 'hidden' },
  undoDrain: { width: '100%', height: 2, borderRadius: 1, backgroundColor: colors.inverse, transformOrigin: 'left' },
  orderTiming: { alignItems: 'flex-end', gap: 4 },
  orderSequence: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 11, letterSpacing: -.2 },
  orderWait: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: .8, textTransform: 'uppercase' },
  orderName: { color: colors.ink, fontFamily: fonts.regular, fontSize: 26, lineHeight: 31, letterSpacing: -1.15, marginTop: 20 },
  orderNameCompact: { fontSize: 17, lineHeight: 21, letterSpacing: -.6, marginTop: 13, minHeight: 42 },
  orderMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, lineHeight: 16, textTransform: 'capitalize', marginTop: 7 },
  serveSpec: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 11 },
  ratioBadge: { minWidth: 43, height: 28, borderRadius: 10, backgroundColor: colors.ink, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center' },
  ratioBadgeText: { color: colors.inverse, fontFamily: fonts.extraBold, fontSize: 11, letterSpacing: -.2 },
  serveSpecText: { flex: 1, color: colors.muted, fontFamily: fonts.semibold, fontSize: 8.5, textTransform: 'capitalize' },
  orderNote: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 10 },
  orderNoteText: { flex: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 9 },
  guestCard: { borderRadius: 26, backgroundColor: colors.surface, paddingHorizontal: 22, paddingTop: 20, paddingBottom: 8 },
  guestCardCompact: { borderRadius: 19, paddingHorizontal: 12, paddingTop: 13 },
  guestStatus: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  guestStatusLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  guestStatusText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.5 },
  guestWait: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 9 },
  guestDrink: { color: colors.ink, fontFamily: fonts.regular, fontSize: 27, lineHeight: 33, letterSpacing: -1.2, marginTop: 22 },
  guestDrinkCompact: { fontSize: 17, lineHeight: 21, letterSpacing: -.6, marginTop: 13 },
  guestSpec: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, lineHeight: 17, textTransform: 'capitalize', marginTop: 7 },
  guestFoot: { minHeight: 62, marginTop: 18, borderTopWidth: 1, borderTopColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: 11 },
  guestBartender: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 11 },
  cancelOrder: { height: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  cancelOrderText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10 },
  orderAgainWrap: { marginTop: 20 },
  orderAgain: { height: 58, borderRadius: 19, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  orderAgainText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  doneOrder: { height: 54, borderRadius: 18, backgroundColor: colors.ink, paddingHorizontal: 18, marginTop: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  doneOrderCompact: { height: 40, borderRadius: 12, paddingHorizontal: 11, marginTop: 12 },
  doneOrderText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  doneOrderTextCompact: { fontSize: 10 },
  orderWash: { ...StyleSheet.absoluteFill, borderRadius: 26, backgroundColor: colors.ink, transformOrigin: 'bottom' },
  orderServed: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 14 },
  orderServedTick: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.inverse, alignItems: 'center', justifyContent: 'center' },
  orderServedText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 1.4 },
  recentLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.3, marginTop: 36, marginBottom: 6 },
  recentRow: { minHeight: 66, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recentCopy: { flex: 1, marginRight: 14 },
  recentName: { color: colors.ink, fontFamily: fonts.medium, fontSize: 12 },
  recentPerson: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 4 },
  recentStatus: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: .5 },
  recentStatusDone: { color: colors.ink },
  cameraMiniWrap: { alignSelf: 'auto' },
  galleryHeadActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  downloadMini: { width: 44, height: 44, borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center' },
  cameraMini: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  viewAllPhotos: { minHeight: 52, marginTop: 14, paddingHorizontal: 16, borderRadius: 17, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  viewAllPhotosText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  photoWrap: { width: '49.2%', aspectRatio: .88 },
  photo: { width: '100%', height: '100%', borderRadius: 16, backgroundColor: colors.surface },
  topHead: { marginBottom: 18, paddingBottom: 18, borderBottomWidth: 1, borderBottomColor: colors.line },
  podium: { marginTop: 16, flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  podiumColumn: { flex: 1, alignItems: 'center' },
  podiumTop: { alignItems: 'center', paddingBottom: 13 },
  crown: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginBottom: 9 },
  podiumRing: { padding: 3, borderRadius: 26, borderWidth: 1, borderColor: colors.line },
  podiumRingFirst: { borderWidth: 2, borderColor: colors.ink },
  podiumName: { maxWidth: 100, color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, textAlign: 'center', marginTop: 9 },
  podiumNameFirst: { fontSize: 11 },
  podiumServeNumber: { color: colors.ink, fontFamily: fonts.medium, fontSize: 18, letterSpacing: -.7, marginTop: 7 },
  podiumServeNumberFirst: { fontSize: 25 },
  podiumServeLabel: { color: colors.muted, fontFamily: fonts.regular, fontSize: 7, marginTop: 1 },
  pedestal: { width: '100%', borderTopLeftRadius: 18, borderTopRightRadius: 18, alignItems: 'center', paddingTop: 13, overflow: 'hidden' },
  pedestalRest: { backgroundColor: colors.surface },
  pedestalNumber: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 27, lineHeight: 33, letterSpacing: -1.1 },
  pedestalNumberFirst: { color: colors.inverse, fontFamily: fonts.extraBold, fontSize: 35, lineHeight: 43, letterSpacing: -1.5 },
  rankTable: { marginTop: 30 },
  rankHead: { paddingBottom: 9, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center' },
  rankHeadPlace: { width: 30, color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.2 },
  rankHeadName: { flex: 1, color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.2 },
  rankHeadServes: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.2 },
  rankRow: { minHeight: 74, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line },
  rankPlace: { width: 30, color: colors.ink, fontFamily: fonts.extraBold, fontSize: 16, letterSpacing: -.6 },
  rankIdentity: { flex: 1, marginLeft: 12, marginRight: 12 },
  rankName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  rankBarTrack: { height: 4, borderRadius: 3, backgroundColor: colors.surface, marginTop: 8, overflow: 'hidden' },
  rankBarFill: { height: 4, borderRadius: 3, backgroundColor: colors.ink },
  rankPending: { color: colors.muted, fontFamily: fonts.regular, fontSize: 7, marginTop: 3 },
  waitingLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.3, marginTop: 30, marginBottom: 4 },
  waitingRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line },
  pendingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.faint, marginRight: 3 },
  serveCopy: { alignItems: 'flex-end' },
  serveNumber: { color: colors.ink, fontFamily: fonts.medium, fontSize: 17, letterSpacing: -.5 },
  serveLabel: { color: colors.muted, fontFamily: fonts.regular, fontSize: 7, marginTop: 1 },
  empty: { minHeight: 190, borderRadius: 22, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12, marginTop: 10 },
  emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, lineHeight: 15, textAlign: 'center', marginTop: 5 },
  
  
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' },
  inviteSheet: { minHeight: 550, borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: colors.canvas, padding: 22 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 35, letterSpacing: -1.2 },
  sheetClose: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  roleSwitch: { height: 46, borderRadius: 16, padding: 4, backgroundColor: colors.surface, flexDirection: 'row', marginTop: 21 },
  roleSwitchThumb: { position: 'absolute', left: 4, top: 4, bottom: 4, borderRadius: 12, backgroundColor: colors.ink },
  roleSwitchItem: { flex: 1, zIndex: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  roleSwitchLabel: { alignItems: 'center', justifyContent: 'center' },
  roleSwitchText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11 },
  roleSwitchTextSelected: { position: 'absolute', color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11 },
  qr: { alignSelf: 'center', marginTop: 24, borderRadius: 20, overflow: 'hidden' },
  qrFallback: { alignItems: 'center', paddingTop: 46, paddingHorizontal: 6 },
  qrFallbackTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, marginTop: 14 },
  qrFallbackText: { display: 'none' },
  qrFallbackCode: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 30, lineHeight: 37, letterSpacing: 7, marginTop: 26, marginBottom: 26 },
  inviteActions: { flexDirection: 'row', gap: 9, marginTop: 22 },
  inviteActionWrap: { flex: 1 },
  copyLink: { height: 54, borderRadius: 18, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  copyLinkText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  posterAction: { minHeight: 66, borderRadius: 18, backgroundColor: colors.surface, paddingHorizontal: 17, marginTop: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  posterTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  share: { height: 54, borderRadius: 18, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  shareText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11 },
});
