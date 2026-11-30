import { ProfileAvatar } from '../components/ProfileAvatar';
import { HomeUpdateBanner } from '../components/HomeUpdateBanner';
import { HomeMomentsEntry } from '../components/HomeMomentsEntry';
import { AppAlert as Alert } from '../lib/dialogs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { CARD_PARALLAX, PAGER, PAGE_SPRING, PARALLAX, SWIPE, SWIPE_RETURN_SPRING, cancelPage, chatCardOffset, chatsOffset, homeUnderCard, momentsOffset, pageCommits, pagePhase, swipeCommitsOnRelease, swipeTick } from '../lib/homeSwipe';
import { useReducedMotion } from '../lib/motionPreferences';

import { Entrance, SpringPressable, WiggleIcon } from '../components/Motion';
import { HomePriorityAlerts } from '../components/HomePriorityAlerts';
import { MotionSurface } from '../components/MotionSurface';
import { CrashPadHomeCards } from '../components/CrashPadHomeCard';
import { LiveEventCard } from '../components/LiveEventCard';
import { getActiveEvents, type DrinkEvent } from '../lib/events';
import { getPendingBartenderRequests, respondToBartenderRequest, type BartenderRequest } from '../lib/invites';
import { getMyProfile, getProfileStats } from '../lib/profile';
import { useUnreadCounts } from '../lib/chat';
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

type Props = NativeStackScreenProps<RootStackParamList, 'Home'>;

function greeting(hour: number) {
  if (hour < 5) return ['Welcome back', 'Your next gathering can start whenever you are ready.'];
  if (hour < 12) return ['Good morning', 'A new day and a fresh reason to bring people together.'];
  if (hour < 18) return ['Good afternoon', 'Everything you need to plan what comes next.'];
  if (hour < 23) return ['Good evening', 'Make tonight one worth remembering.'];
  return ['Still up', 'Whenever inspiration arrives, you are ready.'];
}

