import { MotionSurface } from '../components/MotionSurface';
import { SmoothModal as Modal } from '../components/SmoothModal';
import { isVerifiedMember, VERIFIED_BADGE_SIZE } from '../components/VerifiedBadge';
import { EliteCelebration, VerifiedCelebration } from '../components/VerifiedCelebration';
import { FlagImage, NAME_MARK_GAP, ProfileFlag } from '../components/ProfileFlag';
import { LiquidSwitch } from '../components/CoffeeMenu';
import { FLAG_RATIOS } from '../lib/flagAssets';
import { COUNTRIES, deviceCountry, rememberMyFlag, rememberMyPlatinumBadge, seedProfileFlag, usePlatinumBadge } from '../lib/flags';
import { rememberPlatinumBadge, usePlatinum } from '../lib/platinum';
import { PlatinumBadgeReveal } from '../components/PlatinumBadge';
import { ProfileFooter } from '../components/ProfileFooter';
import { RiseIn } from '../components/RiseIn';
import { SmoothReveal, useProgressFill, VerifiedBadgeReveal } from '../components/ProfileReveal';
import { ELITE, EliteBadge, EliteDiamond, EliteSheen } from '../components/EliteStatus';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { ProfileFriendButton } from '../components/ProfileFriendButton';
import { AppAlert as Alert } from '../lib/dialogs';
import { goBackSafely, goHomeSafely, pushProfile } from '../navigation/actions';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CountUp } from '../components/CountUp';
import { AVATAR_TEMPLATES, avatarTemplateUri } from '../lib/avatarTemplates';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, { Easing as ReEasing, FadeIn, FadeInDown, FadeOut, LinearTransition, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Entrance, IconButton, SpringPressable, WiggleIcon, WigglePressable } from '../components/Motion';
import { getMyProfile, getProfile, isGuestAccount, isHandleAvailable, isValidHandle, normalizeHandle, uploadProfilePhoto, type Profile } from '../lib/profile';
import { getProfileActivity, getProfileStats, PROFILE_ACTIVITY_PAGE_SIZE, type ProfileActivityKind, type PublicProfileActivity } from '../lib/profile';
import { getProfileDivision, type ProfileDivision } from '../lib/drinks';
import { divisionFromServes } from '../lib/rank';
import { errorSays, errorText } from '../lib/errors';
import { unregisterPushNotifications } from '../lib/notifications';
import { supabase } from '../lib/supabase';
import { stopMusicShare } from '../lib/eventMusic';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Profile'>;

