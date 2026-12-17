import { nativeMotionAvailable } from '../lib/nativeMotion';
import { useAmbientMotion } from '../lib/motionActivity';
import { AnimatedDisclosure } from '../components/AnimatedDisclosure';
import { EventPosts } from '../components/EventPosts';
import { EventMusicPlayer } from '../components/EventMusicPlayer';
import type { EventExitSurfaceProps } from '../components/EventExitSurfaceNative';
import { MotionSurface } from '../components/MotionSurface';
import { SmoothModal as Modal, ModalPresence } from '../components/SmoothModal';
import { EventSectionTabs } from '../components/EventSectionTabs';
import { VEnergyCan } from '../components/VEnergyCan';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { EventMeSheet } from '../components/EventMeSheet';
import { GuestOrderCard } from '../components/GuestOrderCard';
import { CocktailArtwork } from '../components/DrinkArtwork';
import { CoffeeCup } from '../components/CoffeeMenu';
import { AutoStockControl } from '../components/AutoStockControl';
import { getStockSettings, type StockSettings } from '../lib/stockAutomation';
import { InlineEventGallery } from '../components/InlineEventGallery';
import { EventCode } from '../components/EventCode';
import { AppAlert as Alert } from '../lib/dialogs';
import { goHomeSafely, navigationClock } from '../navigation/actions';
import { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Animated, AppState, BackHandler, Dimensions, Easing, FlatList, PanResponder, Platform, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Bottle } from '../components/Bottle';
import { IceBag } from '../components/IceBag';
import { InvitePoster } from '../components/InvitePoster';
import { ManualOrderSheet } from '../components/ManualOrderSheet';
import { VoiceOrderButton, VoiceOrderSheet } from '../components/VoiceOrder';
import { isDictationAvailable } from '../lib/dictation';
import { OrdersViewSlider } from '../components/OrdersViewSlider';
import { servingStrengthLabel } from '../lib/drinkStrength';
import { LiquidSegmentedControl } from '../components/LiquidSegmentedControl';
import { NativeActionSheet } from '../components/NativeActionSheet';
import { PartyGameEntry } from '../components/PartyGameEntry';
import { RollingCounter } from '../components/RollingCounter';
import { EventStatsSheet } from '../components/EventStatsSheet';
import { useOrderMemory } from '../lib/orderMemory';
import { useReducedMotion } from '../lib/motionPreferences';
import { ORDER_COLLAPSE_CURVE, ORDER_COLLAPSE_DURATION, ORDER_COLLAPSE_SPRING, ORDER_DETAIL_FADE_STOPS, ORDER_DETAIL_FADE_VALUES, ORDER_TICKET_GAP, ORDER_UNDO_DURATION } from '../lib/orderCollapseMotion';
import { createCoalescedRefresh, mergeHeldTickets } from '../lib/refresh';
import { Entrance, IconButton, SpringPressable, WiggleIcon, WigglePressable } from '../components/Motion';
import { usePlatinum } from '../lib/platinum';
import { SuccessTick } from '../components/SuccessTick';
import { errorSays, errorText } from '../lib/errors';
import { bottleCountsReady, buildBarMenu, drinkSpec, getEventBar, ICE, inStock, isFizzy, setBarQuantity, tintFor, TOP_POUR_KEYS, type BarItem, type BarMenu } from '../lib/bar';
import { cancelDrinkRequest, completeDrinkRequest, getEventDrinkRequests, getGuestDrinkUpdates, markDrinkPickedUp, manualServeDetails, nudgeDrinkRequest, reopenDrinkRequest, type DrinkRequest } from '../lib/drinks';
import { addRegisteredEventPerson, endEvent, EVENT_TYPES, getEvent, getEventDashboard, getEventServerCounts, isCrashPad, leaveEvent, ROLE_LABELS, type DrinkEvent, type EventDashboard, type EventPerson, type EventRole } from '../lib/events';
import { rememberCrashPad } from '../lib/crashPadIds';
import { getMyEventAccess, kickEventPerson, requestRoleChange } from '../lib/eventAccess';
import { exportEventGallery, getEventPhotos, type EventPhoto } from '../lib/gallery';
import { copyInviteLink, createInviteUrl, getEventInvites, requestBartender, type EventInvite } from '../lib/invites';
import { getFriends, type FriendProfile } from '../lib/friends';
import { RoleFriendPicker } from '../components/RoleFriendPicker';
import { LiquidSwitch } from '../components/LiquidSwitch';
import { getEventBeacon, refreshEventBeacon, setEventBeacon } from '../lib/nearbyEvents';
import { showDeliveredDrinkNotification, showLocalDrinkNotification } from '../lib/notifications';
import { LoadFailure } from '../components/LoadFailure';
import { withTimeout } from '../lib/network';
import { getPreferences } from '../lib/preferences';
import { supabase } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'EventDetails'>;
// Accelerates away and is still moving at speed as it crosses the bottom edge: an ease-in-out decelerated into
// the edge and read as the page stalling there before the pop.
const EVENT_EXIT_CURVE = [.4, 0, .9, .45] as const;
const EventExitSurface = nativeMotionAvailable
  ? (require('../components/EventExitSurfaceNative') as typeof import('../components/EventExitSurfaceNative')).EventExitSurfaceNative
  : EventExitSurfaceFallback;

function EventExitSurfaceFallback({ exiting, height, duration, curve, onExited, children }: EventExitSurfaceProps) {
  const offset = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!exiting) { offset.setValue(0); return; }
    const animation = Animated.timing(offset, {
      toValue: height, duration, easing: Easing.bezier(...curve), useNativeDriver: true, isInteraction: false,
    });
    animation.start(({ finished }) => { if (finished) onExited(); });
    return () => animation.stop();
  }, [curve, duration, exiting, height, offset, onExited]);
  return <Animated.View style={[styles.screen, { transform: [{ translateY: offset }] }]} pointerEvents={exiting ? 'none' : 'auto'}>{children}</Animated.View>;
}

const NativeOrderCollapse = nativeMotionAvailable ? (require('../components/OrderCollapseNative') as typeof import('../components/OrderCollapseNative')).OrderCollapseNative : null;
function OrderCollapse({ collapsing, radius, onCollapsed, progress, height, children }: { collapsing: boolean; radius: number; onCollapsed: () => void; progress: Animated.Value; height: number; children: ReactNode }) {
  if (NativeOrderCollapse) return <NativeOrderCollapse collapsing={collapsing} radius={radius} onCollapsed={onCollapsed}>{children}</NativeOrderCollapse>;
  const space = collapsing ? progress.interpolate({ inputRange: [0, 1], outputRange: [height + ORDER_TICKET_GAP, 0] }) : undefined;
  const shell = collapsing ? progress.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) : undefined;
  return <Animated.View style={{ height: space, paddingBottom: collapsing ? 0 : ORDER_TICKET_GAP }}>
    <Animated.View style={{ height: shell, borderRadius: radius, overflow: 'hidden', backgroundColor: collapsing ? colors.ink : undefined }}>
      {children}
    </Animated.View>
  </Animated.View>;
}

type DashboardTab = 'overview' | 'orders' | 'gallery' | 'top' | 'stock';
type DashboardPerson = EventPerson & { avatar_url?: string | null };
type BartenderStat = { id: string; profileId: string | null; name: string; avatarUrl: string | null; serves: number; pending: boolean };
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
/** Stock meter bars: 10% of the open container each, or one can each (a typed count can go past it). */
const PIPS = 10;
const ORDER_GRID_BATCH = 20;
const ORDER_EMPTY_TIMING = { duration: ORDER_COLLAPSE_DURATION, curve: ORDER_COLLAPSE_CURVE };
const ROLES: EventRole[] = ['host', 'bartender', 'guest'];

/**
 * A notification or link can re-point this same route at another event (navigate updates the focused
 * route's params in place). Remount per event so no queue, invites, stock or roster from the last one leaks in.
 */
export function EventDetailsScreen(props: Props) {
  return <EventDetailsContent key={props.route.params.eventId} {...props} />;
}

