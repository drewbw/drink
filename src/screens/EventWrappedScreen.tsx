import { useEffect, useRef, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { StyleProp, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as MediaLibrary from 'expo-media-library';
import { captureRef } from 'react-native-view-shot';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, SpringPressable, WiggleIcon } from '../components/Motion';
import { getEvent, getEventDashboard, getEventWrapped, type DrinkEvent, type EventDashboard, type EventWrapped } from '../lib/events';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'EventWrapped'>;

export function EventWrappedScreen({ navigation, route }: Props) {
  const { width } = useWindowDimensions();
  const cardRef = useRef<View>(null);
  const [event, setEvent] = useState<DrinkEvent | null>(null);
  const [stats, setStats] = useState<EventDashboard | null>(null);
  const [wrapped, setWrapped] = useState<EventWrapped | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([getEvent(route.params.eventId), getEventDashboard(route.params.eventId), getEventWrapped(route.params.eventId).catch(() => null)])
      .then(([eventResult, dashboard, recap]) => { if (active) { setEvent(eventResult.event); setStats(dashboard); setWrapped(recap); } })
      .catch(() => Alert.alert('Recap unavailable', 'Could not load this event recap.'));
    return () => { active = false; };
  }, [route.params.eventId]);

  const save = async () => {
    if (!cardRef.current) return;
    setSaving(true);
    try {
      const permission = await MediaLibrary.requestPermissionsAsync(true, ['photo']);
      if (!permission.granted) {
        Alert.alert('Photo access needed', 'Allow photo access to save the event recap.');
        return;
      }
      const uri = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
      await MediaLibrary.saveToLibraryAsync(uri);
      Alert.alert('Saved', 'Your event recap is in your photo library.');
    } catch {
      Alert.alert('Could not save recap', 'Try again in a moment.');
    } finally {
      setSaving(false);
    }
  };

  if (!event || !stats) return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;

  const people = wrapped?.people ?? (stats.guest_count + stats.host_count + stats.bartender_count);
  const span = wrapped?.duration_minutes ?? stats.duration_minutes;
  const hours = Math.floor(span / 60);
  const minutes = span % 60;
  const runTime = hours ? `${hours}h ${minutes}m` : `${minutes}m`;
  const poured = wrapped?.total_drinks ?? stats.total_drinks;
  const when = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(event.starts_at));

  /**
   * Built as a list and filtered, never padded. A poster with four em-dashes on it is not something
   * anybody sends to a group chat, so a stat with no answer simply is not on the card.
   */
  const awards = (wrapped
    ? [
      wrapped.top_drink ? { label: 'DRINK OF THE NIGHT', value: wrapped.top_drink, count: `${wrapped.top_drink_count}` } : null,
      wrapped.top_drinker ? { label: 'THIRSTIEST', value: wrapped.top_drinker, count: `${wrapped.top_drinker_count}` } : null,
      wrapped.top_bartender ? { label: 'POURED THE MOST', value: wrapped.top_bartender, count: `${wrapped.top_bartender_count}` } : null,
      wrapped.top_spirit ? { label: 'THE BOTTLE THAT SUFFERED', value: wrapped.top_spirit, count: `${wrapped.top_spirit_count}` } : null,
      wrapped.peak_hour !== null ? { label: 'PEAK HOUR', value: formatHour(wrapped.peak_hour), count: `${wrapped.peak_hour_count}` } : null,
      wrapped.avg_wait_seconds ? { label: 'AVERAGE WAIT', value: formatWait(wrapped.avg_wait_seconds), count: '' } : null,
    ]
    : [
      stats.top_bartender_name ? { label: 'POURED THE MOST', value: stats.top_bartender_name, count: `${stats.top_bartender_drinks}` } : null,
      { label: 'THE CREW', value: `${people}`, count: '' },
      { label: 'CAMERA ROLL', value: `${stats.photo_count}`, count: '' },
      { label: 'RUN TIME', value: runTime, count: '' },
    ]
  ).flatMap((award) => (award ? [award] : [])).slice(0, 4);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => navigation.goBack()} size={21} style={styles.headerButton} />
        <Text style={styles.wordmark}>WRAPPED</Text><IconButton accessibilityLabel="Close recap" color={colors.ink} name="close" onPress={() => navigation.popToTop()} size={20} style={styles.headerButton} />
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Story-shaped on purpose. The old 0.82 card clipped its own bottom half. */}
        <View collapsable={false} ref={cardRef} style={[styles.card, { minHeight: Math.round((width - 40) * 16 / 9) }]}>
          <LinearGradient colors={['#140829', '#6828FF', '#FF3F86', '#FF8A24']} end={{ x: 1, y: 1 }} locations={[0, .42, .74, 1]} start={{ x: 0, y: 0 }} style={StyleSheet.absoluteFill} />
          <View style={styles.glow} /><View style={styles.ring} />

          <View style={styles.cardTop}><Text style={styles.cardBrand}>DRINK®</Text><Text style={styles.cardYear}>{when.toUpperCase()}</Text></View>

          <Text style={styles.overline}>YOUR NIGHT, WRAPPED</Text>
          <Text numberOfLines={2} style={styles.eventTitle}>{event.title}</Text>

          <View style={styles.heroStat}>
            <Text adjustsFontSizeToFit numberOfLines={1} style={styles.heroNumber}>{poured}</Text>
            <Text style={styles.heroLabel}>{poured === 1 ? 'DRINK POURED' : 'DRINKS POURED'}</Text>
          </View>

          <Glass style={styles.awards}>
            {awards.length ? awards.map((award, at) => (
              <View key={award.label} style={[styles.award, at > 0 && styles.awardDivided]}>
                <Text style={styles.awardLabel}>{award.label}</Text>
                <View style={styles.awardRow}>
                  <Text adjustsFontSizeToFit numberOfLines={1} style={styles.awardValue}>{award.value}</Text>
                  {award.count ? <Text style={styles.awardCount}>{award.count}</Text> : null}
                </View>
              </View>
            )) : <Text style={styles.awardEmpty}>Nothing made it out of the bar.</Text>}
          </Glass>

          <Glass style={styles.tally}>
            <Text style={styles.tallyText}>{people} PEOPLE</Text>
            <Text style={styles.tallyDot}>·</Text>
            <Text style={styles.tallyText}>{runTime}</Text>
            {wrapped?.zero_proof ? <><Text style={styles.tallyDot}>·</Text><Text style={styles.tallyText}>{wrapped.zero_proof} ZERO PROOF</Text></> : null}
          </Glass>
        </View>

        <SpringPressable disabled={saving} onPress={() => void save()} style={[styles.saveButton, saving && styles.disabled]}>
          {saving ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="download-outline" size={19} />}
          <Text style={styles.saveText}>{saving ? 'Saving' : 'Save to camera roll'}</Text>
        </SpringPressable>
        <Pressable onPress={() => navigation.popToTop()} style={styles.doneButton}><Text style={styles.doneText}>Done</Text></Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * Frosted glass without a blur library: a translucent fill over the gradient, a light rim, and a
 * brighter specular hairline along the top edge where the light would catch. Renders identically in
 * the captured PNG, which a real blur would not.
 */
