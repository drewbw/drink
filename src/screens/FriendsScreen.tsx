import { ProfileAvatar } from '../components/ProfileAvatar';
import { AppAlert as Alert } from '../lib/dialogs';
import { goBackSafely } from '../navigation/actions';
import { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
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
import { IconButton, WiggleIcon, WigglePressable } from '../components/Motion';
import { PeopleSearchPanel } from '../components/PeopleSearchPanel';
import { getSessionUser, supabase } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { LoadFailure } from '../components/LoadFailure';
import { withTimeout } from '../lib/network';
import { getProfileActivity, PROFILE_ACTIVITY_PAGE_SIZE, type PublicProfileActivity } from '../lib/profile';

type Props = NativeStackScreenProps<RootStackParamList, 'Friends'>;

export function FriendsScreen({ navigation, route }: Props) {
  const viewedProfileId = route.params?.profileId;
  const [publicFriends, setPublicFriends] = useState<PublicProfileActivity[]>([]);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [requests, setRequests] = useState<IncomingFriendRequest[]>([]);
  const [results, setResults] = useState<FriendSearchResult[]>([]);
  const [query, setQuery] = useState('');
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [addMode, setAddMode] = useState(false);
  const searchTerm = query.trim().replace(/^@+/, '').trim();
  const matchingResults = searchTerm ? results.filter((person) => person.display_name.toLocaleLowerCase().includes(searchTerm.toLocaleLowerCase()) || person.handle.toLocaleLowerCase().includes(searchTerm.toLocaleLowerCase())) : [];

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      if (viewedProfileId) {
        const rows: PublicProfileActivity[] = [];
        for (let offset = 0; ; offset += PROFILE_ACTIVITY_PAGE_SIZE) {
          const page = await getProfileActivity(viewedProfileId, 'friends', offset);
          rows.push(...page);
          if (page.length < PROFILE_ACTIVITY_PAGE_SIZE) break;
        }
        setPublicFriends(rows);
        return;
      }
      const [nextFriends, nextRequests, user] = await withTimeout(Promise.all([
        getFriends(),
        getPendingFriendRequests(),
        getSessionUser(),
      ]));
      setFriends(nextFriends);
      setRequests(nextRequests);
      setCurrentUserId(user?.data.user?.id ?? null);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [viewedProfileId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  useEffect(() => {
    if (!addMode || !searchTerm) {
      setResults([]);
      setSearching(false);
      setSearchError(false);
      return;
    }
    setSearching(true);
    setSearchError(false);
    let active = true;
    const timer = setTimeout(() => {
      void withTimeout(searchPotentialFriends(searchTerm))
        .then((next) => { if (active) setResults(next); })
        .catch(() => { if (active) { setResults([]); setSearchError(true); } })
        .finally(() => { if (active) setSearching(false); });
    }, 280);
    return () => { active = false; clearTimeout(timer); };
  }, [addMode, searchTerm, searchAttempt]);

  const refreshSearch = async () => {
    if (addMode) setSearchAttempt((current) => current + 1);
  };

  const add = async (person: FriendSearchResult) => {
    setWorkingId(person.profile_id);
    try {
      const incoming = person.friendship_status === 'pending' && person.requested_by !== currentUserId;
      if (incoming && person.friendship_id) await respondFriendRequest(person.friendship_id, true);
      else await sendFriendRequest(person.profile_id);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await Promise.allSettled([load(), refreshSearch()]);
    } catch {
      Alert.alert('Could not update friendship', 'Try again in a moment.');
    } finally {
      setWorkingId(null);
    }
  };

  const answer = async (request: IncomingFriendRequest, accept: boolean) => {
    setWorkingId(request.profile_id);
    try {
      await respondFriendRequest(request.friendship_id, accept);
      await Promise.allSettled([load(), refreshSearch()]);
    } catch {
      Alert.alert('Could not respond', 'This friend request may have changed.');
    } finally {
      setWorkingId(null);
    }
  };

  if (loadError) return <LoadFailure onBack={() => goBackSafely(navigation)} onRetry={() => { setLoading(true); void load(); }} />;
  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <IconButton accessibilityLabel="Go back" color={colors.ink} hitSlop={12} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerButton} />
        <Text style={styles.wordmark}>FRIENDS</Text>
        {!viewedProfileId ? <IconButton
          accessibilityLabel={addMode ? 'Close add friends' : 'Add friends'}
          color={colors.inverse}
          name={addMode ? 'close' : 'add'}
          onPress={() => { setAddMode((current) => !current); setQuery(''); setSearching(false); }}
          size={20}
          style={[styles.headerButton, styles.headerAdd]}
        /> : <View style={styles.headerButton} />}
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text accessibilityRole="header" style={styles.title}>{viewedProfileId ? `${route.params?.displayName}'s friends.` : 'Your people.'}</Text>

        {addMode ? <PeopleSearchPanel search={<View style={styles.searchBox}>
          <Ionicons color={colors.muted} name="search" size={19} />
          <TextInput
            accessibilityLabel="Search registered profiles"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setQuery}
            placeholder="Search names or @handles"
            placeholderTextColor={colors.faint}
            selectionColor={colors.ink}
            style={styles.searchInput}
            value={query}
          />
          {searching && searchTerm ? <ActivityIndicator color={colors.ink} size="small" /> : null}
        </View>}>
            {searchTerm ? <Text style={styles.sectionLabel}>MATCHING PROFILES</Text> : null}
            {!searchTerm ? <Text style={styles.emptyText}>Type a name or @handle to find someone.</Text> : matchingResults.length ? matchingResults.map((person) => {
              const incoming = person.friendship_status === 'pending' && person.requested_by !== currentUserId;
              const label = person.friendship_status === 'accepted' ? 'Friends' : incoming ? 'Accept' : person.friendship_status === 'pending' ? 'Requested' : 'Add';
              return (
                <PersonRow
                  actionDisabled={searching || person.friendship_status === 'accepted' || (person.friendship_status === 'pending' && !incoming)}
                  actionLabel={label}
                  avatarUrl={person.avatar_url}
                  handle={person.handle}
                  key={person.profile_id}
                  loading={workingId === person.profile_id}
                  name={person.display_name}
                  onActionPress={() => void add(person)}
                  onProfilePress={() => navigation.push('Profile', { profileId: person.profile_id })}
                />
              );
            }) : searching ? null : searchError ? <Pressable accessibilityRole="button" onPress={() => setSearchAttempt((current) => current + 1)} style={styles.searchRetry}><Text style={styles.emptyText}>Couldn’t search. Tap to retry.</Text></Pressable> : <Text style={styles.emptyText}>No matching profiles.</Text>}
        </PeopleSearchPanel> : null}

        {requests.length ? (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>FRIEND REQUESTS</Text>
            {requests.map((request) => (
              <View key={request.friendship_id} style={styles.requestRow}>
                <PersonIdentity avatarUrl={request.avatar_url} handle={request.handle} name={request.display_name} onPress={() => navigation.push('Profile', { profileId: request.profile_id })} />
                <IconButton accessibilityLabel={`Decline ${request.display_name}`} color={colors.muted} name="close" onPress={() => void answer(request, false)} size={17} style={styles.smallAction} />
                <WigglePressable accessibilityLabel={`Accept ${request.display_name}`} onPress={() => void answer(request, true)} style={styles.acceptAction}>
                  {workingId === request.profile_id ? <ActivityIndicator color={colors.inverse} size="small" /> : <WiggleIcon color={colors.inverse} name="checkmark" size={18} />}
                </WigglePressable>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.section}>
          <View style={styles.friendsHeading}><Text style={styles.sectionLabel}>{viewedProfileId ? 'FRIENDS' : 'YOUR FRIENDS'}</Text><Text style={styles.count}>{viewedProfileId ? publicFriends.length : friends.length}</Text></View>
          {loading ? <ActivityIndicator color={colors.ink} style={styles.loader} /> : viewedProfileId ? publicFriends.length ? publicFriends.map((friend) => <PersonRow key={friend.item_id ?? friend.profile_id} avatarUrl={friend.avatar_url} handle={friend.handle ?? ''} name={friend.title} onProfilePress={() => { if (friend.profile_id) navigation.push('Profile', { profileId: friend.profile_id }); }} />) : <Text style={styles.emptyText}>No friends to show.</Text> : friends.length ? friends.map((friend) => (
            <PersonRow
              avatarUrl={friend.avatar_url}
              handle={friend.handle}
              key={friend.profile_id}
              name={friend.display_name}
              onProfilePress={() => navigation.push('Profile', { profileId: friend.profile_id })}
            />
          )) : <Text style={styles.emptyText}>Add a friend and they will appear here.</Text>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function PersonIdentity({ avatarUrl, detail, handle, meta, name, onPress }: { avatarUrl: string | null; detail?: string | null; handle: string; meta?: string; name: string; onPress?: () => void }) {
  const content = <>
      <ProfileAvatar name={name} uri={avatarUrl} inverse />
      <View style={styles.personCopy}><Text numberOfLines={1} style={styles.personName}>{name}</Text>{handle ? <Text numberOfLines={1} style={styles.handle}>@{handle}</Text> : null}{meta ? <Text style={styles.personMeta}>{meta}</Text> : null}{detail ? <Text numberOfLines={2} style={styles.personDetail}>{detail}</Text> : null}</View>
    </>;
  return onPress
    ? <Pressable accessibilityLabel={`View ${handle ? `@${handle}` : name}'s profile`} onPress={onPress} style={({ pressed }) => [styles.identity, pressed && styles.identityPressed]}>{content}</Pressable>
    : <View style={styles.identity}>{content}</View>;
}

function PersonRow({ actionDisabled, actionLabel, avatarUrl, detail, handle, loading, meta, name, onActionPress, onProfilePress }: {
  actionDisabled?: boolean;
  actionLabel?: string;
  avatarUrl: string | null;
  detail?: string | null;
  handle: string;
  loading?: boolean;
  name: string;
  meta?: string;
  onActionPress?: () => void;
  onProfilePress?: () => void;
}) {
  return (
    <View style={styles.personRow}>
      <PersonIdentity avatarUrl={avatarUrl} detail={detail} handle={handle} meta={meta} name={name} onPress={onProfilePress} />
      {actionLabel ? (
        <Pressable disabled={actionDisabled || loading} onPress={onActionPress} style={[styles.addAction, (actionDisabled || loading) && styles.actionDisabled]}>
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
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 39, lineHeight: 48, letterSpacing: -1.8 },
  intro: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, maxWidth: 310, marginTop: 10 },
  searchBox: { height: 58, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchInput: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 13 },
  searchRetry: { minHeight: 54, justifyContent: 'center' },
  section: { marginTop: 29 },
  sectionLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.25 },
  friendsHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  count: { color: colors.faint, fontFamily: fonts.medium, fontSize: 11 },
  personRow: { minHeight: 78, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  requestRow: { minHeight: 70, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: 7 },
  identity: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  identityPressed: { opacity: .55 },
  avatar: { width: 40, height: 40, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  personCopy: { flex: 1, marginLeft: 12 },
  personName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  handle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 2 },
  personMeta: { color: colors.ink, fontFamily: fonts.medium, fontSize: 9, letterSpacing: .2, marginTop: 4 },
  personDetail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, lineHeight: 15, marginTop: 4, paddingRight: 8 },
  addAction: { minWidth: 72, height: 36, borderRadius: 13, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  addActionText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 10 },
  addActionTextDisabled: { color: colors.muted },
  actionDisabled: { backgroundColor: colors.surface },
  smallAction: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  acceptAction: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  emptyText: { color: colors.faint, fontFamily: fonts.regular, fontSize: 11, paddingVertical: 18 },
  loader: { marginTop: 20 },
});
