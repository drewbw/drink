import { useEffect, useRef, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, SpringPressable, WiggleIcon } from '../components/Motion';
import { getEvent, getEventDashboard, getEventWrapped, type DrinkEvent, type EventDashboard, type EventWrapped } from '../lib/events';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { LoadFailure } from '../components/LoadFailure';
import { withTimeout } from '../lib/network';

type Props = NativeStackScreenProps<RootStackParamList, 'EventWrapped'>;

type Feature = {
  label: string;
  value: string;
  count: number;
};

export function EventWrappedScreen({ navigation, route }: Props) {
  const { width } = useWindowDimensions();
  const posterWidth = Math.min(width - 40, 380);
  const posterHeight = Math.round(posterWidth * (16 / 9));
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
      if (Platform.OS === 'ios') {
        const permission = await MediaLibrary.requestPermissionsAsync(true);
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

  if (loadError) return <LoadFailure onBack={() => navigation.goBack()} onRetry={() => setAttempt((value) => value + 1)} />;
  if (!event || !stats || !wrapped) return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;

  const poured = wrapped?.total_drinks ?? stats.total_drinks;
  const when = new Intl.DateTimeFormat('en-NZ', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(event.starts_at));
  const features: Feature[] = [
    { label: 'HIGHEST DRINKER', value: wrapped?.top_drinker ?? '—', count: wrapped?.top_drinker_count ?? 0 },
    { label: 'TOP BARTENDER', value: wrapped?.top_bartender ?? stats.top_bartender_name ?? '—', count: wrapped?.top_bartender_count ?? stats.top_bartender_drinks },
    { label: 'ALCO OF THE NIGHT', value: wrapped?.top_spirit ?? '—', count: wrapped?.top_spirit_count ?? 0 },
  ];

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => navigation.goBack()} size={21} style={styles.headerButton} />
        <Text style={styles.wordmark}>WRAPPED</Text>
        <IconButton accessibilityLabel="Close recap" color={colors.ink} name="close" onPress={() => navigation.popToTop()} size={20} style={styles.headerButton} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View collapsable={false} ref={cardRef} style={[styles.poster, { width: posterWidth, height: posterHeight }]}>
          <LinearGradient colors={['#FF67BC', '#FF976B', '#F4E95A', '#67DEC9']} end={{ x: 1, y: 1 }} locations={[0, .34, .68, 1]} start={{ x: 0, y: 0 }} style={StyleSheet.absoluteFill} />
          <View style={styles.colorWash} />
          <View style={styles.glassOrb} />

          <View style={styles.posterHeader}>
            <Text style={styles.posterBrand}>EVENING WRAPPED</Text>
            <Text style={styles.date}>{when.toUpperCase()}</Text>
          </View>

          <View style={styles.eventBlock}>
            <Text numberOfLines={2} style={styles.eventTitle}>{event.title}</Text>
            <Text style={styles.host}>HOSTED BY {hostName.toUpperCase()}</Text>
          </View>

          <View style={styles.totalBlock}>
            <Text adjustsFontSizeToFit numberOfLines={1} style={styles.total}>{poured}</Text>
            <Text style={styles.totalLabel}>{poured === 1 ? 'DRINK POURED' : 'DRINKS POURED'}</Text>
          </View>

          <View style={styles.features}>
            {features.map((feature, index) => (
              <View key={feature.label} style={[styles.feature, index > 0 && styles.featureBorder]}>
                <View style={styles.featureIndex}><Text style={styles.featureIndexText}>0{index + 1}</Text></View>
                <View style={styles.featureCopy}>
                  <Text style={styles.featureLabel}>{feature.label}</Text>
                  <Text adjustsFontSizeToFit numberOfLines={1} style={styles.featureValue}>{feature.value}</Text>
                </View>
                <View style={styles.countPill}><Text style={styles.count}>{feature.count || '—'}</Text></View>
              </View>
            ))}
          </View>

          <View style={styles.posterFooter}>
            <Text style={styles.footerBrand}>drink2</Text>
          </View>
        </View>

        <View style={[styles.actions, { width: posterWidth }]}>
          <SpringPressable containerStyle={styles.shareButtonWrap} disabled={sharing} onPress={() => void share()} style={[styles.shareButton, sharing && styles.disabled]}>
            {sharing ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="share-social-outline" size={19} />}
            <Text style={styles.shareText}>{sharing ? 'Opening' : 'Share wrapped'}</Text>
          </SpringPressable>
          <SpringPressable containerStyle={styles.saveButtonWrap} disabled={saving} onPress={() => void save()} style={[styles.saveButton, saving && styles.disabled]}>
            {saving ? <ActivityIndicator color={colors.ink} /> : <WiggleIcon color={colors.ink} name="download-outline" size={19} />}
          </SpringPressable>
        </View>
        <Pressable onPress={() => navigation.popToTop()} style={styles.doneButton}><Text style={styles.doneText}>Done</Text></Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function capturePoster(ref: React.RefObject<View | null>) {
  return captureRef(ref, { format: 'png', quality: 1, result: 'tmpfile', width: 1080, height: 1920 });
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 56, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 2.2 },
  content: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 16, alignItems: 'center' },
  poster: { borderRadius: 28, overflow: 'hidden', paddingHorizontal: 22, paddingTop: 21, paddingBottom: 18, backgroundColor: '#FF67BC', borderWidth: 2, borderColor: '#FFFFFFA8' },
  colorWash: { position: 'absolute', width: 330, height: 330, borderRadius: 165, left: -205, bottom: -82, backgroundColor: '#FFFFFF', opacity: .24 },
  glassOrb: { position: 'absolute', width: 205, height: 205, borderRadius: 103, right: -99, top: 126, backgroundColor: '#FFFDF0', borderWidth: 1, borderColor: '#FFFFFF99', opacity: .34 },
  posterHeader: { height: 33, flexDirection: 'row', alignItems: 'center' },
  posterBrand: { flex: 1, color: '#11110F', fontFamily: fonts.extraBold, fontSize: 7, letterSpacing: 1.55 },
  date: { color: '#11110F99', fontFamily: fonts.extraBold, fontSize: 6.5, letterSpacing: .85 },
  eventBlock: { marginTop: 24 },
  eventTitle: { maxWidth: '94%', color: '#11110F', fontFamily: fonts.extraBold, fontSize: 28, lineHeight: 31, letterSpacing: -1.35 },
  host: { color: '#11110FAA', fontFamily: fonts.extraBold, fontSize: 6.5, letterSpacing: 1.3, marginTop: 9 },
  totalBlock: { marginTop: 16, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 15, borderRadius: 23, backgroundColor: '#11110F' },
  total: { color: '#FFFDF2', fontFamily: fonts.extraBold, fontSize: 80, lineHeight: 81, letterSpacing: -5 },
  totalLabel: { color: '#FFFDF2B8', fontFamily: fonts.extraBold, fontSize: 7.5, letterSpacing: 1.65, marginTop: 5 },
  features: { marginTop: 'auto', paddingHorizontal: 14, borderRadius: 23, backgroundColor: '#FFFDF2DF', borderWidth: 1, borderColor: '#FFFFFFB8' },
  feature: { minHeight: 63, flexDirection: 'row', alignItems: 'center' },
  featureBorder: { borderTopWidth: 1, borderTopColor: '#11110F1A' },
  featureIndex: { width: 28 },
  featureIndexText: { color: '#11110F88', fontFamily: fonts.extraBold, fontSize: 7.5, letterSpacing: .8 },
  featureCopy: { flex: 1, paddingRight: 10 },
  featureLabel: { color: '#11110F99', fontFamily: fonts.extraBold, fontSize: 6.5, letterSpacing: 1.25 },
  featureValue: { color: '#11110F', fontFamily: fonts.extraBold, fontSize: 18, lineHeight: 22, letterSpacing: -.6, marginTop: 4 },
  countPill: { minWidth: 34, height: 34, borderRadius: 17, backgroundColor: '#11110F', alignItems: 'center', justifyContent: 'center' },
  count: { color: '#FFFDF2', fontFamily: fonts.extraBold, fontSize: 11 },
  posterFooter: { height: 30, flexDirection: 'row', alignItems: 'flex-end' },
  footerBrand: { color: '#11110F', fontFamily: fonts.extraBold, fontSize: 13, letterSpacing: -.6 },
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
