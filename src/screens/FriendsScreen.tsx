import { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  getFriends,
  getPendingFriendRequests,
  respondFriendRequest,
  searchPotentialFriends,
  sendFriendRequest,
  type FriendProfile,
  type FriendSearchResult,
  type IncomingFriendRequest,
} from '../lib/friends';
import { supabase } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Friends'>;

export function FriendsScreen({ navigation }: Props) {
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [requests, setRequests] = useState<IncomingFriendRequest[]>([]);
  const [results, setResults] = useState<FriendSearchResult[]>([]);
  const [query, setQuery] = useState('');
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [addMode, setAddMode] = useState(false);

  const load = useCallback(async () => {
    const [nextFriends, nextRequests, user] = await Promise.all([
      getFriends(),
      getPendingFriendRequests(),
      supabase?.auth.getUser(),
    ]);
    setFriends(nextFriends);
    setRequests(nextRequests);
    setCurrentUserId(user?.data.user?.id ?? null);
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  useEffect(() => {
    if (!addMode) {
      setResults([]);
      setSearching(false);
      return;
    }
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      void searchPotentialFriends(term)
        .then(setResults)
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 280);
    return () => clearTimeout(timer);
  }, [addMode, query]);

  const refreshSearch = async () => {
    if (query.trim().length >= 2) setResults(await searchPotentialFriends(query));
  };

  const add = async (person: FriendSearchResult) => {
    setWorkingId(person.profile_id);
    try {
      await sendFriendRequest(person.profile_id);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await Promise.all([load(), refreshSearch()]);
    } catch {
      Alert.alert('Could not add friend', 'Try again in a moment.');
    } finally {
      setWorkingId(null);
    }
  };

  const answer = async (request: IncomingFriendRequest, accept: boolean) => {
    setWorkingId(request.profile_id);
    try {
      await respondFriendRequest(request.friendship_id, accept);
      await Promise.all([load(), refreshSearch()]);
    } catch {
      Alert.alert('Could not respond', 'This friend request may have changed.');
    } finally {
      setWorkingId(null);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityLabel="Go back" hitSlop={12} onPress={() => navigation.goBack()} style={styles.headerButton}>
          <Ionicons color={colors.ink} name="arrow-back" size={21} />
        </Pressable>
        <Text style={styles.wordmark}>FRIENDS</Text>
        <Pressable
          accessibilityLabel={addMode ? 'Close add friends' : 'Add friends'}
          onPress={() => { setAddMode((current) => !current); setQuery(''); }}
          style={[styles.headerButton, styles.headerAdd]}
        >
          <Ionicons color={colors.inverse} name={addMode ? 'close' : 'add'} size={20} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text accessibilityRole="header" style={styles.title}>Your people.</Text>
        <Text style={styles.intro}>{addMode ? 'Search every DRINK profile by name or @handle.' : 'Your friends, invitations, and event people in one place.'}</Text>

        {addMode ? <View style={styles.searchBox}>
          <Ionicons color={colors.muted} name="search" size={19} />
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setQuery}
            placeholder="Search names or @handles"
            placeholderTextColor={colors.faint}
            selectionColor={colors.ink}
            style={styles.searchInput}
            value={query}
          />
          {searching ? <ActivityIndicator color={colors.ink} size="small" /> : null}
        </View> : null}

        {addMode && query.trim().length >= 2 ? (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>SEARCH RESULTS</Text>
            {results.length ? results.map((person) => {
              const incoming = person.friendship_status === 'pending' && person.requested_by !== currentUserId;
              const label = person.friendship_status === 'accepted' ? 'Friends' : incoming ? 'Accept' : person.friendship_status === 'pending' ? 'Requested' : 'Add';
              return (
                <PersonRow
                  actionDisabled={person.friendship_status === 'accepted' || (person.friendship_status === 'pending' && !incoming)}
                  actionLabel={label}
                  avatarUrl={person.avatar_url}
                  handle={person.handle}
                  key={person.profile_id}
                  loading={workingId === person.profile_id}
                  name={person.display_name}
                  onPress={() => void add(person)}
                />
              );
            }) : <Text style={styles.emptyText}>No matching profiles.</Text>}
          </View>
        ) : null}

        {requests.length ? (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>FRIEND REQUESTS</Text>
            {requests.map((request) => (
              <View key={request.friendship_id} style={styles.requestRow}>
                <PersonIdentity avatarUrl={request.avatar_url} handle={request.handle} name={request.display_name} />
                <Pressable accessibilityLabel={`Decline ${request.display_name}`} onPress={() => void answer(request, false)} style={styles.smallAction}>
                  <Ionicons color={colors.muted} name="close" size={17} />
                </Pressable>
                <Pressable accessibilityLabel={`Accept ${request.display_name}`} onPress={() => void answer(request, true)} style={styles.acceptAction}>
                  {workingId === request.profile_id ? <ActivityIndicator color={colors.inverse} size="small" /> : <Ionicons color={colors.inverse} name="checkmark" size={18} />}
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.section}>
          <View style={styles.friendsHeading}><Text style={styles.sectionLabel}>YOUR FRIENDS</Text><Text style={styles.count}>{friends.length}</Text></View>
          {loading ? <ActivityIndicator color={colors.ink} style={styles.loader} /> : friends.length ? friends.map((friend) => (
            <PersonRow
              avatarUrl={friend.avatar_url}
              handle={friend.handle}
              key={friend.profile_id}
              name={friend.display_name}
            />
          )) : <Text style={styles.emptyText}>Add a friend and they will appear here.</Text>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function PersonIdentity({ avatarUrl, handle, name }: { avatarUrl: string | null; handle: string; name: string }) {
  return (
    <View style={styles.identity}>
      <View style={styles.avatar}>{avatarUrl ? <Image source={{ uri: avatarUrl }} style={styles.avatarImage} /> : <Text style={styles.avatarText}>{name.charAt(0).toUpperCase()}</Text>}</View>
      <View style={styles.personCopy}><Text numberOfLines={1} style={styles.personName}>{name}</Text><Text style={styles.handle}>@{handle}</Text></View>
    </View>
  );
}

function PersonRow({ actionDisabled, actionLabel, avatarUrl, handle, loading, name, onPress }: {
  actionDisabled?: boolean;
  actionLabel?: string;
  avatarUrl: string | null;
  handle: string;
  loading?: boolean;
  name: string;
  onPress?: () => void;
}) {
  return (
    <View style={styles.personRow}>
      <PersonIdentity avatarUrl={avatarUrl} handle={handle} name={name} />
      {actionLabel ? (
        <Pressable disabled={actionDisabled || loading} onPress={onPress} style={[styles.addAction, (actionDisabled || loading) && styles.actionDisabled]}>
          {loading ? <ActivityIndicator color={colors.inverse} size="small" /> : <Text style={[styles.addActionText, actionDisabled && styles.addActionTextDisabled]}>{actionLabel}</Text>}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerAdd: { borderRadius: 14, backgroundColor: colors.ink },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 2.2 },
  content: { paddingHorizontal: 24, paddingTop: 25, paddingBottom: 40 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 39, letterSpacing: -1.8 },
  intro: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, maxWidth: 310, marginTop: 10 },
  searchBox: { height: 58, borderRadius: 19, backgroundColor: colors.surface, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 27 },
  searchInput: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 13 },
  section: { marginTop: 29 },
  sectionLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.25 },
  friendsHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  count: { color: colors.faint, fontFamily: fonts.medium, fontSize: 11 },
  personRow: { minHeight: 66, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center' },
  requestRow: { minHeight: 70, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: 7 },
  identity: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 40, height: 40, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  personCopy: { flex: 1, marginLeft: 12 },
  personName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  handle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 2 },
  addAction: { minWidth: 72, height: 36, borderRadius: 13, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  addActionText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 10 },
  addActionTextDisabled: { color: colors.muted },
  actionDisabled: { backgroundColor: colors.surface },
  smallAction: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  acceptAction: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  emptyText: { color: colors.faint, fontFamily: fonts.regular, fontSize: 11, paddingVertical: 18 },
  loader: { marginTop: 20 },
});
