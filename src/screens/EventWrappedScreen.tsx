import { useEffect, useRef, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import * as MediaLibrary from 'expo-media-library';
import { captureRef } from 'react-native-view-shot';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, SpringPressable, WiggleIcon } from '../components/Motion';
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
        <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => navigation.goBack()} size={21} style={styles.headerButton} />
        <Text style={styles.wordmark}>WRAPPED</Text><IconButton accessibilityLabel="Close recap" color={colors.ink} name="close" onPress={() => navigation.popToTop()} size={20} style={styles.headerButton} />
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View collapsable={false} ref={cardRef} style={styles.card}>
          <LinearGradient colors={['#140829', '#6828FF', '#FF3F86', '#FF8A24']} end={{ x: 1, y: 1 }} locations={[0, .42, .74, 1]} start={{ x: 0, y: 0 }} style={StyleSheet.absoluteFill} />
          <View style={styles.orbOne} /><View style={styles.orbTwo} /><View style={styles.arc} />
          <View style={styles.cardTop}><Text style={styles.cardBrand}>DRINK®</Text><Text style={styles.cardYear}>{new Date(event.starts_at).getFullYear()}</Text></View>
          <Text style={styles.overline}>YOUR NIGHT, WRAPPED</Text><Text numberOfLines={2} style={styles.eventTitle}>{event.title}</Text>
          <View style={styles.heroStat}><Text style={styles.heroNumber}>{stats.total_drinks}</Text><View><Text style={styles.heroLabel}>DRINKS</Text><Text style={styles.heroSub}>SERVED TOGETHER</Text></View></View>
          <View style={styles.statGrid}>
            <WrappedStat label="TOP BARTENDER" value={stats.top_bartender_name} detail={`${stats.top_bartender_drinks} serves`} />
            <WrappedStat label="THE CREW" value={`${people}`} detail="people joined" />
            <WrappedStat label="CAMERA ROLL" value={`${stats.photo_count}`} detail="shared photos" />
            <WrappedStat label="RUN TIME" value={hours ? `${hours}h ${minutes}m` : `${minutes}m`} detail="from first call" />
          </View>
          <View style={styles.posterFooter}><Text style={styles.footer}>GOOD PEOPLE. GREAT NIGHT.</Text><Text style={styles.footerMark}>D</Text></View>
        </View>
        {stats.can_manage ? (
          <SpringPressable disabled={saving} onPress={() => void save()} style={[styles.saveButton, saving && styles.disabled]}>
            {saving ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="download-outline" size={19} />}
            <Text style={styles.saveText}>{saving ? 'Saving image' : 'Save recap image'}</Text>
          </SpringPressable>
        ) : <Text style={styles.restricted}>Only hosts and bartenders can export the final recap.</Text>}
        <Pressable onPress={() => navigation.popToTop()} style={styles.doneButton}><Text style={styles.doneText}>Done</Text></Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function WrappedStat({ detail, label, value }: { detail: string; label: string; value: string }) {
  return <View style={styles.stat}><Text style={styles.statLabel}>{label}</Text><Text numberOfLines={1} adjustsFontSizeToFit style={styles.statValue}>{value}</Text><Text style={styles.statDetail}>{detail}</Text></View>;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }, screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 56, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 2.2 }, content: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10, justifyContent: 'center' },
  card: { width: '100%', aspectRatio: 0.82, borderRadius: 28, overflow: 'hidden', padding: 22, backgroundColor: '#140829' }, orbOne: { position: 'absolute', width: 260, height: 260, borderRadius: 130, backgroundColor: '#FFF1DC', right: -166, top: -34, opacity: .96 }, orbTwo: { position: 'absolute', width: 155, height: 155, borderRadius: 78, borderWidth: 33, borderColor: '#FFEC40', left: -82, bottom: -62 }, arc: { position: 'absolute', width: 340, height: 105, borderRadius: 60, backgroundColor: '#141414', left: -38, top: 238, transform: [{ rotate: '-8deg' }] },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between' }, cardBrand: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 9, letterSpacing: 1.7 }, cardYear: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 9 }, overline: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 7, letterSpacing: 1.4, marginTop: 22 }, eventTitle: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 29, lineHeight: 30, letterSpacing: -1.4, marginTop: 5, maxWidth: '84%' },
  heroStat: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 12 }, heroNumber: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 82, lineHeight: 84, letterSpacing: -5 }, heroLabel: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 11, letterSpacing: .5, marginLeft: 9, marginBottom: 2 }, heroSub: { color: '#C8B9E9', fontFamily: fonts.semibold, fontSize: 6, letterSpacing: .7, marginLeft: 9, marginBottom: 13 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 'auto' }, stat: { width: '48.7%', minHeight: 68, borderRadius: 14, padding: 10, backgroundColor: '#0A0A0AE6' }, statLabel: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 6, letterSpacing: 1 }, statValue: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 16, marginTop: 5 }, statDetail: { color: '#C9BFE0', fontFamily: fonts.medium, fontSize: 7, marginTop: 2 }, posterFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }, footer: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 6, letterSpacing: 1.1 }, footerMark: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 13 },
  saveButton: { height: 54, borderRadius: 18, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, marginTop: 12 }, saveText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 }, disabled: { opacity: 0.55 }, restricted: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, textAlign: 'center', marginTop: 13 }, doneButton: { height: 40, alignItems: 'center', justifyContent: 'center' }, doneText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10 },
});
