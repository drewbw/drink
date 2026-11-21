import { useAmbientMotion } from '../lib/motionActivity';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { HomeUpdateBanner } from '../components/HomeUpdateBanner';
import { HomeMomentsEntry } from '../components/HomeMomentsEntry';
import { AppAlert as Alert } from '../lib/dialogs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { Animated, Easing, PanResponder, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, SpringPressable, WiggleIcon } from '../components/Motion';
import { HomePriorityAlerts } from '../components/HomePriorityAlerts';
import { EVENT_TYPES, getActiveEvents, type DrinkEvent } from '../lib/events';
import { getPendingBartenderRequests, respondToBartenderRequest, type BartenderRequest } from '../lib/invites';
import { getMyProfile, getProfileStats } from '../lib/profile';
import { useUnreadCounts } from '../lib/chat';
import { GreetingReveal } from '../components/GreetingReveal';
import { VerifiedCelebration } from '../components/VerifiedCelebration';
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
  // The page follows the finger a little while dragging, so the swipe responds on the very first frame.
  const drag = useRef(new Animated.Value(0)).current;
  const settle = useCallback(() => {
    Animated.spring(drag, { toValue: 0, damping: 22, stiffness: 320, mass: .6, useNativeDriver: true }).start();
  }, [drag]);
  const swipe = useMemo(() => {
    // Commit mid-drag as soon as the intent is clear, instead of waiting for the finger to lift.
    let fired = false;
    const go = (dx: number) => {
      if (fired) return;
      fired = true;
      if (dx > 0) navigation.navigate('Chats', { swipe: true }); else navigation.navigate('Moments');
      settle();
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => gesture.numberActiveTouches === 1 && Math.abs(gesture.dx) > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.8,
      onPanResponderGrant: () => { fired = false; drag.stopAnimation(); },
      onPanResponderMove: (_event, gesture) => {
        if (fired) return;
        // Rubber-banded follow: responsive at first, firmer the further you pull.
        const pull = Math.sign(gesture.dx) * 26 * (1 - Math.exp(-Math.abs(gesture.dx) / 60));
        drag.setValue(pull);
        if (Math.abs(gesture.dx) > 30 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5) go(gesture.dx);
      },
      onPanResponderRelease: (_event, gesture) => {
        if (Math.abs(gesture.dx) > 30 || (Math.abs(gesture.dx) > 12 && Math.abs(gesture.vx) > .22)) go(gesture.dx);
        else settle();
      },
      onPanResponderTerminate: () => settle(),
      onPanResponderTerminationRequest: () => true,
    });
  }, [drag, navigation, settle]);
  // Build Moments in the background while Home is showing, so a swipe opens it instantly.
  useFocusEffect(useCallback(() => {
    const timer = setTimeout(() => { try { navigation.preload('Moments'); } catch { /* Older navigator. */ } }, 500);
    return () => clearTimeout(timer);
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
  const { width } = useWindowDimensions();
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
      channel = client.channel(`bartender-requests-${data.user.id}`)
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

  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen} {...swipe.panHandlers}>
    <Animated.View style={[styles.page, { transform: [{ translateX: drag }] }]}>
    <Entrance fade={false} delay={30}><View style={styles.header}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text style={styles.wordmark}>drink2</Text><SpringPressable accessibilityRole="button" accessibilityLabel={unreadMessages ? `Open messages, ${unreadMessages} unread` : 'Open messages'} onPress={() => navigation.navigate('Chats', { swipe: false })} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chatbubble-outline" size={21} color={colors.ink} />{unreadMessages ? <View style={styles.unreadBadge}><Text style={styles.unreadBadgeText}>{unreadMessages > 99 ? '99+' : unreadMessages}</Text></View> : null}</SpringPressable></View><View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><HomeMomentsEntry onPress={() => navigation.navigate('Moments')} /><SpringPressable accessibilityRole="button" accessibilityLabel="Bartender leaderboard" onPress={() => navigation.navigate('Leaderboard')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="medal-outline" size={21} color={colors.ink} /></SpringPressable><SpringPressable accessibilityLabel="Open profile" onPress={() => navigation.navigate('Profile')} scaleTo={1} style={styles.avatar}><ProfileAvatar name={firstName} uri={avatarUrl} size={38} inverse /></SpringPressable></View></View></Entrance>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.homeContent} showsVerticalScrollIndicator={false}>
    <HomeUpdateBanner />

    {loadError ? <SpringPressable onPress={() => { setLoadError(false); void load(); void loadRequest(); void loadActive(); }} style={{ paddingVertical: 14 }}><Text style={{ color: colors.muted, fontFamily: fonts.medium, fontSize: 12 }}>Couldn’t refresh everything. Tap to retry.</Text></SpringPressable> : null}
    <View style={styles.welcomeArea}>
      <View style={styles.welcome}><Entrance fade={false} delay={80}><Text style={styles.date}>{today.toUpperCase()}</Text></Entrance><GreetingReveal ready={nameReady} style={[styles.title, { fontSize: titleSize, lineHeight: Math.ceil(titleSize * 1.38) }]} text={`${salutation},\n${firstName}.`} /></View>
      <HomePriorityAlerts availableHeight={Infinity} invitations={requests} responding={responding} onInvite={answer} onProfile={(profileId) => navigation.navigate('Profile', { profileId })} onOpen={(destination) => { if (destination.screen === 'EventDetails') navigation.navigate('EventDetails', { eventId: destination.eventId, openTab: destination.openTab, notificationRequestId: destination.notificationRequestId }); else if (destination.screen === 'EventWrapped') navigation.navigate('EventWrapped', { eventId: destination.eventId }); else if (destination.screen === 'DrinkRequest') navigation.navigate('DrinkRequest', { eventId: destination.eventId, eventTitle: destination.eventTitle, roundId: destination.roundId }); else if (destination.screen === 'Friends') navigation.navigate('Friends'); }} />
    </View>
    {activeEvent ? <Entrance fade={false} delay={225} distance={20} style={styles.liveWrap}>
      <LiveEventCard event={activeEvent} onPress={() => navigation.navigate('EventDetails', { eventId: activeEvent.id })} />
    </Entrance> : null}

    <Entrance fade={false} delay={260} distance={22} style={styles.actions}>
      <EventButton dark icon="enter-outline" label="Join an event" onPress={() => navigation.navigate('JoinEvent')} />
      <EventButton icon="add-outline" label="Create an event" onPress={() => navigation.navigate('CreateEvent')} />
    </Entrance>
    </ScrollView>
    </Animated.View>
    <VerifiedCelebration userId={verifiedStats?.userId} events={verifiedStats?.events ?? null} friends={verifiedStats?.friends ?? null} onViewProfile={() => navigation.navigate('Profile')} />
  </SafeAreaView>;
}

function LiveEventCard({ event, onPress }: { event: DrinkEvent; onPress: () => void }) {
  const active = useAmbientMotion();
  const pulse = useRef(new Animated.Value(0)).current;
  const running = event.status === 'live';

  useEffect(() => {
    if (!running || !active) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1150, easing: Easing.out(Easing.quad), useNativeDriver: true, isInteraction: false }),
      Animated.timing(pulse, { toValue: 0, duration: 1150, easing: Easing.in(Easing.quad), useNativeDriver: true, isInteraction: false }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, pulse, running]);

  const type = EVENT_TYPES.find((item) => item.value === event.event_type);
  return <SpringPressable accessibilityRole="button" onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }} style={styles.liveCard}>
    <View style={styles.liveHead}>
      <Animated.View style={[styles.livePip, running && styles.livePipActive, running && { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [.35, 1] }) }]} />
      <Text style={styles.liveKicker}>{running ? 'HAPPENING NOW' : 'NEXT UP'}</Text>
    </View>
    <Text style={styles.liveTitle}>{event.title}</Text>
    <Text style={styles.liveMeta}>{type?.label ?? 'Event'} · {relativeStart(event.starts_at)}</Text>
    <View style={styles.liveAction}><Text style={styles.liveActionText}>Back to the event</Text><WiggleIcon color={colors.ink} name="arrow-forward" size={17} /></View>
  </SpringPressable>;
}

