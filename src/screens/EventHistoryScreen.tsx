import { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getMyEvents, type DrinkEvent } from '../lib/events';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'EventHistory'>;
type Filter = 'upcoming' | 'past';

export function EventHistoryScreen({ navigation }: Props) {
  const [events, setEvents] = useState<DrinkEvent[]>([]);
  const [filter, setFilter] = useState<Filter>('upcoming');
  const [loading, setLoading] = useState(true);
  useFocusEffect(useCallback(() => { void getMyEvents().then(setEvents).catch(() => Alert.alert('Events unavailable', 'Check your connection and try again.')).finally(() => setLoading(false)); }, []));
  const visible = useMemo(() => events
    .filter((event) => filter === 'past' ? event.status === 'completed' : event.status === 'upcoming' || event.status === 'live')
    .sort((a, b) => filter === 'past' ? new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime() : new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime()), [events, filter]);

  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    <View style={styles.header}><Pressable accessibilityLabel="Go back" onPress={() => navigation.goBack()} style={styles.headerButton}><Ionicons color={colors.ink} name="arrow-back" size={21} /></Pressable><Text style={styles.wordmark}>EVENTS</Text><View style={styles.headerButton} /></View>
    <View style={styles.titleWrap}><Text accessibilityRole="header" style={styles.title}>Your events.</Text><View style={styles.filter}><Pressable onPress={() => setFilter('upcoming')} style={[styles.filterItem, filter === 'upcoming' && styles.filterActive]}><Text style={[styles.filterText, filter === 'upcoming' && styles.filterTextActive]}>Upcoming</Text></Pressable><Pressable onPress={() => setFilter('past')} style={[styles.filterItem, filter === 'past' && styles.filterActive]}><Text style={[styles.filterText, filter === 'past' && styles.filterTextActive]}>Past</Text></Pressable></View></View>
    {loading ? <ActivityIndicator color={colors.ink} style={styles.loader} /> : <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>{visible.length ? visible.map((event) => <Pressable key={event.id} onPress={() => navigation.navigate('EventDetails', { eventId: event.id })} style={styles.row}><View style={styles.date}><Text style={styles.day}>{new Intl.DateTimeFormat('en-NZ', { day: '2-digit' }).format(new Date(event.starts_at))}</Text><Text style={styles.month}>{new Intl.DateTimeFormat('en-NZ', { month: 'short' }).format(new Date(event.starts_at)).toUpperCase()}</Text></View><View style={styles.copy}><Text numberOfLines={1} style={styles.eventTitle}>{event.title}</Text><Text style={styles.meta}>{event.status.toUpperCase()}</Text></View><Ionicons color={colors.faint} name="chevron-forward" size={16} /></Pressable>) : <View style={styles.empty}><Text style={styles.emptyTitle}>Nothing here yet.</Text><Text style={styles.emptyText}>{filter === 'past' ? 'Completed events will stay here.' : 'Your next event will appear here.'}</Text></View>}</ScrollView>}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas }, header: { height: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 2 }, titleWrap: { paddingHorizontal: 24, paddingTop: 24 }, title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 38, letterSpacing: -1.7 }, filter: { height: 43, borderRadius: 15, backgroundColor: colors.surface, padding: 4, flexDirection: 'row', marginTop: 21 }, filterItem: { flex: 1, borderRadius: 11, alignItems: 'center', justifyContent: 'center' }, filterActive: { backgroundColor: colors.ink }, filterText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9 }, filterTextActive: { color: colors.inverse }, loader: { marginTop: 80 }, list: { paddingHorizontal: 24, paddingTop: 18, paddingBottom: 30 }, row: { minHeight: 70, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line }, date: { width: 42, alignItems: 'center' }, day: { color: colors.ink, fontFamily: fonts.regular, fontSize: 18 }, month: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: .8, marginTop: 1 }, copy: { flex: 1, marginLeft: 12 }, eventTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, meta: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: .8, marginTop: 4 }, empty: { alignItems: 'center', paddingTop: 90 }, emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 5 },
});
