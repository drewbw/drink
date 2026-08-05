import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import * as MediaLibrary from 'expo-media-library';
import { captureRef } from 'react-native-view-shot';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getEvent, getEventDashboard, type DrinkEvent, type EventDashboard } from '../lib/events';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'EventWrapped'>;

export function EventWrappedScreen({ navigation, route }: Props) {
  const cardRef = useRef<View>(null);
  const [event, setEvent] = useState<DrinkEvent | null>(null);
  const [stats, setStats] = useState<EventDashboard | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([getEvent(route.params.eventId), getEventDashboard(route.params.eventId)])
      .then(([eventResult, dashboard]) => { if (active) { setEvent(eventResult.event); setStats(dashboard); } })
      .catch(() => Alert.alert('Recap unavailable', 'Could not load this event recap.'));
    return () => { active = false; };
  }, [route.params.eventId]);

  const save = async () => {
    if (!stats?.can_manage || !cardRef.current) {
      Alert.alert('Export unavailable', 'Only event hosts and bartenders can export this recap.');
      return;
    }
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

  const people = stats.guest_count + stats.host_count + stats.bartender_count;
  const hours = Math.floor(stats.duration_minutes / 60);
  const minutes = stats.duration_minutes % 60;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityLabel="Go back" onPress={() => navigation.goBack()} style={styles.headerButton}><Ionicons color={colors.ink} name="arrow-back" size={21} /></Pressable>
        <Text style={styles.wordmark}>EVENT RECAP</Text><View style={styles.headerButton} />
      </View>
      <View style={styles.content}>
        <View collapsable={false} ref={cardRef} style={styles.card}>
          <LinearGradient colors={['#271052', '#6E24FF', '#FF3D8D']} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={StyleSheet.absoluteFill} />
          <View style={styles.orbOne} /><View style={styles.orbTwo} /><View style={styles.slash} />
          <View style={styles.cardTop}><Text style={styles.cardBrand}>DRINK / WRAPPED</Text><Text style={styles.cardYear}>{new Date(event.starts_at).getFullYear()}</Text></View>
          <Text numberOfLines={2} style={styles.eventTitle}>{event.title}</Text>
          <View style={styles.heroStat}><Text style={styles.heroNumber}>{stats.total_drinks}</Text><Text style={styles.heroLabel}>DRINKS{`\n`}SERVED</Text></View>
          <View style={styles.statGrid}>
            <WrappedStat label="TOP BARTENDER" value={stats.top_bartender_name} detail={`${stats.top_bartender_drinks} serves`} />
            <WrappedStat label="THE CREW" value={`${people}`} detail="people joined" />
            <WrappedStat label="CAMERA ROLL" value={`${stats.photo_count}`} detail="shared photos" />
            <WrappedStat label="RUN TIME" value={hours ? `${hours}h ${minutes}m` : `${minutes}m`} detail="from first call" />
          </View>
          <Text style={styles.footer}>ONE EVENT. EVERY RECEIPT. NO BORING RECAPS.</Text>
        </View>
        {stats.can_manage ? (
          <Pressable disabled={saving} onPress={() => void save()} style={[styles.saveButton, saving && styles.disabled]}>
            {saving ? <ActivityIndicator color={colors.inverse} /> : <Ionicons color={colors.inverse} name="download-outline" size={19} />}
            <Text style={styles.saveText}>{saving ? 'Saving image' : 'Save recap image'}</Text>
          </Pressable>
        ) : <Text style={styles.restricted}>Only hosts and bartenders can export the final recap.</Text>}
      </View>
    </SafeAreaView>
  );
}

function WrappedStat({ detail, label, value }: { detail: string; label: string; value: string }) {
  return <View style={styles.stat}><Text style={styles.statLabel}>{label}</Text><Text numberOfLines={1} adjustsFontSizeToFit style={styles.statValue}>{value}</Text><Text style={styles.statDetail}>{detail}</Text></View>;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }, screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 2.2 }, content: { flex: 1, paddingHorizontal: 20, paddingBottom: 16, justifyContent: 'center' },
  card: { width: '100%', aspectRatio: 0.8, borderRadius: 30, overflow: 'hidden', padding: 24, backgroundColor: '#271052' }, orbOne: { position: 'absolute', width: 270, height: 270, borderRadius: 135, backgroundColor: '#B7FF00', right: -145, top: 35, opacity: 0.96 }, orbTwo: { position: 'absolute', width: 190, height: 190, borderRadius: 95, backgroundColor: '#FF8A00', left: -100, bottom: 34, opacity: 0.92 }, slash: { position: 'absolute', width: 420, height: 38, backgroundColor: '#0A0A0A', left: -48, top: 188, transform: [{ rotate: '-13deg' }] },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between' }, cardBrand: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 9, letterSpacing: 1.7 }, cardYear: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 9 }, eventTitle: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 30, lineHeight: 31, letterSpacing: -1.5, marginTop: 19, maxWidth: '82%' },
  heroStat: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 20 }, heroNumber: { color: '#B7FF00', fontFamily: fonts.extraBold, fontSize: 86, lineHeight: 88, letterSpacing: -6 }, heroLabel: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 10, lineHeight: 11, letterSpacing: 0.5, marginLeft: 10, marginBottom: 13 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 'auto' }, stat: { width: '48.5%', minHeight: 75, borderRadius: 16, padding: 11, backgroundColor: '#0A0A0ACC' }, statLabel: { color: '#B7FF00', fontFamily: fonts.extraBold, fontSize: 7, letterSpacing: 1 }, statValue: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 18, marginTop: 5 }, statDetail: { color: '#C9BFE0', fontFamily: fonts.medium, fontSize: 8, marginTop: 2 }, footer: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 7, letterSpacing: 1.1, marginTop: 13 },
  saveButton: { height: 58, borderRadius: 20, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 16 }, saveText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 }, disabled: { opacity: 0.55 }, restricted: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, textAlign: 'center', marginTop: 18 },
});
