import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { supabase } from '../lib/supabase';
import { getMyProfile } from '../lib/profile';
import { getMyEvents, type DrinkEvent } from '../lib/events';
import {
  getPendingBartenderRequests,
  respondToBartenderRequest,
  type BartenderRequest,
} from '../lib/invites';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Greeting = {
  salutation: string;
  phrase: string;
};

function getGreeting(hour: number): Greeting {
  if (hour < 5) {
    return { salutation: 'Welcome back', phrase: 'Your next gathering can start whenever you are ready.' };
  }
  if (hour < 12) {
    return { salutation: 'Good morning', phrase: 'A new day and a fresh reason to bring people together.' };
  }
  if (hour < 18) {
    return { salutation: 'Good afternoon', phrase: 'Everything you need to plan what comes next.' };
  }
  if (hour < 23) {
    return { salutation: 'Good evening', phrase: 'Make tonight one worth remembering.' };
  }
  return { salutation: 'Still up', phrase: 'Whenever inspiration arrives, you are ready.' };
}

function cleanFirstName(value?: string | null) {
  const first = value?.trim().split(/\s+/)[0];
  if (!first) return 'there';
  return first.slice(0, 22);
}

type Props = NativeStackScreenProps<RootStackParamList, 'Home'>;

export function HomeScreen({ navigation }: Props) {
  const [firstName, setFirstName] = useState('there');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [bartenderRequest, setBartenderRequest] = useState<BartenderRequest | null>(null);
  const [responding, setResponding] = useState(false);
  const [events, setEvents] = useState<DrinkEvent[]>([]);
  const greeting = useMemo(() => getGreeting(new Date().getHours()), []);
  const today = useMemo(
    () => new Intl.DateTimeFormat('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()),
    [],
  );

  useFocusEffect(useCallback(() => {
    let active = true;

    const loadName = async () => {
      if (!supabase) return;
      const [{ data }, { profile }, joinedEvents] = await Promise.all([supabase.auth.getUser(), getMyProfile(), getMyEvents()]);
      if (!active || !data.user) return;

      const metadataName = data.user.user_metadata?.display_name as string | undefined;
      const emailName = data.user.email?.split('@')[0];
      setFirstName(cleanFirstName(profile?.display_name || metadataName || emailName));
      setAvatarUrl(profile?.avatar_url ?? null);
      setEvents(joinedEvents);
    };

    void loadName();
    return () => {
      active = false;
    };
  }, []));

  const loadBartenderRequest = useCallback(async () => {
    try {
      const requests = await getPendingBartenderRequests();
      setBartenderRequest(requests[0] ?? null);
    } catch {
      // The home screen remains usable if requests cannot be refreshed.
    }
  }, []);

  useFocusEffect(useCallback(() => { void loadBartenderRequest(); }, [loadBartenderRequest]));

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    void supabase.auth.getUser().then(({ data }) => {
      if (!active || !data.user || !supabase) return;
      channel = supabase
        .channel(`bartender-requests-${data.user.id}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'bartender_requests', filter: `invitee_id=eq.${data.user.id}` },
          () => void loadBartenderRequest(),
        )
        .subscribe();
    });

    return () => {
      active = false;
      if (channel && supabase) void supabase.removeChannel(channel);
    };
  }, [loadBartenderRequest]);

  const answerBartenderRequest = async (accept: boolean) => {
    if (!bartenderRequest) return;
    setResponding(true);
    try {
      const response = await respondToBartenderRequest(bartenderRequest.request_id, accept);
      setBartenderRequest(null);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (response.accepted) navigation.navigate('EventDetails', { eventId: response.event_id });
      else void loadBartenderRequest();
    } catch {
      Alert.alert('Could not respond', 'The bartender request may have changed. Try again.');
      void loadBartenderRequest();
    } finally {
      setResponding(false);
    }
  };

  const openEventFlow = (screen: 'CreateEvent' | 'JoinEvent') => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    navigation.navigate(screen);
  };

  const openAccount = () => {
    void Haptics.selectionAsync();
    navigation.navigate('Profile');
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <Modal animationType="fade" onRequestClose={() => undefined} transparent visible={Boolean(bartenderRequest)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.requestCard}>
            <View style={styles.requestIcon}><Ionicons color={colors.inverse} name="wine-outline" size={22} /></View>
            <Text style={styles.requestEyebrow}>BARTENDER REQUEST</Text>
            <Text accessibilityRole="header" style={styles.requestTitle}>Help at {bartenderRequest?.event_title}?</Text>
            <Text style={styles.requestText}>{bartenderRequest?.host_name} invited you to join the event as a bartender.</Text>
            <View style={styles.requestActions}>
              <Pressable disabled={responding} onPress={() => void answerBartenderRequest(false)} style={({ pressed }) => [styles.requestNo, pressed && styles.pressed]}>
                <Text style={styles.requestNoText}>No</Text>
              </Pressable>
              <Pressable disabled={responding} onPress={() => void answerBartenderRequest(true)} style={({ pressed }) => [styles.requestYes, pressed && styles.pressed]}>
                {responding ? <ActivityIndicator color={colors.inverse} size="small" /> : <Text style={styles.requestYesText}>Yes, join</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <View style={styles.header}>
        <Text style={styles.wordmark}>DRINK</Text>
        <Pressable
          accessibilityLabel="Open account options"
          accessibilityRole="button"
          onPress={openAccount}
          style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}
        >
          {avatarUrl ? <Image source={{ uri: avatarUrl }} style={styles.avatarImage} /> : <Text style={styles.avatarText}>{firstName.charAt(0).toUpperCase()}</Text>}
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.homeContent} showsVerticalScrollIndicator={false}>
        <View style={styles.welcome}>
          <Text style={styles.date}>{today.toUpperCase()}</Text>
          <Text accessibilityRole="header" adjustsFontSizeToFit minimumFontScale={0.72} numberOfLines={2} style={styles.title}>{greeting.salutation},{`\n`}{firstName}.</Text>
        </View>

        {events.find((event) => event.status !== 'completed') ? (() => {
          const current = events.find((event) => event.status !== 'completed')!;
          return <Pressable onPress={() => navigation.navigate('EventDetails', { eventId: current.id })} style={styles.currentEvent}><View><Text style={styles.currentKicker}>{current.status.toUpperCase()} EVENT</Text><Text numberOfLines={1} style={styles.currentTitle}>{current.title}</Text><Text style={styles.currentCaption}>Open dashboard</Text></View><Ionicons color="#B7FF00" name="arrow-forward" size={21} /></Pressable>;
        })() : null}

        <View style={styles.quickActions}>
          <Pressable onPress={() => openEventFlow('JoinEvent')} style={styles.quickPrimary}><Ionicons color={colors.inverse} name="enter-outline" size={20} /><Text style={styles.quickPrimaryText}>Join</Text></Pressable>
          <Pressable onPress={() => openEventFlow('CreateEvent')} style={styles.quickSecondary}><Ionicons color={colors.ink} name="add" size={21} /><Text style={styles.quickSecondaryText}>Create</Text></Pressable>
        </View>

        {events.length ? <View style={styles.eventsSection}>
          <View style={styles.eventsHeading}><Text style={styles.sectionLabel}>YOUR EVENTS</Text><Text style={styles.eventCount}>{events.length}</Text></View>
          {events.slice(0, 5).map((event) => <Pressable key={event.id} onPress={() => navigation.navigate('EventDetails', { eventId: event.id })} style={styles.eventListRow}><View style={styles.eventListStatus}><View style={[styles.eventListDot, event.status === 'completed' && styles.eventListDotDone]} /></View><View style={styles.eventListCopy}><Text numberOfLines={1} style={styles.eventListTitle}>{event.title}</Text><Text style={styles.eventListMeta}>{event.status} · {new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short' }).format(new Date(event.starts_at))}</Text></View><Ionicons color={colors.muted} name="chevron-forward" size={16} /></Pressable>)}
        </View> : <View style={styles.emptyHome}><Text style={styles.emptyHomeTitle}>No events yet.</Text><Text style={styles.emptyHomeText}>Create one or scan an invitation.</Text></View>}
      </ScrollView>
    </SafeAreaView>
  );
}

type EventButtonProps = {
  caption: string;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  variant: 'primary' | 'secondary';
};

function EventButton({ caption, icon, label, onPress, variant }: EventButtonProps) {
  const primary = variant === 'primary';

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.eventButton,
        primary ? styles.primaryButton : styles.secondaryButton,
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.eventIcon, primary ? styles.primaryIcon : styles.secondaryIcon]}>
        <Ionicons color={primary ? colors.ink : colors.inverse} name={icon} size={21} />
      </View>
      <View style={styles.eventCopy}>
        <Text style={[styles.eventTitle, primary ? styles.primaryTitle : styles.secondaryTitle]}>{label}</Text>
        <Text style={[styles.eventCaption, primary ? styles.primaryCaption : styles.secondaryCaption]}>{caption}</Text>
      </View>
      <Ionicons color={primary ? colors.inverse : colors.ink} name="arrow-forward" size={19} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.canvas,
    paddingHorizontal: 24,
    paddingBottom: 12,
  },
  header: {
    paddingTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  wordmark: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 14,
    letterSpacing: 4.4,
    marginLeft: 4.4,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.ink,
    overflow: 'hidden',
  },
  avatarText: {
    color: colors.inverse,
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 18,
  },
  avatarImage: { width: '100%', height: '100%' },
  welcome: {
    paddingTop: 43,
    paddingBottom: 27,
  },
  date: {
    color: colors.muted,
    fontFamily: fonts.semibold,
    fontSize: 9,
    lineHeight: 13,
    letterSpacing: 1.4,
    marginBottom: 19,
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 48,
    lineHeight: 54,
    letterSpacing: -2.5,
  },
  homeContent: { paddingBottom: 28 },
  currentEvent: { minHeight: 116, borderRadius: 25, backgroundColor: colors.ink, padding: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, currentKicker: { color: '#B7FF00', fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.2 }, currentTitle: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 21, letterSpacing: -.7, marginTop: 7, maxWidth: 255 }, currentCaption: { color: '#A9AAA5', fontFamily: fonts.regular, fontSize: 9, marginTop: 5 },
  quickActions: { flexDirection: 'row', gap: 9, marginTop: 10 }, quickPrimary: { flex: 1, height: 58, borderRadius: 19, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, quickPrimaryText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 }, quickSecondary: { flex: 1, height: 58, borderRadius: 19, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, quickSecondaryText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  eventListRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line }, eventListStatus: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }, eventListDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#88C62B' }, eventListDotDone: { backgroundColor: colors.faint }, eventListCopy: { flex: 1, marginLeft: 11 }, eventListTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 }, eventListMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8, textTransform: 'capitalize', marginTop: 3 }, emptyHome: { minHeight: 130, alignItems: 'center', justifyContent: 'center' }, emptyHomeTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, emptyHomeText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 4 },
  phrase: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 22,
    maxWidth: 310,
    marginTop: 18,
  },
  actionSection: { gap: 10 },
  eventsSection: { marginBottom: 16 },
  eventsHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 9 },
  eventCount: { color: colors.faint, fontFamily: fonts.medium, fontSize: 10 },
  savedEvent: { width: 158, minHeight: 78, borderRadius: 20, backgroundColor: colors.surface, padding: 14, marginRight: 9 },
  savedStatus: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.1 },
  savedTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12, marginTop: 7 },
  savedDate: { color: colors.faint, fontFamily: fonts.regular, fontSize: 9, marginTop: 4 },
  sectionLabel: {
    color: colors.muted,
    fontFamily: fonts.semibold,
    fontSize: 9,
    lineHeight: 13,
    letterSpacing: 1.4,
    marginBottom: 3,
  },
  eventButton: {
    minHeight: 82,
    borderRadius: 24,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  primaryButton: { backgroundColor: colors.ink },
  secondaryButton: { backgroundColor: colors.surface },
  eventIcon: {
    width: 48,
    height: 48,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryIcon: { backgroundColor: colors.inverse },
  secondaryIcon: { backgroundColor: colors.ink },
  eventCopy: { flex: 1, paddingHorizontal: 14 },
  eventTitle: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    lineHeight: 19,
    letterSpacing: -0.1,
  },
  primaryTitle: { color: colors.inverse },
  secondaryTitle: { color: colors.ink },
  eventCaption: {
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 3,
  },
  primaryCaption: { color: '#A9AAA5' },
  secondaryCaption: { color: colors.muted },
  historyRow: {
    minHeight: 68,
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  historyIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
  },
  historyCopy: { flex: 1, paddingHorizontal: 13 },
  historyTitle: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 17,
  },
  historyCaption: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 1,
  },
  modalBackdrop: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000066' },
  requestCard: { width: '100%', borderRadius: 30, padding: 24, backgroundColor: colors.canvas },
  requestIcon: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  requestEyebrow: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.3, marginTop: 22 },
  requestTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 31, lineHeight: 37, letterSpacing: -1.3, marginTop: 9 },
  requestText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, marginTop: 10 },
  requestActions: { flexDirection: 'row', gap: 9, marginTop: 24 },
  requestNo: { flex: 1, height: 54, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  requestNoText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  requestYes: { flex: 1.45, height: 54, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  requestYesText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  pressed: { opacity: 0.62, transform: [{ scale: 0.994 }] },
});