function EventDetailsContent({ navigation, route }: Props) {
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const exitPending = useRef(false);
  const [exiting, setExiting] = useState(false);
  // Android, opened by hand (not restored at launch): the page slides itself up, then builds the event.
  const entering = useRef(Platform.OS === 'android' && nativeMotionAvailable && !reduced && navigationClock.readyAt > 0 && Date.now() - navigationClock.readyAt > 600).current;
  const [landed, setLanded] = useState(!entering);
  // The built page has finished fading in over its outline.
  const [revealed, setRevealed] = useState(false);
  const reveal = useCallback(() => setRevealed(true), []);
  const land = useCallback(() => setLanded(true), []);
  // Should the landing never be reported, the event is still built.
  useEffect(() => { if (landed) return; const timer = setTimeout(land, 450); return () => clearTimeout(timer); }, [land, landed]);

  const returnHome = useCallback(() => {
    const state = navigation.getState();
    const current = state.routes[state.index];
    if (exitPending.current || current?.key !== route.key) return;
    if (!state.routeNames.includes('Home')) {
      goHomeSafely(navigation);
      return;
    }
    exitPending.current = true;
    const home = state.routes.slice(0, state.index).find((screen) => screen.name === 'Home');
    // The transparent route must have Home directly underneath it during the slide.
    if (!home || state.index !== 1) {
      navigation.reset({ ...state, index: 1, routes: [home ?? { name: 'Home', key: `${current.key}-home` }, current] });
    }
    navigation.setOptions({ animation: 'none' });
    setExiting(true);
  }, [navigation, route.key]);

  const finishExit = useCallback(() => {
    const state = navigation.getState();
    if (state.routes[state.index]?.key === route.key) {
      navigation.popTo('Home');
      return;
    }
    exitPending.current = false;
    navigation.setOptions({ animation: 'slide_from_bottom' });
    setExiting(false);
  }, [navigation, route.key]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      returnHome();
      return true;
    });
    return () => subscription.remove();
  }, [returnHome]));
  const [event, setEvent] = useState<DrinkEvent | null>(null);
  const [people, setPeople] = useState<DashboardPerson[]>([]);
  // Who ordered, by face: the bar's tickets show each guest's profile photo.
  const avatarByUser = useMemo(() => new Map(people.filter((person) => person.user_id).map((person) => [person.user_id as string, person.avatar_url ?? null])), [people]);
  const [bartenderStats, setBartenderStats] = useState<BartenderStat[]>([]);
  const [dashboard, setDashboard] = useState<EventDashboard | null>(null);
  const [invites, setInvites] = useState<EventInvite[]>([]);
  const [requests, setRequests] = useState<DrinkRequest[]>([]);
  const [bar, setBar] = useState<BarItem[]>([]);
  const [stockSettings, setStockSettings] = useState<StockSettings | null>(null);
  const stockSettingsRef = useRef(stockSettings); stockSettingsRef.current = stockSettings;
  const [photos, setPhotos] = useState<EventPhoto[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [tab, setTab] = useState<DashboardTab>(route.params.openTab ?? 'overview');
  const [inviteRole, setInviteRole] = useState<EventRole | null>(route.params.showInviteRole ?? null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const loadVersion = useRef(0);
  const focused = useRef(true);
  const [ending, setEnding] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [nudging, setNudging] = useState(false);
  const [nudgedId, setNudgedId] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [runnerMode, setRunnerMode] = useState(() => getPreferences().runner_mode);
  const stockWrites = useRef(new Map<string, Promise<void>>());
  const pendingStock = useRef(new Map<string, number>());
  const [posterOpen, setPosterOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [personActions, setPersonActions] = useState<DashboardPerson | null>(null);
  // Your own avatar opens the "you at this event" sheet: role switching, profile and settings.
  const [meOpen, setMeOpen] = useState(false);
  const [roleActions, setRoleActions] = useState(false);
  const knownRequests = useRef<Set<string>>(new Set());
  // Requests mid-delivery-animation. The queue holds still so a card is never yanked out from under it.
  const serving = useRef<Set<string>>(new Set());
  const confirmedDeliveries = useRef(new Set<string>());
  // A read started before a local delivery or undo cannot replace the newer queue.
  const queueVersion = useRef(0);
  const tabDefaulted = useRef(Boolean(route.params.openTab));

  const loadNow = useCallback(async () => {
    // Live changes keep arriving while the app is in the background; returning to it reloads once instead.
    if (!focused.current || AppState.currentState === 'background') return;
    const version = ++loadVersion.current;
    const queueAtRead = queueVersion.current;
    setLoadError(false);
    try {
      const [eventResult, stats, eventRequests] = await withTimeout(Promise.all([
        getEvent(route.params.eventId),
        getEventDashboard(route.params.eventId),
        getEventDrinkRequests(route.params.eventId),
      ]));
      if (version !== loadVersion.current) return;
      // A Stayover has no bar, orders or stock: it lives on its own screen.
      if (isCrashPad(eventResult.event)) { rememberCrashPad(eventResult.event.id); navigation.replace('CrashPad', { eventId: eventResult.event.id }); return; }
      // Nothing below depends on the guest's own updates, so the rest of the page is requested alongside them
      // (it used to wait: four round trips in a row before the page was complete).
      const pendingBartendersPromise = supabase
        ? supabase.from('bartender_requests').select('id,invitee_id,status').eq('event_id', route.params.eventId).eq('status', 'pending')
        : Promise.resolve({ data: [] });
      const secondary = Promise.allSettled([
        getEventInvites(route.params.eventId),
        getEventPhotos(route.params.eventId, 18),
        getEventBar(route.params.eventId, stats.viewer_role === 'host' || stats.viewer_role === 'bartender'),
        pendingBartendersPromise,
      ]);
      const serverCounts = supabase ? getEventServerCounts(route.params.eventId) : null;
      // Awaited further down; a failure is handled there, not reported as unhandled if this load is superseded first.
      serverCounts?.catch(() => undefined);
      const recent = stats.viewer_role === 'guest' && eventResult.currentUserId
        ? await getGuestDrinkUpdates(route.params.eventId, eventResult.currentUserId, route.params.notificationRequestId)
        : [];
      if (version !== loadVersion.current) return;
      setEvent(eventResult.event);
      setPeople(eventResult.people);
      setCurrentUserId(eventResult.currentUserId);
      setDashboard(stats);
      if (queueAtRead === queueVersion.current) {
        setRequests((current) => queueAtRead === queueVersion.current ? mergeHeldTickets([...eventRequests, ...recent], current, serving.current) : current);
        knownRequests.current = new Set(eventRequests.map((request) => request.request_id));
      }
      if (!tabDefaulted.current) {
        tabDefaulted.current = true;
        if (stats.viewer_role === 'bartender') setTab('orders');
      }
      setLoading(false);
      setRefreshing(false);
      const [invitesResult, photosResult, barResult, pendingResult] = await withTimeout(secondary);
      if (version !== loadVersion.current) return;
      if (invitesResult.status === 'fulfilled') setInvites(invitesResult.value);
      else setLoadError(true);
      if (photosResult.status === 'fulfilled') setPhotos(photosResult.value);
      else setLoadError(true);
      if (barResult.status === 'fulfilled') setBar(barResult.value.map((row) => pendingStock.current.has(row.id) ? { ...row, quantity: pendingStock.current.get(row.id)! } : row));
      else setLoadError(true);

      let enrichedPeople: DashboardPerson[] = eventResult.people;
      let nextBartenders: BartenderStat[] = eventResult.people
        .filter((person) => person.role === 'bartender' || person.role === 'host')
        .map((person) => ({ id: person.id, profileId: person.user_id, name: person.name, avatarUrl: null, serves: 0, pending: false }));

      if (supabase) {
        const client = supabase;
        const pendingBartenders = pendingResult.status === 'fulfilled' && !('error' in pendingResult.value && pendingResult.value.error)
          ? pendingResult.value.data ?? [] : [];
        if (pendingResult.status === 'rejected' || ('error' in pendingResult.value && pendingResult.value.error)) setLoadError(true);
        const drinksResult = await serverCounts!;
        if (version !== loadVersion.current) return;
        const userIds = [...new Set([
          ...eventResult.people.flatMap((person) => person.user_id ? [person.user_id] : []),
          ...pendingBartenders.map((request) => request.invitee_id),
          ...drinksResult.map((row) => row.served_by),
        ])];
        const readProfiles = async () => {
          const chunks: string[][] = [];
          for (let at = 0; at < userIds.length; at += 100) chunks.push(userIds.slice(at, at + 100));
          const pages = await Promise.all(chunks.map(async (ids) => {
            const { data, error } = await client.from('profiles').select('id,display_name,avatar_url').in('id', ids);
            if (error) throw error;
            return (data ?? []) as Array<{ id: string; display_name: string; avatar_url: string | null }>;
          }));
          return pages.flat();
        };
        const profiles = await readProfiles();
        if (version !== loadVersion.current) return;
        const avatarById = new Map(profiles.map((profile) => [profile.id as string, profile.avatar_url as string | null]));
        const servesById = new Map<string, number>();
        for (const row of drinksResult) {
          servesById.set(row.served_by, row.serves);
        }
        enrichedPeople = eventResult.people.map((person) => ({
          ...person,
          avatar_url: person.user_id ? avatarById.get(person.user_id) ?? null : null,
        }));
        nextBartenders = enrichedPeople
          .filter((person) => person.role === 'bartender' || person.role === 'host' || Boolean(person.user_id && servesById.get(person.user_id)))
          .map((person) => ({
            id: person.id,
            profileId: person.user_id,
            name: person.name,
            avatarUrl: person.avatar_url ?? null,
            serves: person.user_id ? servesById.get(person.user_id) ?? 0 : 0,
            pending: false,
          }))
          .concat(drinksResult
            .filter((row) => !enrichedPeople.some((person) => person.user_id === row.served_by))
            .map((row) => ({
              id: row.served_by,
              profileId: row.served_by,
              name: profiles.find((profile) => profile.id === row.served_by)?.display_name ?? 'Former bar team member',
              avatarUrl: avatarById.get(row.served_by) ?? null,
              serves: row.serves,
              pending: false,
            })))
          .concat(pendingBartenders
            .filter((request) => !enrichedPeople.some((person) => person.user_id === request.invitee_id && (person.role !== 'guest' || Boolean(servesById.get(request.invitee_id)))) && !drinksResult.some((row) => row.served_by === request.invitee_id))
            .map((request) => ({
              id: request.id,
              profileId: request.invitee_id,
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
      if (version === loadVersion.current) {
        setLoadError(true);
        const access = await getMyEventAccess(route.params.eventId).catch(() => null);
        if (version === loadVersion.current && access?.removed) {
          goHomeSafely(navigation);
        }
      }
    } finally {
      if (version === loadVersion.current) { setLoading(false); setRefreshing(false); }
    }
  }, [navigation, route.params.eventId, route.params.notificationRequestId]);

  const loadRef = useRef(loadNow);
  loadRef.current = loadNow;
  const fullRefresh = useMemo(() => createCoalescedRefresh(() => loadRef.current(), 650), [route.params.eventId]);
  const load = fullRefresh.run;

  const refreshRequestsNow = useCallback(async () => {
    if (!focused.current) return;
    const version = loadVersion.current;
    const queueAtRead = queueVersion.current;
    try {
      const [next, recent] = await Promise.all([
        getEventDrinkRequests(route.params.eventId),
        dashboard?.viewer_role === 'guest' && currentUserId
          ? getGuestDrinkUpdates(route.params.eventId, currentUserId, route.params.notificationRequestId)
          : Promise.resolve([]),
      ]);
      if (version !== loadVersion.current || queueAtRead !== queueVersion.current) return;
      if (dashboard?.can_manage) {
        const fresh = next.find((request) => request.request_status === 'assigned' && !knownRequests.current.has(request.request_id)
          && request.requester_id !== currentUserId && request.logged_by !== currentUserId);
        if (fresh) void showLocalDrinkNotification('Someone ordered a drink', `${fresh.requester_name} ordered ${fresh.drink_name}.`, route.params.eventId, fresh.request_id).catch(() => undefined);
      }
      knownRequests.current = new Set(next.map((request) => request.request_id));
      setRequests((current) => queueAtRead === queueVersion.current ? mergeHeldTickets([...next, ...recent], current, serving.current) : current);
    } catch { /* Preserve the current queue during a transient refresh failure. */ }
  }, [currentUserId, dashboard?.viewer_role, dashboard?.can_manage, route.params.eventId, route.params.notificationRequestId]);
  const refreshRequestsRef = useRef(refreshRequestsNow);
  refreshRequestsRef.current = refreshRequestsNow;
  const queueRefresh = useMemo(() => createCoalescedRefresh(() => refreshRequestsRef.current(), 300), [route.params.eventId]);
  const refreshRequests = queueRefresh.run;
  useEffect(() => { if (route.params.notificationRequestId && focused.current) void refreshRequests(); }, [refreshRequests, route.params.notificationRequestId]);

  useFocusEffect(useCallback(() => { focused.current = true; void load(); return () => { focused.current = false; loadVersion.current += 1; fullRefresh.cancelPending(); queueRefresh.cancelPending(); serving.current.clear(); confirmedDeliveries.current.clear(); }; }, [fullRefresh, load, queueRefresh]));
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
    const reload = () => fullRefresh.schedule();
    const focusedAt = Date.now();
    let subscribedOnce = false;
    const stockRefresh = createCoalescedRefresh(async () => {
      try {
        const [rows, settings] = await Promise.all([getEventBar(eventId), getStockSettings(eventId)]);
        if (!focused.current) return;
        setStockSettings(settings);
        setBar(rows.map((row) => pendingStock.current.has(row.id) ? { ...row, quantity: pendingStock.current.get(row.id)! } : row));
      } catch { /* Preserve the last stock snapshot until reconnect. */ }
    }, 350);
    void stockRefresh.run();
    // A burst of uploads (several guests at once) is one read, not one per photo.
    const photoRefresh = createCoalescedRefresh(async () => { try { const next = await getEventPhotos(eventId, 18); if (focused.current) setPhotos(next); } catch { /* Keep the photos already shown. */ } }, 500);
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') reload(); });
    const channel = client.channel(`event-live-${eventId}-${route.key}-${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'drink_requests', filter: `event_id=eq.${eventId}` }, () => queueRefresh.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_photos', filter: `event_id=eq.${eventId}` }, () => photoRefresh.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_bar_items', filter: `event_id=eq.${eventId}` }, () => stockRefresh.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_stock_settings', filter: `event_id=eq.${eventId}` }, () => stockRefresh.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bartender_requests', filter: `event_id=eq.${eventId}` }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_people', filter: `event_id=eq.${eventId}` }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_drinks', filter: `event_id=eq.${eventId}` }, reload)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'events', filter: `id=eq.${eventId}` }, reload)
      .subscribe((status) => {
        if (status !== 'SUBSCRIBED') return;
        // The first time, the page was read moments ago (on focus): only the order queue is caught up, instead of
        // loading the whole page a second time. A reconnect later on reloads everything it may have missed.
        if (!subscribedOnce && Date.now() - focusedAt < 5_000) queueRefresh.schedule(); else reload();
        subscribedOnce = true;
      });
    // Recover missed queue messages while the socket reconnects after a network change.
    const poll = setInterval(() => { if (AppState.currentState === 'active') { queueRefresh.schedule(); fullRefresh.schedule(); } }, 30_000);
    return () => { stockRefresh.cancelPending(); photoRefresh.cancelPending(); fullRefresh.cancelPending(); queueRefresh.cancelPending(); clearInterval(poll); foreground.remove(); void client.removeChannel(channel); };
  }, [fullRefresh, queueRefresh, route.params.eventId, route.key]));

  /**
   * When the bar marks a guest's drink delivered it should land on their dashboard, not just vanish
   * from the queue. Held for a few seconds, then the overview goes back to normal.
   */
  const [delivered, setDelivered] = useState<{ id: string; drink: string; pickup?: boolean } | null>(null);
  const celebrated = useRef<string | null>(null);
  useEffect(() => {
    const previous = requests.find((request) => request.request_id === celebrated.current);
    if (previous && previous.request_status !== 'completed') { celebrated.current = null; setDelivered(null); }
    const fresh = requests.find((request) => request.request_status === 'completed'
      && request.requester_id === currentUserId
      && request.logged_by !== currentUserId
      && request.completed_at
      && (Date.now() - new Date(request.completed_at).getTime() < 90000 || request.request_id === route.params.notificationRequestId));
    if (!fresh || celebrated.current === fresh.request_id) return;
    celebrated.current = fresh.request_id;
    setDelivered({ id: fresh.request_id, drink: fresh.drink_name, pickup: fresh.fulfilment_mode === 'pickup' });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [currentUserId, requests, route.params.notificationRequestId]);
  useEffect(() => {
    if (!delivered) return;
    const timer = setTimeout(() => setDelivered(null), 10000);
    return () => clearTimeout(timer);
  }, [delivered?.id]);

  const eventType = useMemo(() => EVENT_TYPES.find((item) => item.value === event?.event_type), [event?.event_type]);
  const hasStockedAlcohol = bar.some((item) => item.kind === 'alcohol' && inStock(item));
  const menu = useMemo(() => buildBarMenu(bar, event?.guests_can_order_anything === true), [bar, event?.guests_can_order_anything]);
  // AI bar scan sits on the Stock tab for drink2 Platinum members only.
  const { platinum } = usePlatinum();
  const platinumMember = platinum?.active === true;
  // Voice to drink (Platinum). Development builds without a speech recognizer (Expo Go) get a preview.
  const voiceReady = platinumMember && (isDictationAvailable() || __DEV__);
  const openBar = useCallback(() => {
    if (event) navigation.navigate('BarStock', { eventId: event.id, eventTitle: event.title });
  }, [event, navigation]);
  const commitBottles = useCallback((item: BarItem, next: number) => {
    if (!stockSettingsRef.current || stockSettingsRef.current.auto_quantity) return;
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
      queueVersion.current++;
      if (serving.current.has(requestId)) confirmedDeliveries.current.add(requestId);
      else {
        setRequests((current) => current.filter((request) => request.request_id !== requestId));
        if (focused.current) fullRefresh.schedule();
      }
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
  const pickup = async (requestId: string) => {
    try {
      await markDrinkPickedUp(requestId);
      setRequests((current) => current.filter((request) => request.request_id !== requestId));
      setDelivered((current) => current?.id === requestId ? null : current);
      await refreshRequests();
    } catch (error) { Alert.alert('Could not confirm pickup', errorText(error)); }
  };
  const serveEnd = (requestId: string) => {
    serving.current.delete(requestId);
    if (confirmedDeliveries.current.delete(requestId)) {
      queueVersion.current++;
      setRequests((current) => current.filter((request) => request.request_id !== requestId));
    }
    if (focused.current) fullRefresh.schedule();
  };
  const takeBack = async (requestId: string) => {
    try {
      await reopenDrinkRequest(requestId);
      confirmedDeliveries.current.delete(requestId);
      queueVersion.current++;
      return true;
    }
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
  const changeRole = (role: EventRole) => {
    if (!event || !dashboard || event.status === 'completed' || event.status === 'cancelled') return;
    void requestRoleChange(event.id, role).then((result) => {
          Alert.alert(result.pending ? 'Request sent' : 'Role changed', result.pending ? 'The bar team will review your request.' : `You are now a ${ROLE_LABELS[role].singular.toLowerCase()}.`);
          void load();
        }).catch((error) => Alert.alert('Could not change role', errorText(error)));
  };
  const openPerson = (person: DashboardPerson) => {
    if (person.user_id === currentUserId) {
      void Haptics.selectionAsync();
      setMeOpen(true);
    } else if (person.user_id) navigation.navigate('Profile', { profileId: person.user_id });
    else Alert.alert(person.name, 'This person has not joined with a profile yet.');
  };
  const kickPerson = (person: DashboardPerson) => {
    if (person.user_id === currentUserId) { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); setMeOpen(true); return; }
    if (!dashboard?.can_manage || !event || person.user_id === currentUserId || person.user_id === event.owner_id) return;
    Alert.alert(`Kick ${person.name}?`, 'Their pending drinks will be cancelled. They can request to join again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Kick from event', style: 'destructive', onPress: () => {
        void kickEventPerson(person.id).then(() => load()).catch((error) => Alert.alert('Could not kick this person', errorText(error)));
      } },
    ]);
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
    try { await leaveEvent(route.params.eventId); goHomeSafely(navigation); }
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

  // The whole screen (edge to edge, the window can be shorter) plus a margin, so nothing is left at the bottom.
  const surfaceProps = { exiting, height: Math.max(height, Dimensions.get('screen').height) + 24, duration: reduced ? 0 : 290, curve: EVENT_EXIT_CURVE, onExited: finishExit, entering, onEntered: land };
  // On its way up, and until the event has been read, the page is its own outline: the bar across the top, the
  // event's name where it will be, quiet blocks where the rest goes. Nothing on it moves, and the event itself is
  // built only once the page has landed, so neither the slide nor the wait has anything to stutter.
  const arriving = <ArrivingEvent title={event?.title ?? route.params.previewTitle} onBack={returnHome} />;
  if (!landed || loading) return <EventExitSurface {...surfaceProps}><SafeAreaView edges={['top', 'bottom']} style={styles.screen}>{arriving}</SafeAreaView></EventExitSurface>;
  if (!event || !dashboard) return <EventExitSurface {...surfaceProps}><LoadFailure message={loadError ? 'This event could not be loaded. Check your connection or event access.' : undefined} onBack={returnHome} onRetry={() => { setLoading(true); void load(); }} /></EventExitSurface>;

  const tabs = dashboard.can_manage ? [...TABS, STOCK_TAB] : TABS;
  const guestInvite = invites.find((item) => item.role === 'guest');
  const guestInviteUrl = guestInvite ? createInviteUrl(guestInvite.token, 'guest') : null;
  const openCount = requests.filter((request) => request.request_status === 'assigned').length;
  // A bartender keying in a walk-up must never see it as their own drink arriving. The note prefix
  // keeps that true on projects that have not run the walk-up migration yet.
  const incoming = requests.find((request) => request.request_status === 'assigned'
    && request.requester_id === currentUserId
    && request.logged_by !== currentUserId
    ) ?? null;
  const startLabel = new Intl.DateTimeFormat('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(event.starts_at));

  return (
    <EventExitSurface {...surfaceProps}>
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      {loadError ? <Pressable onPress={() => void load()} style={{ padding: 12 }}><Text style={{ color: colors.muted, fontFamily: fonts.medium, fontSize: 12, textAlign: 'center' }}>Some details couldn’t refresh. Tap to retry.</Text></Pressable> : null}
      <InviteSheet canManage={dashboard.can_manage} owner={event.owner_id === currentUserId} members={people} onPeopleChanged={() => void load()} event={event} invite={invites.find((item) => item.role === inviteRole) ?? null} onClose={() => setInviteRole(null)} onPoster={() => setPosterOpen(true)} onRole={setInviteRole} role={inviteRole} />
      {/* A sign on a wall always hands out the guest role, never host or bartender. */}
      <InvitePoster code={event.join_code} event={event} onClose={() => setPosterOpen(false)} url={guestInviteUrl} visible={posterOpen} />
      <ManualOrderSheet eventId={event.id} initialStock={bar} onClose={() => setManualOpen(false)} onCreated={() => void refreshRequests()} requests={requests} runnerMode={runnerMode} unrestricted={event.guests_can_order_anything === true} visible={manualOpen} />
      {voiceReady ? <VoiceOrderSheet visible={voiceOpen} onClose={() => setVoiceOpen(false)} eventId={event.id} mode={dashboard.viewer_role === 'guest' ? 'guest' : 'bar'} people={people.map((person) => person.name)} fullMenu={event.guests_can_order_anything === true} onSent={() => void refreshRequests()} /> : null}
      {currentUserId ? <EventMeSheet
        visible={meOpen}
        onClose={() => setMeOpen(false)}
        name={people.find((person) => person.user_id === currentUserId)?.name ?? 'You'}
        avatarUrl={people.find((person) => person.user_id === currentUserId)?.avatar_url}
        role={dashboard.viewer_role}
        eventTitle={event.title}
        isOwner={event.owner_id === currentUserId}
        canChangeRole={event.status !== 'completed' && event.status !== 'cancelled'}
        onChangeRole={async (role) => { const result = await requestRoleChange(event.id, role); void load(); return result; }}
        onViewProfile={() => navigation.navigate('Profile')}
        onSettings={() => navigation.navigate('Settings')}
      /> : null}
      <NativeActionSheet visible={Boolean(personActions)} title={personActions?.name ?? 'Your event profile'} message={`${ROLE_LABELS[dashboard.viewer_role].singular} · ${event.title}`} onClose={() => setPersonActions(null)} actions={[
        { label: 'View profile', icon: 'person-outline', onPress: () => navigation.navigate('Profile') },
        ...(event.status !== 'completed' && event.status !== 'cancelled' ? [{ label: 'Change role', detail: 'Choose how you take part in this event', icon: 'swap-horizontal-outline' as const, onPress: () => setRoleActions(true) }] : []),
      ]} />
      <NativeActionSheet visible={roleActions} title="Change your role" message={dashboard.viewer_role === 'guest' ? 'The bar team approves requests to become a host or bartender.' : 'Choose how you want to take part.'} onClose={() => setRoleActions(false)} actions={ROLES.filter((role) => role !== dashboard.viewer_role).map((role) => ({ label: ROLE_LABELS[role].singular, icon: role === 'host' ? 'key-outline' : role === 'bartender' ? 'wine-outline' : 'person-outline', onPress: () => changeRole(role) }))} />
      {/* The page fades in over its own outline as one piece, once it has been built and drawn. */}
      <View style={styles.loadedPage}>
      {revealed ? null : <View pointerEvents="none" style={StyleSheet.absoluteFill}>{arriving}</View>}
      <PageReveal still={reduced} onShown={reveal}>
      <OrdersTab showOrders={tab === 'orders'} header={<View style={styles.eventTop}>
      <View style={styles.header}>
        <View style={{flexDirection:'row',alignItems:'center'}}><IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={returnHome} size={21} style={styles.headerButton} />
        </View>
        <Text pointerEvents="none" style={styles.wordmark}>EVENT</Text>
        <View style={styles.headerActions}>
          <IconButton accessibilityLabel="Event statistics" color={colors.muted} name="stats-chart-outline" onPress={() => setStatsOpen(true)} size={17} style={styles.headerButton} />
          <IconButton accessibilityLabel="Show the invite QR code" color={colors.ink} name="qr-code-outline" onPress={() => setInviteRole('guest')} size={19} style={styles.headerButton} />
          <IconButton accessibilityLabel="Go home" color={colors.ink} name="home-outline" onPress={returnHome} size={19} style={styles.headerButton} />
        </View>
      </View>

      <View style={styles.eventHead}>
        <View style={styles.eventMeta}><Ionicons color={colors.muted} name={(eventType?.icon ?? 'ellipsis-horizontal-outline') as keyof typeof Ionicons.glyphMap} size={13} /><Text style={styles.eventMetaText}>{eventType?.label ?? 'Event'} - {startLabel}</Text></View>
        <Text accessibilityRole="header" style={[styles.title, { lineHeight: 39, paddingBottom: 3 }]}>{event.title}</Text>
      </View>

      <View style={styles.eventBody}>
      <TabBar onChange={setTab} tab={tab} tabs={tabs} />
      </View></View>} refreshing={refreshing} onRefresh={() => void refresh()} runnerMode={runnerMode} onRunner={() => setRunnerMode((value) => !value)} currentUserId={currentUserId} avatars={avatarByUser} dashboard={dashboard} event={event} onBar={openBar} onPickup={pickup} onUndo={takeBack} onCancel={confirmCancel} onComplete={complete} onManual={() => setManualOpen(true)} onRequest={() => navigation.navigate('DrinkRequest', { eventId: event.id, eventTitle: event.title, fullMenu: event.guests_can_order_anything })} onServeEnd={serveEnd} onServeStart={serveStart} requests={requests}>
        <Entrance key={`${tab}-${route.params.galleryRefreshKey ?? 0}`} distance={12} duration={330}>
        {tab === 'overview' ? <OverviewTab onGames={() => navigation.navigate('PartyGames', { eventId: event.id, eventTitle: event.title })} onPerson={openPerson} onKick={kickPerson} currentUserId={currentUserId} bartenders={bartenderStats} canEnd={dashboard.can_manage || alone} dashboard={dashboard} ending={ending} event={event} hasStockedAlcohol={hasStockedAlcohol} incoming={incoming} delivered={delivered} isOwner={event.owner_id === currentUserId} leaving={leaving} nudged={Boolean(incoming && nudgedId === incoming.request_id)} nudging={nudging} onBarTab={() => setTab('stock')} onCancelOrder={() => { if (incoming) confirmCancel(incoming.request_id); }} onEnd={confirmEnd} onGallery={() => setTab('gallery')} onLeave={confirmLeave} onNudge={() => { if (incoming) void nudge(incoming.request_id); }} onOrders={() => setTab('orders')} onRequest={() => navigation.navigate('DrinkRequest', { eventId: event.id, eventTitle: event.title, fullMenu: event.guests_can_order_anything })} onVoice={voiceReady ? () => setVoiceOpen(true) : undefined} onTop={() => setTab('top')} onWrapped={() => navigation.navigate('EventWrapped', { eventId: event.id })} openCount={openCount} people={people} photos={photos} /> : null}
        {tab === 'gallery' ? <InlineEventGallery canUpload={event.status !== 'completed' && event.status !== 'cancelled'} eventId={event.id} title={event.title} initialPhotos={photos} userId={currentUserId} manage={dashboard.can_manage} onCamera={() => navigation.navigate('EventCamera', { eventId: event.id })} /> : null}
        {tab === 'top' ? <TopTab bartenders={bartenderStats} canInvite={dashboard.can_manage && event.status !== 'completed' && event.status !== 'cancelled'} onInvite={() => setInviteRole('bartender')} onProfile={(profileId) => navigation.navigate('Profile', profileId === currentUserId ? undefined : { profileId })} /> : null}
        {tab === 'stock' ? <StockTab onScan={platinumMember ? () => navigation.navigate('BarScan', { eventId: event.id, autoQuantity: stockSettings?.auto_quantity ?? false }) : undefined} eventId={event.id} settings={stockSettings} onSettings={setStockSettings} bar={bar} menu={menu} onCommit={commitBottles} onEdit={openBar} unrestricted={event.guests_can_order_anything} /> : null}
        </Entrance>
      </OrdersTab>
      </PageReveal>
      </View>
      <ModalPresence>{statsOpen ? <EventStatsSheet eventId={event.id} total={dashboard.total_drinks} onClose={() => setStatsOpen(false)} /> : null}</ModalPresence>
    </SafeAreaView>
    </EventExitSurface>
  );
}

/** The event page before its event: the same top bar and layout, with still blocks where the content will be. */
function ArrivingEvent({ title, onBack }: { title?: string; onBack: () => void }) {
  return <View style={styles.loadedPage}>
    <View style={styles.eventTop}>
      <View style={styles.header}>
        <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={onBack} size={21} style={styles.headerButton} />
        <Text pointerEvents="none" style={styles.wordmark}>EVENT</Text>
      </View>
      <View style={styles.eventHead}>
        <View style={[styles.ghost, styles.ghostMeta]} />
        {title ? <Text accessibilityRole="header" style={[styles.title, { lineHeight: 39, paddingBottom: 3 }]}>{title}</Text> : <View style={[styles.ghost, styles.ghostTitle]} />}
      </View>
    </View>
    <View style={[styles.eventBody, styles.loadedPage]}>
      <View style={[styles.ghostOnCanvas, styles.ghostTabs]} />
      <View style={[styles.ghostOnCanvas, styles.ghostCard, { height: 132 }]} />
      <View style={[styles.ghostOnCanvas, styles.ghostCard, { height: 96 }]} />
      <View style={[styles.ghostOnCanvas, styles.ghostCard, { height: 96 }]} />
    </View>
  </View>;
}

/**
 * Fades the built page in over its outline. The fade starts a moment after the page exists, so the frame that
 * builds it (a long one) is over before anything moves, and runs on the UI thread as one flattened picture.
 */
const REVEAL_AFTER_MS = 34;
function PageReveal({ still, onShown, children }: { still: boolean; onShown: () => void; children: ReactNode }) {
  const opacity = useRef(new Animated.Value(still ? 1 : 0)).current;
  const [fading, setFading] = useState(!still);
  const shown = useRef(onShown); shown.current = onShown;
  useEffect(() => {
    if (still) { shown.current(); return; }
    let live = true;
    const wait = setTimeout(() => {
      if (!live) return;
      Animated.timing(opacity, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false })
        .start(() => { if (live) { setFading(false); shown.current(); } });
    }, REVEAL_AFTER_MS);
    return () => { live = false; clearTimeout(wait); };
  }, [opacity, still]);
  return <Animated.View renderToHardwareTextureAndroid={fading} style={[styles.loadedPage, { opacity }]}>{children}</Animated.View>;
}

/**
 * The tab bar answers the tap itself: it moves to the tab straight away, and the screen swaps the page over behind it
 * as a transition. (Handing the tap to the screen first meant the bar sat still until the whole new page had been
 * built, a second or so for a long stock list.)
 */
function TabBar({ onChange, tab, tabs }: { onChange: (tab: DashboardTab) => void; tab: DashboardTab; tabs: TabSpec[] }) {
  const [picked, setPicked] = useState(tab);
  // The screen can change tab on its own too (a link, a bartender landing on orders).
  useEffect(() => { setPicked(tab); }, [tab]);
  const pick = useCallback((next: DashboardTab) => { setPicked(next); startTransition(() => onChange(next)); }, [onChange]);
  return <EventSectionTabs options={tabs} value={picked} onChange={pick} />;
}

type OverviewProps = {
  onGames?: () => void;
  onPerson: (person: DashboardPerson) => void;
  onKick: (person: DashboardPerson) => void;
  currentUserId: string | null;
  bartenders: BartenderStat[];
  /** The bar team, or whoever is the last account left in the room. */
  canEnd: boolean;
  dashboard: EventDashboard;
  hasStockedAlcohol: boolean;
  delivered: { id: string; drink: string; pickup?: boolean } | null;
  ending: boolean;
  event: DrinkEvent;
  incoming: DrinkRequest | null;
  isOwner: boolean;
  leaving: boolean;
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
  /** Voice to drink (Platinum): present only when it can be offered. */
  onVoice?: () => void;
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
      Animated.spring(pop, { toValue: 1, damping: 12, stiffness: 170, mass: .7, useNativeDriver: true, isInteraction: false }),
      Animated.sequence([
        Animated.delay(120),
        Animated.timing(ring, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false }),
      ]),
    ]).start();
  }, [pop, ring]);
  return <View style={styles.landedStage}>
    <Animated.View style={[styles.landedRing, {
      opacity: ring.interpolate({ inputRange: [0, .1, 1], outputRange: [0, .3, 0] }),
      transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 2.3] }) }],
    }]} />
    <Animated.View style={[styles.landedTick, { transform: [{ scale: pop }] }]}>
      <SuccessTick disc={false} size={30} tickColor={colors.inverse} delay={140} />
    </Animated.View>
  </View>;
}

/** A slow breathing dot: the drink is being worked on right now. */
function PulseDot() {
  const active = useAmbientMotion();
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true, isInteraction: false }),
      Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.in(Easing.quad), useNativeDriver: true, isInteraction: false }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, pulse]);
  return <Animated.View style={[styles.comingPip, { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [.28, 1] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [.8, 1.15] }) }] }]} />;
}

/** The guest's open order: what it is, where it's up to, who has it, and the two things they can do. */
function IncomingOrderCard({ order, nudged, nudging, onNudge, onCancel }: { order: DrinkRequest; nudged: boolean; nudging: boolean; onNudge: () => void; onCancel: () => void }) {
  // "12m" is worked out at render time, so tick over on a slow clock while the card is up.
  const [, setClock] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setClock((value) => value + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  const coffee = !order.alcohol && !order.mixer && /(?:^|\n)Coffee: /.test(order.notes ?? '');
  const spec = coffee ? order.notes?.match(/(?:^|\n)Coffee: ([^\n]+)/)?.[1] : drinkSpec(order);
  const pickup = order.fulfilment_mode === 'pickup';
  const queued = order.assigned_bartender_name === 'Event bar';
  const wait = formatWait(order.created_at);
  return <View style={styles.incoming}>
    <View style={styles.incomingHead}>
      <View style={styles.comingHead}><PulseDot /><Text style={styles.comingKicker}>BEING MADE NOW</Text></View>
      <Text style={styles.incomingWait}>{wait === 'now' ? 'Just now' : `${wait} ago`}</Text>
    </View>

    <View style={styles.incomingMain}>
      <View style={styles.incomingArt}>{coffee
        ? <CoffeeCup liquid="#C9A27E" shape={/iced/i.test(order.drink_name) ? 'glass' : /espresso|macchiato|piccolo|cortado/i.test(order.drink_name) ? 'small' : 'cup'} milky={!/black|espresso|americano/i.test(order.drink_name)} height={62} />
        : <CocktailArtwork name={order.drink_name} tint="#C69A59" height={62} ice={!/beer|wine|cider/i.test(order.drink_name)} />}</View>
      <View style={styles.incomingCopy}>
        <Text numberOfLines={2} style={styles.incomingName}>{order.drink_name}</Text>
        <Text numberOfLines={1} style={styles.incomingSpec}>{[spec, pickup ? 'Pick up' : 'Delivered to you'].filter(Boolean).join('  ·  ')}</Text>
      </View>
    </View>

    <View accessible accessibilityLabel="Order progress: ordered, now being made, not ready yet" style={styles.tracker}>
      <View style={styles.trackerLine}>
        <View style={[styles.trackerNode, styles.trackerNodeDone]}><Ionicons name="checkmark" size={10} color={colors.inverse} /></View>
        <View style={[styles.trackerSegment, styles.trackerSegmentDone]} />
        <View style={[styles.trackerNode, styles.trackerNodeNow]}><PulseDot /></View>
        <SweepBar style={styles.trackerSegment} />
        <View style={styles.trackerNode} />
      </View>
      <View style={styles.trackerLabels}>
        <Text style={[styles.trackerLabel, styles.trackerLabelOn]}>Ordered</Text>
        <Text style={[styles.trackerLabel, styles.trackerLabelOn, styles.trackerLabelMid]}>Making</Text>
        <Text style={[styles.trackerLabel, styles.trackerLabelEnd]}>{pickup ? 'Ready' : 'Delivered'}</Text>
      </View>
    </View>

    <View style={styles.incomingBy}>
      {queued
        ? <View style={styles.incomingQueueIcon}><Ionicons name="time-outline" size={15} color={colors.ink} /></View>
        : <ProfileAvatar name={order.assigned_bartender_name} size={30} round />}
      <Text numberOfLines={1} style={styles.incomingByText}>{queued ? 'In the bar queue, next free bartender' : <><Text style={styles.incomingByName}>{order.assigned_bartender_name}</Text> is making it</>}</Text>
    </View>

    <View style={styles.incomingActions}>
      <SpringPressable containerStyle={styles.comingActionWrap} disabled={nudging || nudged} onPress={onNudge} style={[styles.nudge, (nudging || nudged) && styles.nudgeDone]}>
        {nudging ? <ActivityIndicator color={colors.inverse} /> : <>{nudged
          // Plain icon: the press wiggle is cut off mid-turn when the spinner swaps in, and would leave the tick tilted.
          ? <Ionicons color={colors.inverse} name="checkmark" size={16} />
          : <WiggleIcon color={colors.inverse} name="flash" size={15} />}<Text style={styles.nudgeText}>{nudged ? 'Nudged' : 'Hurry them up'}</Text></>}
      </SpringPressable>
      <SpringPressable accessibilityLabel="Cancel this order" onPress={onCancel} style={styles.cancelOrderButton}>
        <Text style={styles.cancelOrderButtonText}>Cancel</Text>
      </SpringPressable>
    </View>
  </View>;
}

/** An indeterminate sweep — progress you can feel without pretending to know how long it takes. */
function SweepBar({ style }: { style?: object }) {
  const active = useAmbientMotion();
  const [width, setWidth] = useState(0);
  const sweep = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!width || !active) return;
    const loop = Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 1650, easing: Easing.inOut(Easing.quad), useNativeDriver: true, isInteraction: false }));
    loop.start();
    return () => loop.stop();
  }, [active, sweep, width]);
  return <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={[styles.sweepTrack, style]}>
    {width ? <Animated.View style={[styles.sweepFill, { width: width * .38, transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: [-width * .38, width] }) }] }]} /> : null}
  </View>;
}

function OverviewTab({ onGames, onPerson, onKick, currentUserId, bartenders, canEnd, dashboard, delivered, ending, event, hasStockedAlcohol, incoming, isOwner, leaving, nudged, nudging, onBarTab, onCancelOrder, onEnd, onGallery, onLeave, onNudge, onOrders, onRequest, onVoice, onTop, onWrapped, openCount, people, photos }: OverviewProps) {
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [visiblePeople, setVisiblePeople] = useState<Record<EventRole, number>>({ host: 24, bartender: 24, guest: 24 });
  const live = event.status !== 'completed' && event.status !== 'cancelled';
  const ordering = dashboard.viewer_role === 'guest' && live;
  const needsStock = dashboard.can_manage && !hasStockedAlcohol;
  const leader = bartenders.filter((person) => !person.pending && person.serves > 0).sort((a, b) => b.serves - a.serves)[0];
  const peek = photos.slice(0, 3);
  // Sorted when the guest list changes, not on every render of the page.
  const groups = useMemo(() => ROLES.map((role) => ({ role, members: people.filter((person) => person.role === role).sort((a, b) => a.name.localeCompare(b.name)) })).filter((group) => group.members.length), [people]);
  return <>
    {live && delivered ? <Entrance key={delivered.id} distance={14} duration={420}>
      <View style={styles.landed}>
        <LandedTick />
        <Text style={styles.landedDrink}>{delivered.drink}</Text>
        <Text style={styles.landedWord}>{delivered.pickup ? 'Ready for collection' : 'Delivered'}</Text>
      </View>
    </Entrance> : live && incoming ? <Entrance key={incoming.request_id} distance={10} duration={380}>
      <IncomingOrderCard nudged={nudged} nudging={nudging} onCancel={onCancelOrder} onNudge={onNudge} order={incoming} />
    </Entrance> : live ? <>
      <View style={styles.hero}>
        <Text style={styles.heroHeadline}>{ordering ? `What are you\ndrinking?` : needsStock ? 'Stock the bar' : openCount ? `${openCount} ${openCount === 1 ? 'drink' : 'drinks'}\nwaiting.` : `The bar\nis clear.`}</Text>
      </View>
      <View style={styles.heroRow}>
        <SpringPressable containerStyle={styles.heroActionWrap} onPress={ordering ? onRequest : needsStock ? onBarTab : onOrders} style={styles.heroAction}>
          <Text style={styles.heroActionText}>{ordering ? 'Request a drink' : needsStock ? 'Stock the bar' : 'Open the queue'}</Text>
          <WiggleIcon color={colors.inverse} name="arrow-forward" size={19} />
        </SpringPressable>
        {onVoice && (ordering || (dashboard.can_manage && !needsStock)) ? <VoiceOrderButton onPress={onVoice} accessibilityLabel={ordering ? 'Order a drink by voice' : 'Log a drink by voice'} /> : null}
      </View>
    </> : event.status === 'cancelled' ? <EmptyState icon="close-circle-outline" title="This event was cancelled" /> : <SpringPressable onPress={onWrapped} style={styles.wrappedCard}>
      <Text style={styles.wrappedKicker}>EVENT WRAPPED</Text>
      <Text style={styles.wrappedTitle}>See the final story</Text>
      <Text style={styles.wrappedBody}>Every pour, every photo, every name from the night.</Text>
      <View style={styles.wrappedAction}><Text style={styles.wrappedActionText}>Open the recap</Text><WiggleIcon color={colors.ink} name="arrow-forward" size={19} /></View>
    </SpringPressable>}

    <EventPosts key={event.id} eventId={event.id} viewerId={currentUserId} composing={announcementOpen} onClose={() => setAnnouncementOpen(false)} />

    <EventMusicPlayer key={`music-${event.id}`} canManage={dashboard.can_manage} eventId={event.id} live={live} people={people} viewerId={currentUserId} />

    {dashboard.can_manage && live && hasStockedAlcohol ? <SpringPressable containerStyle={styles.barWrap} onPress={onBarTab} style={styles.barCard}>
      <View style={styles.barIcon}><WiggleIcon color={colors.inverse} name="beer-outline" size={17} /></View>
      <Text style={[styles.promptTitle, styles.promptCopy]}>The bar</Text>
      <WiggleIcon color={colors.faint} name="chevron-forward" size={17} />
    </SpringPressable> : null}

    <View style={styles.blockHead}><Text style={styles.sectionTitle}>Who is here</Text><Text style={styles.sectionCount}>{people.length}</Text></View>
    {groups.map((group, groupIndex) => <View key={group.role} style={[styles.crowdGroup, groupIndex ? styles.crowdGroupDivided : null]}>
      <View style={styles.crowdGroupHead}>
        <Text style={styles.crowdGroupLabel}>{(group.members.length === 1 ? ROLE_LABELS[group.role].singular : ROLE_LABELS[group.role].plural).toUpperCase()}</Text>
        <Text style={styles.crowdGroupCount}>{group.members.length}</Text>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.crowdList} horizontal showsHorizontalScrollIndicator={false}>{group.members.slice(0, visiblePeople[group.role]).map((person, index) => <Entrance delay={Math.min(groupIndex * 60 + index * 35, 260)} key={person.id} style={styles.crowdPerson}>
        <Pressable accessibilityRole="button" accessibilityLabel={person.user_id === currentUserId ? `${person.name}, your profile and event role` : `${person.name}, view profile`} accessibilityHint={dashboard.can_manage && person.user_id !== currentUserId && person.user_id !== event.owner_id ? 'Hold to remove from the event' : undefined} delayLongPress={500} onLongPress={live || person.user_id === currentUserId ? () => onKick(person) : undefined} onPress={() => onPerson(person)} style={{ alignItems: 'center' }}>
          <Avatar name={person.name} size={52} uri={person.avatar_url} />
          <Text numberOfLines={2} style={styles.crowdName}>{person.name}</Text>
        </Pressable>
      </Entrance>)}</ScrollView>
      {group.members.length > visiblePeople[group.role] ? <Pressable accessibilityRole="button" onPress={() => setVisiblePeople((current) => ({ ...current, [group.role]: current[group.role] + 24 }))} style={styles.morePeople}>
        <Text style={styles.morePeopleText}>Show more {ROLE_LABELS[group.role].plural.toLowerCase()} · {group.members.length - visiblePeople[group.role]} remaining</Text>
      </Pressable> : null}
    </View>)}

    {peek.length ? <>
      <View style={styles.blockHead}><Text style={styles.sectionTitle}>Tonight</Text><WigglePressable onPress={onGallery} style={styles.linkRow}><Text style={styles.linkText}>All photos</Text><WiggleIcon color={colors.ink} name="arrow-forward" size={13} /></WigglePressable></View>
      <View style={styles.peekRow}>{peek.map((photo, index) => <Entrance delay={index * 55} key={photo.id} style={styles.peekWrap}>
        {/* Keyed by photo, not by its signed URL (which changes on every refresh), and held in memory only, so a refresh never blanks and re-fades the peek. */}
        <Image accessibilityLabel={`Event photo ${index + 1}`} cachePolicy="memory-disk" contentFit="cover" recyclingKey={photo.id} source={{ uri: photo.signed_url, cacheKey: `event-photo-${photo.id}` }} style={styles.peekPhoto} transition={220} />
      </Entrance>)}</View>
    </> : null}

    {leader ? <WigglePressable onPress={onTop} style={styles.leaderPeek}>
      <View style={styles.leaderBadge}><WiggleIcon color={colors.inverse} name="trophy" size={14} /></View>
      <View style={styles.promptCopy}><Text style={styles.promptTitle}>{leader.name} is leading the bar</Text><Text style={styles.promptCaption}>{leader.serves} {leader.serves === 1 ? 'drink' : 'drinks'} poured tonight</Text></View>
      <WiggleIcon color={colors.faint} name="chevron-forward" size={17} />
    </WigglePressable> : null}

    <View style={styles.servedFooter}>
      <Text style={styles.servedFooterLabel}>TOTAL DRINKS SERVED</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {currentUserId ? <View style={{ width: 44 }} /> : null}
        <RollingCounter value={dashboard.total_drinks} />
        {currentUserId ? <Pressable accessibilityRole="button" accessibilityLabel="Write an announcement" onPress={() => setAnnouncementOpen(true)}
          style={{ width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }}>
          <WiggleIcon name="create-outline" size={19} color={colors.muted} />
        </Pressable> : null}
      </View>
    </View>
    {/* Everyone can walk out, owner included — an owner's exit hands the bar over rather than
        ending the night for the whole room. */}
    <View style={styles.exits}>
      {live && onGames ? <SpringPressable accessibilityRole="button" accessibilityLabel="Open party games" containerStyle={styles.exitWrap} onPress={onGames} style={styles.exit}><WiggleIcon color={colors.muted} name="dice-outline" size={14} /><Text style={styles.exitText}>Games</Text></SpringPressable> : null}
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

function OrdersTab({ header: eventHeader, children, showOrders, refreshing, onRefresh, runnerMode, onRunner, avatars, dashboard, event, onBar, onCancel, onComplete, onManual, onRequest, onServeEnd, onServeStart, onUndo, onPickup, requests }: { header: ReactNode; children: ReactNode; showOrders: boolean; refreshing: boolean; onRefresh: () => void; runnerMode: boolean; onRunner: () => void; currentUserId: string | null; avatars: Map<string, string | null>; dashboard: EventDashboard; event: DrinkEvent; onBar: () => void; onCancel: (id: string) => void; onComplete: (id: string) => Promise<boolean>; onManual: () => void; onRequest: () => void; onServeEnd: (id: string) => void; onServeStart: (id: string) => void; onUndo: (id: string) => Promise<boolean>; onPickup: (id: string) => Promise<void>; requests: DrinkRequest[] }) {
  const { view, setView, ready } = useOrderMemory();
  const [gridLimit, setGridLimit] = useState(ORDER_GRID_BATCH);
  const [collapsingTickets, setCollapsingTickets] = useState<Set<string>>(() => new Set());
  const held = useRef(new Set<string>());
  const [delivering, setDelivering] = useState(false);
  const reduced = useReducedMotion();
  const entry = useRef(new Animated.Value(0)).current;
  const entryMotion = useMemo(() => ({ opacity: entry, transform: [{ translateY: entry.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }), [entry]);
  useEffect(() => {
    entry.stopAnimation();
    if (!showOrders) { entry.setValue(0); return; }
    if (reduced || getPreferences().quiet_entrances) { entry.setValue(1); return; }
    const animation = Animated.timing(entry, { toValue: 1, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false });
    animation.start();
    return () => animation.stop();
  }, [entry, reduced, showOrders]);
  const guest = dashboard.viewer_role === 'guest';
  // Mirrors complete_drink_request: whoever picks the ticket up finishes it.
  const canComplete = () => dashboard.can_manage;
  const open = useMemo(() => requests.filter((request) => request.request_status === 'assigned' || (guest && request.request_status === 'completed' && request.fulfilment_mode === 'pickup')), [guest, requests]);
  // A walk-up typed as an @handle is looked up, so the ticket shows that person's name and photo instead of an "@".
  const tagged = useTaggedPeople(open);
  const clearing = open.length > 0 && open.every(({ request_id }) => collapsingTickets.has(request_id));
  const showAllClear = !open.length || clearing;
  const clearOpacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!showOrders || !showAllClear) { clearOpacity.setValue(0); return; }
    if (reduced || getPreferences().quiet_entrances) { clearOpacity.setValue(1); return; }
    const reveal = Animated.timing(clearOpacity, {
      toValue: 1, delay: 145, duration: 220,
      easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false,
    });
    reveal.start();
    return () => reveal.stop();
  }, [clearOpacity, reduced, showAllClear, showOrders]);
  // Keep grid tickets under one parent. Re-pairing rows remounts neighbouring tickets mid-undo.
  // Guests get one clean view: a card per order.
  const grid = !guest && view === 'grid';
  const rows = useMemo(() => {
    if (!showOrders || !open.length) return [];
    return grid ? [open.slice(0, gridLimit)] : open.map((request) => [request]);
  }, [grid, gridLimit, open, showOrders]);
  // The cards call through to whatever the latest handlers are, but are handed one unchanging set of actions, so a
  // ticket only re-renders when the ticket itself changes (not each time anything on the event page does).
  const latest = useRef({ onCancel, onComplete, onServeStart, onServeEnd, onPickup, onUndo });
  latest.current = { onCancel, onComplete, onServeStart, onServeEnd, onPickup, onUndo };
  const actions = useMemo<OrderActions>(() => ({
    cancel: (id) => latest.current.onCancel(id),
    complete: (id) => latest.current.onComplete(id),
    serveStart: (id) => { held.current.add(id); setDelivering(true); latest.current.onServeStart(id); },
    collapseStart: (id) => setCollapsingTickets((current) => new Set(current).add(id)),
    serveEnd: (id) => {
      held.current.delete(id);
      setDelivering(held.current.size > 0);
      setCollapsingTickets((current) => {
        if (!current.has(id)) return current;
        const next = new Set(current);
        next.delete(id);
        return next;
      });
      latest.current.onServeEnd(id);
    },
    pickup: (id) => latest.current.onPickup(id),
    undo: (id) => latest.current.onUndo(id),
  }), []);
  const header = <>
    <View style={styles.ordersIntro}>
      {/* Siblings, not a Text inside a Text: a nested Text drops width, height and radius. */}
      <View style={styles.ordersIntroCopy}>
        <Text style={styles.sectionTitle}>{guest ? 'Your orders' : 'Live queue'}</Text>
        <View accessibilityElementsHidden={!open.length} importantForAccessibility={open.length ? 'auto' : 'no-hide-descendants'} style={[styles.queueCount, !open.length && styles.queueCountHidden]}><Text style={styles.queueCountText}>{open.length}</Text></View>
      </View>
    </View>

    <View style={[styles.orderViewRow, guest && styles.orderViewRowGuest]}>
      {guest ? null : <OrdersViewSlider disabled={!ready || delivering} onChange={(next) => void setView(next).catch(() => Alert.alert('Could not save view', 'Your phone could not save this preference. Try again.'))} view={view} />}
      {!guest && event.status !== 'completed' && event.status !== 'cancelled' ? <View style={styles.ordersActions}>
        <SpringPressable accessibilityLabel={runnerMode ? 'Turn runner mode off' : 'Turn runner mode on'} accessibilityRole="switch" accessibilityState={{ checked: runnerMode }} containerStyle={styles.addOrderWrap} onPress={onRunner} scaleTo={.9} style={runnerMode ? styles.addOrder : styles.editBar}><WiggleIcon color={runnerMode ? colors.inverse : colors.ink} name="walk-outline" size={20} /></SpringPressable>
        <SpringPressable accessibilityLabel="Edit what the bar has" containerStyle={styles.addOrderWrap} onPress={onBar} scaleTo={.9} style={styles.editBar}><WiggleIcon color={colors.ink} name="beer-outline" size={19} /></SpringPressable>
        <SpringPressable accessibilityLabel="Add a walk-up order" containerStyle={styles.addOrderWrap} onPress={onManual} scaleTo={.9} style={styles.addOrder}><WiggleIcon color={colors.inverse} name="add" size={21} /></SpringPressable>
      </View> : null}
    </View>

  </>;
  return <FlatList keyboardShouldPersistTaps="handled"
    data={rows}
    keyExtractor={(row) => grid ? 'order-grid' : row[0].request_id}
    onEndReached={grid && gridLimit < open.length ? () => setGridLimit((limit) => Math.min(open.length, limit + ORDER_GRID_BATCH)) : undefined}
    onEndReachedThreshold={1}
    style={styles.eventScroll}
    contentContainerStyle={styles.eventScrollContent}
    initialNumToRender={10}
    maxToRenderPerBatch={8}
    windowSize={5}
    removeClippedSubviews={false}
    showsVerticalScrollIndicator={false}
    refreshControl={<RefreshControl onRefresh={onRefresh} refreshing={refreshing} tintColor={colors.ink} />}
    ListHeaderComponent={<View>{eventHeader}<View style={[styles.content, !showOrders && styles.overviewContent]}>{showOrders ? <Animated.View style={entryMotion}>{header}</Animated.View> : children}</View></View>}
    renderItem={({ item: row, index: rowIndex }) => <Animated.View style={[grid ? styles.orderGridWrap : styles.orderRow, !grid && guest && styles.guestRowGap, entryMotion]}>{row.map((request, column) => <View key={request.request_id} style={grid ? [styles.orderGridCell, guest && styles.guestGridGap] : styles.orderCell}><OrderSlot
      actions={actions} canComplete={!guest && canComplete() && event.status !== 'completed' && event.status !== 'cancelled'}
      compact={grid} guest={guest} index={grid ? column : rowIndex} request={request} avatar={tagged.get(taggedHandle(request) ?? '')?.avatar ?? orderAvatar(request, avatars)} who={tagged.get(taggedHandle(request) ?? '')?.name}
    /></View>)}</Animated.View>}
    ListFooterComponent={showOrders ? <>
      <AnimatedDisclosure open={showAllClear} timing={ORDER_EMPTY_TIMING}>
        <Animated.View style={[styles.orderEmpty, { opacity: clearOpacity }]}><EmptyState icon="checkmark-circle-outline" title="All clear" /></Animated.View>
      </AnimatedDisclosure>
      {guest && event.status !== 'completed' && event.status !== 'cancelled' ? <View style={styles.orderFooter}><SpringPressable containerStyle={styles.orderAgainWrap} onPress={onRequest} style={styles.orderAgain}>
        <Text style={styles.orderAgainText}>{open.length ? 'Order another drink' : 'Request a drink'}</Text>
        <WiggleIcon color={colors.ink} name="add" size={19} />
      </SpringPressable></View> : null}
    </> : undefined}
  />;
}

type OrderCardProps = {
  canComplete: boolean;
  compact: boolean;
  guest: boolean;
  index: number;
  onCancel: () => void;
  onComplete: () => Promise<boolean>;
  onServeEnd: () => void;
  onCollapseStart: () => void;
  onServeStart: () => void;
  onUndo: () => Promise<boolean>;
  onPickup: () => Promise<void>;
  request: DrinkRequest;
  /** The guest's profile photo, when the ticket is theirs. */
  avatar?: string | null;
  /** The name to show in place of a typed @handle, once the handle is found. */
  who?: string;
};

type OrderActions = {
  cancel: (id: string) => void; complete: (id: string) => Promise<boolean>; serveStart: (id: string) => void; collapseStart: (id: string) => void;
  serveEnd: (id: string) => void; pickup: (id: string) => Promise<void>; undo: (id: string) => Promise<boolean>;
};
/** One ticket in the queue: binds the shared actions to its request, so the card's own props never change needlessly. */
const OrderSlot = memo(function OrderSlot({ actions, request, ...card }: Pick<OrderCardProps, 'avatar' | 'who' | 'canComplete' | 'compact' | 'guest' | 'index' | 'request'> & { actions: OrderActions }) {
  const id = request.request_id;
  const bound = useMemo(() => ({
    onCancel: () => actions.cancel(id), onComplete: () => actions.complete(id), onServeStart: () => actions.serveStart(id),
    onCollapseStart: () => actions.collapseStart(id), onServeEnd: () => actions.serveEnd(id), onPickup: () => actions.pickup(id), onUndo: () => actions.undo(id),
  }), [actions, id]);
  return <OrderCard {...card} {...bound} request={request} />;
});

function OrderCard({ avatar, who, canComplete, compact, guest, index, onCancel, onComplete, onCollapseStart, onServeEnd, onServeStart, onUndo, onPickup, request }: OrderCardProps) {
  const [phase, setPhase] = useState<'idle' | 'serving' | 'held' | 'undoing'>('idle');
  const reduced = useReducedMotion();
  const [collapsing, setCollapsing] = useState(false);
  // Once the ink has flooded the card, the card's own frame (white fill + pale hairline) turns ink too,
  // so nothing light is left to rim the card when it shrinks and fades away.
  const [inked, setInked] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const collectingRef = useRef(false);
  const height = useRef(0);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [cel] = useState(createCelebration);
  const finish = useRef(onServeEnd);
  finish.current = onServeEnd;
  const active = useRef(true);
  const working = useRef(false);
  const heldTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { active.current = true; return () => {
    active.current = false;
    if (heldTimer.current) clearTimeout(heldTimer.current);
    for (const value of [cel.wash, cel.tick, cel.ring, cel.label, cel.fade, cel.collapse, cel.hold, cel.squish]) value.stopAnimation();
    if (working.current) finish.current();
  }; }, [cel]);

  useEffect(() => {
    if (!collapsing || NativeOrderCollapse) return;
    Animated.parallel([
      // Height cannot ride the native driver, so it lives on its own view away from the fade.
      reduced ? Animated.timing(cel.collapse, { toValue: 1, duration: 0, useNativeDriver: false, isInteraction: false }) : Animated.spring(cel.collapse, { toValue: 1, ...ORDER_COLLAPSE_SPRING, useNativeDriver: false, isInteraction: false }),
      reduced ? Animated.timing(cel.fade, { toValue: 1, duration: 0, useNativeDriver: true, isInteraction: false }) : Animated.spring(cel.fade, { toValue: 1, ...ORDER_COLLAPSE_SPRING, useNativeDriver: true, isInteraction: false }),
    ]).start(({ finished }) => { if (finished) { working.current = false; finish.current(); } });
  }, [cel, collapsing, reduced]);

  const serve = async () => {
    if (phase !== 'idle' || working.current) return;
    working.current = true;
    setPhase('serving');
    onServeStart();
    const confirmed = await onComplete();
    if (!active.current) return;
    if (!confirmed) {
      setPhase('idle');
      working.current = false;
      onServeEnd();
      return;
    }
    setPhase('held');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    const timing = (value: Animated.Value, delay: number, duration: number, easing = Easing.bezier(.22, 1, .36, 1)) => Animated.timing(value, {
      toValue: 1, delay: reduced ? 0 : delay, duration: reduced ? 0 : duration,
      easing, useNativeDriver: true, isInteraction: false,
    });
    Animated.parallel([
      // Squish, then a gooey settle while the ink floods out of the button like a drop spreading.
      // `timing` always targets 1; the squish must rest at 0 or the card stays squashed.
      reduced ? Animated.timing(cel.squish, { toValue: 0, duration: 0, useNativeDriver: true, isInteraction: false }) : Animated.sequence([
        Animated.timing(cel.squish, { toValue: 1, duration: 90, easing: Easing.out(Easing.quad), useNativeDriver: true, isInteraction: false }),
        Animated.spring(cel.squish, { toValue: 0, damping: 7, stiffness: 260, mass: .6, useNativeDriver: true, isInteraction: false }),
      ]),
      timing(cel.label, 320, 380),
      Animated.timing(cel.hold, { toValue: 1, duration: ORDER_UNDO_DURATION, easing: Easing.linear, useNativeDriver: true, isInteraction: false }),
    ]).start();
    timing(cel.wash, 40, 420, Easing.bezier(.25, .9, .3, 1)).start(({ finished }) => {
      if (finished && active.current) setInked(true);
    });
    heldTimer.current = setTimeout(() => {
      if (!active.current) return;
      onCollapseStart();
      setCollapsing(true);
    }, ORDER_UNDO_DURATION);
  };

  const takeBack = async () => {
    if (phase !== 'held' || collapsing) return;
    setPhase('undoing');
    if (heldTimer.current) clearTimeout(heldTimer.current);
    cel.hold.stopAnimation();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (!reduced) Animated.sequence([
      Animated.timing(cel.squish, { toValue: -1, duration: 80, easing: Easing.out(Easing.quad), useNativeDriver: true, isInteraction: false }),
      Animated.spring(cel.squish, { toValue: 0, damping: 9, stiffness: 260, mass: .6, useNativeDriver: true, isInteraction: false }),
    ]).start();
    const reverted = await onUndo();
    if (!active.current) return;
    if (!reverted) {
      onCollapseStart();
      setCollapsing(true);
      return;
    }
    // Hand the white frame back before the ink drains, so the retreating drop reveals the ticket.
    setInked(false);
    Animated.parallel([
      Animated.timing(cel.wash, { toValue: 0, duration: reduced ? 0 : 240, easing: Easing.in(Easing.cubic), useNativeDriver: true, isInteraction: false }),
      Animated.timing(cel.label, { toValue: 0, duration: reduced ? 0 : 160, useNativeDriver: true, isInteraction: false }),
      Animated.timing(cel.hold, { toValue: 0, duration: reduced ? 0 : 160, useNativeDriver: true, isInteraction: false }),
    ]).start(() => {
      cel.ring.setValue(0);
      setPhase('idle');
      working.current = false;
      onServeEnd();
    });
  };

  // A zero-proof order has no pour to call out, so 'none' never reaches the ticket.
  const spec = drinkSpec(request, '  ·  ');
  const service = manualServeDetails(request.notes);
  const pickup = request.fulfilment_mode === 'pickup';
  const pickupPill = pickup ? <View style={styles.pickupPill}><Text style={styles.pickupPillText}>PICK UP</Text></View> : null;

  // A guest is watching one drink arrive; the bar is working a queue. Same data, different shape.
  if (guest) return <GuestOrderCard request={request} index={index} onCancel={onCancel} onPickup={onPickup} />;

  return <Entrance delay={Math.min(index * 60, 240)}>
    <OrderCollapse collapsing={collapsing} radius={compact ? 19 : 28} progress={cel.collapse} height={height.current} onCollapsed={() => { working.current = false; finish.current(); }}>
      {/* Android fades each child separately unless the layer is flattened; that let the white card
          fill bleed through the ink mid-fade. Composite the whole card offscreen while it collapses. */}
      <Animated.View needsOffscreenAlphaCompositing={collapsing} renderToHardwareTextureAndroid={collapsing} style={NativeOrderCollapse || reduced ? undefined : cel.fadeStyle}>
        <Animated.View style={cel.squishStyle}>
        <View onLayout={(event) => {
          const { width, height: h } = event.nativeEvent.layout;
          height.current = h;
          if (Math.abs(width - box.w) > 1 || Math.abs(h - box.h) > 1) setBox({ w: width, h });
        }} style={[styles.orderCard, compact && styles.orderCardCompact, (inked || collapsing) && styles.orderCardInked]}>
          <View style={styles.orderHeader}>
            <View style={styles.orderWho}>
              <ProfileAvatar name={(who ?? orderFor(request)).replace(/^@/, '')} uri={avatar} size={compact ? 26 : 46} round />
              <View style={compact ? styles.orderWhoCopyCompact : styles.orderWhoCopy}>
                {!compact ? <Text style={styles.orderForLabel}>{isWalkUp(request) ? 'WALK-UP' : 'ORDER FOR'}</Text> : null}
                <Text numberOfLines={1} style={[styles.orderForName, compact && styles.orderForNameCompact]}>{who ?? orderFor(request)}</Text>
              </View>
            </View>
            <View style={styles.orderTiming}>{!compact ? <Text style={styles.orderSequence}>#{String(index + 1).padStart(2, '0')}</Text> : null}<Text style={styles.orderWait}>{formatWait(request.created_at)}</Text></View>
          </View>

          <Text style={[styles.orderName, compact && styles.orderNameCompact]}>{request.drink_name}</Text>
          {spec ? <Text style={styles.orderMeta}>{spec}</Text> : null}
          {service ? <ServiceSpec serve={service} /> : null}
          {pickupPill}

          {canComplete ? <SpringPressable disabled={phase !== 'idle'} accessibilityState={{ busy: phase === 'serving' }} onPress={() => void serve()} style={[styles.doneOrder, compact && styles.doneOrderCompact]}>
            <Text style={[styles.doneOrderText, compact && styles.doneOrderTextCompact]}>{phase === 'serving' ? 'Confirming' : pickup ? 'Mark as ready' : compact ? 'Done' : 'Mark as done'}</Text>
            {phase === 'serving' ? <ActivityIndicator color={colors.inverse} size="small" /> : <WiggleIcon color={colors.inverse} name="checkmark" size={compact ? 14 : 18} />}
          </SpringPressable> : null}

          <Animated.View pointerEvents="none" style={box.w ? washDrop(box, compact, cel.wash) : [styles.orderWash, cel.washStyle]} />
          <Animated.View pointerEvents={phase === 'held' && !collapsing ? 'auto' : 'none'} accessibilityElementsHidden={phase === 'idle' || phase === 'serving'} importantForAccessibility={phase === 'idle' || phase === 'serving' ? 'no-hide-descendants' : 'auto'} style={[styles.orderServed, cel.servedStyle]}>
            <View style={styles.orderServedMark}>
              {phase === 'held' || phase === 'undoing' ? <SuccessTick size={44} delay={140} /> : null}
            </View>
            <Animated.View style={cel.labelStyle}><Text accessibilityLiveRegion="polite" style={styles.orderServedText}>{pickup ? 'Ready' : 'Delivered'}</Text></Animated.View>
            <Animated.View style={[styles.undoWrap, cel.labelStyle]}>
              <Pressable accessibilityRole="button" disabled={phase !== 'held' || collapsing} hitSlop={10} onPress={() => void takeBack()}>
                <Text style={styles.undoInline}>{phase === 'undoing' ? 'Undoing' : 'Undo'}</Text>
              </Pressable>
              <View style={styles.undoTrack}><Animated.View style={[styles.undoDrain, cel.holdStyle]} /></View>
            </Animated.View>
          </Animated.View>
        </View>
        </Animated.View>
      </Animated.View>
    </OrderCollapse>
  </Entrance>;
}

function ServiceSpec({ serve }: { serve: NonNullable<ReturnType<typeof manualServeDetails>> }) {
  const ice = serve.ice === 'none' ? 'No ice' : `${serve.ice} ice`;
  const glass = serve.glass === 'auto' ? 'House glass' : serve.glass === 'highball' ? 'Tall glass' : serve.glass === 'rocks' ? 'Short glass' : serve.glass;
  return <View style={styles.serveSpec}>
    {serve.strengthAdjusted && !['1:0', '0:1'].includes(serve.ratio) ? <View style={styles.ratioBadge}><Text style={styles.ratioBadgeText}>{servingStrengthLabel(serve.ratio)}</Text></View> : null}
    <Text style={styles.serveSpecText}>{ice}  ·  {glass}</Text>
  </View>;
}

/**
 * The ink for "Delivered" spreads out of the button like a drop: a circle centred on the button that
 * grows past the card's far corner. The card's rounded, clipped frame trims it to shape.
 */
function washDrop(box: { w: number; h: number }, compact: boolean, wash: Animated.Value) {
  const cx = box.w / 2, cy = box.h - (compact ? 32 : 40);
  const radius = Math.hypot(Math.max(cx, box.w - cx), Math.max(cy, box.h - cy)) + 4;
  return {
    position: 'absolute' as const, left: cx - radius, top: cy - radius, width: radius * 2, height: radius * 2, borderRadius: radius, backgroundColor: colors.ink,
    opacity: wash.interpolate({ inputRange: [0, .08, 1], outputRange: [0, 1, 1] }),
    transform: [{ scale: wash.interpolate({ inputRange: [0, 1], outputRange: [.04, 1] }) }],
  };
}

function createCelebration() {
  const wash = new Animated.Value(0);
  const tick = new Animated.Value(.4);
  const ring = new Animated.Value(0);
  const label = new Animated.Value(0);
  const fade = new Animated.Value(0);
  const collapse = new Animated.Value(0);
  const hold = new Animated.Value(0);
  const squish = new Animated.Value(0);
  return {
    wash, tick, ring, label, fade, collapse, hold, squish,
    // The card gives like a jelly when the order lands: a little wider and shorter, then it wobbles back.
    squishStyle: { transform: [
      { scaleX: squish.interpolate({ inputRange: [-1, 0, 1], outputRange: [.985, 1, 1.022] }) },
      { scaleY: squish.interpolate({ inputRange: [-1, 0, 1], outputRange: [1.02, 1, .955] }) },
    ] },
    // Uniform fade and scale: squashing vertically distorted the card's rounded corners.
    washStyle: { opacity: wash, transform: [{ scale: wash.interpolate({ inputRange: [0, 1], outputRange: [.97, 1] }) }] },
    servedStyle: { opacity: wash },
    tickStyle: { opacity: tick.interpolate({ inputRange: [.4, .7, 1], outputRange: [0, 1, 1] }), transform: [{ scale: tick }, { rotate: tick.interpolate({ inputRange: [.4, 1], outputRange: ['-14deg', '0deg'] }) }] },
    ringStyle: { opacity: ring.interpolate({ inputRange: [0, .25, 1], outputRange: [0, .65, 0] }), transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [.86, 1.48] }) }] },
    labelStyle: { opacity: label, transform: [{ translateY: label.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] },
    fadeStyle: {
      opacity: fade.interpolate({ inputRange: ORDER_DETAIL_FADE_STOPS, outputRange: ORDER_DETAIL_FADE_VALUES }),
      transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [0, -12] }) }],
    },
    holdStyle: { transform: [{ scaleX: hold.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }] },
  };
}


function TopTab({ bartenders, canInvite, onInvite, onProfile }: { bartenders: BartenderStat[]; canInvite: boolean; onInvite: () => void; onProfile: (profileId: string) => void }) {
  const pouring = bartenders.filter((person) => !person.pending);
  const waiting = bartenders.filter((person) => person.pending);
  const ranked = rankBartenders(pouring);
  const podium = ranked.slice(0, 3);
  const rest = ranked.slice(3);
  const leadServes = ranked[0]?.serves ?? 0;
  const podiumOrder = [1, 0, 2].map((tier) => ({ person: podium[tier] ?? null, tier }));
  return <>
    <View style={styles.topHead}><Text style={styles.sectionTitle}>Top bartenders</Text></View>

    {podium.length ? <View style={styles.podium}>{podiumOrder.map((item) => item.person ? <PodiumColumn key={item.person.id} person={item.person} tier={item.tier} onProfile={onProfile} /> : <View key={`empty-${item.tier}`} pointerEvents="none" style={styles.podiumColumn} />)}</View> : null}

    {rest.length ? <View style={styles.rankTable}>
      <View style={styles.rankHead}><Text style={styles.rankHeadPlace}>#</Text><Text style={styles.rankHeadName}>BARTENDER</Text><Text style={styles.rankHeadServes}>POURED</Text></View>
      {rest.map((person, index) => <Entrance delay={230 + index * 50} key={person.id}><View style={styles.rankRow}>
        <Text style={styles.rankPlace}>{person.place}</Text>
        <Avatar name={person.name} size={40} uri={person.avatarUrl} />
        <View style={styles.rankIdentity}>
          <Text style={styles.rankName}>{person.name}</Text>
          <View style={styles.rankBarTrack}><View style={[styles.rankBarFill, { width: `${leadServes ? Math.max(4, Math.round((person.serves / leadServes) * 100)) : 4}%` }]} /></View>
        </View>
        <View style={styles.serveCopy}><Text style={styles.serveNumber}>{person.serves}</Text><Text style={styles.serveLabel}>served</Text></View>
      </View></Entrance>)}
    </View> : null}

    {waiting.length ? <>
      <Text style={styles.waitingLabel}>NOT POURING YET</Text>
      {waiting.map((person) => <View key={person.id} style={styles.waitingRow}>
        <Avatar name={person.name} size={38} uri={person.avatarUrl} />
        <View style={styles.rankIdentity}><Text style={styles.rankName}>{person.name}</Text><Text style={styles.rankPending}>Invite pending</Text></View>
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
function StockTab({ bar, menu, onCommit, onEdit, unrestricted, eventId, settings, onSettings, onScan }: {
  /** AI bar scan: only passed for drink2 Platinum members. */
  onScan?: () => void;
  eventId: string;
  settings: StockSettings | null;
  onSettings: (settings: StockSettings) => void;
  bar: BarItem[];
  menu: BarMenu;
  onCommit: (item: BarItem, next: number) => void;
  onEdit: () => void;
  unrestricted: boolean;
}) {
  // Ice sits above the spirits and is never filtered away: a bar always has ice, it just runs out.
  const ice = bar.find((item) => item.item_key === ICE) ?? null;
  const pours = bar
    .filter((item) => item.kind !== 'cocktail' && item.item_key !== ICE && item.available)
    .sort((a, b) => {
      const aPriority = TOP_POUR_KEYS.indexOf(a.item_key as typeof TOP_POUR_KEYS[number]);
      const bPriority = TOP_POUR_KEYS.indexOf(b.item_key as typeof TOP_POUR_KEYS[number]);
      return Number(bPriority >= 0) - Number(aPriority >= 0)
        || (aPriority >= 0 && bPriority >= 0 ? aPriority - bPriority : a.name.localeCompare(b.name));
    });

  // A long bar is built a screenful first, then the rest a few rows at a time, so the page is there at once and
  // nothing it does afterwards holds up a frame for long.
  const [built, setBuilt] = useState(STOCK_FIRST);
  useEffect(() => {
    if (built >= pours.length) return;
    const timer = setTimeout(() => setBuilt((count) => count + STOCK_STEP), 40);
    return () => clearTimeout(timer);
  }, [built, pours.length]);

  return <>
    <View style={[styles.stockHead, styles.stockHeadRow]}>
      <Text style={styles.sectionTitle}>Stock</Text>
      {onScan ? <SpringPressable accessibilityRole="button" accessibilityLabel="AI scan: photograph your bar to add bottles and fill levels" onPress={onScan} style={styles.aiScanButton}>
        <Ionicons color="#FFFFFF" name="scan-outline" size={16} />
        <Text style={styles.aiScanText}>AI scan</Text>
      </SpringPressable> : null}
    </View>

    {/* Silent degradation is worse than a plain sentence when the schema is a migration behind. */}
    {bottleCountsReady() ? null : <View style={styles.barNotice}>
      <WiggleIcon color={colors.muted} name="information-circle-outline" size={15} />
      <Text style={styles.barNoticeText}>Stock levels are off until the latest database migration is pushed.</Text>
    </View>}

    <View style={styles.stockList}>
      {ice ? <Entrance><StockRow item={ice} disabled={!settings || settings.auto_quantity} onCommit={onCommit} /></Entrance> : null}
      {pours.slice(0, built).map((item, index) => (
        <Entrance delay={Math.min(60 + index * 40, 260)} key={item.id}>
          <StockRow item={item} disabled={!settings || settings.auto_quantity} onCommit={onCommit} />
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
    <AutoStockControl eventId={eventId} settings={settings} onSettings={onSettings} />
  </>;
}

/** Stock rows built with the page, and how many more each step after. */
const STOCK_FIRST = 7;
const STOCK_STEP = 6;

/** Cans are counted whole; everything else (bottles, cartons, beans, sugar, ice) is read as how full it is. */
const CAN_KEYS = ['v-energy', 'v-blue', 'red-bull', 'beer', 'cider', 'hard-seltzer'];
const isCanned = (item: BarItem) => CAN_KEYS.includes(item.item_key);

/**
 * Stock is stored as a number of containers (0.7 = 70% of one; the server deducts fractions as drinks are
 * served). A level line is a single container from empty to 100%, with no spares: anything stored above a full
 * container (older whole-bottle counts) reads as 100%.
 */
const levelOf = (quantity: number) => Math.max(0, Math.min(1, quantity));

function StockRow({ item, onCommit, disabled }: { item: BarItem; disabled: boolean; onCommit: (item: BarItem, next: number) => void }) {
  /**
   * The dragged value stays local. Pushing every pip up to the screen re-rendered the whole
   * dashboard mid-gesture, which is what made the meter stutter; the parent only hears about it
   * when the thumb lifts. The draft is in pips (0-10).
   */
  const [draft, setDraft] = useState<{ base: number; pips: number } | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const stored = item.quantity ?? 1;
  useEffect(() => { setDraft(null); }, [disabled, stored]);
  const canned = isCanned(item);
  const level = levelOf(stored);
  // Cans: one pip per can (the number can go past the meter). Level lines: one pip per 10% of the container.
  const storedPips = canned ? Math.min(PIPS, Math.round(stored)) : Math.round(level * PIPS);
  const pips = !disabled && draft?.base === stored ? draft.pips : storedPips;
  const value = !disabled && draft?.base === stored ? (canned ? draft.pips : draft.pips / PIPS) : canned ? stored : level;
  const live = value > 0;
  const low = canned ? value <= 2 : value <= .2;
  const percent = Math.round((canned ? 0 : value) * 100);
  const cans = Number(value.toFixed(1));
  const label = canned ? `${cans} ${cans === 1 ? 'can' : 'cans'}` : `${percent}%`;
  const settle = (next: number) => onCommit(item, canned ? next : next / PIPS);
  const submitTyped = () => {
    setTyping(false);
    const next = Math.round(Number(typed.replace(/[^0-9]/g, '')));
    if (typed.trim() && Number.isFinite(next)) onCommit(item, Math.max(0, Math.min(999, next)));
  };

  return <View style={[styles.stockRow, !live && styles.stockRowOut]}>
    {item.item_key === ICE
      ? <IceBag level={pips / PIPS} />
      : item.item_key === 'v-energy' || item.item_key === 'v-blue' ? <VEnergyCan blue={item.item_key === 'v-blue'} height={70} />
      : <Bottle level={canned ? Math.min(1, value / PIPS) : pips / PIPS} tint={tintFor(item.item_key)} fizzy={isFizzy(item.item_key)} />}
    <View style={styles.stockCopy}>
      <View style={styles.stockNameRow}>
        <Text style={styles.stockName}>{item.name}</Text>
        {!live ? <View style={styles.outPill}><Text style={styles.outPillText}>OUT</Text></View>
          : low ? <View style={styles.lowPill}><Text style={styles.pillText}>LOW</Text></View>
          : null}
      </View>
      <BottleMeter disabled={disabled || (canned && stored > PIPS)} label={canned ? 'Cans in stock' : 'How full it is'} onChange={(next) => setDraft({ base: stored, pips: next })} onSettle={settle} value={pips} />
      {/* Cans can hold any count: tapping the number turns it into a small field. Deliberately quiet. */}
      {canned && typing ? <TextInput autoFocus keyboardType="number-pad" maxLength={3} onBlur={submitTyped} onChangeText={setTyped} returnKeyType="done" selectTextOnFocus style={styles.stockCountInput} value={typed} accessibilityLabel={`Number of ${item.name} cans`} />
        : <Pressable accessibilityHint={canned && !disabled ? 'Type an exact number of cans' : undefined} accessibilityRole={canned && !disabled ? 'button' : 'text'} disabled={!canned || disabled} hitSlop={10} onPress={() => { setTyped(String(Math.round(stored))); setTyping(true); }} style={styles.stockCountPress}>
          <Text style={styles.stockCount}>{label}{disabled ? ' · auto' : ''}</Text>
        </Pressable>}
    </View>
  </View>;
}

/**
 * Relative horizontal dragging avoids jumps on touch-down and lets vertical touches scroll.
 */
export function BottleMeter({ onChange, onSettle, value, disabled = false, label = 'Stock level' }: { onChange: (next: number) => void; onSettle: (next: number) => void; value: number; disabled?: boolean; label?: string }) {
  const [width, setWidth] = useState(0);
  const live = useRef({ width, value, onChange, onSettle, origin: 0, disabled });
  live.current = { ...live.current, width, value, onChange, onSettle, disabled };

  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    // Claim sideways movement only, so a vertical flick still scrolls the page under it.
    onMoveShouldSetPanResponder: (_event, gesture) => !live.current.disabled && Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.8,
    onPanResponderTerminationRequest: () => true,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: () => {
      live.current.origin = live.current.value;
    },
    // Tracking the gesture's own delta rather than locationX: mid-drag locationX is reported
    // against whichever pip is under the finger, which made the value jump around.
    onPanResponderMove: (_event, gesture) => settle(live.current.origin + gesture.dx / Math.max(24, live.current.width / PIPS)),
    onPanResponderRelease: () => { if (!live.current.disabled) live.current.onSettle(live.current.value); },
    onPanResponderTerminate: () => { if (!live.current.disabled) { live.current.value = live.current.origin; live.current.onChange(live.current.origin); } },
  })).current;

  function settle(x: number) {
    if (live.current.disabled) return;
    const { width: track, value: current } = live.current;
    if (!track) return;
    const next = Math.max(0, Math.min(PIPS, Math.round(x)));
    if (next === current) return;
    void Haptics.impactAsync(next === 0 ? Haptics.ImpactFeedbackStyle.Rigid : Haptics.ImpactFeedbackStyle.Light);
    live.current.value = next;
    live.current.onChange(next);
  }

  return <View accessible accessibilityRole={disabled ? 'progressbar' : 'adjustable'} accessibilityState={{ disabled }} accessibilityLabel={disabled ? 'Automatically tracked stock' : label} accessibilityValue={{ min: 0, max: PIPS, now: value }} accessibilityActions={disabled ? [] : [{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={({ nativeEvent }) => { if (live.current.disabled) return; settle(live.current.value + (nativeEvent.actionName === 'increment' ? 1 : -1)); live.current.onSettle(live.current.value); }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.meter} {...pan.panHandlers}>
    {Array.from({ length: PIPS }, (_, at) => (
      <View key={at} style={[styles.pip, at < Math.ceil(value) && styles.pipOn, at === Math.ceil(value) - 1 && styles.pipEdge]} />
    ))}
  </View>;
}

function BarStat({ label, last = false, value }: { label: string; last?: boolean; value: number }) {
  return <View style={[styles.barStat, !last && styles.barStatDivided]}>
    <Text style={styles.barStatValue}>{value}</Text>
    <Text style={styles.barStatLabel}>{label}</Text>
  </View>;
}

function PodiumColumn({ person, tier, onProfile }: { person: RankedBartender; tier: number; onProfile: (profileId: string) => void }) {
  const top = tier === 0;
  const height = tier === 0 ? 108 : tier === 1 ? 82 : 62;
  const rise = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced || getPreferences().quiet_entrances) { rise.setValue(1); return; }
    rise.setValue(0);
    const animation = Animated.timing(rise, { toValue: 1, duration: 650, delay: tier * 45, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false });
    animation.start(); return () => animation.stop();
  }, [rise, reduced, tier]);
  return <View style={styles.podiumColumn}>
    <Animated.View style={{opacity:rise,transform:[{translateY:rise.interpolate({inputRange:[0,1],outputRange:[12,0]})}]}}>
    <Pressable accessibilityRole="button" accessibilityLabel={`View ${person.name}'s profile`} accessibilityState={{ disabled: !person.profileId }} disabled={!person.profileId} onPress={() => { if (person.profileId) onProfile(person.profileId); }} style={styles.podiumTop}>
      {top && person.serves > 0 ? <View style={styles.crown}><Ionicons color={colors.inverse} name="trophy" size={12} /></View> : null}
      <View style={[styles.podiumRing, top && styles.podiumRingFirst]}><Avatar name={person.name} size={top ? 62 : 48} uri={person.avatarUrl} /></View>
      <Text style={[styles.podiumName, top && styles.podiumNameFirst]}>{person.name}</Text>
      <Text style={[styles.podiumServeNumber, top && styles.podiumServeNumberFirst]}>{person.serves}</Text>
      <Text style={styles.podiumServeLabel}>served</Text>
    </Pressable>
    </Animated.View>
    <View style={{height,width:'100%',overflow:'hidden'}}>
    <Animated.View style={{height,width:'100%',transform:[{translateY:rise.interpolate({inputRange:[0,1],outputRange:[height,0]})}]}}>
    {top
      ? <LinearGradient colors={['#2F2F2A', '#11110F']} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={[styles.pedestal, { height }]}><Text style={styles.pedestalNumberFirst}>{person.place}</Text></LinearGradient>
      : <View style={[styles.pedestal, styles.pedestalRest, { height }]}><Text style={styles.pedestalNumber}>{person.place}</Text></View>}
    </Animated.View></View>
  </View>;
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
  return <ProfileAvatar name={name} size={size} uri={uri} />;
}

function InviteSheet({ canManage, owner, members, onPeopleChanged, event, invite, onClose, onPoster, onRole, role }: { canManage: boolean; owner: boolean; members: DashboardPerson[]; onPeopleChanged: () => void; event: DrinkEvent; invite: EventInvite | null; onClose: () => void; onPoster: () => void; onRole: (role: EventRole) => void; role: EventRole | null }) {
  // The owner can add friends straight in, before or after the event starts (only the owner may add people).
  const [picking, setPicking] = useState(false);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [added, setAdded] = useState<Set<string>>(() => new Set());
  const busy = useRef(new Set<string>());
  const memberIds = useMemo(() => new Set(members.map((person) => person.user_id).filter(Boolean) as string[]), [members]);
  const openFriends = async () => {
    setPicking(true); setLoadingFriends(true);
    try { setFriends(await getFriends()); }
    catch { Alert.alert('Could not load friends', 'Check your connection and try again.'); }
    finally { setLoadingFriends(false); }
  };
  const closeFriends = () => { setPicking(false); if (added.size) onPeopleChanged(); };
  const addFriend = async (friend: FriendProfile) => {
    if (!role || added.has(friend.profile_id) || busy.current.has(friend.profile_id)) return;
    busy.current.add(friend.profile_id);
    void Haptics.selectionAsync();
    setAdded((current) => new Set(current).add(friend.profile_id));
    try {
      if (role === 'bartender') await requestBartender(event.id, friend.handle);
      else await addRegisteredEventPerson(event.id, { profileId: friend.profile_id, displayName: friend.display_name }, role);
    } catch (error) {
      setAdded((current) => { const next = new Set(current); next.delete(friend.profile_id); return next; });
      Alert.alert(`Could not add ${friend.display_name}`, errorText(error, 'Check your connection and try again.'));
    } finally { busy.current.delete(friend.profile_id); }
  };
  const pickable = friends.filter((friend) => !memberIds.has(friend.profile_id) || added.has(friend.profile_id));
  // Nearby joining: public events only, and only the owner can switch it (their phone's position is the event's).
  const findable = owner && event.visibility === 'public' && !isCrashPad(event) && event.status !== 'completed' && event.status !== 'cancelled';
  const [nearby, setNearby] = useState<boolean | null>(null);
  const [nearbyBusy, setNearbyBusy] = useState(false);
  useEffect(() => {
    if (!findable || !role) return;
    let live = true;
    void getEventBeacon(event.id).then((on) => {
      if (!live) return;
      setNearby(on);
      // Still on: follow the host if the party has moved since it was switched on.
      if (on) void refreshEventBeacon(event.id).catch(() => undefined);
    }).catch(() => { if (live) setNearby(false); });
    return () => { live = false; };
  }, [findable, role, event.id]);
  const switchNearby = async (on: boolean) => {
    if (nearbyBusy) return;
    setNearbyBusy(true); setNearby(on);
    try { setNearby(await setEventBeacon(event.id, on)); }
    catch (error) { setNearby(!on); Alert.alert('Couldn’t change that', errorText(error, 'Check your connection and try again.')); }
    finally { setNearbyBusy(false); }
  };
  const url = invite && role ? createInviteUrl(invite.token, role) : null;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1900);
    return () => clearTimeout(timer);
  }, [copied]);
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
  return <Modal animationType="fade" onRequestClose={onClose} transparent visible={Boolean(role)}><View style={styles.modalBackdrop}><MotionSurface style={[styles.inviteSheet, { maxHeight: '94%', minHeight: 0 }]}><ScrollView keyboardShouldPersistTaps="handled" bounces={false} showsVerticalScrollIndicator={false}>
    <View style={styles.sheetHead}><Text style={styles.sheetTitle}>Scan to join.</Text><IconButton accessibilityLabel="Close" color={colors.ink} name="close" onPress={onClose} size={19} style={styles.sheetClose} /></View>
    {/* Only the bar team hands out host and bartender roles; a guest can still bring friends in. */}
    {canManage ? <View style={{ marginTop: 26 }}><LiquidSegmentedControl accessibilityLabel="Invite role" options={ROLES.map((item) => ({ value: item, label: ROLE_LABELS[item].singular }))} value={role} onChange={selectRole} height={44} fontSize={10} /></View> : null}
    {url ? <>
      <View style={styles.qr}><QRCode backgroundColor={colors.inverse} color={colors.ink} quietZone={10} size={205} value={url} /></View>
      <EventCode code={event.join_code} />
      <View style={styles.inviteActions}>
        <SpringPressable containerStyle={styles.inviteActionWrap} onPress={() => copy(url)} style={styles.copyLink}><WiggleIcon color={colors.ink} name={copied ? 'checkmark' : 'link-outline'} size={17} /><Text style={styles.copyLinkText}>{copied ? 'Copied' : 'Copy link'}</Text></SpringPressable>
        <SpringPressable containerStyle={styles.inviteActionWrap} onPress={() => void Share.share({ message: `Join ${event.title} as ${role}: ${url}` })} style={styles.share}><WiggleIcon color={colors.inverse} name="share-outline" size={17} /><Text style={styles.shareText}>Share</Text></SpringPressable>
      </View>
      {findable && nearby !== null ? <View style={styles.nearbySwitch}><LiquidSwitch label="Let people nearby join" icon="navigate-outline" value={nearby} onChange={(on) => void switchNearby(on)} description="Anyone within about 150 m sees a Join button on their Home screen. Your exact location is never shown." /></View> : null}
      {owner && role ? <SpringPressable accessibilityRole="button" onPress={() => void openFriends()} style={styles.posterAction}>
        <Text style={styles.posterTitle}>{role === 'bartender' ? 'Invite friends to bartend' : `Add friends as ${ROLE_LABELS[role].plural.toLowerCase()}`}</Text>
        <WiggleIcon color={colors.ink} name="people-outline" size={19} />
      </SpringPressable> : null}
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
      <EventCode code={event.join_code} />
    </View>}
  </ScrollView></MotionSurface></View>
  <RoleFriendPicker friends={pickable} loading={loadingFriends} onClose={closeFriends} onToggle={(friend) => void addFriend(friend)} role={picking ? role : null} selectedIds={added} emptyText="All your friends are already here. Add more friends from your profile." />
  </Modal>;
}

function EmptyState({ icon, text, title }: { icon: keyof typeof Ionicons.glyphMap; text?: string; title: string }) {
  return <View style={styles.empty}><Ionicons color={colors.muted} name={icon} size={23} /><Text style={styles.emptyTitle}>{title}</Text>{text ? <Text style={styles.emptyText}>{text}</Text> : null}</View>;
}

/** Walk-ups are flagged by the migration; the note prefix covers projects still waiting on it. */
function isWalkUp(request: DrinkRequest) {
  return Boolean(request.walk_up) || (request.notes ?? '').startsWith('Walk-up');
}

/** Who the drink is for. A walk-up shows the typed name, never whoever keyed it in. */
/** The handle a ticket was typed for ("@olivia" gives "olivia"), or null when it names someone in plain words. */
function taggedHandle(request: DrinkRequest) {
  const match = orderFor(request).match(/^@([A-Za-z0-9_.]{2,40})$/);
  return match ? match[1].toLowerCase() : null;
}

/** Profiles for the @handles in the queue, by lower-case handle. Each handle is looked up once; misses are remembered. */
function useTaggedPeople(requests: DrinkRequest[]) {
  const [found, setFound] = useState<Map<string, { name: string; avatar: string | null }>>(() => new Map());
  const asked = useRef(new Set<string>());
  const wanted = useMemo(() => [...new Set(requests.map(taggedHandle).filter((handle): handle is string => !!handle))].sort().join(','), [requests]);
  useEffect(() => {
    const missing = wanted ? wanted.split(',').filter((handle) => !asked.current.has(handle)) : [];
    if (!missing.length || !supabase) return;
    missing.forEach((handle) => asked.current.add(handle));
    void (async () => {
      try {
        // Case-blind match on the handle; the exact handle is then picked out, as `_` is a wildcard to ilike.
        const { data } = await supabase!.from('profiles').select('handle,display_name,avatar_url').or(missing.map((handle) => `handle.ilike.${handle}`).join(','));
        const rows = (data ?? []) as Array<{ handle: string | null; display_name: string | null; avatar_url: string | null }>;
        setFound((current) => {
          const next = new Map(current);
          for (const row of rows) {
            const handle = row.handle?.toLowerCase();
            if (handle && missing.includes(handle)) next.set(handle, { name: row.display_name?.trim() || '@' + row.handle, avatar: row.avatar_url });
          }
          return next;
        });
      } catch { missing.forEach((handle) => asked.current.delete(handle)); }
    })();
  }, [wanted]);
  return found;
}

/** The photo of whoever the ticket is for. A walk-up or a drink ordered for someone else has no face to show. */
function orderAvatar(request: DrinkRequest, avatars: Map<string, string | null>) {
  if (!request.requester_id || isWalkUp(request) || orderFor(request) !== request.requester_name) return null;
  return avatars.get(request.requester_id) ?? null;
}

function orderFor(request: DrinkRequest) {
  const typed = (request.notes ?? '').match(/^(?:Walk-up for|For) ([^\n]+)/);
  return typed?.[1]?.trim() || request.requester_name;
}

function formatWait(createdAt: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000));
  // A long wait reads as hours ("1h 25m"), not "85m".
  return minutes < 1 ? 'now' : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`;
}

const styles = StyleSheet.create({
  pickupPill: { alignSelf: 'flex-start', borderRadius: 20, backgroundColor: '#ECE4D4', paddingHorizontal: 10, paddingVertical: 4, marginTop: 12 }, pickupPillText: { color: '#685536', fontFamily: fonts.semibold, fontSize: 8, letterSpacing: .8 },
  servedFooter: { alignItems: 'center', paddingTop: 18, paddingBottom: 2, gap: 8 }, servedFooterLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.5 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  screen: { flex: 1, backgroundColor: colors.surface },
  eventTop: { backgroundColor: colors.surface },
  eventBody: { paddingTop: 16, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: colors.canvas, overflow: 'hidden' },
  eventScroll: { flex: 1, backgroundColor: colors.canvas }, eventScrollContent: { paddingBottom: 4 }, overviewContent: { paddingBottom: 0 },
  orderRow: { flexDirection: 'row', gap: 10, marginHorizontal: 24 }, guestRowGap: { marginBottom: ORDER_TICKET_GAP }, orderCell: { flex: 1, minWidth: 0 }, orderFooter: { paddingHorizontal: 24, paddingBottom: 16 },
  orderGridWrap: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: 18 },
  orderGridCell: { width: '50%', paddingHorizontal: 4 },
  guestGridGap: { paddingBottom: ORDER_TICKET_GAP },
  orderEmpty: { marginHorizontal: 24, marginBottom: 16 },
  header: { minHeight: 58, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  headerButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  // Absolutely centred so the wordmark stays put whether the header carries one action or two.
  wordmark: { position: 'absolute', left: 0, right: 0, color: colors.ink, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 9, letterSpacing: 1.8, textAlign: 'center' },
  eventHead: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 20 },
  eventMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  eventMetaText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 8, letterSpacing: .5 },
  title: { color: colors.ink, fontFamily: fonts.medium, flexShrink: 1, fontSize: 28, lineHeight: 39, letterSpacing: -1.2, marginTop: 8 },
  content: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 12 },
  landed: { alignItems: 'center', paddingTop: 18, paddingBottom: 30 },
  loadedPage: { flex: 1 },
  // The page's outline while it arrives: still, flat blocks a shade off what they sit on.
  ghost: { borderRadius: 8, backgroundColor: colors.surfacePressed },
  ghostOnCanvas: { backgroundColor: colors.surface },
  ghostMeta: { width: 104, height: 14 },
  ghostTitle: { width: '62%', height: 28, marginTop: 14, marginBottom: 8 },
  ghostTabs: { height: 51, borderRadius: 18, marginHorizontal: 20 },
  ghostCard: { borderRadius: 24, marginHorizontal: 20, marginTop: 16 },
  landedStage: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center' },
  landedRing: { position: 'absolute', width: 72, height: 72, borderRadius: 36, borderWidth: 1, borderColor: colors.ink },
  landedTick: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  landedDrink: { color: colors.ink, fontFamily: fonts.regular, fontSize: 30, lineHeight: 42, letterSpacing: -1.4, textAlign: 'center', marginTop: 22 },
  landedWord: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 1.4, marginTop: 10, textTransform: 'uppercase' },
  hero: { paddingTop: 4, paddingBottom: 26 },
  heroHeadline: { color: colors.ink, fontFamily: fonts.regular, fontSize: 33, lineHeight: 46, letterSpacing: -1.6 },
  heroBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, maxWidth: 268, marginTop: 12 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heroActionWrap: { flex: 1 },
  heroAction: { minHeight: 60, paddingVertical: 12, gap: 12, borderRadius: 20, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroActionText: { flex: 1, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  heroSecondary: { height: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  heroSecondaryText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11 },
  incoming: { paddingTop: 8, paddingBottom: 36 },
  incomingHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  comingHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  comingPip: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.ink },
  comingKicker: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.6 },
  incomingWait: { color: colors.muted, fontFamily: fonts.medium, fontSize: 11, fontVariant: ['tabular-nums'] },
  incomingMain: { flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 24 },
  incomingArt: { width: 64, height: 72, borderRadius: 18, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  incomingCopy: { flex: 1, minWidth: 0 },
  incomingName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 21, lineHeight: 27, letterSpacing: -.6 },
  incomingSpec: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, marginTop: 5 },
  tracker: { marginTop: 30 },
  trackerLine: { flexDirection: 'row', alignItems: 'center' },
  trackerNode: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center' },
  trackerNodeDone: { borderColor: colors.ink, backgroundColor: colors.ink },
  trackerNodeNow: { borderColor: colors.ink },
  trackerSegment: { flex: 1, height: 2, marginTop: 0, marginHorizontal: 4, borderRadius: 1, backgroundColor: colors.line },
  trackerSegmentDone: { backgroundColor: colors.ink },
  trackerLabels: { flexDirection: 'row', marginTop: 10 },
  trackerLabel: { flex: 1, color: colors.faint, fontFamily: fonts.medium, fontSize: 10 },
  trackerLabelOn: { color: colors.ink },
  trackerLabelMid: { textAlign: 'center' },
  trackerLabelEnd: { textAlign: 'right' },
  incomingBy: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 28, paddingTop: 22, borderTopWidth: 1, borderTopColor: colors.line },
  incomingQueueIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  incomingByText: { flex: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 12 },
  incomingByName: { color: colors.ink, fontFamily: fonts.semibold },
  incomingActions: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 24 },
  sweepTrack: { height: 2, borderRadius: 1, backgroundColor: colors.line, overflow: 'hidden' },
  sweepFill: { height: 2, borderRadius: 1, backgroundColor: colors.ink },
  comingActionWrap: { flex: 1 },
  nudge: { minHeight: 48, borderRadius: 16, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  nudgeDone: { opacity: .5 },
  nudgeText: { color: colors.inverse, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 13 },
  cancelOrderButton: { minHeight: 48, borderRadius: 16, paddingHorizontal: 20, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  cancelOrderButtonText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  wrappedCard: { borderRadius: 25, backgroundColor: colors.ink, paddingHorizontal: 20, paddingVertical: 16 },
  wrappedKicker: { color: colors.onInk, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.5 },
  wrappedTitle: { color: colors.inverse, fontFamily: fonts.regular, fontSize: 25, lineHeight: 35, letterSpacing: -1.1, marginTop: 8 },
  wrappedBody: { color: colors.onInk, fontFamily: fonts.regular, fontSize: 10, lineHeight: 15, marginTop: 4, maxWidth: 290 },
  wrappedAction: { minHeight: 46, borderRadius: 15, backgroundColor: colors.inverse, paddingHorizontal: 16, marginTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrappedActionText: { color: colors.ink, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 13 },
  blockHead: { marginTop: 34, marginBottom: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
  linkText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: .6 },
  crowdGroup: { paddingBottom: 18 },
  crowdGroupDivided: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 18 },
  crowdGroupHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  crowdGroupLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.3 },
  crowdGroupCount: { color: colors.faint, fontFamily: fonts.medium, fontSize: 7 },
  crowdList: { gap: 16, paddingRight: 20 },
  morePeople: { alignSelf: 'flex-start', minHeight: 36, marginTop: 10, justifyContent: 'center' },
  morePeopleText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10 },
  crowdPerson: { width: 60, alignItems: 'center' },
  crowdName: { width: 66, color: colors.ink, fontFamily: fonts.medium, fontSize: 8, textAlign: 'center', marginTop: 8 },
  promptCopy: { flex: 1, marginLeft: 12, marginRight: 10 },
  promptTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  promptCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 4 },
  peekRow: { flexDirection: 'row', gap: 6 },
  peekWrap: { flex: 1, aspectRatio: .82 },
  peekPhoto: { width: '100%', height: '100%', borderRadius: 16, backgroundColor: colors.surface },
  stockHead: { marginBottom: 22 },
  stockHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  aiScanButton: { minHeight: 38, borderRadius: 999, backgroundColor: colors.ink, paddingLeft: 12, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  aiScanText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 13 },
  barNotice: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16, backgroundColor: colors.surface, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 16 },
  barNoticeText: { flex: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 16 },
  stockList: { gap: 8 },
  stockRow: { borderRadius: 26, borderWidth: 1, borderColor: colors.line, paddingLeft: 18, paddingRight: 18, paddingVertical: 16, flexDirection: 'row', alignItems: 'center' },
  stockRowOut: { backgroundColor: colors.surface, borderColor: colors.surface },
  stockCopy: { flex: 1, marginLeft: 18 },
  stockCountPress: { alignSelf: 'flex-start', marginTop: 4 },
  stockCount: { fontFamily: fonts.regular, fontSize: 11, lineHeight: 15, color: colors.muted },
  stockCountInput: { alignSelf: 'flex-start', minWidth: 44, marginTop: 2, paddingVertical: 0, paddingHorizontal: 0, fontFamily: fonts.regular, fontSize: 11, lineHeight: 15, color: colors.ink, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.muted },
  stockNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stockName: { flexShrink: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 17, letterSpacing: -.6 },
  lowPill: { minHeight: 20, paddingHorizontal: 8, borderRadius: 7, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  outPill: { minHeight: 20, paddingHorizontal: 8, borderRadius: 7, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  pillText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: .9 },
  outPillText: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: .9 },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 44, marginTop: 10 },
  pip: { flex: 1, height: 26, borderRadius: 6, backgroundColor: colors.line },
  pipOn: { backgroundColor: colors.ink },
  // The last full pip is the level line, so the eye lands on where the count actually stops.
  pipEdge: { height: 32, borderRadius: 7 },
  barEmpty: { borderRadius: 26, backgroundColor: colors.surface, paddingHorizontal: 28, paddingVertical: 34, alignItems: 'center', marginTop: 14 },
  barEmptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, marginTop: 14 },
  barEdit: { minHeight: 60, borderRadius: 20, backgroundColor: colors.ink, paddingHorizontal: 20, marginTop: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  barEditText: { color: colors.inverse, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 13 },
  barSummary: { flexDirection: 'row', marginTop: 26, paddingVertical: 4 },
  barStat: { flex: 1, alignItems: 'center' },
  barStatDivided: { borderRightWidth: 1, borderRightColor: colors.line },
  barStatValue: { color: colors.ink, fontFamily: fonts.medium, fontSize: 22, letterSpacing: -.9 },
  barStatLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.1, marginTop: 4 },
  barWrap: { marginTop: 26 },
  barCard: { minHeight: 72, borderRadius: 22, backgroundColor: colors.surface, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' },
  barIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  leaderPeek: { minHeight: 72, borderRadius: 22, backgroundColor: colors.surface, paddingHorizontal: 14, marginTop: 12, flexDirection: 'row', alignItems: 'center' },
  leaderBadge: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 45, height: 45, borderRadius: 17, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarInitial: { color: colors.ink, fontFamily: fonts.bold, fontSize: 12 },
  exits: { flexDirection: 'row', marginTop: 10, paddingTop: 2, borderTopWidth: 1, borderTopColor: colors.line },
  exitWrap: { flex: 1 },
  exit: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  exitBusy: { opacity: .5 },
  exitText: { color: colors.muted, fontFamily: fonts.medium, flexShrink: 1, fontSize: 10.5 },
  ordersIntro: { marginBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ordersIntroCopy: { flex: 1, marginRight: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  queueCount: { minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 7, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  queueCountHidden: { opacity: 0 },
  queueCountText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13, letterSpacing: -.2 },
  addOrderWrap: { alignSelf: 'auto' },
  addOrder: { width: 48, height: 48, borderRadius: 17, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  ordersActions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginLeft: 10 },
  editBar: { width: 48, height: 48, borderRadius: 17, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  orderViewRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  orderViewRowGuest: { justifyContent: 'flex-end', marginBottom: 4 },
  orderViewToggle: { flexDirection: 'row', padding: 3, gap: 2, borderRadius: 12, backgroundColor: colors.surface },
  orderViewOption: { width: 32, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  orderViewSelected: { backgroundColor: colors.ink },
  sectionHead: { minHeight: 55, marginBottom: 16, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  sectionTitle: { color: colors.ink, fontFamily: fonts.medium, flexShrink: 1, fontSize: 20, letterSpacing: -.7 },
  sectionSubtitle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8, marginTop: 4 },
  sectionCount: { minWidth: 28, minHeight: 28, flexShrink: 0, borderRadius: 10, backgroundColor: colors.surface, color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, textAlign: 'center', textAlignVertical: 'center', paddingTop: 8 },
  orderList: { gap: 12 },
  orderGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  moreOrders: { minHeight: 48, marginTop: 14, borderRadius: 15, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  moreOrdersText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  orderCard: { borderRadius: 28, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, overflow: 'hidden' },
  orderCardInked: { backgroundColor: colors.ink, borderColor: colors.ink },
  orderCardCompact: { borderRadius: 19, paddingHorizontal: 10, paddingTop: 10, paddingBottom: 10, minHeight: 146 },
  orderHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  orderWho: { flex: 1, flexDirection: 'row', alignItems: 'center', marginRight: 12 },
  orderWhoCopy: { flex: 1, marginLeft: 12 },
  orderWhoCopyCompact: { flex: 1, marginLeft: 8 },
  orderForLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.1 },
  orderForName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 17, letterSpacing: -.5, marginTop: 3 },
  orderForNameCompact: { fontSize: 11, marginTop: 0 },
  orderLogged: { color: colors.faint, fontFamily: fonts.regular, fontSize: 9, marginTop: 4 },
  undoWrap: { alignItems: 'center', marginTop: 3 },
  undoInline: { color: colors.onInk, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: .4, textDecorationLine: 'underline' },
  undoTrack: { width: 74, height: 2, borderRadius: 1, backgroundColor: colors.onInkLine, marginTop: 10, overflow: 'hidden' },
  undoDrain: { width: '100%', height: 2, borderRadius: 1, backgroundColor: colors.inverse, transformOrigin: 'left' },
  orderTiming: { flexShrink: 1, alignItems: 'flex-end', gap: 4 },
  orderSequence: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 11, letterSpacing: -.2 },
  orderWait: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: .8, textTransform: 'uppercase' },
  orderName: { color: colors.ink, fontFamily: fonts.regular, fontSize: 26, lineHeight: 36, letterSpacing: -1.15, marginTop: 12 },
  orderNameCompact: { fontSize: 17, lineHeight: 24, letterSpacing: -.6, marginTop: 8, minHeight: 34 },
  orderMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, lineHeight: 16, textTransform: 'capitalize', marginTop: 8 },
  serveSpec: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  ratioBadge: { minWidth: 43, minHeight: 28, borderRadius: 10, backgroundColor: colors.ink, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  ratioBadgeText: { color: colors.inverse, fontFamily: fonts.extraBold, fontSize: 11, letterSpacing: -.2 },
  serveSpecText: { flex: 1, color: colors.muted, fontFamily: fonts.semibold, fontSize: 8.5, textTransform: 'capitalize' },
  orderNote: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  orderNoteText: { flex: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 9 },
  guestCard: { borderRadius: 26, backgroundColor: colors.surface, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
  guestCardCompact: { borderRadius: 19, paddingHorizontal: 10, paddingTop: 10 },
  guestStatus: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  guestStatusLeft: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  guestStatusText: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.5 },
  guestWait: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 9 },
  guestDrink: { color: colors.ink, fontFamily: fonts.regular, fontSize: 27, lineHeight: 38, letterSpacing: -1.2, marginTop: 16 },
  guestDrinkCompact: { fontSize: 17, lineHeight: 24, letterSpacing: -.6, marginTop: 8 },
  guestSpec: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, lineHeight: 17, textTransform: 'capitalize', marginTop: 8 },
  guestFoot: { minHeight: 62, marginTop: 18, borderTopWidth: 1, borderTopColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: 12 },
  guestBartender: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 11 },
  cancelOrder: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  cancelOrderText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10 },
  orderAgainWrap: { marginTop: 20 },
  orderAgain: { minHeight: 58, borderRadius: 19, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  orderAgainText: { color: colors.ink, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 13 },
  doneOrder: { minHeight: 54, paddingVertical: 8, gap: 6, borderRadius: 18, backgroundColor: colors.ink, paddingHorizontal: 14, marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  doneOrderCompact: { minHeight: 44, borderRadius: 12, paddingHorizontal: 10, marginTop: 8 },
  doneOrderText: { flexShrink: 1, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  doneOrderTextCompact: { fontSize: 10 },
  orderWash: { ...StyleSheet.absoluteFill, borderRadius: 26, backgroundColor: colors.ink },
  orderServed: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 8 },
  orderServedMark: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  orderServedRing: { ...StyleSheet.absoluteFill, borderWidth: 1, borderColor: colors.inverse, borderRadius: 24 },
  orderServedTick: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.inverse, alignItems: 'center', justifyContent: 'center' },
  orderServedText: { textAlign: 'center', color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 1.4 },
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
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  viewAllPhotos: { minHeight: 52, marginTop: 14, paddingHorizontal: 16, borderRadius: 17, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  viewAllPhotosText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  photoWrap: { width: '49.2%', aspectRatio: .88 },
  photo: { width: '100%', height: '100%', borderRadius: 16, backgroundColor: colors.surface },
  topHead: { marginBottom: 18, paddingBottom: 18, borderBottomWidth: 1, borderBottomColor: colors.line },
  podium: { justifyContent: 'center', marginTop: 16, flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  podiumColumn: { flex: 1, alignItems: 'center' },
  podiumTop: { alignItems: 'center', paddingBottom: 12 },
  crown: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  podiumRing: { padding: 3, borderRadius: 26, borderWidth: 1, borderColor: colors.line },
  podiumRingFirst: { borderWidth: 2, borderColor: colors.ink },
  podiumName: { maxWidth: 100, color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, textAlign: 'center', marginTop: 8 },
  podiumNameFirst: { fontSize: 11 },
  podiumServeNumber: { color: colors.ink, fontFamily: fonts.medium, fontSize: 18, letterSpacing: -.7, marginTop: 8 },
  podiumServeNumberFirst: { fontSize: 25 },
  podiumServeLabel: { color: colors.muted, fontFamily: fonts.regular, fontSize: 7, marginTop: 1 },
  pedestal: { width: '100%', borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, alignItems: 'center', paddingTop: 12, overflow: 'hidden' },
  pedestalRest: { backgroundColor: colors.surface },
  pedestalNumber: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 27, lineHeight: 38, letterSpacing: -1.1 },
  pedestalNumberFirst: { color: colors.inverse, fontFamily: fonts.extraBold, fontSize: 35, lineHeight: 49, letterSpacing: -1.5 },
  rankTable: { marginTop: 30 },
  rankHead: { paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center' },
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
  emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, lineHeight: 15, textAlign: 'center', marginTop: 4 },
  
  
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'transparent' },
  inviteSheet: { minHeight: 550, borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: colors.canvas, padding: 22 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 41, letterSpacing: -1.2 },
  sheetClose: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  roleSwitch: { height: 46, borderRadius: 16, padding: 4, backgroundColor: colors.surface, flexDirection: 'row', marginTop: 20 },
  roleSwitchThumb: { position: 'absolute', left: 4, top: 4, bottom: 4, borderRadius: 12, backgroundColor: colors.ink },
  roleSwitchItem: { flex: 1, zIndex: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  roleSwitchLabel: { alignItems: 'center', justifyContent: 'center' },
  roleSwitchText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11 },
  roleSwitchTextSelected: { position: 'absolute', color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11 },
  qr: { alignSelf: 'center', marginTop: 24, borderRadius: 20, overflow: 'hidden' },
  qrFallback: { alignItems: 'center', paddingTop: 46, paddingHorizontal: 6 },
  qrFallbackTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, marginTop: 14 },
  qrFallbackText: { display: 'none' },
  qrFallbackCode: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 30, lineHeight: 42, letterSpacing: 7, marginTop: 26, marginBottom: 26 },
  inviteActions: { flexDirection: 'row', gap: 8, marginTop: 22 },
  inviteActionWrap: { flex: 1 },
  copyLink: { minHeight: 54, borderRadius: 18, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  copyLinkText: { color: colors.ink, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 11 },
  nearbySwitch: { borderRadius: 18, backgroundColor: colors.surface, paddingHorizontal: 14, marginTop: 8 },
  posterAction: { minHeight: 66, borderRadius: 18, backgroundColor: colors.surface, paddingHorizontal: 16, marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  posterTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  share: { minHeight: 54, borderRadius: 18, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  shareText: { color: colors.inverse, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 11 },
});