export function HomeScreen({ navigation }: Props) {
  // The leaderboard button sits just before Moments, for Platinum members only.
  const { platinum } = usePlatinum();
  const platinumMember = platinum?.active === true;
  // Swipe right for Messages, left for Moments. Android: the page is mounted the moment the drag starts and
  // sits exactly under the finger (Home drifts the other way behind it); on release one spring carries on from
  // the finger's velocity to rest, either all the way in or back out. No native slide ever takes over, so
  // there is no handoff, jump or change of speed (see lib/homeSwipe). iOS: commit early, then the system push.
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  const dragX = useSharedValue(0);
  const committed = useSharedValue(false);
  const direction = useSharedValue(0);
  // Where the driven page's offset would be with the finger back at its start (so a grab never jumps).
  const origin = useSharedValue(1);
  const go = useCallback((toward: number) => {
    swipeTick();
    if (toward > 0) navigation.navigate('Chats', { swipe: true }); else navigation.navigate('Moments');
  }, [navigation]);
  const open = useCallback((toward: number) => { pagePhase[toward > 0 ? 'Chats' : 'Moments'] = 'driving'; go(toward); }, [go]);
  const landed = useCallback((toward: number) => { pagePhase[toward > 0 ? 'Chats' : 'Moments'] = 'idle'; }, []);
  const cancelled = useCallback((toward: number) => { cancelPage(toward > 0 ? 'Chats' : 'Moments'); }, []);
  const swipe = usePanGesture({
    activeOffsetX: [-SWIPE.activate, SWIPE.activate], failOffsetY: [-SWIPE.fail, SWIPE.fail], maxPointers: 1, cancelsJSResponder: true,
    onActivate: () => {
      // The side is picked from the first movement update (the activation event's translation isn't relied on).
      direction.value = 0; committed.value = false;
      if (!PAGER) cancelAnimation(dragX);
    },
    onUpdate: (event) => {
      let toward = direction.value;
      if (PAGER) {
        if (toward === 0) {
          if (Math.abs(event.translationX) < 1) return;
          // A page still in flight (sliding back out, or opened a moment ago and not mounted yet) is grabbed right
          // where it is, whichever way the finger goes. Otherwise right brings Messages in from the left edge and
          // left brings Moments in from the right edge.
          toward = chatsOffset.value < .999 ? 1 : momentsOffset.value < .999 ? -1 : event.translationX > 0 ? 1 : -1;
          direction.value = toward;
          const grabbed = toward > 0 ? chatsOffset : momentsOffset;
          cancelAnimation(grabbed);
          origin.value = grabbed.value + (event.translationX * toward) / width;
          // Idempotent: navigating to the page that is already the top route does nothing.
          scheduleOnRN(open, toward);
        }
        // 1:1 with the finger from wherever the page was; it never goes past either edge.
        const page = toward > 0 ? chatsOffset : momentsOffset;
        page.value = Math.min(1, Math.max(0, origin.value - (event.translationX * toward) / width));
        return;
      }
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
      const toward = direction.value;
      if (PAGER) {
        if (toward === 0) return;
        const page = toward > 0 ? chatsOffset : momentsOffset;
        // A system-cancelled touch settles by how far it got, not by snapping back.
        const velocity = event.canceled ? 0 : event.velocityX * toward;
        const commit = pageCommits(1 - page.value, velocity);
        // The same spring either way, starting at the finger's speed (in page widths per second).
        page.value = withSpring(commit ? 0 : 1, { ...PAGE_SPRING, velocity: -velocity / width }, (finished) => {
          // Always end the handshake: a landing that gets grabbed mid-way (the page's own swipe) must still
          // release the page, or it would never animate in on its own again.
          scheduleOnRN(commit || !finished ? landed : cancelled, toward);
        });
        return;
      }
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
  // Android: a card (a conversation, a profile) opened straight over Home drifts Home back under it as it covers
  // it, exactly like Messages under a conversation. Decided as Home loses focus, before the card has moved.
  useEffect(() => {
    if (!PAGER) return;
    const offBlur = navigation.addListener('blur', () => {
      const state = navigation.getState();
      const home = state.routes.findIndex((route) => route.name === 'Home');
      const above = home >= 0 ? state.routes[home + 1]?.name : undefined;
      homeUnderCard.value = above === 'Chat' || above === 'Profile';
    });
    const offFocus = navigation.addListener('focus', () => { homeUnderCard.value = false; });
    return () => { offBlur(); offFocus(); homeUnderCard.value = false; };
  }, [navigation]);
  // Android: Home drifts away from the page coming over it and dims a touch, driven by the page's own position.
  const cardStyle = useAnimatedStyle(() => {
    if (!PAGER) return { transform: [{ translateX: dragX.value }] };
    const covered = (1 - chatsOffset.value) - (1 - momentsOffset.value);
    const underCard = homeUnderCard.value ? CARD_PARALLAX * (1 - chatCardOffset.value) : 0;
    return { transform: [{ translateX: reduced ? 0 : width * (PARALLAX * covered - underCard) }] };
  });
  const dimStyle = useAnimatedStyle(() => ({ opacity: PAGER ? .1 * Math.min(1, (1 - chatsOffset.value) + (1 - momentsOffset.value)) : 0 }));
  // Build both swipe destinations in the background while Home is showing, so a swipe opens them instantly.
  // The first time, after Home's own load; every later return (a page just closed and unmounted), straight away,
  // so the next swipe finds its page already built instead of waiting for it to mount.
  const preloadedOnce = useRef(false);
  useFocusEffect(useCallback(() => {
    const soon = preloadedOnce.current;
    preloadedOnce.current = true;
    const timer = setTimeout(() => { try { navigation.preload('Moments'); } catch { /* Older navigator. */ } }, soon ? 0 : 400);
    const inbox = setTimeout(() => { try { navigation.preload('Chats', { swipe: true }); } catch { /* Older navigator. */ } }, soon ? 16 : 800);
    return () => { clearTimeout(timer); clearTimeout(inbox); };
  }, [navigation]));
  const [firstName, setFirstName] = useState('there');
  const [nameReady, setNameReady] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const { total: unreadMessages } = useUnreadCounts(userId);
  const [verifiedStats, setVerifiedStats] = useState<{ userId: string; events: number; friends: number } | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [requests, setRequests] = useState<BartenderRequest[]>([]);
  const [activeEvent, setActiveEvent] = useState<DrinkEvent | null>(null);
  const [responding, setResponding] = useState(new Set<string>());
  const respondingRef = useRef(new Set<string>());
  const requestVersion = useRef(0);
  const [loadError, setLoadError] = useState(false);
  const [salutation] = useMemo(() => greeting(new Date().getHours()), []);
  const titleSize = Math.min(48, Math.max(28, 48 * (width - 48) / 342));
  const today = useMemo(() => new Intl.DateTimeFormat('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()), []);

  const load = useCallback(async () => {
    if (!supabase) return;
    try {
      const [{ data }, { profile, error }] = await withTimeout(Promise.all([getSessionUser(), getMyProfile()]));
      if (error) throw error;
      if (!data.user) return;
      const fallback = data.user.user_metadata?.display_name as string | undefined ?? data.user.email?.split('@')[0];
      setFirstName((profile?.display_name || fallback || 'there').trim().split(/\s+/)[0]);
      setAvatarUrl(profile?.avatar_url ?? null);
      setNameReady(true);
      const userId = data.user.id;
      setUserId(userId);
      void getProfileStats(userId).then((stats) => setVerifiedStats({ userId, events: stats.events, friends: stats.friends })).catch(() => undefined);
    } catch { setLoadError(true); setNameReady(true); }
  }, []);
  // Never hold the greeting back for long: reveal with whatever name we have after 1.5s.
  useEffect(() => { const timer = setTimeout(() => setNameReady(true), 1_500); return () => clearTimeout(timer); }, []);
  const loadRequest = useCallback(async () => {
    if (respondingRef.current.size) return;
    const version = ++requestVersion.current;
    try { const next = await withTimeout(getPendingBartenderRequests()); if (version === requestVersion.current) setRequests(next); } catch { if (version === requestVersion.current) setLoadError(true); }
  }, []);
  const loadActive = useCallback(async () => {
    try { setActiveEvent((await withTimeout(getActiveEvents()))[0] ?? null); } catch { setLoadError(true); }
  }, []);
  useFocusEffect(useCallback(() => { setLoadError(false); void load(); void loadRequest(); void loadActive(); }, [load, loadActive, loadRequest]));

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
    <View style={styles.page}>
    <Entrance fade={false} delay={30}><View style={styles.header}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text style={styles.wordmark}>drink2</Text><SpringPressable accessibilityRole="button" accessibilityLabel={unreadMessages ? `Open messages, ${unreadMessages} unread` : 'Open messages'} onPress={() => navigation.navigate('Chats', { swipe: false })} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chatbubble-outline" size={21} color={colors.ink} />{unreadMessages ? <View style={styles.unreadBadge}><Text style={styles.unreadBadgeText}>{unreadMessages > 99 ? '99+' : unreadMessages}</Text></View> : null}</SpringPressable></View><View style={styles.headerIcons}>{platinumMember ? <SpringPressable accessibilityRole="button" accessibilityLabel="Price market" onPress={() => navigation.navigate('PriceMarket')} hitSlop={{ left: 10, right: 10 }} style={styles.headerIcon}><WiggleIcon color={colors.ink} name="trending-up-outline" size={22} /></SpringPressable> : null}{platinumMember ? <SpringPressable accessibilityRole="button" accessibilityLabel="Leaderboard" onPress={() => navigation.navigate('Leaderboard')} hitSlop={{ left: 10, right: 10 }} style={styles.headerIcon}><WiggleIcon color={colors.ink} name="podium-outline" size={22} /></SpringPressable> : null}<HomeMomentsEntry onPress={() => navigation.navigate('Moments')} /><SpringPressable accessibilityLabel="Open profile" onPress={() => navigation.navigate('Profile')} scaleTo={1} style={styles.avatar}><ProfileAvatar name={firstName} uri={avatarUrl} size={38} inverse /></SpringPressable></View></View></Entrance>
    <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={styles.homeContent} showsVerticalScrollIndicator={false}>
    <HomeUpdateBanner />

    {loadError ? <SpringPressable onPress={() => { setLoadError(false); void load(); void loadRequest(); void loadActive(); }} style={{ paddingVertical: 14 }}><Text style={{ color: colors.muted, fontFamily: fonts.medium, fontSize: 12 }}>Couldn’t refresh everything. Tap to retry.</Text></SpringPressable> : null}
    <View style={styles.welcomeArea}>
      {/* The greeting glides to its new centre when a live event or alert arrives, instead of jumping. */}
      <MotionSurface style={styles.welcome}><Entrance fade={false} delay={80}><Text style={styles.date}>{today.toUpperCase()}</Text></Entrance><GreetingReveal ready={nameReady} style={[styles.title, { fontSize: titleSize, lineHeight: Math.ceil(titleSize * 1.2) }]} text={`${salutation},\n${firstName}.`} /></MotionSurface>
      <HomePriorityAlerts availableHeight={Infinity} invitations={requests} responding={responding} onInvite={answer} onProfile={(profileId) => navigation.navigate('Profile', { profileId })} onOpen={(destination) => { if (destination.screen === 'EventDetails') navigation.navigate('EventDetails', { eventId: destination.eventId, openTab: destination.openTab, notificationRequestId: destination.notificationRequestId }); else if (destination.screen === 'EventWrapped') navigation.navigate('EventWrapped', { eventId: destination.eventId }); else if (destination.screen === 'CrashPad') navigation.navigate('CrashPad', { eventId: destination.eventId }); else if (destination.screen === 'DrinkRequest') navigation.navigate('DrinkRequest', { eventId: destination.eventId, eventTitle: destination.eventTitle, roundId: destination.roundId }); else if (destination.screen === 'Friends') navigation.navigate('Friends'); }} />
    </View>
    {activeEvent ? <Entrance delay={225} distance={20} style={styles.liveWrap}>
      <LiveEventCard event={activeEvent} onPress={() => navigation.navigate('EventDetails', { eventId: activeEvent.id })} />
    </Entrance> : null}
    <CrashPadHomeCards />

    <Entrance fade={false} delay={260} distance={22} style={styles.actions}>
      <EventButton dark icon="enter-outline" label="Join an event" onPress={() => navigation.navigate('JoinEvent')} />
      <EventButton icon="add-outline" label="Create an event" onPress={() => navigation.navigate('CreateEvent')} />
    </Entrance>
    </ScrollView>
    </View>
    <VerifiedCelebration userId={verifiedStats?.userId} events={verifiedStats?.events ?? null} friends={verifiedStats?.friends ?? null} onViewProfile={() => navigation.navigate('Profile')} />
    <WelcomeSheet />
    <PremiumNotice />
    <ReviewPrompt />
    {POPUP_SHOWCASE ? <><EliteCelebration userId={verifiedStats?.userId} elite={false} onViewProfile={() => navigation.navigate('Profile')} /><DevPopupShowcase /></> : null}
  </SafeAreaView>
    <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.swipeDim, dimStyle]} />
  </Reanimated.View></GestureDetector></GestureHandlerRootView>;
}

function EventButton({ dark = false, icon, label, onPress }: { dark?: boolean; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return <SpringPressable accessibilityRole="button" onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }} style={[styles.eventButton, dark && styles.eventButtonDark]}><View style={[styles.eventIcon, dark && styles.eventIconDark]}><WiggleIcon color={dark ? colors.ink : colors.inverse} name={icon} size={20} /></View><Text adjustsFontSizeToFit style={[styles.eventButtonText, dark && styles.eventButtonTextDark]}>{label}</Text><WiggleIcon color={dark ? colors.inverse : colors.ink} name="arrow-forward" size={18} /></SpringPressable>;
}

const styles = StyleSheet.create({
  unreadBadge: { position: 'absolute', top: 5, right: 2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: '#2449B8', borderWidth: 2, borderColor: colors.canvas, alignItems: 'center', justifyContent: 'center' },
  unreadBadgeText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 9, lineHeight: 11 },
  screen: { flex: 1, backgroundColor: colors.canvas, paddingHorizontal: 24, paddingBottom: 12 }, header: { paddingTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, wordmark: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 21, letterSpacing: -1 }, // Every header icon is boxed at its drawn size (no side padding; hitSlop widens the tap target),
  // so one gap spaces all four evenly.
  headerIcons: { flexDirection: 'row', alignItems: 'center', gap: 18 }, headerIcon: { height: 44, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 38, height: 38, borderRadius: 13.3, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' }, avatarImage: { width: '100%', height: '100%' }, avatarText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  homeContent: { flexGrow: 1 }, welcomeArea: { flexGrow: 1, justifyContent: 'center', paddingVertical: 18 }, welcome: { paddingBottom: 8, flexShrink: 0 }, date: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginBottom: 14 }, title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 48, lineHeight: 67, letterSpacing: -2.5 },
  actions: { gap: 9 },
  invitation: { backgroundColor: colors.surface, padding: 17, borderRadius: 19, marginBottom: 12 }, invitationTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, invitationBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, marginTop: 6 }, invitationActions: { flexDirection: 'row', gap: 8, marginTop: 12 }, declineInvite: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, acceptInvite: { flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, invitationActionText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11 }, acceptInviteText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11 },
  page: { flex: 1, minHeight: 0, paddingBottom: 8 },
  // Flat and edge to edge at all times: the page beside it moves, Home only drifts and dims behind it.
  swipeBackdrop: { flex: 1, backgroundColor: colors.canvas }, swipeCard: { flex: 1, backgroundColor: colors.canvas }, swipeDim: { backgroundColor: colors.ink },
  liveWrap: { marginBottom: 10 },
  eventButton: { minHeight: 74, borderRadius: 22, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface }, eventButtonDark: { backgroundColor: colors.ink }, eventIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, eventIconDark: { backgroundColor: colors.inverse }, eventButtonText: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, marginLeft: 13 }, eventButtonTextDark: { color: colors.inverse },
  backdrop: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000066' }, requestCard: { width: '100%', borderRadius: 28, padding: 23, backgroundColor: colors.canvas }, requestIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, requestLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3, marginTop: 20 }, requestTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 41, letterSpacing: -1.2, marginTop: 8 }, requestBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 8 }, requestActions: { flexDirection: 'row', gap: 8, marginTop: 22 }, noButton: { flex: 1, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }, noText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, yesButton: { flex: 1.4, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, yesText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
});

