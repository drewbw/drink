import { useCallback, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getMyProfile, isHandleAvailable, isValidHandle, normalizeHandle, uploadProfilePhoto, type Profile } from '../lib/profile';
import { getFriends } from '../lib/friends';
import { getProfileDivision, type ProfileDivision } from '../lib/drinks';
import { supabase } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Profile'>;

export function ProfileScreen({ navigation }: Props) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [eventCount, setEventCount] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [friendCount, setFriendCount] = useState(0);
  const [division, setDivision] = useState<ProfileDivision | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [bio, setBio] = useState('');

  const load = useCallback(async () => {
    const { profile: nextProfile } = await getMyProfile();
    setProfile(nextProfile);
    setName(nextProfile?.display_name ?? '');
    setHandle(nextProfile?.handle ?? '');
    setBio(nextProfile?.bio ?? '');

    if (supabase && nextProfile) {
      const [all, completed, friendList, nextDivision] = await Promise.all([
        supabase.from('events').select('id', { count: 'exact', head: true }).eq('owner_id', nextProfile.id),
        supabase.from('events').select('id', { count: 'exact', head: true }).eq('owner_id', nextProfile.id).eq('status', 'completed'),
        getFriends(),
        getProfileDivision(nextProfile.id),
      ]);
      setEventCount(all.count ?? 0);
      setCompletedCount(completed.count ?? 0);
      setFriendCount(friendList.length);
      setDivision(nextDivision);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const save = async () => {
    const cleanName = name.trim();
    const cleanHandle = normalizeHandle(handle);
    if (!cleanName || !isValidHandle(cleanHandle)) {
      Alert.alert('Check your profile', 'Use a display name and a 3–20 character handle containing letters, numbers, or underscores.');
      return;
    }
    if (!supabase || !profile) return;

    setSaving(true);
    try {
      if (!(await isHandleAvailable(cleanHandle, profile.id))) {
        Alert.alert('Handle unavailable', `@${cleanHandle} has already been claimed.`);
        return;
      }
      const { data, error } = await supabase
        .from('profiles')
        .update({ display_name: cleanName, handle: cleanHandle, bio: bio.trim() || null, updated_at: new Date().toISOString() })
        .eq('id', profile.id)
        .select()
        .single();
      if (error) throw error;
      setProfile(data as Profile);
      setEditing(false);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      const message = error instanceof Error && error.message.toLowerCase().includes('unique')
        ? 'That handle was just claimed. Choose another one.'
        : 'Your profile could not be saved. Try again.';
      Alert.alert('Unable to save', message);
    } finally {
      setSaving(false);
    }
  };

  const logout = () => {
    Alert.alert('Log out?', 'You can sign back in at any time.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: () => void supabase?.auth.signOut() },
    ]);
  };

  const changeProfilePhoto = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Photo access needed', 'Allow photo access to choose a profile picture.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: .82,
    });
    if (result.canceled || !result.assets[0]?.uri) return;

    setUploadingAvatar(true);
    try {
      const nextProfile = await uploadProfilePhoto(result.assets[0].uri);
      setProfile(nextProfile);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Alert.alert('Photo not updated', 'Your profile photo could not be uploaded. Try again.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  if (loading) {
    return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;
  }

  const initial = (profile?.display_name || 'D').charAt(0).toUpperCase();
  const joined = profile ? new Intl.DateTimeFormat('en-NZ', { month: 'long', year: 'numeric' }).format(new Date(profile.created_at)) : '';

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.ink} onRefresh={() => { setRefreshing(true); void load(); }} />}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <Pressable accessibilityLabel="Go back" hitSlop={12} onPress={() => navigation.goBack()} style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}>
              <Ionicons color={colors.ink} name="arrow-back" size={21} />
            </Pressable>
            <Text style={styles.wordmark}>PROFILE</Text>
            <Pressable accessibilityLabel={editing ? 'Cancel editing' : 'Edit profile'} hitSlop={12} onPress={() => setEditing((value) => !value)} style={({ pressed }) => [styles.headerButton, styles.headerButtonRight, pressed && styles.pressed]}>
              <Text style={styles.editText}>{editing ? 'Cancel' : 'Edit'}</Text>
            </Pressable>
          </View>

          <View style={styles.identity}>
            <Pressable
              accessibilityLabel={editing ? 'Change profile photo' : 'Profile photo'}
              disabled={!editing || uploadingAvatar}
              onPress={() => void changeProfilePhoto()}
              style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}
            >
              {profile?.avatar_url ? <Image source={{ uri: profile.avatar_url }} style={styles.avatarImage} /> : <Text style={styles.avatarInitial}>{initial}</Text>}
              {editing ? (
                <View style={styles.avatarEditOverlay}>
                  {uploadingAvatar ? <ActivityIndicator color={colors.inverse} size="small" /> : <Ionicons color={colors.inverse} name="camera" size={20} />}
                </View>
              ) : null}
            </Pressable>
            {editing ? (
              <View style={styles.editFields}>
                <TextInput onChangeText={setName} placeholder="Display name" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={styles.nameInput} value={name} />
                <View style={styles.handleInputRow}><Text style={styles.at}>@</Text><TextInput autoCapitalize="none" autoCorrect={false} maxLength={20} onChangeText={(value) => setHandle(normalizeHandle(value))} placeholder="handle" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={styles.handleInput} value={handle} /></View>
                <TextInput maxLength={160} multiline onChangeText={setBio} placeholder="A short bio" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={styles.bioInput} value={bio} />
                <Pressable disabled={saving} onPress={save} style={({ pressed }) => [styles.saveButton, (pressed || saving) && styles.pressed]}>
                  <Text style={styles.saveText}>{saving ? 'Saving' : 'Save profile'}</Text>
                  {saving ? <ActivityIndicator color={colors.inverse} size="small" /> : <Ionicons color={colors.inverse} name="arrow-forward" size={18} />}
                </Pressable>
              </View>
            ) : (
              <>
                <Text accessibilityRole="header" style={styles.name}>{profile?.display_name || 'Your profile'}</Text>
                <Text style={styles.handle}>@{profile?.handle || 'choose_handle'}</Text>
                {!!profile?.bio && <Text style={styles.bio}>{profile.bio}</Text>}
                <Text style={styles.joined}>MEMBER SINCE {joined.toUpperCase()}</Text>
              </>
            )}
          </View>

          {division ? <DivisionCard division={division} /> : null}

          <View style={styles.stats}>
            <Stat label="EVENTS" value={eventCount} />
            <View style={styles.statDivider} />
            <Stat label="COMPLETED" value={completedCount} />
            <View style={styles.statDivider} />
            <Stat label="UPCOMING" value={Math.max(0, eventCount - completedCount)} />
          </View>

          <Pressable onPress={() => navigation.navigate('Friends')} style={({ pressed }) => [styles.friendsButton, pressed && styles.pressed]}>
            <View style={styles.friendsIcon}><Ionicons color={colors.inverse} name="people-outline" size={19} /></View>
            <View style={styles.friendsCopy}><Text style={styles.friendsTitle}>Friends</Text><Text style={styles.friendsCaption}>View friends and add people</Text></View>
            <Text style={styles.friendsCount}>{friendCount}</Text>
            <Ionicons color={colors.muted} name="chevron-forward" size={17} />
          </Pressable>
          <Pressable onPress={() => navigation.navigate('EventHistory')} style={({ pressed }) => [styles.friendsButton, pressed && styles.pressed]}>
            <View style={styles.historyIcon}><Ionicons color={colors.ink} name="time-outline" size={18} /></View>
            <View style={styles.friendsCopy}><Text style={styles.friendsTitle}>Events</Text><Text style={styles.friendsCaption}>Upcoming and past events</Text></View>
            <Ionicons color={colors.muted} name="chevron-forward" size={17} />
          </Pressable>

          <Pressable onPress={logout} style={({ pressed }) => [styles.logout, pressed && styles.pressed]}>
            <Text style={styles.logoutText}>Log out</Text>
            <Ionicons color={colors.muted} name="log-out-outline" size={18} />
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return <View style={styles.stat}><Text style={styles.statValue}>{value.toString().padStart(2, '0')}</Text><Text style={styles.statLabel}>{label}</Text></View>;
}