export function ProfileScreen({ navigation, route }: Props) {
  const viewedProfileId = route.params?.profileId ?? null;
  const isOwnProfile = viewedProfileId === null;
  const [profile, setProfile] = useState<Profile | null>(null);
  // Your own Platinum membership (for the badge switch and the footer), and whether this profile shows the badge.
  const { platinum } = usePlatinum();
  const platinumBadge = usePlatinumBadge(profile?.id ?? null);
  const [eventCount, setEventCount] = useState(0);
  const [drinkCount, setDrinkCount] = useState(0);
  const [pouredCount, setPouredCount] = useState(0);
  const [friendCount, setFriendCount] = useState(0);
  const [division, setDivision] = useState<ProfileDivision | null>(null);
  const [statsLoaded, setStatsLoaded] = useState(false);
  const [isGuest, setIsGuest] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState(false);
  const editingRef = useRef(false);
  editingRef.current = editing;
  // Edit-mode animations only once edit mode has actually been toggled, so opening the profile doesn't animate twice.
  const editMotion = useRef(false);
  const toggleEditing = (next: boolean) => { editMotion.current = true; setEditing(next); };
  const [avatarDraft, setAvatarDraft] = useState<string | null>(null);
  const [statsReplay, setStatsReplay] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [showFlag, setShowFlag] = useState(false);
  const [country, setCountry] = useState(deviceCountry());
  const [showPlatinumBadge, setShowPlatinumBadge] = useState(true);
  const [activeStat, setActiveStat] = useState<ProfileActivityKind | null>(null);
  const [activity, setActivity] = useState<PublicProfileActivity[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityLoadingMore, setActivityLoadingMore] = useState(false);
  const [activityHasMore, setActivityHasMore] = useState(false);
  const [activityMoreError, setActivityMoreError] = useState(false);
  const [activityError, setActivityError] = useState(false);
  const activityCache = useRef(new Map<ProfileActivityKind, { rows: PublicProfileActivity[]; hasMore: boolean }>());
  const activityRowsRef = useRef<PublicProfileActivity[]>([]);
  const activityLoadingMoreRef = useRef(false);
  const activityVersion = useRef(0);
  const loadVersion = useRef(0);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    activityCache.current.clear();
    // Keep the last stats while refreshing (this screen only ever shows one person), so the
    // verified tick and the name row never blink out and shift on reload.
    // The division card also stays put while refreshing; clearing it made the card collapse and
    // glide back open every time the page regained focus.
    setLoadError(null);
    try {
      const [{ profile: nextProfile, error }, guest] = await withTimeout(Promise.all([
        viewedProfileId ? getProfile(viewedProfileId) : getMyProfile(),
        isOwnProfile ? isGuestAccount().catch(() => false) : Promise.resolve(false),
      ]), PROFILE_LOAD_TIMEOUT_MS, 'The profile request timed out.');
      if (version !== loadVersion.current) return;
      if (error) throw error;
      if (!nextProfile) throw new Error('Profile not found.');

      setProfile(nextProfile);
      setIsGuest(guest);
      const flagged = nextProfile as Profile & { show_flag?: boolean; country_code?: string | null };
      // A refocus (back from Friends/Events) or pull-to-refresh mid-edit must not wipe the unsaved drafts.
      if (!editingRef.current) {
        setAvatarDraft(nextProfile.avatar_url);
        setName(nextProfile?.display_name ?? '');
        setHandle(nextProfile?.handle ?? '');
        setBio(nextProfile?.bio ?? '');
        setLocation(nextProfile.location ?? '');
        setShowFlag(flagged.show_flag === true);
        setCountry(flagged.country_code ?? deviceCountry());
        setShowPlatinumBadge((nextProfile as Profile & { show_platinum_badge?: boolean }).show_platinum_badge !== false);
      }
      if (typeof flagged.show_flag === 'boolean') seedProfileFlag(nextProfile.id, flagged.show_flag, flagged.country_code);
      // Identity is the page. Decorative counts must never keep it behind a spinner.
      setLoading(false);
      setRefreshing(false);

      if (supabase && nextProfile) {
        // Counts and ranking arrive after the profile is visible. Each branch resolves to a safe
        // fallback, and the version guard prevents an old profile request overwriting a new one.
        const [statsResult, divisionResult] = await withTimeout(Promise.allSettled([
          getProfileStats(nextProfile.id),
          getProfileDivision(nextProfile.id),
        ]), PROFILE_LOAD_TIMEOUT_MS, 'Profile statistics could not be refreshed.');
        if (version !== loadVersion.current) return;
        if (statsResult.status === 'fulfilled') {
          setEventCount(statsResult.value.events);
          setFriendCount(statsResult.value.friends);
          setDrinkCount(statsResult.value.drinks);
          setPouredCount(statsResult.value.pours);
          setStatsLoaded(true);
        }
        if (divisionResult.status === 'fulfilled') setDivision(divisionResult.value);
        if (statsResult.status === 'rejected') setLoadError('Profile statistics could not be refreshed.');
      }
    } catch (error) {
      if (version !== loadVersion.current) return;
      setLoadError(errorText(error, 'Check your connection and try again.'));
    } finally {
      if (version === loadVersion.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [isOwnProfile, viewedProfileId]);

  // Name icons (diamond, tick, flag) wait until the page has finished sliding in, then roll in.
  // They replay every time the page is opened and on pull-to-refresh. 0 means "not yet".
  const revealCount = useRef(0);
  const [badgeReveal, setBadgeReveal] = useState(0);
  // If stats are slow, show the name anyway after a moment rather than leaving a gap.
  const [nameFallback, setNameFallback] = useState(false);
  useEffect(() => {
    if (!profile?.id) return;
    const timer = setTimeout(() => setNameFallback(true), 1800);
    return () => clearTimeout(timer);
  }, [profile?.id]);
  const replayBadges = useCallback(() => { revealCount.current += 1; setBadgeReveal(revealCount.current); }, []);

  // The count-up and badge roll play when the page opens (and on pull-to-refresh). Coming back to
  // it from Settings or Friends only refreshes the data quietly, so nothing replays or blinks.
  const focusedOnce = useRef(false);
  useFocusEffect(useCallback(() => {
    // Opened from a search or a comment box: the keyboard that screen left open goes away with it.
    Keyboard.dismiss();
    let reveal: ReturnType<typeof setTimeout> | undefined;
    if (!focusedOnce.current) {
      focusedOnce.current = true;
      setStatsReplay((value) => value + 1);
      setBadgeReveal(0);
      reveal = setTimeout(replayBadges, 420);
    }
    void load();
    return () => { if (reveal) clearTimeout(reveal); loadVersion.current += 1; };
  }, [load, replayBadges]));

  // Everything under the stats arrives as one: it waits, already laid out but unseen, until the page has landed and
  // its numbers, rank and cards are all in, then rises in a single cascade. Once shown it stays shown.
  const [referralsReady, setReferralsReady] = useState(false);
  const [waitedEnough, setWaitedEnough] = useState(false);
  const [detailsShown, setDetailsShown] = useState(false);
  const cardsReady = !isOwnProfile || (platinum !== null && (platinum.active || isGuest || referralsReady));
  const detailsReady = Boolean(profile) && (waitedEnough || loadError !== null || (badgeReveal > 0 && statsLoaded && cardsReady));
  useEffect(() => { if (detailsReady) setDetailsShown(true); }, [detailsReady]);
  // On a slow connection, show what there is rather than leave the space empty.
  useEffect(() => {
    if (!profile?.id) return;
    const timer = setTimeout(() => setWaitedEnough(true), 1600);
    return () => clearTimeout(timer);
  }, [profile?.id]);

  // Only an active Platinum member can choose to show the badge; the server checks membership too.
  const canShowPlatinumBadge = isOwnProfile && platinum?.active === true;

  const save = async () => {
    const cleanName = name.trim();
    const cleanHandle = normalizeHandle(handle);
    if (!cleanName || !isValidHandle(cleanHandle)) {
      Alert.alert('Check your profile', 'Use a display name and a 3–20 character handle containing letters, numbers, or underscores.');
      return;
    }
    if (!supabase || !profile || savingRef.current) return;

    // A quick double tap must not run the handle check and the update twice.
    savingRef.current = true;
    setSaving(true);
    try {
      if (!(await isHandleAvailable(cleanHandle, profile.id))) {
        Alert.alert('Handle unavailable', `@${cleanHandle} has already been claimed.`);
        return;
      }
      const { data, error } = await supabase
        .from('profiles')
        // Only send the avatar when it was changed here, so a stale draft never overwrites a
        // Google photo the server imported after this screen loaded.
        .update({ display_name: cleanName, handle: cleanHandle, ...(avatarDraft !== profile.avatar_url ? { avatar_url: avatarDraft } : {}), bio: bio.trim() || null, location: location.trim() || null, show_flag: showFlag, country_code: country, ...(canShowPlatinumBadge ? { show_platinum_badge: showPlatinumBadge } : {}), updated_at: new Date().toISOString() })
        .eq('id', profile.id)
        .select()
        .single();
      if (error) throw error;
      setProfile(data as Profile);
      rememberMyFlag(profile.id, showFlag, country);
      if (canShowPlatinumBadge) { rememberMyPlatinumBadge(profile.id, showPlatinumBadge); rememberPlatinumBadge(showPlatinumBadge); }
      toggleEditing(false);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      Alert.alert('Unable to save', errorSays(error, 'unique')
        ? 'That handle was just claimed. Choose another one.'
        : errorText(error, 'Your profile could not be saved. Try again.'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const signOut = async (skipUnregister = false) => {
    try {
      // Offline, the phone's push token would stay linked to this account and its pushes (DMs too) keep arriving.
      if (!skipUnregister && !(await unregisterPushNotifications())) {
        Alert.alert('Notifications still linked', 'This phone could not be unlinked from your notifications, so they may keep arriving after you log out. Check your connection and try again.', [
          { text: 'Log out anyway', style: 'destructive', onPress: () => void signOut(true) },
          { text: 'Try again', onPress: () => void signOut() },
        ]);
        return;
      }
      // Take the music player off the event while still signed in (afterwards the row can't be removed).
      await withTimeout(stopMusicShare(), 4_000, 'Music share timed out.').catch(() => undefined);
      const { error } = await withTimeout(supabase?.auth.signOut({ scope: 'local' }) ?? Promise.resolve({ error: null }), 15_000, 'Logout timed out. Please try again.');
      if (error) throw error;
    } catch (error) { Alert.alert('Could not log out', errorText(error)); }
  };

  const logout = () => {
    // A guest account has no email to sign back in with, so logging out really is the end of it.
    if (isGuest) {
      Alert.alert('Log out for good?', 'You joined as a guest, so there is no way back into this account. Your events and drinks go with it.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Log out anyway', style: 'destructive', onPress: () => void signOut() },
      ]);
      return;
    }
    Alert.alert('Log out?', 'You can sign back in at any time.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: () => void signOut() },
    ]);
  };

  const changeProfilePhoto = async () => {
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: .82,
      });
    } catch {
      Alert.alert('Photo not updated', 'Your photos could not be opened. Try again.');
      return;
    }
    if (result.canceled || !result.assets[0]?.uri) return;

    setUploadingAvatar(true);
    try {
      const nextProfile = await uploadProfilePhoto(result.assets[0].uri);
      setProfile(nextProfile);
      setAvatarDraft(nextProfile.avatar_url);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Alert.alert('Photo not updated', 'Your profile photo could not be uploaded. Try again.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const openStat = async (kind: ProfileActivityKind) => {
    if (!profile) return;
    if (kind === 'friends') {
      // Someone else's list is pushed: `navigate` jumped back to a Friends screen already in the stack (e.g. your own
      // list you came from) and swapped its contents, so Back then skipped past it.
      if (isOwnProfile) navigation.navigate('Friends');
      else navigation.push('Friends', { profileId: profile.id, displayName: profile.display_name });
      return;
    }
    const version = ++activityVersion.current;
    void Haptics.selectionAsync();
    setActiveStat(kind);
    setActivityError(false);
    setActivityMoreError(false);
    activityLoadingMoreRef.current = false;
    setActivityLoadingMore(false);
    const cached = activityCache.current.get(kind);
    if (cached) {
      activityRowsRef.current = cached.rows;
      setActivity(cached.rows);
      setActivityHasMore(cached.hasMore);
      setActivityLoading(false);
      return;
    }
    activityRowsRef.current = [];
    setActivity([]);
    setActivityHasMore(false);
    setActivityLoading(true);
    try {
      const rows = await getProfileActivity(profile.id, kind, 0);
      if (version !== activityVersion.current) return;
      const hasMore = rows.length === PROFILE_ACTIVITY_PAGE_SIZE;
      activityCache.current.set(kind, { rows, hasMore });
      activityRowsRef.current = rows;
      setActivity(rows);
      setActivityHasMore(hasMore);
    } catch {
      if (version !== activityVersion.current) return;
      setActivityError(true);
    } finally {
      if (version === activityVersion.current) setActivityLoading(false);
    }
  };

  const loadMoreActivity = async (retry = false) => {
    if (!profile || !activeStat || activityLoading || !activityHasMore || activityLoadingMoreRef.current || (activityMoreError && !retry)) return;
    const version = activityVersion.current;
    const kind = activeStat;
    activityLoadingMoreRef.current = true;
    setActivityLoadingMore(true);
    setActivityMoreError(false);
    try {
      const next = await getProfileActivity(profile.id, kind, activityRowsRef.current.length);
      if (version !== activityVersion.current) return;
      const rows = [...activityRowsRef.current, ...next];
      const hasMore = next.length === PROFILE_ACTIVITY_PAGE_SIZE;
      activityCache.current.set(kind, { rows, hasMore });
      activityRowsRef.current = rows;
      setActivity(rows);
      setActivityHasMore(hasMore);
    } catch {
      if (version === activityVersion.current) setActivityMoreError(true);
    } finally {
      if (version === activityVersion.current) {
        activityLoadingMoreRef.current = false;
        setActivityLoadingMore(false);
      }
    }
  };

  if (loading) {
    return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;
  }

  if (!profile) {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
        <View style={styles.errorHeader}>
          <IconButton accessibilityLabel="Go back" color={colors.ink} hitSlop={12} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerButton} />
        </View>
        <View style={styles.errorState}>
          <View style={styles.errorIcon}><WiggleIcon color={colors.inverse} name="person-outline" size={24} /></View>
          <Text accessibilityRole="header" style={styles.errorTitle}>Profile unavailable.</Text>
          <Text style={styles.errorMessage}>{loadError ?? 'Check your connection and try again.'}</Text>
          <SpringPressable onPress={() => { setLoading(true); void load(); }} style={styles.retryButton}>
            <Text style={styles.retryText}>Try again</Text>
          </SpringPressable>
        </View>
      </SafeAreaView>
    );
  }

  const initial = (profile?.display_name || 'D').charAt(0).toUpperCase();
  const verified = statsLoaded && isVerifiedMember(eventCount, friendCount);
  const displayName = profile?.display_name || 'Your profile';
  const visibleDivision = division ?? (statsLoaded ? divisionFromServes(profile.id, pouredCount, profile.is_elite) : null);
  const hasEliteRank = profile.is_elite || visibleDivision?.division_name === 'Elite';
  // The Platinum badge replaces the elite diamond beside names; the server only reports it for active members.
  const showPlatinum = platinumBadge;
  // The name and its icons appear together once the tick is known, so nothing shifts afterwards.
  const nameReady = statsLoaded || nameFallback;
  const flagProfile = profile as Profile & { show_flag?: boolean; country_code?: string | null };
  const flagCode = flagProfile.show_flag && flagProfile.country_code ? flagProfile.country_code : null;
  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        {/* One reveal from the spinner: a rise if the profile came in with the push, a still fade if not. */}
        <Entrance distance={10} style={styles.flex}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.ink} onRefresh={() => { setRefreshing(true); replayBadges(); void load(); }} />}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <View style={styles.headerLeading}>
              <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerLeadingButton} />
            </View>
            <Text style={styles.wordmark}>PROFILE</Text>
            {isOwnProfile ? <View style={styles.headerActions}>
              {!editing ? <Reanimated.View entering={editMotion.current ? EDIT_FADE_IN : undefined} exiting={editMotion.current ? EDIT_FADE_OUT : undefined}><IconButton accessibilityLabel="Open settings" color={colors.ink} hitSlop={10} name="settings-outline" onPress={() => navigation.navigate('Settings')} size={20} style={styles.headerActionButton} /></Reanimated.View> : null}
              <Pressable accessibilityLabel={editing ? 'Cancel editing' : 'Edit profile'} hitSlop={12} onPress={() => {
                if (editing && profile) {
                  // Cancel: put every field back to what's saved.
                  const saved = profile as Profile & { show_flag?: boolean; country_code?: string | null };
                  setName(saved.display_name ?? ''); setHandle(saved.handle ?? ''); setBio(saved.bio ?? ''); setLocation(saved.location ?? '');
                  setAvatarDraft(saved.avatar_url); setShowFlag(saved.show_flag === true); setCountry(saved.country_code ?? deviceCountry());
                  setShowPlatinumBadge((saved as Profile & { show_platinum_badge?: boolean }).show_platinum_badge !== false);
                }
                toggleEditing(!editing);
              }} style={({ pressed }) => [styles.headerActionButton, pressed && styles.pressed]}>
                <WiggleIcon color={colors.ink} name={editing ? 'close' : 'create-outline'} size={20} />
              </Pressable>
            </View> : <View style={[styles.headerActions, styles.headerActionsOther]}>
              <IconButton accessibilityLabel="Go home" color={colors.ink} name="home-outline" onPress={() => goHomeSafely(navigation)} size={20} style={styles.headerLeadingButton} />
            </View>}
          </View>

          <Reanimated.View layout={editMotion.current ? EDIT_LAYOUT : undefined} style={styles.identity}>
            <Pressable
              accessibilityLabel={editing ? 'Change profile photo' : `${profile?.display_name ?? 'Member'} profile photo`}
              disabled={!isOwnProfile || !editing || uploadingAvatar}
              onPress={() => void changeProfilePhoto()}
              style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}
            >
              <ProfileAvatar name={profile?.display_name} uri={editing ? avatarDraft : profile?.avatar_url} size={92} />
              {editing ? (
                <Reanimated.View entering={editMotion.current ? EDIT_FADE_IN : undefined} exiting={editMotion.current ? EDIT_FADE_OUT : undefined} style={styles.avatarEditOverlay}>
                  {uploadingAvatar ? <ActivityIndicator color={colors.inverse} size="small" /> : <WiggleIcon color={colors.inverse} name="camera" size={20} />}
                </Reanimated.View>
              ) : null}
            </Pressable>
            {editing ? (
              <Reanimated.View key="edit" entering={editMotion.current ? EDIT_ENTER : undefined} exiting={editMotion.current ? EDIT_FADE_OUT : undefined} style={styles.editFields}>
                <View accessibilityLabel="Choose a profile avatar" style={{ flexDirection: 'row', alignSelf: 'center', gap: 6, marginBottom: 12 }}>
                  {AVATAR_TEMPLATES.map((avatar) => <Pressable key={avatar.key} accessibilityRole="button" accessibilityLabel={`${avatar.name} avatar`} accessibilityState={{ selected: avatarDraft === avatarTemplateUri(avatar.key), disabled: saving || uploadingAvatar }} disabled={saving || uploadingAvatar} onPress={() => { setAvatarDraft(avatarTemplateUri(avatar.key)); void Haptics.selectionAsync(); }} style={{ padding: 3, borderRadius: 18, borderWidth: 1.5, borderColor: avatarDraft === avatarTemplateUri(avatar.key) ? colors.ink : 'transparent' }}><ProfileAvatar name={avatar.name} uri={avatarTemplateUri(avatar.key)} size={38} /></Pressable>)}
                </View>
                <TextInput onChangeText={setName} placeholder="Display name" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={styles.nameInput} value={name} />
                <View style={styles.handleInputRow}><Text style={styles.at}>@</Text><TextInput autoCapitalize="none" autoCorrect={false} maxLength={20} onChangeText={(value) => setHandle(normalizeHandle(value))} placeholder="handle" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={styles.handleInput} value={handle} /></View>
                <TextInput maxLength={160} multiline onChangeText={setBio} placeholder="A short bio" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={styles.bioInput} value={bio} />
                <TextInput accessibilityLabel="Location" maxLength={60} onChangeText={setLocation} placeholder="City / location" placeholderTextColor={colors.faint} style={styles.nameInput} value={location} />
                <View style={styles.flagSetting}>
                  <LiquidSwitch label="Show national flag" icon="flag-outline" value={showFlag} onChange={setShowFlag} />
                  {showFlag ? <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.flagChips}>
                    {[...(COUNTRIES.some((item) => item.code === deviceCountry()) ? [] : [{ code: deviceCountry(), name: deviceCountry() }]), ...COUNTRIES].map((item) => <Pressable key={item.code} accessibilityRole="radio" accessibilityLabel={item.name} accessibilityState={{ checked: country === item.code }} onPress={() => { setCountry(item.code); void Haptics.selectionAsync(); }}
                      style={[styles.flagChip, country === item.code && styles.flagChipOn]}>
                      <FlagImage code={item.code} height={13} />
                      <Text style={[styles.flagChipText, country === item.code && styles.flagChipTextOn]}>{item.name}</Text>
                    </Pressable>)}
                  </ScrollView> : null}
                </View>
                {canShowPlatinumBadge ? <View style={styles.flagSetting}>
                  <LiquidSwitch label="Show Platinum diamond beside name" icon="diamond-outline" value={showPlatinumBadge} onChange={setShowPlatinumBadge} />
                </View> : null}
                <SpringPressable disabled={saving} onPress={save} style={[styles.saveButton, saving && styles.pressed]}>
                  <Text style={styles.saveText}>{saving ? 'Saving' : 'Save profile'}</Text>
                  {saving ? <ActivityIndicator color={colors.inverse} size="small" /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={18} />}
                </SpringPressable>
              </Reanimated.View>
            ) : (
              <Reanimated.View key="view" entering={editMotion.current ? EDIT_ENTER : undefined} exiting={editMotion.current ? EDIT_FADE_OUT : undefined} style={styles.viewFields}>
                {/* Name and icons are centred together and fade in as one once the tick is known, so the
                    group never shifts after it appears. */}
                <FadeWhen visible={nameReady} style={styles.nameRow}>
                  {/* Mirrors the tick's width on the left so the name sits where it always has. */}
                  {verified ? <View style={styles.nameBadgeSpace} /> : null}
                  <Text accessibilityRole="header" accessibilityLabel={verified || showPlatinum ? [displayName, verified ? 'verified' : null, showPlatinum ? 'drink2 Platinum member' : null].filter(Boolean).join(', ') : undefined} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.name}>{displayName}</Text>
                  {verified ? <View key={`tick-${badgeReveal}`} style={[styles.nameBadgeSpace, styles.nameBadgeOffset, { height: VERIFIED_BADGE_SIZE }]}>{badgeReveal && nameReady ? <VerifiedBadgeReveal delay={60} /> : null}</View> : null}
                  {showPlatinum ? <View key={`plat-${badgeReveal}`} style={[styles.nameBadgeOffset, styles.nameDiamond, { width: VERIFIED_BADGE_SIZE, height: VERIFIED_BADGE_SIZE }, verified && styles.nameDiamondPaired]}>{badgeReveal && nameReady ? <PlatinumBadgeReveal size={VERIFIED_BADGE_SIZE} delay={verified ? 380 : 80} /> : null}</View> : null}
                  {flagCode ? <View key={`flag-${badgeReveal}`} style={[styles.nameBadgeOffset, { minWidth: Math.round(17 * (FLAG_RATIOS[flagCode] ?? 4 / 3)), height: 17 }]}>{badgeReveal && nameReady ? <ProfileFlag profileId={profile.id} code={flagCode} size={17} reveal hidePlatinum delay={showPlatinum ? (verified ? 540 : 260) : (verified ? 200 : 60)} /> : null}</View> : null}
                </FadeWhen>
                <Text style={styles.handle}>@{profile?.handle || 'choose_handle'}</Text>
                {!isOwnProfile ? <ProfileFriendButton profileId={profile.id} onSignIn={() => navigation.navigate('SignIn')} /> : null}
                {/* Known with the profile, it is simply there; only a rank learned later glides open. */}
                {profile.is_elite ? <View style={styles.eliteCenter}><EliteBadge /></View> : hasEliteRank ? <SmoothReveal style={styles.eliteReveal}><View style={styles.eliteCenter}><EliteBadge /></View></SmoothReveal> : null}
                {!!profile?.bio && <Text style={styles.bio}>{profile.bio}</Text>}
                {!!profile.location && <Text style={styles.bio}>{profile.location}</Text>}
                <Text style={styles.joined}>MEMBER SINCE {new Date(profile.created_at).toLocaleDateString('en-NZ', { month: 'short', year: 'numeric' }).toUpperCase()}</Text>
                <View style={styles.stats}>
                  <Stat label="EVENTS" replay={statsReplay} onPress={() => void openStat('events')} value={eventCount} />
                  <View style={styles.statRule} />
                  <Stat label="DRINKS" replay={statsReplay} onPress={() => void openStat('drinks')} value={drinkCount} />
                  <View style={styles.statRule} />
                  <Stat label="POURED" replay={statsReplay} onPress={() => void openStat('pours')} value={visibleDivision?.serves ?? pouredCount} />
                  <View style={styles.statRule} />
                  <Stat label="FRIENDS" replay={statsReplay} onPress={() => void openStat('friends')} value={friendCount} />
                </View>
              </Reanimated.View>
            )}
          </Reanimated.View>

          {loadError ? <SpringPressable onPress={() => void load()}><Text style={styles.errorMessage}>{loadError} Tap to retry.</Text></SpringPressable> : null}
          <Reanimated.View layout={editMotion.current ? EDIT_LAYOUT : undefined}>
          {/* Its room is kept while the rank is on its way, so nothing below ever moves for it. */}
          <View style={[styles.division, styles.divisionRoom]}>
            {visibleDivision ? <RiseIn shown={detailsShown}><DivisionCard division={visibleDivision} isElite={hasEliteRank} shown={detailsShown} /></RiseIn> : null}
          </View>

          <RiseIn order={1} shown={detailsShown} style={styles.menu}>
            {isOwnProfile ? <MenuRow label="Friends" onPress={() => navigation.navigate('Friends')} value={friendCount ? String(friendCount) : undefined} /> : null}
            <MenuRow label="Events" onPress={() => isOwnProfile ? navigation.navigate('EventHistory') : void openStat('events')} value={eventCount ? String(eventCount) : undefined} />
          </RiseIn>

          {isOwnProfile ? <ProfileFooter
            platinum={platinum}
            showReferrals={!isGuest}
            name={displayName}
            handle={profile.handle}
            memberId={profile.id}
            shown={detailsShown}
            order={2}
            onReferralsReady={() => setReferralsReady(true)}
            onPlatinum={() => navigation.navigate('Platinum')}
            onGuide={() => navigation.navigate('Guide')}
            onLogout={logout}
          /> : null}
          </Reanimated.View>
        </ScrollView>
        </Entrance>
        {isOwnProfile ? <VerifiedCelebration userId={profile.id} events={statsLoaded ? eventCount : null} friends={statsLoaded ? friendCount : null} /> : null}
      {isOwnProfile && statsLoaded ? <EliteCelebration userId={profile.id} elite={hasEliteRank} /> : null}
        <ProfileActivitySheet
          error={activityError}
          kind={activeStat}
          loading={activityLoading}
          loadingMore={activityLoadingMore}
          moreError={activityMoreError}
          onClose={() => { activityVersion.current += 1; setActiveStat(null); }}
          onLoadMore={() => void loadMoreActivity()}
          onRetryMore={() => void loadMoreActivity(true)}
          onOpenProfile={(profileId) => {
            activityVersion.current += 1;
            setActiveStat(null);
            pushProfile(navigation, profileId);
          }}
          rows={activity}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// Edit profile: the swapped block crossfades (out quickly, in with a small rise) and everything below glides to its
