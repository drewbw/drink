import { useCallback, useState } from 'react';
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

import { IconButton, SpringPressable, WiggleIcon, WigglePressable } from '../components/Motion';
import { getMyProfile, isGuestAccount, isHandleAvailable, isValidHandle, normalizeHandle, uploadProfilePhoto, type Profile } from '../lib/profile';
import { getFriends } from '../lib/friends';
import { getProfileDivision, type ProfileDivision } from '../lib/drinks';
import { errorSays, errorText } from '../lib/errors';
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
  const [isGuest, setIsGuest] = useState(false);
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
    setIsGuest(await isGuestAccount());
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
      Alert.alert('Unable to save', errorSays(error, 'unique')
        ? 'That handle was just claimed. Choose another one.'
        : errorText(error, 'Your profile could not be saved. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  const logout = () => {
    // A guest account has no email to sign back in with, so logging out really is the end of it.
    if (isGuest) {
      Alert.alert('Log out for good?', 'You joined as a guest, so there is no way back into this account. Your events and drinks go with it.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Log out anyway', style: 'destructive', onPress: () => void supabase?.auth.signOut() },
      ]);
      return;
    }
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
            <IconButton accessibilityLabel="Go back" color={colors.ink} hitSlop={12} name="arrow-back" onPress={() => navigation.goBack()} size={21} style={styles.headerButton} />
            <Text style={styles.wordmark}>PROFILE</Text>
            <Pressable accessibilityLabel={editing ? 'Cancel editing' : 'Edit profile'} hitSlop={12} onPress={() => setEditing((value) => !value)} style={({ pressed }) => [styles.headerButton, styles.headerButtonRight, pressed && styles.pressed]}>
              <WiggleIcon color={colors.ink} name={editing ? 'close' : 'create-outline'} size={20} />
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
                  {uploadingAvatar ? <ActivityIndicator color={colors.inverse} size="small" /> : <WiggleIcon color={colors.inverse} name="camera" size={20} />}
                </View>
              ) : null}
            </Pressable>
            {editing ? (
              <View style={styles.editFields}>
                <TextInput onChangeText={setName} placeholder="Display name" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={styles.nameInput} value={name} />
                <View style={styles.handleInputRow}><Text style={styles.at}>@</Text><TextInput autoCapitalize="none" autoCorrect={false} maxLength={20} onChangeText={(value) => setHandle(normalizeHandle(value))} placeholder="handle" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={styles.handleInput} value={handle} /></View>
                <TextInput maxLength={160} multiline onChangeText={setBio} placeholder="A short bio" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={styles.bioInput} value={bio} />
                <SpringPressable disabled={saving} onPress={save} style={[styles.saveButton, saving && styles.pressed]}>
                  <Text style={styles.saveText}>{saving ? 'Saving' : 'Save profile'}</Text>
                  {saving ? <ActivityIndicator color={colors.inverse} size="small" /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={18} />}
                </SpringPressable>
              </View>
            ) : (
              <>
                <Text accessibilityRole="header" style={styles.name}>{profile?.display_name || 'Your profile'}</Text>
                <Text style={styles.handle}>@{profile?.handle || 'choose_handle'}</Text>
                {!!profile?.bio && <Text style={styles.bio}>{profile.bio}</Text>}
                <View style={styles.stats}>
                  <Stat label="EVENTS" value={eventCount} />
                  <View style={styles.statRule} />
                  <Stat label="DONE" value={completedCount} />
                  <View style={styles.statRule} />
                  <Stat label="AHEAD" value={Math.max(0, eventCount - completedCount)} />
                </View>
              </>
            )}
          </View>

          {division ? <DivisionCard division={division} /> : null}

          <View style={styles.menu}>
            <MenuRow label="Friends" onPress={() => navigation.navigate('Friends')} value={friendCount ? String(friendCount) : undefined} />
            <MenuRow label="Events" onPress={() => navigation.navigate('EventHistory')} value={eventCount ? String(eventCount) : undefined} />
          </View>

          <WigglePressable onPress={logout} style={styles.logout}>
            <Text style={styles.logoutText}>Log out</Text>
          </WigglePressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return <View style={styles.stat}><Text style={styles.statValue}>{value.toString().padStart(2, '0')}</Text><Text style={styles.statLabel}>{label}</Text></View>;
}

