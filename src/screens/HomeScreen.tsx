import { ProfileAvatar } from '../components/ProfileAvatar';
import { HomeUpdateBanner } from '../components/HomeUpdateBanner';
import { AppAlert as Alert } from '../lib/dialogs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, SpringPressable, WiggleIcon } from '../components/Motion';
import { HomePriorityAlerts } from '../components/HomePriorityAlerts';
import { homeAlertRowHeight } from '../lib/homePriority';
import { EVENT_TYPES, getActiveEvents, type DrinkEvent } from '../lib/events';
import { getPendingBartenderRequests, respondToBartenderRequest, type BartenderRequest } from '../lib/invites';
import { getMyProfile } from '../lib/profile';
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
  const [firstName, setFirstName] = useState('there');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [requests, setRequests] = useState<BartenderRequest[]>([]);
  const [activeEvent, setActiveEvent] = useState<DrinkEvent | null>(null);
  const [responding, setResponding] = useState(new Set<string>());
  const respondingRef = useRef(new Set<string>());
  const requestVersion = useRef(0);
  const [loadError, setLoadError] = useState(false);
  const [salutation] = useMemo(() => greeting(new Date().getHours()), []);
  const [welcomeSpace, setWelcomeSpace] = useState(0);
  const [welcomeHeight, setWelcomeHeight] = useState(0);
  const [alertCount, setAlertCount] = useState(0);
  const { width, fontScale } = useWindowDimensions();
  const welcomeOffset = Math.min(112, Math.max(0, (welcomeSpace - welcomeHeight - Math.min(3, alertCount) * homeAlertRowHeight(fontScale) - 34) / 2));
  const titleSize = Math.min(48, Math.max(28, 48 * (width - 48) / 342), welcomeSpace > 0 && alertCount ? Math.max(24, (welcomeSpace - Math.min(3, alertCount) * homeAlertRowHeight(fontScale) - 56 - 11 * Math.max(1, fontScale)) / (2.25 * Math.max(1, fontScale))) : 48);
  const today = useMemo(() => new Intl.DateTimeFormat('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()), []);

  const load = useCallback(async () => {
    if (!supabase) return;
    try {
      const [{ data }, { profile, error }] = await withTimeout(Promise.all([getSessionUser(), getMyProfile()]));
      if (error) throw error;
      if (!data.user) return;
      const fallback = data.user.user_metadata?.display_name as string | undefined ?? data.user.email?.split('@')[0];
      setFirstName((profile?.display_name || fallback || 'there').trim().split(/\s+/)[0].slice(0, 22));
      setAvatarUrl(profile?.avatar_url ?? null);
    } catch { setLoadError(true); }
  }, []);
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

  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    <View style={styles.page}>
    <Entrance delay={30}><View style={styles.header}><Text style={styles.wordmark}>drink2</Text><SpringPressable accessibilityLabel="Open profile" onPress={() => navigation.navigate('Profile')} scaleTo={.9} style={styles.avatar}><ProfileAvatar name={firstName} uri={avatarUrl} size={38} inverse /></SpringPressable></View></Entrance>
    <HomeUpdateBanner />

    {loadError ? <SpringPressable onPress={() => { setLoadError(false); void load(); void loadRequest(); void loadActive(); }} style={{ paddingVertical: 14 }}><Text style={{ color: colors.muted, fontFamily: fonts.medium, fontSize: 12 }}>Couldn’t refresh everything. Tap to retry.</Text></SpringPressable> : null}
    <View style={styles.welcomeArea} onLayout={(event) => setWelcomeSpace(event.nativeEvent.layout.height)}>
      <View style={[styles.welcome, { marginTop: welcomeOffset }]} onLayout={(event) => setWelcomeHeight(event.nativeEvent.layout.height)}><Entrance delay={80}><Text numberOfLines={1} style={styles.date}>{today.toUpperCase()}</Text></Entrance><Entrance delay={135} distance={24}><Text accessibilityRole="header" adjustsFontSizeToFit minimumFontScale={.72} numberOfLines={2} style={[styles.title, { fontSize: titleSize, lineHeight: titleSize * 1.125 }]}>{salutation},{'\n'}{firstName}.</Text></Entrance></View>
      <HomePriorityAlerts onCount={setAlertCount} availableHeight={Math.max(0, welcomeSpace - welcomeHeight - welcomeOffset - 34)} invitations={requests} responding={responding} onInvite={answer} onProfile={(profileId) => navigation.navigate('Profile', { profileId })} onOpen={(destination) => { if (destination.screen === 'EventDetails') navigation.navigate('EventDetails', { eventId: destination.eventId, openTab: destination.openTab, outingTab: destination.outingTab, notificationRequestId: destination.notificationRequestId }); else if (destination.screen === 'EventWrapped') navigation.navigate('EventWrapped', { eventId: destination.eventId }); else if (destination.screen === 'DrinkRequest') navigation.navigate('DrinkRequest', { eventId: destination.eventId, eventTitle: destination.eventTitle, roundId: destination.roundId }); else if (destination.screen === 'Friends') navigation.navigate('Friends'); }} />
    </View>
    {activeEvent ? <Entrance delay={225} distance={20} style={styles.liveWrap}>
      <LiveEventCard event={activeEvent} onPress={() => navigation.navigate('EventDetails', { eventId: activeEvent.id })} />
    </Entrance> : null}

    <Entrance delay={260} distance={22} style={styles.actions}>
      <EventButton dark icon="enter-outline" label="Join an event" onPress={() => navigation.navigate('JoinEvent')} />
      <EventButton icon="add-outline" label="Create an event" onPress={() => navigation.navigate('CreateEvent')} />
    </Entrance>
    </View>
  </SafeAreaView>;
}

function LiveEventCard({ event, onPress }: { event: DrinkEvent; onPress: () => void }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const running = event.status === 'live';

  useEffect(() => {
    if (!running) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1150, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 1150, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse, running]);

  const type = EVENT_TYPES.find((item) => item.value === event.event_type);
  return <SpringPressable accessibilityRole="button" onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }} style={styles.liveCard}>
    <View style={styles.liveHead}>
      <Animated.View style={[styles.livePip, running && { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [.35, 1] }) }]} />
      <Text style={styles.liveKicker}>{running ? 'HAPPENING NOW' : 'NEXT UP'}</Text>
    </View>
    <Text numberOfLines={1} style={styles.liveTitle}>{event.title}</Text>
    <Text numberOfLines={1} style={styles.liveMeta}>{type?.label ?? 'Event'} · {relativeStart(event.starts_at)}</Text>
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
  return <SpringPressable accessibilityRole="button" onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }} style={[styles.eventButton, dark && styles.eventButtonDark]}><View style={[styles.eventIcon, dark && styles.eventIconDark]}><WiggleIcon color={dark ? colors.ink : colors.inverse} name={icon} size={20} /></View><Text numberOfLines={1} adjustsFontSizeToFit style={[styles.eventButtonText, dark && styles.eventButtonTextDark]}>{label}</Text><WiggleIcon color={dark ? colors.inverse : colors.ink} name="arrow-forward" size={18} /></SpringPressable>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas, paddingHorizontal: 24, paddingBottom: 12 }, header: { paddingTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, wordmark: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 21, letterSpacing: -1 }, avatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink, overflow: 'hidden' }, avatarImage: { width: '100%', height: '100%' }, avatarText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  welcomeArea: { flex: 1, minHeight: 0, justifyContent: 'flex-start', paddingTop: 18 }, welcome: { paddingBottom: 8, flexShrink: 0 }, date: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginBottom: 14 }, title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 48, lineHeight: 54, letterSpacing: -2.5 },
  actions: { gap: 9 },
  invitation: { backgroundColor: colors.surface, padding: 17, borderRadius: 19, marginBottom: 12 }, invitationTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, invitationBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, marginTop: 6 }, invitationActions: { flexDirection: 'row', gap: 8, marginTop: 12 }, declineInvite: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, acceptInvite: { flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, invitationActionText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11 }, acceptInviteText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11 },
  page: { flex: 1, minHeight: 0, paddingBottom: 8 },
  liveWrap: { marginBottom: 12 },
  liveCard: { borderRadius: 26, backgroundColor: colors.ink, paddingHorizontal: 20, paddingTop: 19, paddingBottom: 15 },
  liveHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  livePip: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.inverse },
  liveKicker: { color: colors.onInk, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.5 },
  liveTitle: { color: colors.inverse, fontFamily: fonts.regular, fontSize: 26, lineHeight: 32, letterSpacing: -1.1, marginTop: 11 },
  liveMeta: { color: colors.onInk, fontFamily: fonts.regular, fontSize: 10, marginTop: 5 },
  liveArrow: { position: 'absolute', right: 18, top: 35 }, liveAction: { height: 50, borderRadius: 16, backgroundColor: colors.inverse, paddingHorizontal: 16, marginTop: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  liveActionText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  eventButton: { minHeight: 74, borderRadius: 22, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface }, eventButtonDark: { backgroundColor: colors.ink }, eventIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, eventIconDark: { backgroundColor: colors.inverse }, eventButtonText: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, marginLeft: 13 }, eventButtonTextDark: { color: colors.inverse },
  backdrop: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000066' }, requestCard: { width: '100%', borderRadius: 28, padding: 23, backgroundColor: colors.canvas }, requestIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, requestLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3, marginTop: 20 }, requestTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 35, letterSpacing: -1.2, marginTop: 8 }, requestBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 8 }, requestActions: { flexDirection: 'row', gap: 8, marginTop: 22 }, noButton: { flex: 1, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }, noText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, yesButton: { flex: 1.4, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, yesText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
});