// new place instead of jumping. Layout animations follow the system's reduce-motion setting.
const EDIT_FADE_OUT = FadeOut.duration(120);
const EDIT_FADE_IN = FadeIn.duration(200);
const EDIT_ENTER = FadeInDown.duration(280).delay(90).withInitialValues({ transform: [{ translateY: 10 }] });
const EDIT_LAYOUT = LinearTransition.duration(280).easing(ReEasing.bezier(.2, 0, 0, 1));

function Stat({ label, onPress, value, replay }: { label: string; onPress: () => void; value: number; replay: number }) {
  return <Pressable accessibilityHint={`Opens the ${label.toLowerCase()} list`} accessibilityLabel={`${value} ${value === 1 ? label.toLowerCase().replace(/s$/, '') : label.toLowerCase()}`} accessibilityRole="button" hitSlop={5} onPress={onPress} style={({ pressed }) => [styles.stat, pressed && styles.statPressed]}><CountUp value={value} replay={replay} style={styles.statValue} /><Text style={styles.statLabel}>{label}</Text></Pressable>;
}

const ACTIVITY_TITLES: Record<ProfileActivityKind, string> = {
  events: 'Events', drinks: 'Drinks ordered', pours: 'Drinks poured', friends: 'Friends',
};

function ProfileActivitySheet({ error, kind, loading, loadingMore, moreError, onClose, onLoadMore, onOpenProfile, onRetryMore, rows }: {
  error: boolean;
  kind: ProfileActivityKind | null;
  loading: boolean;
  loadingMore: boolean;
  moreError: boolean;
  onClose: () => void;
  onLoadMore: () => void;
  onOpenProfile: (profileId: string) => void;
  onRetryMore: () => void;
  rows: PublicProfileActivity[];
}) {
  const insets = useSafeAreaInsets();
  const renderRow = ({ item: row }: { item: PublicProfileActivity }) => {
    const canOpen = row.activity_kind === 'friends' && Boolean(row.profile_id);
    return <Pressable disabled={!canOpen} onPress={() => row.profile_id && onOpenProfile(row.profile_id)} style={({ pressed }) => [styles.activityRow, pressed && styles.statPressed]}>
      {row.activity_kind === 'friends' ? <View style={styles.activityAvatar}><ProfileAvatar name={row.title} uri={row.avatar_url} size={36} /></View>
        : <View style={styles.activityIcon}><WiggleIcon color={colors.ink} name={row.activity_kind === 'events' ? 'calendar-outline' : row.activity_kind === 'pours' ? 'beer-outline' : 'wine-outline'} size={18} /></View>}
      <View style={styles.activityCopy}>
        <Text style={styles.activityName}>{row.title}</Text>
        <Text style={styles.activityMeta}>{[row.activity_kind === 'friends' ? `@${row.handle ?? ''}` : row.subtitle, row.activity_kind !== 'friends' && row.occurred_at ? new Date(row.occurred_at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' }) : null].filter(Boolean).join('  ·  ')}</Text>
      </View>
      {canOpen ? <WiggleIcon color={colors.faint} name="chevron-forward" size={16} /> : null}
    </Pressable>;
  };
  return <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible={kind !== null}>
    <View style={styles.activityBackdrop}>
      <Pressable accessibilityLabel="Close list" onPress={onClose} style={StyleSheet.absoluteFill} />
      <MotionSurface style={styles.activitySheet}>
        <View style={styles.activityGrip} />
        <View style={styles.activityHead}>
          <Text accessibilityRole="header" style={styles.activityTitle}>{kind ? ACTIVITY_TITLES[kind] : ''}</Text>
          <IconButton accessibilityLabel="Close list" color={colors.ink} name="close" onPress={onClose} size={19} style={styles.activityClose} />
        </View>
        {loading ? <View style={styles.activityState}><ActivityIndicator color={colors.ink} /></View>
          : error ? <View style={styles.activityState}><Text style={styles.activityEmpty}>This list could not be loaded. Close it and try again.</Text></View>
            : rows.length ? <FlatList keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
              data={rows}
              keyExtractor={(row, index) => `${row.activity_kind}-${row.item_id ?? index}`}
              ListFooterComponent={moreError
                ? <SpringPressable onPress={onRetryMore} style={styles.activityFooter}><Text style={styles.activityEmpty}>Could not load more. Tap to retry.</Text></SpringPressable>
                : loadingMore ? <ActivityIndicator color={colors.ink} style={styles.activityFooter} /> : undefined}
              nestedScrollEnabled
              onEndReached={onLoadMore}
              onEndReachedThreshold={.35}
              renderItem={renderRow}
              showsVerticalScrollIndicator
              style={styles.activityScroll}
            />
              : <View style={styles.activityState}><Text style={styles.activityEmpty}>Nothing here yet.</Text></View>}
      </MotionSurface>
    </View>
  </Modal>;
}

function MenuRow({ label, onPress, value }: { label: string; onPress: () => void; value?: string }) {
  return <WigglePressable onPress={onPress} style={styles.menuRow}>
    <View style={styles.menuCopy}><Text style={styles.menuLabel}>{label}</Text></View>
    {value ? <Text style={styles.menuValue}>{value}</Text> : null}
    <WiggleIcon color={colors.faint} name="chevron-forward" size={16} />
  </WigglePressable>;
}

const ELITE_SERVES = 1000;

function DivisionCard({ division, isElite, shown }: { division: ProfileDivision; isElite: boolean; shown: boolean }) {
  const previousAt = division.division_name === 'Mythic' ? 250 : division.division_name === 'Master' ? 100 : division.division_name === 'Champion' ? 50 : division.division_name === 'Pro' ? 25 : division.division_name === 'Apprentice' ? 10 : 0;
  const elite = isElite || division.division_name === 'Elite';
  const progress = elite ? 1 : Math.max(0, Math.min(1, (division.serves - previousAt) / Math.max(1, division.next_at - previousAt)));
  const fill = useProgressFill(!shown ? 0 : elite ? 1 : Math.max(.03, progress), 220);
  return <View>
    <View style={styles.divisionHead}>
      <View style={styles.divisionTitle}>
        {elite ? <EliteDiamond size={13} /> : null}
        <Text style={[styles.divisionName, elite && styles.divisionNameElite]}>{elite ? 'Elite' : division.division_name}</Text>
      </View>
      <Text style={[styles.divisionCount, elite && styles.divisionCountElite]}>{elite ? 'ELITE STATUS' : `${division.serves} / ${division.next_at}`}</Text>
    </View>
    <View style={[styles.progressTrack, elite && styles.progressTrackElite]}>
      <Reanimated.View style={[styles.progressFillFrame, fill]}>
        {elite ? <LinearGradient colors={['#9DB5D1', '#DCE7F2', '#B3C7DD', '#5E7FA6']} end={{ x: 1, y: 0 }} start={{ x: 0, y: 0 }} style={styles.progressFill} />
          : <View style={styles.progressFill} />}
      </Reanimated.View>
    </View>
  </View>;
}
/** Keeps its layout but stays invisible until `visible`, then fades in once. */
function FadeWhen({ visible, style, children }: { visible: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const opacity = useSharedValue(visible ? 1 : 0);
  useEffect(() => { opacity.value = withTiming(visible ? 1 : 0, { duration: visible ? 280 : 0, easing: ReEasing.out(ReEasing.cubic) }); }, [opacity, visible]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Reanimated.View style={[style, animated]}>{children}</Reanimated.View>;
}

const PROFILE_LOAD_TIMEOUT_MS = 10_000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

const styles = StyleSheet.create({
  flagSetting: { borderRadius: 17, backgroundColor: colors.surface, paddingHorizontal: 14 },
  flagChips: { gap: 8, paddingBottom: 12 },
  flagChip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 36, borderRadius: 999, backgroundColor: colors.canvas },
  flagChipOn: { backgroundColor: colors.ink },
  flagChipText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  flagChipTextOn: { color: colors.inverse },
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  screen: { flex: 1, backgroundColor: colors.canvas },
  errorHeader: { height: 56, paddingHorizontal: 20, justifyContent: 'center' },
  errorState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34, paddingBottom: 70 },
  errorIcon: { width: 54, height: 54, borderRadius: 19, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  errorTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 30, lineHeight: 42, letterSpacing: -1.2, marginTop: 20 },
  errorMessage: { maxWidth: 280, color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, textAlign: 'center', marginTop: 8 },
  retryButton: { minHeight: 52, borderRadius: 18, backgroundColor: colors.ink, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  retryText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 16, paddingBottom: 28 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 58, height: 36, alignItems: 'flex-start', justifyContent: 'center' },
  headerLeading: { flexDirection: 'row', alignItems: 'center', width: 88 },
  headerLeadingButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerActions: { width: 88, height: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 10 },
  headerActionsOther: { gap: 0 },
  // Your own header carries the guide button too; both sides widen together so PROFILE stays centred.
  headerSideOwn: { width: 104 },
  headerActionButton: { width: 28, height: 36, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 2.3 },
  identity: { alignItems: 'center', paddingTop: 36, paddingBottom: 8 },
  viewFields: { alignSelf: 'stretch', alignItems: 'center' },
  avatar: { width: 92, height: 92, borderRadius: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, marginBottom: 22, overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarEditOverlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000066' },
  avatarInitial: { color: colors.ink, fontFamily: fonts.regular, fontSize: 34, lineHeight: 47 },
  division: { marginTop: 34 }, divisionRoom: { minHeight: 36 },
  divisionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  divisionTitle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  divisionName: { color: colors.ink, fontFamily: fonts.medium, fontSize: 15, letterSpacing: -.4 },
  divisionNameElite: { color: '#3F5F86', fontFamily: fonts.semibold, letterSpacing: .4 },
  divisionCount: { color: colors.faint, fontFamily: fonts.medium, fontSize: 10 },
  divisionCountElite: { color: '#5E7FA6', fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.4 },
  progressTrack: { height: 2, borderRadius: 1, backgroundColor: colors.line, marginTop: 12, overflow: 'hidden' },
  progressTrackElite: { height: 4, borderRadius: 2, backgroundColor: '#E6EDF5' },
  progressFill: { height: '100%', backgroundColor: colors.ink },
  progressFillFrame: { height: '100%', overflow: 'hidden' },
  nameDiamond: { alignItems: 'center', justifyContent: 'center' },
  // The row's 6pt gap, less the shared tick-to-diamond gap, so the pair sits as tight here as everywhere else.
  nameDiamondPaired: { marginLeft: NAME_MARK_GAP - 6 },
  eliteReveal: { alignSelf: 'stretch' },
  eliteCenter: { alignItems: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, maxWidth: '100%', transform: [{ translateX: -1.5 }] },
  nameBadgeSpace: { width: VERIFIED_BADGE_SIZE },
  nameBadgeOffset: { transform: [{ translateY: 2 }] },
  name: { flexShrink: 1, color: colors.ink, fontFamily: fonts.regular, fontSize: 34, lineHeight: 47, letterSpacing: -1.6, textAlign: 'center' },
  handle: { color: colors.faint, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, marginTop: 4 },
  bio: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, textAlign: 'center', maxWidth: 280, marginTop: 14 },
  joined: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, lineHeight: 12, letterSpacing: 1.15, marginTop: 16 },
  editFields: { width: '100%', gap: 8 },
  nameInput: { color: colors.ink, fontFamily: fonts.medium, fontSize: 15, minHeight: 54, borderRadius: 17, paddingHorizontal: 16, backgroundColor: colors.surface },
  handleInputRow: { minHeight: 54, borderRadius: 17, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface },
  at: { color: colors.muted, fontFamily: fonts.medium, fontSize: 15 },
  handleInput: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 15, paddingHorizontal: 2 },
  bioInput: { minHeight: 70, color: colors.ink, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, borderRadius: 17, paddingHorizontal: 16, paddingVertical: 14, textAlignVertical: 'top', backgroundColor: colors.surface },
  saveButton: { minHeight: 56, borderRadius: 28, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.ink, marginTop: 3 },
  saveText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  stats: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', marginTop: 34, paddingVertical: 22, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.line },
  stat: { flex: 1, alignItems: 'center' },
  statPressed: { opacity: .5 },
  statRule: { width: 1, height: 28, backgroundColor: colors.line },
  statValue: { color: colors.ink, fontFamily: fonts.regular, fontSize: 28, lineHeight: 39, letterSpacing: -1.3 },
  statLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.3, marginTop: 8 },
  menu: { marginTop: 12 },
  menuRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center' },
  menuCopy: { flex: 1 },
  menuLabel: { color: colors.ink, fontFamily: fonts.medium, fontSize: 18, letterSpacing: -.6 },
  menuValue: { color: colors.faint, fontFamily: fonts.medium, fontSize: 15, marginRight: 12 },
  activityBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  // A long list: a full-width sheet joined to the bottom edge, unlike the app's shorter floating ones.
  activitySheet: { height: '78%', borderTopLeftRadius: 30, borderTopRightRadius: 30, overflow: 'hidden', backgroundColor: colors.canvas, paddingHorizontal: 22 },
  activityGrip: { width: 38, height: 4, borderRadius: 2, alignSelf: 'center', backgroundColor: colors.line, marginTop: 10 },
  activityHead: { minHeight: 76, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  activityTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 28, letterSpacing: -1.2 },
  activityClose: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  activityScroll: { flex: 1 },
  activityFooter: { paddingVertical: 24, alignItems: 'center' },
  activityRow: { minHeight: 68, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line },
  activityIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  activityAvatar: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  activityInitial: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 },
  activityCopy: { flex: 1, marginLeft: 12, marginRight: 8 },
  activityName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, letterSpacing: -.25 },
  activityMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9.5, marginTop: 4 },
  activityState: { minHeight: 200, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30 },
  activityEmpty: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, textAlign: 'center' },
  
  
  
  
  
  
  
  
  
  
  
  
  
  pressed: { opacity: .55 },
});
