import { AppAlert as Alert } from '../lib/dialogs';
import { goBackSafely, goHomeSafely } from '../navigation/actions';
import { useEffect, useRef, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, SpringPressable, WiggleIcon } from '../components/Motion';
import { EventWrappedCard, WRAPPED_HEIGHT_RATIO, type WrappedHighlight } from '../components/EventWrappedCard';
import { getEvent, getEventDashboard, getEventWrapped, type DrinkEvent, type EventDashboard, type EventWrapped } from '../lib/events';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { LoadFailure } from '../components/LoadFailure';
import { withTimeout } from '../lib/network';
import { EventDivisionGate } from '../components/EventDivisionGate';
import { OutingRecapScreen } from './OutingRecapScreen';

type Props = NativeStackScreenProps<RootStackParamList, 'EventWrapped'>;

export function EventWrappedScreen(props: Props) {
  return <EventDivisionGate eventId={props.route.params.eventId} onBack={() => goBackSafely(props.navigation)} drinks={<DrinkEventWrappedScreen {...props} />} outing={<OutingRecapScreen key={props.route.params.eventId} {...props} />} />;
}
function DrinkEventWrappedScreen({ navigation, route }: Props) {
  const { width } = useWindowDimensions();
  const posterWidth = Math.min(width - 40, 380);
  const cardRef = useRef<View>(null);
  const [event, setEvent] = useState<DrinkEvent | null>(null);
  const [stats, setStats] = useState<EventDashboard | null>(null);
  const [wrapped, setWrapped] = useState<EventWrapped | null>(null);
  const [hostName, setHostName] = useState('Host');
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadError(false);
    setEvent(null);
    setStats(null);
    setWrapped(null);
    void withTimeout(Promise.all([
      getEvent(route.params.eventId),
      getEventDashboard(route.params.eventId),
      getEventWrapped(route.params.eventId),
    ])).then(([eventResult, dashboard, recap]) => {
      if (!active) return;
      const owner = eventResult.people.find((person) => person.user_id === eventResult.event.owner_id)
        ?? eventResult.people.find((person) => person.role === 'host');
      setEvent(eventResult.event);
      setStats(dashboard);
      setWrapped(recap);
      setHostName(owner?.name ?? 'Host');
    }).catch(() => {
      if (active) setLoadError(true);
    });
    return () => { active = false; };
  }, [navigation, route.params.eventId, attempt]);

  const save = async () => {
    if (!cardRef.current) return;
    setSaving(true);
    try {
      if (Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) < 33)) {
        const permission = await MediaLibrary.requestPermissionsAsync(true, []);
        if (!permission.granted) {
          Alert.alert('Save access needed', 'Allow drink2 to add the event recap to your photo library.');
          return;
        }
      }
      await MediaLibrary.saveToLibraryAsync(await capturePoster(cardRef));
      Alert.alert('Saved', 'Your event recap is in your photo library.');
    } catch {
      Alert.alert('Could not save recap', 'Try again in a moment.');
    } finally {
      setSaving(false);
    }
  };

  const share = async () => {
    if (!cardRef.current) return;
    setSharing(true);
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Sharing unavailable', 'Save the recap to your camera roll instead.');
        return;
      }
      await Sharing.shareAsync(await capturePoster(cardRef), {
        dialogTitle: `Share ${event?.title ?? 'your night'}`,
        mimeType: 'image/png',
        UTI: 'public.png',
      });
    } catch {
      Alert.alert('Could not share recap', 'Try again in a moment.');
    } finally {
      setSharing(false);
    }
  };

  if (loadError) return <LoadFailure onBack={() => goBackSafely(navigation)} onRetry={() => setAttempt((value) => value + 1)} />;
  if (!event || !stats || !wrapped) return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;

  const poured = wrapped.total_drinks;
  const dateOptions: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };
  let when: string;
  try { when = new Intl.DateTimeFormat('en-NZ', { ...dateOptions, timeZone: event.time_zone }).format(new Date(event.starts_at)); }
  catch { when = new Intl.DateTimeFormat('en-NZ', dateOptions).format(new Date(event.starts_at)); }
  const highlights: WrappedHighlight[] = [
    { label: 'HIGHEST DRINKER', value: wrapped.top_drinker, count: wrapped.top_drinker_count },
    { label: 'TOP BARTENDER', value: wrapped.top_bartender, count: wrapped.top_bartender_count },
    { label: 'ALCO OF THE NIGHT', value: wrapped.top_spirit, count: wrapped.top_spirit_count },
  ];

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerButton} />
        <Text style={styles.wordmark}>WRAPPED</Text>
        <IconButton accessibilityLabel="Close recap" color={colors.ink} name="close" onPress={() => goHomeSafely(navigation)} size={20} style={styles.headerButton} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <EventWrappedCard posterRef={cardRef} width={posterWidth} title={event.title} date={when} hostName={hostName} total={poured} highlights={highlights} />

        <View style={[styles.actions, { width: posterWidth }]}>
          <SpringPressable containerStyle={styles.shareButtonWrap} disabled={sharing} onPress={() => void share()} style={[styles.shareButton, sharing && styles.disabled]}>
            {sharing ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="share-social-outline" size={19} />}
            <Text style={styles.shareText}>{sharing ? 'Opening' : 'Share wrapped'}</Text>
          </SpringPressable>
          <SpringPressable accessibilityLabel="Save wrapped to photos" containerStyle={styles.saveButtonWrap} disabled={saving} onPress={() => void save()} style={[styles.saveButton, saving && styles.disabled]}>
            {saving ? <ActivityIndicator color={colors.ink} /> : <WiggleIcon color={colors.ink} name="download-outline" size={19} />}
          </SpringPressable>
        </View>
        <Pressable onPress={() => goHomeSafely(navigation)} style={styles.doneButton}><Text style={styles.doneText}>Done</Text></Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function capturePoster(ref: React.RefObject<View | null>) {
  return captureRef(ref, { format: 'png', quality: 1, result: 'tmpfile', width: 1080, height: Math.round(1080 * WRAPPED_HEIGHT_RATIO) });
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 56, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 2.2 },
  content: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 16, alignItems: 'center' },
  actions: { flexDirection: 'row', gap: 9, marginTop: 12 },
  shareButtonWrap: { flex: 1 },
  saveButtonWrap: { width: 58 },
  shareButton: { width: '100%', height: 56, borderRadius: 19, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  shareText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  saveButton: { width: '100%', height: 56, borderRadius: 19, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: .55 },
  doneButton: { width: '100%', height: 40, alignItems: 'center', justifyContent: 'center' },
  doneText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10 },
});
