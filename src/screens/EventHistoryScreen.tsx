import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, WiggleIcon, WigglePressable } from '../components/Motion';
import { deleteEvent, getCurrentUserId, getMyEvents, leaveEvent, type DrinkEvent } from '../lib/events';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'EventHistory'>;
type Filter = 'upcoming' | 'past';

export function EventHistoryScreen({ navigation }: Props) {
  const [events, setEvents] = useState<DrinkEvent[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('upcoming');
  const [loading, setLoading] = useState(true);
  useFocusEffect(useCallback(() => {
    void getCurrentUserId().then(setUserId).catch(() => undefined);
    void getMyEvents().then(setEvents).catch(() => Alert.alert('Events unavailable', 'Check your connection and try again.')).finally(() => setLoading(false));
  }, []));

  /**
   * The owner deletes the event outright; everyone else drops their own membership, which takes it
   * out of their history without destroying the night for the people who were there.
   */
  const forget = (event: DrinkEvent) => {
    const owned = event.owner_id === userId;
    Alert.alert(
      owned ? `Delete ${event.title}?` : `Remove ${event.title}?`,
      owned
        ? `The event, its photos and its orders go for everyone${event.status === 'completed' ? ' who was there' : ' in it right now'}. This cannot be undone.`
        : 'It comes off your list. The event stays for everyone else.',
      [
        { text: 'Keep', style: 'cancel' },
        { text: owned ? 'Delete' : 'Remove', style: 'destructive', onPress: () => {
          setEvents((current) => current.filter((item) => item.id !== event.id));
          const work = owned ? deleteEvent(event.id) : leaveEvent(event.id).then(() => undefined);
          void work.catch(() => {
            Alert.alert('Could not remove it', 'Check your connection and try again.');
            void getMyEvents().then(setEvents).catch(() => undefined);
          });
        } },
      ],
    );
  };
  const visible = useMemo(() => events
    .filter((event) => filter === 'past' ? event.status === 'completed' : event.status === 'upcoming' || event.status === 'live')
    .sort((a, b) => filter === 'past' ? new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime() : new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime()), [events, filter]);

  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    <View style={styles.header}><IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => navigation.goBack()} size={21} style={styles.headerButton} /><Text style={styles.wordmark}>EVENTS</Text><View style={styles.headerButton} /></View>
    <View style={styles.titleWrap}><Text accessibilityRole="header" style={styles.title}>Your events.</Text><View style={styles.filter}><Pressable onPress={() => setFilter('upcoming')} style={[styles.filterItem, filter === 'upcoming' && styles.filterActive]}><Text style={[styles.filterText, filter === 'upcoming' && styles.filterTextActive]}>Upcoming</Text></Pressable><Pressable onPress={() => setFilter('past')} style={[styles.filterItem, filter === 'past' && styles.filterActive]}><Text style={[styles.filterText, filter === 'past' && styles.filterTextActive]}>Past</Text></Pressable></View></View>
    {loading ? <ActivityIndicator color={colors.ink} style={styles.loader} /> : <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>{visible.length ? visible.map((event) => <WigglePressable key={event.id} onPress={() => navigation.navigate('EventDetails', { eventId: event.id })} style={styles.row}><View style={styles.date}><Text style={styles.day}>{new Intl.DateTimeFormat('en-NZ', { day: '2-digit' }).format(new Date(event.starts_at))}</Text><Text style={styles.month}>{new Intl.DateTimeFormat('en-NZ', { month: 'short' }).format(new Date(event.starts_at)).toUpperCase()}</Text></View><View style={styles.copy}><Text numberOfLines={1} style={styles.eventTitle}>{event.title}</Text><Text style={styles.meta}>{event.status.toUpperCase()}</Text></View><IconButton accessibilityLabel={`Remove ${event.title}`} color={colors.faint} hitSlop={14} name="trash-outline" onPress={() => forget(event)} size={17} style={styles.remove} /></WigglePressable>) : <View style={styles.empty}><Text style={styles.emptyTitle}>Nothing here yet.</Text><Text style={styles.emptyText}>{filter === 'past' ? 'Completed events stay here.' : 'Your next event will appear here.'}</Text></View>}</ScrollView>}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas }, header: { height: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 2 }, titleWrap: { paddingHorizontal: 24, paddingTop: 24 }, title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 38, lineHeight: 46, letterSpacing: -1.7 }, filter: { height: 43, borderRadius: 15, backgroundColor: colors.surface, padding: 4, flexDirection: 'row', marginTop: 21 }, filterItem: { flex: 1, borderRadius: 11, alignItems: 'center', justifyContent: 'center' }, filterActive: { backgroundColor: colors.ink }, filterText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9 }, filterTextActive: { color: colors.inverse }, loader: { marginTop: 80 }, list: { paddingHorizontal: 24, paddingTop: 18, paddingBottom: 30 }, row: { minHeight: 70, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line }, date: { width: 42, alignItems: 'center' }, day: { color: colors.ink, fontFamily: fonts.regular, fontSize: 18 }, month: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: .8, marginTop: 1 }, copy: { flex: 1, marginLeft: 12 }, eventTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, meta: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: .8, marginTop: 4 }, remove: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }, empty: { alignItems: 'center', paddingTop: 90 }, emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 5 },
});
