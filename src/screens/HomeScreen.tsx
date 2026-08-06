import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Alert, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, SpringPressable } from '../components/Motion';
import { getPendingBartenderRequests, respondToBartenderRequest, type BartenderRequest } from '../lib/invites';
import { getMyProfile } from '../lib/profile';
import { supabase } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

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
  const [request, setRequest] = useState<BartenderRequest | null>(null);
  const [responding, setResponding] = useState(false);
  const [salutation, phrase] = useMemo(() => greeting(new Date().getHours()), []);
  const today = useMemo(() => new Intl.DateTimeFormat('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()), []);

  const load = useCallback(async () => {
    if (!supabase) return;
    const [{ data }, { profile }] = await Promise.all([supabase.auth.getUser(), getMyProfile()]);
    if (!data.user) return;
    const fallback = data.user.user_metadata?.display_name as string | undefined ?? data.user.email?.split('@')[0];
    setFirstName((profile?.display_name || fallback || 'there').trim().split(/\s+/)[0].slice(0, 22));
    setAvatarUrl(profile?.avatar_url ?? null);
  }, []);
  const loadRequest = useCallback(async () => {
    try { setRequest((await getPendingBartenderRequests())[0] ?? null); } catch { /* Keep home available. */ }
  }, []);
  useFocusEffect(useCallback(() => { void load(); void loadRequest(); }, [load, loadRequest]));

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let channel: ReturnType<typeof client.channel> | null = null;
    void client.auth.getUser().then(({ data }) => {
      if (!data.user) return;
      channel = client.channel(`bartender-requests-${data.user.id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'bartender_requests', filter: `invitee_id=eq.${data.user.id}` }, () => void loadRequest())
        .subscribe();
    });
    return () => { if (channel) void client.removeChannel(channel); };
  }, [loadRequest]);

  const answer = async (accept: boolean) => {
    if (!request) return;
    setResponding(true);
    try {
      const response = await respondToBartenderRequest(request.request_id, accept);
      setRequest(null);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (response.accepted) navigation.navigate('EventDetails', { eventId: response.event_id });
    } catch { Alert.alert('Could not respond', 'The request may have changed. Try again.'); }
    finally { setResponding(false); }
  };

  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    <Modal animationType="fade" transparent visible={Boolean(request)}>
      <View style={styles.backdrop}><Entrance key={request?.request_id} distance={28} style={styles.requestCard}>
        <View style={styles.requestIcon}><Ionicons color={colors.inverse} name="wine-outline" size={21} /></View>
        <Text style={styles.requestLabel}>BARTENDER REQUEST</Text><Text style={styles.requestTitle}>Help at {request?.event_title}?</Text>
        <Text style={styles.requestBody}>{request?.host_name} invited you as a bartender.</Text>
        <View style={styles.requestActions}><Pressable disabled={responding} onPress={() => void answer(false)} style={styles.noButton}><Text style={styles.noText}>No</Text></Pressable><Pressable disabled={responding} onPress={() => void answer(true)} style={styles.yesButton}>{responding ? <ActivityIndicator color={colors.inverse} /> : <Text style={styles.yesText}>Yes, join</Text>}</Pressable></View>
      </Entrance></View>
    </Modal>

    <Entrance delay={30}><View style={styles.header}><Text style={styles.wordmark}>DRINK</Text><SpringPressable accessibilityLabel="Open profile" onPress={() => navigation.navigate('Profile')} scaleTo={.9} style={styles.avatar}>{avatarUrl ? <Image source={{ uri: avatarUrl }} style={styles.avatarImage} /> : <Text style={styles.avatarText}>{firstName.charAt(0).toUpperCase()}</Text>}</SpringPressable></View></Entrance>

    <View style={styles.welcome}><Entrance delay={80}><Text style={styles.date}>{today.toUpperCase()}</Text></Entrance><Entrance delay={135} distance={24}><Text accessibilityRole="header" adjustsFontSizeToFit minimumFontScale={.72} numberOfLines={2} style={styles.title}>{salutation},{`\n`}{firstName}.</Text></Entrance><Entrance delay={205}><Text style={styles.phrase}>{phrase}</Text></Entrance></View>

    <Entrance delay={260} distance={22} style={styles.actions}>
      <EventButton dark icon="enter-outline" label="Join an event" onPress={() => navigation.navigate('JoinEvent')} />
      <EventButton icon="add-outline" label="Create an event" onPress={() => navigation.navigate('CreateEvent')} />
    </Entrance>
  </SafeAreaView>;
}

function EventButton({ dark = false, icon, label, onPress }: { dark?: boolean; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return <SpringPressable accessibilityRole="button" onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }} style={[styles.eventButton, dark && styles.eventButtonDark]}><View style={[styles.eventIcon, dark && styles.eventIconDark]}><Ionicons color={dark ? colors.ink : colors.inverse} name={icon} size={20} /></View><Text style={[styles.eventButtonText, dark && styles.eventButtonTextDark]}>{label}</Text><Ionicons color={dark ? colors.inverse : colors.ink} name="arrow-forward" size={18} /></SpringPressable>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas, paddingHorizontal: 24, paddingBottom: 12 }, header: { paddingTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, wordmark: { color: colors.ink, fontFamily: fonts.medium, fontSize: 14, letterSpacing: 4.4, marginLeft: 4.4 }, avatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink, overflow: 'hidden' }, avatarImage: { width: '100%', height: '100%' }, avatarText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  welcome: { flex: 1, justifyContent: 'center', paddingBottom: 18 }, date: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginBottom: 18 }, title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 48, lineHeight: 54, letterSpacing: -2.5 }, phrase: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 21, maxWidth: 305, marginTop: 17 },
  actions: { gap: 9 },
  eventButton: { minHeight: 74, borderRadius: 22, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface }, eventButtonDark: { backgroundColor: colors.ink }, eventIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, eventIconDark: { backgroundColor: colors.inverse }, eventButtonText: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, marginLeft: 13 }, eventButtonTextDark: { color: colors.inverse },
  backdrop: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000066' }, requestCard: { width: '100%', borderRadius: 28, padding: 23, backgroundColor: colors.canvas }, requestIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, requestLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3, marginTop: 20 }, requestTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 35, letterSpacing: -1.2, marginTop: 8 }, requestBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 8 }, requestActions: { flexDirection: 'row', gap: 8, marginTop: 22 }, noButton: { flex: 1, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }, noText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, yesButton: { flex: 1.4, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, yesText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
});