function relativeStart(startsAt: string) {
  const minutes = Math.round((Date.now() - new Date(startsAt).getTime()) / 60000);
  if (minutes < -90) return `starts ${new Intl.DateTimeFormat('en-NZ', { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(startsAt))}`;
  if (minutes < -1) return `starts in ${Math.abs(minutes)}m`;
  if (minutes < 2) return 'starting now';
  if (minutes < 60) return `${minutes}m in`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m in`;
}

function EventButton({ dark = false, icon, label, onPress }: { dark?: boolean; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return <SpringPressable accessibilityRole="button" onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }} style={[styles.eventButton, dark && styles.eventButtonDark]}><View style={[styles.eventIcon, dark && styles.eventIconDark]}><WiggleIcon color={dark ? colors.ink : colors.inverse} name={icon} size={20} /></View><Text adjustsFontSizeToFit style={[styles.eventButtonText, dark && styles.eventButtonTextDark]}>{label}</Text><WiggleIcon color={dark ? colors.inverse : colors.ink} name="arrow-forward" size={18} /></SpringPressable>;
}

const styles = StyleSheet.create({
  unreadBadge: { position: 'absolute', top: 5, right: 2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: '#2449B8', borderWidth: 2, borderColor: colors.canvas, alignItems: 'center', justifyContent: 'center' },
  unreadBadgeText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 9, lineHeight: 11 },
  screen: { flex: 1, backgroundColor: colors.canvas, paddingHorizontal: 24, paddingBottom: 12 }, header: { paddingTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, wordmark: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 21, letterSpacing: -1 }, avatar: { width: 38, height: 38, borderRadius: 13.3, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' }, avatarImage: { width: '100%', height: '100%' }, avatarText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  homeContent: { flexGrow: 1 }, welcomeArea: { flexGrow: 1, justifyContent: 'center', paddingVertical: 18 }, welcome: { paddingBottom: 8, flexShrink: 0 }, date: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginBottom: 14 }, title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 48, lineHeight: 67, letterSpacing: -2.5 },
  actions: { gap: 9 },
  invitation: { backgroundColor: colors.surface, padding: 17, borderRadius: 19, marginBottom: 12 }, invitationTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, invitationBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, marginTop: 6 }, invitationActions: { flexDirection: 'row', gap: 8, marginTop: 12 }, declineInvite: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, acceptInvite: { flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, invitationActionText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11 }, acceptInviteText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11 },
  page: { flex: 1, minHeight: 0, paddingBottom: 8 },
  liveWrap: { marginBottom: 10 },
  liveCard: { borderRadius: 22, backgroundColor: colors.ink, paddingHorizontal: 14, paddingTop: 13, paddingBottom: 10 },
  liveHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  livePip: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.onInk },
  livePipActive: { backgroundColor: '#B4DFBE' },
  liveKicker: { color: colors.onInk, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.25 },
  liveTitle: { color: colors.inverse, fontFamily: fonts.regular, fontSize: 24, lineHeight: 34, letterSpacing: -.9, marginTop: 5 },
  liveMeta: { color: colors.onInk, fontFamily: fonts.regular, fontSize: 11, marginTop: 2 },
  liveAction: { minHeight: 52, borderRadius: 16, backgroundColor: colors.inverse, paddingHorizontal: 16, paddingVertical: 8, marginTop: 11, flexDirection: 'row', alignItems: 'center', gap: 10 },
  liveActionText: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  eventButton: { minHeight: 74, borderRadius: 22, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface }, eventButtonDark: { backgroundColor: colors.ink }, eventIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, eventIconDark: { backgroundColor: colors.inverse }, eventButtonText: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, marginLeft: 13 }, eventButtonTextDark: { color: colors.inverse },
  backdrop: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000066' }, requestCard: { width: '100%', borderRadius: 28, padding: 23, backgroundColor: colors.canvas }, requestIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, requestLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3, marginTop: 20 }, requestTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 41, letterSpacing: -1.2, marginTop: 8 }, requestBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 8 }, requestActions: { flexDirection: 'row', gap: 8, marginTop: 22 }, noButton: { flex: 1, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }, noText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, yesButton: { flex: 1.4, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, yesText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
});

