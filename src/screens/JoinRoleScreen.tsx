import { AppAlert as Alert } from '../lib/dialogs';
import { goBackSafely, goHomeSafely } from '../navigation/actions';
import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, SpringPressable, WiggleIcon, WigglePressable } from '../components/Motion';
import { ROLE_LABELS, type EventRole } from '../lib/events';
import { joinEventWithRole, previewEventJoin, type EventJoinPreview } from '../lib/invites';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { LoadFailure } from '../components/LoadFailure';
import { withTimeout } from '../lib/network';
import { getMyEventAccess, requestEventReentry } from '../lib/eventAccess';
import { errorText } from '../lib/errors';

type Props = NativeStackScreenProps<RootStackParamList, 'JoinRole'>;
const ROLES: Array<{ role: EventRole; icon: keyof typeof Ionicons.glyphMap; caption: string }> = [
  { role: 'host', icon: 'sparkles-outline', caption: 'Help run the event' },
  { role: 'bartender', icon: 'wine-outline', caption: 'Serve drinks and manage the room' },
  { role: 'guest', icon: 'people-outline', caption: 'Join the dashboard and gallery' },
];

export function JoinRoleScreen({ navigation, route }: Props) {
  const { token, code, role: invitedRole, autoJoin } = route.params;
  const [preview, setPreview] = useState<EventJoinPreview | null>(null);
  const [selectedRole, setSelectedRole] = useState<EventRole | null>(invitedRole ?? null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const mounted = useRef(true);
  const joinBusy = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    let active = true;
    setLoadError(false);
    void withTimeout(previewEventJoin({ token, code })).then(async (result) => {
      if (!active) return;
      setPreview(result);
      setSelectedRole(result.invited_role);
      if (autoJoin && !result.access.removed) {
        const joined = await withTimeout(joinEventWithRole({ token, code, role: result.invited_role }));
        if (!active) return;
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        navigation.replace('EventDetails', { eventId: joined.event_id });
      }
    }).catch(() => {
      if (active) setLoadError(true);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [autoJoin, code, invitedRole, navigation, token, attempt]);
  useEffect(() => {
    if (!preview?.access.removed) return;
    let active = true;
    const eventId = preview.event_id;
    const refresh = async () => {
      try {
        const access = await getMyEventAccess(eventId);
        if (!active) return;
        if (access.role && !access.removed) navigation.replace('EventDetails', { eventId });
        else setPreview((current) => current ? { ...current, access } : current);
      } catch { /* Keep the request screen available while offline. */ }
    };
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 10_000);
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => { active = false; clearInterval(timer); listener.remove(); };
  }, [navigation, preview?.event_id, preview?.access.removed]);

  const join = async () => {
    if (!selectedRole || joinBusy.current) return;
    joinBusy.current = true;
    setJoining(true);
    try {
      const result = await joinEventWithRole({ token, code, role: selectedRole });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (mounted.current) navigation.replace('EventDetails', { eventId: result.event_id });
    } catch (error) {
      if (mounted.current) Alert.alert('Could not join', errorText(error));
    } finally {
      joinBusy.current = false;
      if (mounted.current) setJoining(false);
    }
  };

  if (loading) return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;
  if (loadError) return <LoadFailure message="The invitation could not be loaded. Check the code and your connection." onBack={() => goBackSafely(navigation)} onRetry={() => { setLoading(true); setAttempt((value) => value + 1); }} />;
  if (preview?.access.removed) return <SafeAreaView style={styles.screen}>
    <View style={styles.content}>
      <Text style={styles.eyebrow}>{preview.title}</Text>
      <Text style={styles.title}>{preview.access.restriction === 'banned' ? 'You are banned from this event.' : preview.access.join_status === 'pending' ? 'Your request is with the bar team.' : 'The host kicked you.'}</Text>
      {preview.access.restriction !== 'banned' && preview.access.join_status !== 'pending' ? <SpringPressable disabled={joining} onPress={() => {
        setJoining(true);
        void requestEventReentry(preview.event_id).then(async () => {
          const access = await getMyEventAccess(preview.event_id);
          setPreview((current) => current ? { ...current, access } : current);
        }).catch((error) => Alert.alert('Could not request access', errorText(error))).finally(() => setJoining(false));
      }} style={styles.joinButton}><Text style={styles.joinText}>{joining ? 'Requesting' : 'Request to join'}</Text></SpringPressable> : null}
      <SpringPressable onPress={() => goHomeSafely(navigation)}><Text style={styles.intro}>Back to home</Text></SpringPressable>
    </View>
  </SafeAreaView>;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerButton} />
        <Text style={styles.wordmark}>{preview?.event_type==='outings'?'JOIN OUTING':'JOIN EVENT'}</Text><View style={styles.headerButton} />
      </View>
      <View style={styles.content}>
        <Text style={styles.eyebrow}>YOU’RE INVITED</Text>
        <Text accessibilityRole="header" style={styles.title}>{preview?.title ?? 'Event'}</Text>
        <Text style={styles.intro}>{preview?.event_type==='outings'?'A shared plan, a place to meet, and everyone in the loop. Join to RSVP and see the group.':'Choose how you’re showing up. You’ll stay connected to this event, even after it ends.'}</Text>
        <View style={styles.roles}>{ROLES.filter((item) => item.role === preview?.invited_role).map(({ role, icon, caption }) => {
          const selected = selectedRole === role;
          return (
            <WigglePressable accessibilityRole="radio" accessibilityState={{ selected }} key={role} onPress={() => setSelectedRole(role)} style={[styles.roleCard, selected && styles.roleCardSelected]}>
              <View style={[styles.roleIcon, selected && styles.roleIconSelected]}><WiggleIcon color={selected ? colors.ink : colors.inverse} name={icon} size={21} /></View>
              <View style={styles.roleCopy}><Text style={[styles.roleTitle, selected && styles.roleTitleSelected]}>{preview?.event_type==='outings'?(role==='host'?'Organizer':'Member'):ROLE_LABELS[role].singular}</Text><Text style={[styles.roleCaption, selected && styles.roleCaptionSelected]}>{preview?.event_type==='outings'?'Plan together, chat and share photos':caption}</Text></View>
              <WiggleIcon color={selected ? colors.inverse : colors.faint} name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={22} />
            </WigglePressable>
          );
        })}</View>
        <SpringPressable disabled={!selectedRole || joining} onPress={() => void join()} style={[styles.joinButton, (!selectedRole || joining) && styles.joinDisabled]}>
          <Text style={styles.joinText}>{joining ? 'Joining' : 'Enter event'}</Text>{joining ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={20} />}
        </SpringPressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }, screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 2.2 },
  content: { flex: 1, paddingHorizontal: 24, paddingTop: 38 }, eyebrow: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.5 }, title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 42, lineHeight: 48, letterSpacing: -1.9, marginTop: 13 }, intro: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, marginTop: 12, maxWidth: 320 },
  roles: { gap: 10, marginTop: 30 }, roleCard: { minHeight: 82, borderRadius: 23, backgroundColor: colors.surface, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center' }, roleCardSelected: { backgroundColor: colors.ink }, roleIcon: { width: 50, height: 50, borderRadius: 17, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, roleIconSelected: { backgroundColor: colors.inverse }, roleCopy: { flex: 1, marginLeft: 14 }, roleTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, roleTitleSelected: { color: colors.inverse }, roleCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 3 }, roleCaptionSelected: { color: '#A9AAA5' },
  joinButton: { height: 60, borderRadius: 20, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', marginBottom: 20 }, joinDisabled: { opacity: 0.35 }, joinText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
});