function DivisionCard({ division }: { division: ProfileDivision }) {
  const previousAt = division.division_name === 'Headliner' ? 100 : division.division_name === 'Pour Pro' ? 50 : division.division_name === 'Mixer' ? 25 : division.division_name === 'Shaker' ? 10 : 0;
  const progress = division.division_name === 'Elite' ? 1 : Math.max(0, Math.min(1, (division.serves - previousAt) / Math.max(1, division.next_at - previousAt)));
  return <View style={styles.divisionRow}><Text style={styles.divisionLabel}>BARTENDER</Text><Text style={styles.divisionName}>{division.division_name}</Text><View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.max(4, progress * 100)}%` }]} /></View><Text style={styles.divisionCount}>{division.serves}</Text></View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 15, paddingBottom: 28 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 58, height: 36, alignItems: 'flex-start', justifyContent: 'center' },
  headerButtonRight: { alignItems: 'flex-end' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 2.3 },
  editText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  identity: { alignItems: 'center', paddingTop: 38, paddingBottom: 31 },
  avatar: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink, marginBottom: 20, overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarEditOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000066' },
  avatarInitial: { color: colors.inverse, fontFamily: fonts.regular, fontSize: 30, lineHeight: 40 },
  divisionRow: { height: 42, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center' }, divisionLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1 }, divisionName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, marginLeft: 9 }, progressTrack: { flex: 1, height: 2, borderRadius: 1, backgroundColor: colors.line, marginHorizontal: 12, overflow: 'hidden' }, progressFill: { height: '100%', backgroundColor: colors.ink }, divisionCount: { color: colors.muted, fontFamily: fonts.medium, fontSize: 8 },
  name: { color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 38, letterSpacing: -1.2 },
  handle: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, marginTop: 2 },
  bio: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, textAlign: 'center', maxWidth: 290, marginTop: 13 },
  joined: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, lineHeight: 12, letterSpacing: 1.15, marginTop: 17 },
  editFields: { width: '100%', gap: 9 },
  nameInput: { color: colors.ink, fontFamily: fonts.medium, fontSize: 15, height: 54, borderRadius: 17, paddingHorizontal: 17, backgroundColor: colors.surface },
  handleInputRow: { height: 54, borderRadius: 17, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface },
  at: { color: colors.muted, fontFamily: fonts.medium, fontSize: 15 },
  handleInput: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 15, paddingHorizontal: 2 },
  bioInput: { minHeight: 70, color: colors.ink, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, borderRadius: 17, paddingHorizontal: 17, paddingVertical: 14, textAlignVertical: 'top', backgroundColor: colors.surface },
  saveButton: { height: 56, borderRadius: 28, paddingHorizontal: 21, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.ink, marginTop: 3 },
  saveText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  stats: { height: 89, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center' },
  friendsButton: { minHeight: 76, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center' },
  friendsIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  historyIcon: { width: 42, height: 42, borderRadius: 14, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  friendsCopy: { flex: 1, marginLeft: 13 },
  friendsTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  friendsCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 2 },
  friendsCount: { color: colors.ink, fontFamily: fonts.medium, fontSize: 12, marginRight: 10 },
  stat: { flex: 1, alignItems: 'center' },
  statValue: { color: colors.ink, fontFamily: fonts.regular, fontSize: 23, lineHeight: 30, letterSpacing: -0.8 },
  statLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, lineHeight: 11, letterSpacing: 1, marginTop: 3 },
  statDivider: { width: 1, height: 30, backgroundColor: colors.line },
  eventsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 29, marginBottom: 10 },
  sectionLabel: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.3 },
  eventTotal: { color: colors.faint, fontFamily: fonts.medium, fontSize: 10 },
  emptyState: { minHeight: 78, borderRadius: 20, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface },
  emptyCopy: { paddingLeft: 14 },
  emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12, lineHeight: 17 },
  emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, lineHeight: 15, marginTop: 2 },
  eventRow: { minHeight: 70, borderBottomWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center' },
  eventDate: { width: 45 },
  eventDateText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: .5 },
  eventCopy: { flex: 1 },
  eventTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  eventStatus: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: .8, marginTop: 4 },
  logout: { height: 58, marginTop: 26, borderTopWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logoutText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12 },
  pressed: { opacity: .55 },
});