function MenuRow({ label, onPress, value }: { label: string; onPress: () => void; value?: string }) {
  return <WigglePressable onPress={onPress} style={styles.menuRow}>
    <View style={styles.menuCopy}><Text style={styles.menuLabel}>{label}</Text></View>
    {value ? <Text style={styles.menuValue}>{value}</Text> : null}
    <WiggleIcon color={colors.faint} name="chevron-forward" size={16} />
  </WigglePressable>;
}

function DivisionCard({ division }: { division: ProfileDivision }) {
  const previousAt = division.division_name === 'Headliner' ? 100 : division.division_name === 'Pour Pro' ? 50 : division.division_name === 'Mixer' ? 25 : division.division_name === 'Shaker' ? 10 : 0;
  const progress = division.division_name === 'Elite' ? 1 : Math.max(0, Math.min(1, (division.serves - previousAt) / Math.max(1, division.next_at - previousAt)));
  return <View style={styles.division}>
    <View style={styles.divisionHead}>
      <Text style={styles.divisionName}>{division.division_name}</Text>
      <Text style={styles.divisionCount}>{division.division_name === 'Elite' ? `${division.serves} poured` : `${division.serves} / ${division.next_at}`}</Text>
    </View>
    <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.max(3, progress * 100)}%` }]} /></View>
  </View>;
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
  identity: { alignItems: 'center', paddingTop: 36, paddingBottom: 8 },
  avatar: { width: 92, height: 92, borderRadius: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, marginBottom: 22, overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarEditOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000066' },
  avatarInitial: { color: colors.ink, fontFamily: fonts.regular, fontSize: 34, lineHeight: 44 },
  division: { marginTop: 34 },
  divisionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  divisionName: { color: colors.ink, fontFamily: fonts.medium, fontSize: 15, letterSpacing: -.4 },
  divisionCount: { color: colors.faint, fontFamily: fonts.medium, fontSize: 10 },
  progressTrack: { height: 2, borderRadius: 1, backgroundColor: colors.line, marginTop: 12, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: colors.ink },
  divisionCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 10 },
  name: { color: colors.ink, fontFamily: fonts.regular, fontSize: 34, lineHeight: 42, letterSpacing: -1.6, textAlign: 'center' },
  handle: { color: colors.faint, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, marginTop: 4 },
  bio: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, textAlign: 'center', maxWidth: 280, marginTop: 14 },
  joined: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, lineHeight: 12, letterSpacing: 1.15, marginTop: 17 },
  editFields: { width: '100%', gap: 9 },
  nameInput: { color: colors.ink, fontFamily: fonts.medium, fontSize: 15, height: 54, borderRadius: 17, paddingHorizontal: 17, backgroundColor: colors.surface },
  handleInputRow: { height: 54, borderRadius: 17, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface },
  at: { color: colors.muted, fontFamily: fonts.medium, fontSize: 15 },
  handleInput: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 15, paddingHorizontal: 2 },
  bioInput: { minHeight: 70, color: colors.ink, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, borderRadius: 17, paddingHorizontal: 17, paddingVertical: 14, textAlignVertical: 'top', backgroundColor: colors.surface },
  saveButton: { height: 56, borderRadius: 28, paddingHorizontal: 21, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.ink, marginTop: 3 },
  saveText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  stats: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', marginTop: 34, paddingVertical: 22, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.line },
  stat: { flex: 1, alignItems: 'center' },
  statRule: { width: 1, height: 28, backgroundColor: colors.line },
  statValue: { color: colors.ink, fontFamily: fonts.regular, fontSize: 28, lineHeight: 34, letterSpacing: -1.3 },
  statLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.3, marginTop: 7 },
  menu: { marginTop: 12 },
  menuRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center' },
  menuCopy: { flex: 1 },
  menuLabel: { color: colors.ink, fontFamily: fonts.medium, fontSize: 18, letterSpacing: -.6 },
  menuValue: { color: colors.faint, fontFamily: fonts.medium, fontSize: 15, marginRight: 13 },
  
  
  
  
  
  
  
  
  
  
  
  
  
  logout: { height: 56, marginTop: 'auto', paddingTop: 22, alignItems: 'center', justifyContent: 'center' },
  logoutText: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 11 },
  pressed: { opacity: .55 },
});