function Glass({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.glass, style]}>
    <View pointerEvents="none" style={styles.glassSpecular} />
    {children}
  </View>;
}

function formatHour(hour: number | null) {
  if (hour === null || hour === undefined) return '—';
  const midday = hour >= 12;
  const shown = hour % 12 === 0 ? 12 : hour % 12;
  return `${shown}${midday ? 'PM' : 'AM'}`;
}

function formatWait(seconds: number) {
  if (!seconds) return '—';
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }, screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 56, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 2.2 }, content: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 16, justifyContent: 'center' },
    // No fixed aspect ratio. minHeight keeps the story shape; the card grows if the night had more to
  // say, so nothing can ever be clipped off the bottom again.
  card: { width: '100%', borderRadius: 32, overflow: 'hidden', paddingHorizontal: 22, paddingTop: 24, paddingBottom: 22, backgroundColor: '#140829' },
  glow: { position: 'absolute', width: 230, height: 230, borderRadius: 115, backgroundColor: '#FFFFFF', opacity: .1, right: -70, top: 90 },
  ring: { position: 'absolute', width: 200, height: 200, borderRadius: 100, borderWidth: 30, borderColor: '#FFEC40', left: -104, bottom: -90, opacity: .85 }, 
  cardTop: { flexDirection: 'row', justifyContent: 'space-between' }, cardBrand: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 9, letterSpacing: 1.7 }, cardYear: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 9, letterSpacing: .8 }, overline: { color: '#FFFFFFB8', fontFamily: fonts.extraBold, fontSize: 8, letterSpacing: 1.6, marginTop: 28 }, eventTitle: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 31, lineHeight: 34, letterSpacing: -1.5, marginTop: 8 },
  heroStat: { marginTop: 26 },
  heroNumber: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 100, lineHeight: 104, letterSpacing: -5.5 },
  heroLabel: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 12, letterSpacing: 1.4, marginTop: -4 },
  glass: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#FFFFFF3D',
    backgroundColor: '#FFFFFF1F',
    overflow: 'hidden',
  },
  // The light catches the top rim first; that one hairline is what sells it as glass rather than a
  // grey box, and it survives the PNG capture where a real blur would not.
  glassSpecular: { position: 'absolute', left: 14, right: 14, top: 0, height: 1, backgroundColor: '#FFFFFF7A' },
  awards: { marginTop: 'auto', paddingHorizontal: 16, paddingVertical: 4 },
  award: { paddingVertical: 13 },
  awardDivided: { borderTopWidth: 1, borderTopColor: '#FFFFFF2B' },
  awardLabel: { color: '#FFFFFFB8', fontFamily: fonts.extraBold, fontSize: 7.5, letterSpacing: 1.2 },
  awardRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 5 },
  awardValue: { flex: 1, marginRight: 12, color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 20, lineHeight: 24, letterSpacing: -.7 },
  awardCount: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 20, lineHeight: 24, letterSpacing: -.7 },
  awardEmpty: { color: '#FFFFFFC4', fontFamily: fonts.semibold, fontSize: 13, paddingVertical: 16 },
  tally: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7, marginTop: 10, paddingHorizontal: 16, paddingVertical: 13 },
  tallyText: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 8, letterSpacing: 1.1 },
  tallyDot: { color: '#FFFFFF80', fontFamily: fonts.extraBold, fontSize: 8 },
  saveButton: { height: 54, borderRadius: 18, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, marginTop: 12 }, saveText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 }, disabled: { opacity: 0.55 }, doneButton: { height: 40, alignItems: 'center', justifyContent: 'center' }, doneText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10 },
});
