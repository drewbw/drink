import { ProfileAvatar } from '../components/ProfileAvatar';
import { SantaHat, isChristmasSeason, santaHatOn } from '../components/SantaHat';
import { GiftBow, GiftRibbon } from '../components/GiftBow';
import { HomeUpdateBanner } from '../components/HomeUpdateBanner';
import { NavSlider, pointNavSlider } from '../components/NavSlider';
import { AppAlert as Alert } from '../lib/dialogs';
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MemoExoticComponent } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { BackHandler, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Reanimated, { cancelAnimation, Easing, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { PAGER, SWIPE, SWIPE_RETURN_SPRING, cardOffset, homeUnderCard, momentsOffset, myBarOffset, swipeCommitsOnRelease, swipeTick, usePagerPan, type SidePage } from '../lib/homeSwipe';
import { PagerPanel } from '../components/PagerPanel';
import { lazyScreens } from '../navigation/lazyScreens';
import { cachedRead } from '../lib/dataCache';
import { getActivePanel, panelSwipeEnabled, showPanel, subscribeStrip } from '../lib/pagerStrip';
import { useReducedMotion } from '../lib/motionPreferences';

import { Entrance, SpringPressable, WiggleIcon } from '../components/Motion';
import { HomePriorityAlerts } from '../components/HomePriorityAlerts';
import { MotionSurface } from '../components/MotionSurface';
import { CrashPadHomeCards } from '../components/CrashPadHomeCard';
import { LIVE_CARD_SLIM, LiveEventCard } from '../components/LiveEventCard';
import { NearbyEventCard } from '../components/NearbyEventCard';
import { getNearbyEvents, type NearbyEvent } from '../lib/nearbyEvents';
import { RECAP_CARD_HEIGHT, RECAP_CARD_SLIM, RecapHomeCard } from '../components/RecapHomeCard';
import { MEMORY_TILE_MAX, MEMORY_TILE_MIN, MomentMemoriesCard, MomentMemoriesViewer } from '../components/MomentMemories';
import { dismissMemories, getMomentMemories, memoriesDismissed, type MomentMemory } from '../lib/momentMemories';
import { recapSeason } from '../lib/recap';
import { HomeMarketChip } from '../components/HomeMarketChip';
import { HomeRankChip } from '../components/HomeRankChip';
import { getActiveEvents, type DrinkEvent } from '../lib/events';
import { getPendingBartenderRequests, respondToBartenderRequest, type BartenderRequest } from '../lib/invites';
import { getMyProfile, getProfileStats } from '../lib/profile';
import { GreetingReveal } from '../components/GreetingReveal';
import { EliteCelebration, VerifiedCelebration } from '../components/VerifiedCelebration';
import { DevPopupShowcase } from '../components/DevPopupShowcase';
import { POPUP_SHOWCASE } from '../lib/devShowcase';
import { ReviewPrompt } from '../components/ReviewPrompt';
import { WelcomeSheet } from '../components/WelcomeSheet';
import { PremiumNotice } from '../components/PremiumNotice';
import { usePlatinum } from '../lib/platinum';
import { getSessionUser, supabase } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { withTimeout } from '../lib/network';
import { EntranceTempoScope, HOME_TEMPO } from '../components/ScreenMotion';
import { useLaunchHold } from '../lib/launchSettle';

type Props = NativeStackScreenProps<RootStackParamList, 'Home'>;

function greeting(hour: number) {
  if (hour < 5) return ['Welcome back', 'Your next gathering can start whenever you are ready.'];
  if (hour < 12) return ['Good morning', 'A new day and a fresh reason to bring people together.'];
  if (hour < 18) return ['Good afternoon', 'Everything you need to plan what comes next.'];
  if (hour < 23) return ['Good evening', 'Make tonight one worth remembering.'];
  return ['Still up', 'Whenever inspiration arrives, you are ready.'];
}

/** The year on Home's recap card: in season only, and never while developing (Expo). */
const homeRecap = () => __DEV__ ? null : recapSeason();

/**
 * Home. On Android it is a strip of three panels, Mix · Home · Moments, side by side in this one screen (HomeStrip):
 * a swipe moves the strip, so the panels stay built and swiping between them never waits on anything. iOS keeps
 * Mix and Moments as their own routes with the system push.
 */
export function HomeScreen(props: Props) {
  return PAGER ? <HomeStrip {...props} /> : <HomeContent {...props} />;
}

function HomeContent({ navigation }: Props) {
  // The leaderboard sits at the end of the date line, for Platinum members only.
  const { platinum } = usePlatinum();
  const platinumMember = platinum?.active === true;
  // Swipe right for Mix, left for Moments. Android: Home's swipe is one of the pager's pans (lib/homeSwipe): it grabs
  // the pager wherever it is, even mid-spring from the last swipe, and moves it 1:1 with the finger, so pages can be
  // swiped through as fast as a hand moves; the page's route is opened the moment the finger starts revealing it,
  // and the release carries the finger's speed to rest. Home drifts the other way behind whichever page is moving.
  // iOS: commit early, then the system push.
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  const dragX = useSharedValue(0);
  const committed = useSharedValue(false);
  const go = useCallback((toward: number) => {
    swipeTick();
    pointNavSlider(toward > 0 ? -1 : 1);
    if (toward > 0) navigation.navigate('MyBar', { swipe: true }); else navigation.navigate('Moments');
  }, [navigation]);
  const swipe = usePanGesture({
    enabled: !PAGER,
    activeOffsetX: [-SWIPE.activate, SWIPE.activate], failOffsetY: [-SWIPE.fail, SWIPE.fail], maxPointers: 1, cancelsJSResponder: true,
    onActivate: () => {
      committed.value = false;
      cancelAnimation(dragX);
    },
    onUpdate: (event) => {
      if (committed.value) return;
      const dx = event.translationX;
      if (Math.abs(dx) >= SWIPE.commit) {
        committed.value = true;
        if (!reduced) dragX.value = withTiming(Math.sign(dx) * (Math.abs(dx) + SWIPE.glide), { duration: SWIPE.exitMs, easing: Easing.out(Easing.cubic) });
        scheduleOnRN(go, Math.sign(dx));
        return;
      }
      if (!reduced) dragX.value = dx;
    },
    onDeactivate: (event) => {
      if (committed.value) return;
      if (!event.canceled && swipeCommitsOnRelease(event.translationX, event.velocityX)) {
        committed.value = true;
        if (!reduced) dragX.value = withTiming(Math.sign(event.translationX) * (Math.abs(dragX.value) + SWIPE.glide), { duration: SWIPE.exitMs, easing: Easing.out(Easing.cubic) });
        scheduleOnRN(go, Math.sign(event.translationX));
        return;
      }
      dragX.value = withSpring(0, { ...SWIPE_RETURN_SPRING, velocity: event.velocityX });
    },
  });
  // iOS: put the page back once it is covered (and again on return), so Home never comes back mid-glide.
  useFocusEffect(useCallback(() => {
    if (PAGER) return;
    cancelAnimation(dragX); dragX.value = 0; committed.value = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = navigation.addListener('blur', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!navigation.isFocused()) { cancelAnimation(dragX); dragX.value = 0; } }, SWIPE.exitMs + 160);
    });
    return () => { off(); clearTimeout(timer); };
  }, [committed, dragX, navigation]));
  // Android: Home and the side pages move as one strip: Home travels the full width with the page beside it, so
  // their edges stay joined and nothing overlaps.
  // iOS: Home follows the finger until the swipe commits (Android: the strip moves Home, see HomeStrip).
  const cardStyle = useAnimatedStyle(() => PAGER ? {} : { transform: [{ translateX: dragX.value }] });
  // Build both swipe destinations in the background while Home is showing, so a swipe opens them instantly.
  // The first time, after Home's own load; later, only if a page really went away (a swipe parks it, still built,
  // see SwipePage), straight away, so the next swipe finds it built instead of waiting for it to mount. A page
  // that is already built is left alone: preloading it again would only re-render it as Home comes back.
  const preloadedOnce = useRef(false);
  useFocusEffect(useCallback(() => {
    if (PAGER) return;
    const soon = preloadedOnce.current;
    preloadedOnce.current = true;
    const built = (name: SidePage) => {
      const state = navigation.getState();
      return state.routes.some((route) => route.name === name) || state.preloadedRoutes.some((route) => route.name === name);
    };
    const timer = setTimeout(() => { try { if (!built('Moments')) navigation.preload('Moments'); } catch { /* Older navigator. */ } }, soon ? 0 : 400);
    const bar = setTimeout(() => { try { if (!built('MyBar')) navigation.preload('MyBar', { swipe: true }); } catch { /* Older navigator. */ } }, soon ? 16 : 800);
    return () => { clearTimeout(timer); clearTimeout(bar); };
  }, [navigation]));
  const [firstName, setFirstName] = useState('there');
  const [nameReady, setNameReady] = useState(false);
  const [verifiedStats, setVerifiedStats] = useState<{ userId: string; events: number; friends: number } | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [requests, setRequests] = useState<BartenderRequest[]>([]);
  const [activeEvent, setActiveEvent] = useState<DrinkEvent | null>(null);
  const [responding, setResponding] = useState(new Set<string>());
  const respondingRef = useRef(new Set<string>());
  const requestVersion = useRef(0);
  const [loadError, setLoadError] = useState(false);
  // drink2 recap: on Home from 16 December until it expires (checked again each time Home comes back).
  const [recap, setRecap] = useState(() => homeRecap());
  const openRecap = useCallback(() => navigation.navigate('Recap'), [navigation]);
  const openLive = () => { if (activeEvent) navigation.navigate('EventDetails', { eventId: activeEvent.id, previewTitle: activeEvent.title }); };
  // "On this day": your moments from this day in past months and years, above the greeting; they open right here.
  const [memories, setMemories] = useState<MomentMemory[]>([]);
  const [memoryStart, setMemoryStart] = useState<number | null>(null);
  const memoryOwner = useRef<string | null>(null);
  // Opening the memories puts the cards away (until tomorrow); the viewer keeps the list while it is open.
  const [memoriesSeen, setMemoriesSeen] = useState(false);
  const openMemories = useCallback((index: number) => {
    setMemoryStart(index); setMemoriesSeen(true);
    if (memoryOwner.current) void dismissMemories(memoryOwner.current);
  }, []);
  // The cards float over the top of the page and shrink to fit the space above the greeting, so the greeting stays
  // put. Only on a screen too short for even the smallest cards does it move down, just far enough to clear them.
  const MEMORY_TOP = 6, MEMORY_GAP = 14;
  const [areaY, setAreaY] = useState(0);
  const memoriesHold = useLaunchHold();
  useEffect(() => {
    let live = true;
    void (async () => {
      const owner = (await getSessionUser()).data.user?.id;
      if (!owner || !live || await memoriesDismissed(owner)) return;
      memoryOwner.current = owner;
      const found = await getMomentMemories(owner);
      if (live) setMemories(found);
    })().catch(() => undefined).finally(memoriesHold);
    return () => { live = false; };
  }, [memoriesHold]);
  const [salutation] = useMemo(() => greeting(new Date().getHours()), []);
  // The greeting never moves, so the floating cards fit themselves into the space beneath it. When they would
  // reach it (a live event on top of the recap card, say), the recap card goes slim. When even that would reach it,
  // the live event card goes slim too (fit 2), and only if that still reaches it do the two sit side by side as
  // tiles (fit 3). With no recap card out, the live card goes slim by itself when its full size would reach the greeting.
  const [areaHeight, setAreaHeight] = useState(0);
  const [greetingHeight, setGreetingHeight] = useState(0);
  const [fullStack, setFullStack] = useState(0);
  const liveFull = useRef(0);
  const [fit, setFit] = useState(0);
  const fitRef = useRef(0);
  fitRef.current = fit;
  const festive = useMemo(() => isChristmasSeason(), []);
  // What the stack would take at full size, from what it takes now, and the first fit that clears the greeting.
  const slimSaves = recap ? RECAP_CARD_HEIGHT - RECAP_CARD_SLIM : 0;
  // Slim, the live card saves what it takes over the slim height; side by side, it (and the gap under it) moves up
  // beside the recap card.
  const hasLive = !!activeEvent, hasRecap = !!recap;
  const liveSaves = (step: number) => step === 2 ? Math.max(0, liveFull.current - LIVE_CARD_SLIM) : step >= 3 ? liveFull.current + 10 : 0;
  const measureStack = (height: number) => setFullStack(height + (fitRef.current >= 1 ? slimSaves : 0) + liveSaves(fitRef.current));
  useEffect(() => {
    if (!areaHeight || !greetingHeight || !fullStack) return;
    const room = (areaHeight - greetingHeight) / 2 - 10;
    const slim = fullStack - slimSaves;
    setFit(fullStack <= room ? 0 : slim <= room || !hasLive || !liveFull.current ? 1 : !hasRecap || slim - liveSaves(2) <= room ? 2 : 3);
  }, [areaHeight, greetingHeight, fullStack, slimSaves, hasLive, hasRecap]);
  const naturalTop = areaY + 18 + Math.max(0, areaHeight - 36 - greetingHeight) / 2;
  const memoryMeasured = areaHeight > 0 && greetingHeight > 0;
  const memoryHeight = Math.max(MEMORY_TILE_MIN, Math.min(MEMORY_TILE_MAX, Math.floor(naturalTop - MEMORY_TOP - MEMORY_GAP)));
  const memoryShift = memories.length && !memoriesSeen && memoryMeasured ? Math.max(0, Math.ceil(MEMORY_TOP + memoryHeight + MEMORY_GAP - naturalTop)) : 0;
  const titleSize = Math.min(48, Math.max(28, 48 * (width - 48) / 342));
  // The Santa hat sits on the greeting's first letter, sized and placed from that letter's shape.
  const hat = santaHatOn(salutation[0] ?? 'G', titleSize, Math.ceil(titleSize * 1.2));
  const today = useMemo(() => new Intl.DateTimeFormat('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()), []);

  // The boot curtain lifts once Home has what it is going to show (lib/launchSettle): each first read lets go of it.
  const nameHold = useLaunchHold(), requestsHold = useLaunchHold(), activeHold = useLaunchHold();
  useEffect(() => { if (nameReady) nameHold(); }, [nameHold, nameReady]);
  const load = useCallback(async () => {
    if (!supabase) return;
    try {
      const [{ data }, { profile }] = await withTimeout(Promise.all([getSessionUser(), cachedRead('home:profile', readMyProfile, HOME_FRESH_MS)]));
      if (!data.user) return;
      const fallback = data.user.user_metadata?.display_name as string | undefined ?? data.user.email?.split('@')[0];
      setFirstName((profile?.display_name || fallback || 'there').trim().split(/\s+/)[0]);
      setAvatarUrl(profile?.avatar_url ?? null);
      setNameReady(true);
      const userId = data.user.id;
      void cachedRead(`home:stats:${userId}`, () => getProfileStats(userId), HOME_FRESH_MS).then((stats) => setVerifiedStats({ userId, events: stats.events, friends: stats.friends })).catch(() => undefined);
    } catch { setLoadError(true); setNameReady(true); }
  }, []);
  // Never hold the greeting back for long: reveal with whatever name we have after 1.5s.
  useEffect(() => { const timer = setTimeout(() => setNameReady(true), 1_500); return () => clearTimeout(timer); }, []);
  const loadRequest = useCallback(async () => {
    if (respondingRef.current.size) return;
    const version = ++requestVersion.current;
    try { const next = await withTimeout(getPendingBartenderRequests()); if (version === requestVersion.current) setRequests(next); } catch { if (version === requestVersion.current) setLoadError(true); }
    finally { requestsHold(); }
  }, [requestsHold]);
  const loadActive = useCallback(async () => {
    try { setActiveEvent((await withTimeout(cachedRead('home:active-events', getActiveEvents, HOME_FRESH_MS)))[0] ?? null); } catch { setLoadError(true); }
    finally { activeHold(); }
  }, [activeHold]);
  useFocusEffect(useCallback(() => { setLoadError(false); setRecap(homeRecap()); void load(); void loadRequest(); void loadActive(); }, [load, loadActive, loadRequest]));
  // A public event right where you are (only if location is already allowed: Home never asks for it).
  const [nearby, setNearby] = useState<NearbyEvent | null>(null);
  useFocusEffect(useCallback(() => {
    let live = true;
    void getNearbyEvents().then((found) => { if (live) setNearby(found[0] ?? null); });
    return () => { live = false; };
  }, []));

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let active = true;
    let channel: ReturnType<typeof client.channel> | null = null;
    void getSessionUser().then(({ data }) => {
      if (!active || !data.user) return;
      channel = client.channel(`bartender-requests-${data.user.id}-${Math.random().toString(36).slice(2, 10)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'bartender_requests', filter: `invitee_id=eq.${data.user.id}` }, () => void loadRequest())
        .subscribe();
    }).catch(() => undefined);
    return () => { active = false; if (channel) void client.removeChannel(channel); };
  }, [loadRequest]);

  const answer = async (request: BartenderRequest, accept: boolean, exit: () => Promise<void>) => {
    if (respondingRef.current.has(request.request_id)) return;
    requestVersion.current++;
    respondingRef.current.add(request.request_id); setResponding(new Set(respondingRef.current));
    try {
      const response = await respondToBartenderRequest(request.request_id, accept);
      await exit();
      setRequests((current) => current.filter((item) => item.request_id !== request.request_id));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      if (response.accepted) navigation.navigate('EventDetails', { eventId: response.event_id });
    } catch { Alert.alert('Could not respond', 'The request may have changed. Try again.'); }
    finally { requestVersion.current++; respondingRef.current.delete(request.request_id); setResponding(new Set(respondingRef.current)); void loadRequest(); }
  };

  return <GestureHandlerRootView style={styles.swipeBackdrop}><GestureDetector gesture={swipe}><Reanimated.View collapsable={false} style={[styles.swipeCard, cardStyle]}><SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    <View style={styles.page}><EntranceTempoScope tempo={HOME_TEMPO}>
    <Entrance fade={false} delay={30}><View style={styles.header}><View style={styles.headerSide}><Text style={styles.wordmark}>drink2</Text></View><NavSlider page="Home" onSelect={(page) => { if (page === 'Mix') navigation.navigate('MyBar', { swipe: false }); else if (page === 'Moments') navigation.navigate('Moments'); }} /><View style={[styles.headerSide, styles.headerSideRight]}><SpringPressable accessibilityLabel="Open profile" onPress={() => navigation.navigate('Profile')} scaleTo={1} style={styles.avatar}><ProfileAvatar name={firstName} uri={avatarUrl} size={38} inverse /></SpringPressable></View></View></Entrance>
    <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroller} contentContainerStyle={styles.homeContent} showsVerticalScrollIndicator={false}>
    <HomeUpdateBanner />
    {/* On this day: floats at the top of Home, under the header, edge to edge. It takes no room in the layout,
        so the greeting stays exactly where it sits on a plain Home screen. */}
    {memories.length && !memoriesSeen && memoryMeasured ? <Entrance delay={60} distance={14} style={styles.memoryWrap}><MomentMemoriesCard height={memoryHeight} memories={memories} onOpen={openMemories} /></Entrance> : null}

    {loadError ? <SpringPressable onPress={() => { setLoadError(false); void load(); void loadRequest(); void loadActive(); }} style={{ paddingVertical: 14 }}><Text style={{ color: colors.muted, fontFamily: fonts.medium, fontSize: 12 }}>Couldn’t refresh everything. Tap to retry.</Text></SpringPressable> : null}
    <View onLayout={(e) => { setAreaHeight(e.nativeEvent.layout.height); setAreaY(e.nativeEvent.layout.y); }} style={[styles.welcomeArea, memoryShift > 0 && { paddingTop: 18 + memoryShift * 2 }]}>
      <View onLayout={(e) => setGreetingHeight(e.nativeEvent.layout.height)}>
      {/* The greeting glides to its new centre when a live event or alert arrives, instead of jumping. */}
      <MotionSurface style={styles.welcome}><Entrance fade={false} delay={80} style={[styles.dateRow, platinumMember && styles.dateRowChips]}><Text style={styles.date}>{today.toUpperCase()}</Text><View style={styles.dateChips}><HomeMarketChip member={platinumMember} onPress={() => navigation.navigate('PriceMarket')} /><HomeRankChip member={platinumMember} onPress={() => navigation.navigate('Leaderboard')} /></View></Entrance><View><GreetingReveal ready={nameReady} style={[styles.title, { fontSize: titleSize, lineHeight: Math.ceil(titleSize * 1.2) }]} text={`${salutation},\n${firstName}.`} />{festive && nameReady ? <Entrance delay={1_250} distance={10} style={{ position: 'absolute', left: hat.left, top: hat.top }}><SantaHat size={hat.size} style={{ position: 'relative' }} /></Entrance> : null}</View></MotionSurface>
      <HomePriorityAlerts availableHeight={Infinity} invitations={requests} responding={responding} onInvite={answer} onProfile={(profileId) => navigation.navigate('Profile', { profileId })} onOpen={(destination) => { if (destination.screen === 'EventDetails') navigation.navigate('EventDetails', { eventId: destination.eventId, openTab: destination.openTab, notificationRequestId: destination.notificationRequestId }); else if (destination.screen === 'EventWrapped') navigation.navigate('EventWrapped', { eventId: destination.eventId }); else if (destination.screen === 'CrashPad') navigation.navigate('CrashPad', { eventId: destination.eventId }); else if (destination.screen === 'DrinkRequest') navigation.navigate('DrinkRequest', { eventId: destination.eventId, eventTitle: destination.eventTitle, roundId: destination.roundId }); else if (destination.screen === 'Friends') navigation.navigate('Friends'); }} />
      </View>
    </View>
    <View>
      {/* Everything that comes and goes (a live event, stayovers, the recap card) floats in a stack just
          above Join an event, over the space under the greeting. It takes no room in the layout, so the greeting
          always sits exactly where it does on a plain Home screen. When room is short, the live event and the recap
          card pair up in one row (fit 2). It never takes the buttons' taps: only its cards are pressable. */}
      <View onLayout={(e) => measureStack(e.nativeEvent.layout.height)} pointerEvents="box-none" style={styles.floating}>
        {activeEvent && fit >= 3 && recap ? <>
          <CrashPadHomeCards />
          <View style={styles.pair}>
            <Entrance delay={225} distance={20} style={styles.pairLive}><LiveEventCard size="tile" event={activeEvent} onPress={openLive} /></Entrance>
            <Entrance delay={240} distance={20} style={styles.pairRecap}><RecapHomeCard year={recap} slim tile navigation={navigation} onPress={openRecap} /></Entrance>
          </View>
        </> : <>
          {activeEvent ? <Entrance delay={225} distance={20} style={styles.liveWrap}>
            <View onLayout={(e) => { if (fitRef.current < 2) liveFull.current = e.nativeEvent.layout.height; }}><LiveEventCard size={fit >= 2 ? 'slim' : 'full'} event={activeEvent} onPress={openLive} /></View>
          </Entrance> : null}
          <CrashPadHomeCards />
          {nearby && !activeEvent ? <Entrance delay={230} distance={20} style={styles.liveWrap}><NearbyEventCard event={nearby} onJoin={() => navigation.navigate('JoinRole', { code: nearby.join_code })} /></Entrance> : null}
          {recap ? <Entrance delay={240} distance={20} style={styles.recapWrap}><RecapHomeCard year={recap} slim={fit >= 1} navigation={navigation} onPress={openRecap} /></Entrance> : null}
        </>}
      </View>
      <Entrance fade={false} delay={260} distance={22} style={styles.actions}>
        <EventButton dark icon="enter-outline" label="Join an event" onPress={() => navigation.navigate('JoinEvent')} />
        <EventButton bow={festive} icon="add-outline" label="Create an event" onPress={() => navigation.navigate('CreateEvent')} />
      </Entrance>
    </View>
    </ScrollView>
    </EntranceTempoScope></View>
    <MomentMemoriesViewer memories={memories} start={memoryStart} onClose={() => setMemoryStart(null)} />
    <VerifiedCelebration userId={verifiedStats?.userId} events={verifiedStats?.events ?? null} friends={verifiedStats?.friends ?? null} onViewProfile={() => navigation.navigate('Profile')} />
    <WelcomeSheet />
    <PremiumNotice />
    <ReviewPrompt />
    {POPUP_SHOWCASE ? <><EliteCelebration userId={verifiedStats?.userId} elite={false} onViewProfile={() => navigation.navigate('Profile')} /><DevPopupShowcase /></> : null}
  </SafeAreaView>
  </Reanimated.View></GestureDetector></GestureHandlerRootView>;
}

// A swipe changes which panel is showing, which re-renders the strip and every PagerPanel. Memoised, a panel's own
// screen only re-renders when its route does (the panel being left and the one arrived at), not all three each time.
const HomePanel = memo(HomeContent);
// Swiping Mix → Home → Moments and back refocuses Home each time, and each focus re-read your profile, stats and
// events. Inside this window the last answer is reused; leaving Home for any other screen clears it (App.tsx).
const HOME_FRESH_MS = 20_000;
const readMyProfile = async () => { const result = await getMyProfile(); if (result.error) throw result.error; return result; };
// Mix and Moments are loaded when their panel is first built (shortly after Home appears), not before Home's first
// frame: Mix brings the whole recipe library with it.
let MixPanel: MemoExoticComponent<typeof import('./MyBarScreen').MyBarScreen> | undefined;
let MomentsPanel: MemoExoticComponent<typeof import('./MomentsScreen').MomentsScreen> | undefined;
const mixPanel = () => MixPanel ??= memo(lazyScreens.MyBar());
const momentsPanel = () => MomentsPanel ??= memo(lazyScreens.Moments());

/** Android: Mix · Home · Moments, built once, side by side, moved as one strip by a single swipe. */
function HomeStrip({ navigation, route }: Props) {
  const { width } = useWindowDimensions();
  const active = useSyncExternalStore(subscribeStrip, getActivePanel);
  const swipeAllowed = useSyncExternalStore(subscribeStrip, () => { const panel = getActivePanel(); return panel === 'Home' || panelSwipeEnabled(panel); });
  // Showing Mix, only a swipe left (toward Home) is claimed, and showing Moments only a swipe right, so the panel's
  // own sideways scrolling keeps the other direction. The showing panel is set the moment a swipe is let go.
  const activeOffsetX: [number, number] = active === 'MyBar' ? [-SWIPE.activate, 100000] : active === 'Moments' ? [-100000, SWIPE.activate] : [-SWIPE.activate, SWIPE.activate];
  const pan = usePagerPan({ enabled: swipeAllowed, activeOffsetX });

  // Mix and Moments are built shortly after Home appears (Moments first: its feed takes longest), or straight away
  // if something asks for them sooner (a swipe, a link, a restored page). Once built they stay built.
  const [built, setBuilt] = useState({ MyBar: active === 'MyBar', Moments: active === 'Moments' });
  const build = useCallback((name: SidePage) => setBuilt((now) => now[name] ? now : { ...now, [name]: true }), []);
  useEffect(() => {
    // Not before Home's own arrival has played out (the greeting writes itself in over about a second and a half):
    // building a whole page takes the main thread for a frame or several, and that showed as a stutter in it.
    const moments = setTimeout(() => build('Moments'), 1900);
    const bar = setTimeout(() => build('MyBar'), 2700);
    return () => { clearTimeout(moments); clearTimeout(bar); };
  }, [build]);
  useEffect(() => { if (active !== 'Home') build(active); }, [active, build]);
  useAnimatedReaction(() => myBarOffset.value < .999, (now, was) => { if (now && !was) scheduleOnRN(build, 'MyBar'); });
  useAnimatedReaction(() => momentsOffset.value < .999, (now, was) => { if (now && !was) scheduleOnRN(build, 'Moments'); });

  // Back on Mix or Moments goes to Home (a panel's own back handling, such as closing a viewer, runs first).
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!navigation.isFocused() || getActivePanel() === 'Home') return false;
      showPanel('Home');
      return true;
    });
    return () => back.remove();
  }, [navigation]);

  // A profile opened straight from the strip is the page to its right: the strip slides out as the profile slides in,
  // and back again, edges joined. Decided as Home loses focus, before anything has moved.
  useEffect(() => {
    const offBlur = navigation.addListener('blur', () => {
      const state = navigation.getState();
      const home = state.routes.findIndex((item) => item.name === 'Home');
      const above = home >= 0 ? state.routes[home + 1]?.name : undefined;
      homeUnderCard.value = above === 'Profile';
    });
    const offFocus = navigation.addListener('focus', () => { homeUnderCard.value = false; });
    return () => { offBlur(); offFocus(); homeUnderCard.value = false; };
  }, [navigation]);

  // Panels edge to edge: Mix's right edge is Home's left edge, Home's right edge is Moments' left edge.
  const stripStyle = useAnimatedStyle(() => ({ transform: [{ translateX: homeUnderCard.value ? -width * (1 - cardOffset.value) : 0 }] }));
  const barStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -width * myBarOffset.value }] }));
  const homeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: width * ((1 - myBarOffset.value) - (1 - momentsOffset.value)) }] }));
  const momentsStyle = useAnimatedStyle(() => ({ transform: [{ translateX: width * momentsOffset.value }] }));

  return <GestureHandlerRootView style={styles.swipeBackdrop}>
    <GestureDetector gesture={pan}>
      <Reanimated.View collapsable={false} style={[styles.strip, stripStyle]}>
        <Reanimated.View style={[StyleSheet.absoluteFill, homeStyle]}>
          <PagerPanel panel="Home">{(panelNavigation) => <HomePanel navigation={panelNavigation as never} route={route} />}</PagerPanel>
        </Reanimated.View>
        <Reanimated.View style={[StyleSheet.absoluteFill, styles.panel, barStyle]}>
          {built.MyBar ? <PagerPanel panel="MyBar">{(panelNavigation, panelRoute) => { const Mix = mixPanel(); return <Mix navigation={panelNavigation as never} route={panelRoute as never} />; }}</PagerPanel> : null}
        </Reanimated.View>
        <Reanimated.View style={[StyleSheet.absoluteFill, styles.panel, momentsStyle]}>
          {built.Moments ? <PagerPanel panel="Moments">{(panelNavigation, panelRoute) => { const Moments = momentsPanel(); return <Moments navigation={panelNavigation as never} route={panelRoute as never} />; }}</PagerPanel> : null}
        </Reanimated.View>
      </Reanimated.View>
    </GestureDetector>
  </GestureHandlerRootView>;
}


function EventButton({ dark = false, bow = false, icon, label, onPress }: { dark?: boolean; bow?: boolean; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return <SpringPressable accessibilityRole="button" onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }} style={[styles.eventButton, dark && styles.eventButtonDark]}><View style={[styles.eventIcon, dark && styles.eventIconDark]}><WiggleIcon color={dark ? colors.ink : colors.inverse} name={icon} size={20} /></View><Text adjustsFontSizeToFit style={[styles.eventButtonText, dark && styles.eventButtonTextDark]}>{label}</Text><WiggleIcon color={dark ? colors.inverse : colors.ink} name="arrow-forward" size={18} />{bow ? <><GiftRibbon style={styles.ribbon} /><GiftBow size={70} style={styles.bow} /></> : null}</SpringPressable>;
}

const styles = StyleSheet.create({
  memoryWrap: { position: 'absolute', top: 6, left: 0, right: 0, zIndex: 2 },
  screen: { flex: 1, backgroundColor: colors.canvas, paddingHorizontal: 24, paddingBottom: 12 }, header: { paddingTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, wordmark: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 21, letterSpacing: -1 },
  // drink2 on the left, the page slider dead centre, your photo on the right (the two sides share the width equally).
  headerSide: { flex: 1, flexDirection: 'row', alignItems: 'center' }, headerSideRight: { justifyContent: 'flex-end' },
  avatar: { width: 38, height: 38, borderRadius: 13.3, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' }, avatarImage: { width: '100%', height: '100%' }, avatarText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  // The scroller spans the full screen width and keeps the page's 24pt margins inside it: Android clips a scroll
  // view's children to its edges, so anything that overhangs the text (the Santa hat's pompom) can draw into the margin.
  scroller: { flex: 1, marginHorizontal: -24 }, homeContent: { flexGrow: 1, paddingHorizontal: 24 }, welcomeArea: { flexGrow: 1, justifyContent: 'center', paddingVertical: 18 }, welcome: { paddingBottom: 8, flexShrink: 0 }, dateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14 }, date: { flexShrink: 1, color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4 }, title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 48, lineHeight: 67, letterSpacing: -2.5 },
  dateChips: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  // The leaderboard button is taller than the date: the row takes that from its own margins, so the greeting never moves.
  dateRowChips: { minHeight: 30, marginTop: -9, marginBottom: 5 },
  actions: { gap: 8 },
  invitation: { backgroundColor: colors.surface, padding: 16, borderRadius: 19, marginBottom: 12 }, invitationTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, invitationBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, marginTop: 6 }, invitationActions: { flexDirection: 'row', gap: 8, marginTop: 12 }, declineInvite: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, acceptInvite: { flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, invitationActionText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11 }, acceptInviteText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11 },
  page: { flex: 1, minHeight: 0, paddingBottom: 8 },
  // Flat and edge to edge at all times: the page beside it moves, Home only drifts and dims behind it.
  swipeBackdrop: { flex: 1, backgroundColor: colors.canvas }, swipeCard: { flex: 1, backgroundColor: colors.canvas }, strip: { flex: 1, overflow: 'hidden' }, panel: { backgroundColor: colors.canvas },
  liveWrap: { marginBottom: 10 }, floating: { position: 'absolute', left: 0, right: 0, bottom: '100%', paddingBottom: 8, zIndex: 3 },
  pair: { flexDirection: 'row', alignItems: 'stretch', gap: 10, marginTop: 2, marginBottom: 2 }, pairLive: { flex: 1.25, minWidth: 0 }, pairRecap: { flex: 1, minWidth: 0 }, recapWrap: { marginTop: 2, marginBottom: 2 }, bow: { top: -10, right: 43 }, ribbon: { position: 'absolute', top: 0, bottom: 0, right: 72, width: 12 },
  eventButton: { minHeight: 74, borderRadius: 22, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface }, eventButtonDark: { backgroundColor: colors.ink }, eventIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, eventIconDark: { backgroundColor: colors.inverse }, eventButtonText: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, marginLeft: 12 }, eventButtonTextDark: { color: colors.inverse },
  backdrop: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000066' }, requestCard: { width: '100%', borderRadius: 28, padding: 24, backgroundColor: colors.canvas }, requestIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, requestLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3, marginTop: 20 }, requestTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 41, letterSpacing: -1.2, marginTop: 8 }, requestBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 8 }, requestActions: { flexDirection: 'row', gap: 8, marginTop: 22 }, noButton: { flex: 1, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }, noText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, yesButton: { flex: 1.4, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, yesText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
});

