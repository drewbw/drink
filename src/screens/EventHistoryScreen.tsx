import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActivityIndicator, Alert, Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, WiggleIcon, WigglePressable } from '../components/Motion';
import { deleteEvent, getCurrentUserId, getMyEvents, leaveEvent, setEventVisibility, type DrinkEvent } from '../lib/events';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { LoadFailure } from '../components/LoadFailure';

type Props = NativeStackScreenProps<RootStackParamList, 'EventHistory'>;
type Filter = 'upcoming' | 'past';

export function EventHistoryScreen({ navigation }: Props) {
  const [events, setEvents] = useState<DrinkEvent[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('past');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    setLoadError(false);
    void Promise.all([getCurrentUserId(), getMyEvents()]).then(([id, next]) => {
      if (active) { setUserId(id); setEvents(next); }
    }).catch(() => { if (active) setLoadError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]));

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
  const toggleVisibility = (event: DrinkEvent) => {
    const next = event.visibility === 'private' ? 'public' : 'private';
    Alert.alert(`Make ${event.title} ${next}?`, next === 'public'
      ? 'Its title and date can appear on your profile. Joining still requires an invitation.'
      : 'Profile visitors will only see Private event.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Change', onPress: () => {
        void setEventVisibility(event.id, next).then((visibility) => {
          setEvents((current) => current.map((item) => item.id === event.id ? { ...item, visibility } : item));
        }).catch(() => Alert.alert('Could not change visibility', 'Check your connection and try again.'));
      } },
    ]);
  };
  const visible = useMemo(() => events
    .filter((event) => filter === 'past' ? event.status === 'completed' : event.status === 'upcoming' || event.status === 'live')
    .sort((a, b) => filter === 'past' ? new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime() : new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime()), [events, filter]);

  if (loadError) return <LoadFailure onBack={() => navigation.goBack()} onRetry={() => { setLoading(true); setAttempt((value) => value + 1); }} />;
  return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
    <View style={styles.header}><IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => navigation.goBack()} size={21} style={styles.headerButton} /><Text style={styles.wordmark}>EVENTS</Text><View style={styles.headerButton} /></View>
    <View style={styles.titleWrap}><Text accessibilityRole="header" style={styles.title}>Your events.</Text><LiquidFilter filter={filter} onChange={setFilter} /></View>
    {loading ? <ActivityIndicator color={colors.ink} style={styles.loader} /> : <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>{visible.length ? visible.map((event) => <View key={event.id} style={styles.row}>
      <WigglePressable onPress={() => navigation.navigate('EventDetails', { eventId: event.id })} style={styles.rowMain}>
        <View style={styles.date}><Text style={styles.day}>{new Intl.DateTimeFormat('en-NZ', { day: '2-digit' }).format(new Date(event.starts_at))}</Text><Text style={styles.month}>{new Intl.DateTimeFormat('en-NZ', { month: 'short' }).format(new Date(event.starts_at)).toUpperCase()}</Text></View>
        <View style={styles.copy}><Text numberOfLines={1} style={styles.eventTitle}>{event.title}</Text><Text style={styles.meta}>{event.status.toUpperCase()}</Text></View>
      </WigglePressable>
      {event.owner_id === userId ? <IconButton accessibilityLabel={`Make ${event.title} ${event.visibility === 'private' ? 'public' : 'private'}`} color={colors.muted} hitSlop={8} name={event.visibility === 'private' ? 'lock-closed-outline' : 'globe-outline'} onPress={() => toggleVisibility(event)} size={17} style={styles.remove} /> : null}
      <IconButton accessibilityLabel={`Remove ${event.title}`} color={colors.faint} hitSlop={8} name="trash-outline" onPress={() => forget(event)} size={17} style={styles.remove} />
    </View>) : <View style={styles.empty}><Text style={styles.emptyTitle}>Nothing here yet.</Text><Text style={styles.emptyText}>{filter === 'past' ? 'Completed events stay here.' : 'Your next event will appear here.'}</Text></View>}</ScrollView>}
  </SafeAreaView>;
}

function LiquidFilter({ filter, onChange }: { filter: Filter; onChange: (filter: Filter) => void }) {
  const position = useRef(new Animated.Value(filter === 'past' ? 1 : 0)).current;
  const [width, setWidth] = useState(0);

  useEffect(() => {
    Animated.spring(position, {
      toValue: filter === 'past' ? 1 : 0,
      damping: 16,
      stiffness: 175,
      mass: .72,
      useNativeDriver: true,
    }).start();
  }, [filter, position]);

  const travel = Math.max(0, (width - 8) / 2);
  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.filter}>
      {width ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.filterLiquid,
            {
              width: (width - 8) / 2,
              transform: [
                { translateX: position.interpolate({ inputRange: [0, 1], outputRange: [0, travel] }) },
                { scaleX: position.interpolate({ inputRange: [0, .5, 1], outputRange: [1, 1.08, 1] }) },
                { scaleY: position.interpolate({ inputRange: [0, .5, 1], outputRange: [1, .92, 1] }) },
              ],
            },
          ]}
        />
      ) : null}
      {(['upcoming', 'past'] as Filter[]).map((value) => {
        const selected = filter === value;
        return (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            key={value}
            onPress={() => onChange(value)}
            style={styles.filterItem}
          >
            <Text style={[styles.filterText, selected && styles.filterTextActive]}>{value === 'upcoming' ? 'Upcoming' : 'Past'}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  rowMain: { flex: 1, minHeight: 70, flexDirection: 'row', alignItems: 'center' },
  screen: { flex: 1, backgroundColor: colors.canvas }, header: { height: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 2 }, titleWrap: { paddingHorizontal: 24, paddingTop: 24 }, title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 38, lineHeight: 46, letterSpacing: -1.7 }, filter: { height: 47, borderRadius: 17, backgroundColor: colors.surface, padding: 4, flexDirection: 'row', marginTop: 21, overflow: 'hidden' }, filterLiquid: { position: 'absolute', left: 4, top: 4, bottom: 4, borderRadius: 14, backgroundColor: colors.ink, shadowColor: colors.ink, shadowOpacity: .18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3 }, filterItem: { flex: 1, zIndex: 1, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }, filterText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9 }, filterTextActive: { color: colors.inverse }, loader: { marginTop: 80 }, list: { paddingHorizontal: 24, paddingTop: 18, paddingBottom: 30 }, row: { minHeight: 70, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line }, date: { width: 42, alignItems: 'center' }, day: { color: colors.ink, fontFamily: fonts.regular, fontSize: 18 }, month: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: .8, marginTop: 1 }, copy: { flex: 1, marginLeft: 12 }, eventTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, meta: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: .8, marginTop: 4 }, remove: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }, empty: { alignItems: 'center', paddingTop: 90 }, emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 5 },
});
