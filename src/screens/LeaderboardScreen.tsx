import { useCallback, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { ActivityIndicator, Animated, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewInstance, type ViewStyle } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { IconButton, SpringPressable } from '../components/Motion';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { PlatinumBadge } from '../components/PlatinumBadge';
import { ProfileFlag } from '../components/ProfileFlag';
import { ProfilePreviewSheet } from '../components/ProfilePreviewSheet';
import { ShareImageSheet } from '../components/ShareImageSheet';
import Svg, { Defs, LinearGradient as SvgLinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { PLATINUM_FALLBACK_PRICE, usePlatinum } from '../lib/platinum';
import { getVerifiedProfileIds } from '../lib/friends';
import { getBartenderLeaderboard, type LeaderboardBartender } from '../lib/leaderboard';
import { useReducedMotion } from '../lib/motionPreferences';
import { nativeMotionAvailable } from '../lib/nativeMotion';
import { getPreferences } from '../lib/preferences';
import { getSessionUser } from '../lib/supabase';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Leaderboard'>;

const Native = nativeMotionAvailable ? (require('react-native-reanimated') as typeof import('react-native-reanimated')) : null;

const PLINTH_HEIGHTS = [116, 86, 66] as const;
/** Bronze rises first, gold last, so the eye lands on #1. */
const RISE_DELAYS = [300, 170, 60] as const;

/** The shared image: drawn at POSTER_WIDTH and exported at 1080 x 1350 (a 4:5 post). */
const POSTER_WIDTH = 360;
const POSTER_EXPORT = { width: 1080, height: 1350 };

function formatCount(value: number) {
  try { return value.toLocaleString('en-US'); } catch { return String(value); }
}

export function LeaderboardScreen({ navigation }: Props) {
  const { platinum } = usePlatinum();
  const unlocked = platinum?.active === true;
  const [rows, setRows] = useState<LeaderboardBartender[]>([]);
  const [myId, setMyId] = useState<string | null>(null);
  const [verified, setVerified] = useState<Set<string>>(() => new Set());
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const mounted = useRef(true);
  const posterRef = useRef<ViewInstance>(null);
  const [sharing, setSharing] = useState(false);
  const [preview, setPreview] = useState<LeaderboardBartender | null>(null);
  useEffect(() => () => { mounted.current = false; }, []);

  const load = useCallback(async () => {
    try {
      const [leaders, session] = await Promise.all([
        getBartenderLeaderboard(),
        getSessionUser().catch(() => null),
      ]);
      if (!mounted.current) return;
      setRows(leaders);
      setMyId(session?.data.user?.id ?? null);
      setStatus('ready');
      if (leaders.length) {
        getVerifiedProfileIds(leaders.map((person) => ({ profile_id: person.profileId })))
          .then((ids) => { if (mounted.current) setVerified(ids); })
          .catch(() => undefined);
      }
    } catch {
      if (mounted.current) setStatus((current) => current === 'ready' ? current : 'error');
    } finally {
      if (mounted.current) setRefreshing(false);
    }
  }, []);

  // Platinum only: nothing is requested until membership is confirmed (the server enforces it too).
  useEffect(() => { if (unlocked) void load(); }, [load, unlocked]);

  const openProfile = useCallback((profileId: string) => {
    if (profileId === myId) navigation.push('Profile');
    else navigation.push('Profile', { profileId });
  }, [myId, navigation]);

  const retry = () => { setStatus('loading'); void load(); };

  const capturePoster = () => {
    if (!posterRef.current) throw new Error('Poster not ready');
    return captureRef(posterRef, { format: 'png', quality: 1, result: 'tmpfile', ...POSTER_EXPORT });
  };
  const canShare = unlocked && status === 'ready' && rows.length > 0;
  const podium = rows.slice(0, 3);
  const standings = rows.slice(3);
  const podiumOrder = [1, 0, 2].map((tier) => ({ person: podium[tier] ?? null, tier }));

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      {/* The share image stays rendered (so its avatars are loaded) underneath the page, which covers it. */}
      {canShare ? <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.posterStage}>
        <TopFivePoster posterRef={posterRef} people={rows.slice(0, 5)} verified={verified} />
      </View> : null}
      <View style={styles.page}>
      <View style={styles.header}>
        <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerButton} />
        <Text accessibilityRole="header" style={styles.headerTitle}>Top pourers</Text>
        {canShare ? <IconButton accessibilityLabel="Share the top 5" color={colors.ink} name="share-outline" onPress={() => setSharing(true)} size={21} style={styles.headerButton} />
          : <View style={styles.headerButton} />}
      </View>

      {platinum === null ? <View style={styles.centered}><ActivityIndicator color={colors.ink} /></View>
        : !unlocked ? <View style={styles.centered}>
          <View style={styles.lockMark}><PlatinumBadge size={34} /></View>
          <Text style={styles.lockEyebrow}>DRINK2 PLATINUM</Text>
          <Text style={styles.stateTitle}>The top 30 pourers.</Text>
          <Text style={styles.lockMessage}>See who has poured the most drinks across all of drink2, and where you rank.</Text>
          <SpringPressable accessibilityRole="button" onPress={() => navigation.navigate('Platinum')} style={styles.lockButton}>
            <Text style={styles.lockButtonText}>Become a Platinum member</Text>
          </SpringPressable>
          <Text style={styles.lockPrice}>{PLATINUM_FALLBACK_PRICE} a month · cancel anytime</Text>
        </View>
        : status === 'loading' ? <View style={styles.centered}><ActivityIndicator color={colors.ink} /></View>
        : status === 'error' ? <View style={styles.centered}>
          <View style={styles.stateIcon}><Ionicons color={colors.inverse} name="cloud-offline-outline" size={22} /></View>
          <Text style={styles.stateTitle}>Leaderboard unavailable.</Text>
          <Text style={styles.stateMessage}>Check your connection and try again.</Text>
          <SpringPressable accessibilityRole="button" onPress={retry} style={styles.retryButton}><Text style={styles.retryText}>Try again</Text></SpringPressable>
        </View>
        : <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.ink} onRefresh={() => { setRefreshing(true); void load(); }} />}
          showsVerticalScrollIndicator={false}
        >
          {rows.length === 0 ? <View style={styles.empty}>
            <View style={styles.emptyIcon}><Ionicons color={colors.ink} name="wine-outline" size={22} /></View>
            <Text style={styles.emptyTitle}>No drinks poured yet</Text>
            <Text style={styles.stateMessage}>Serve a drink at an event to claim the first spot.</Text>
          </View> : <>
            <View style={styles.podium}>
              {podiumOrder.map(({ person, tier }) => person
                ? <PodiumColumn key={person.profileId} person={person} tier={tier} verified={verified.has(person.profileId)} onOpen={setPreview} onProfile={openProfile} />
                : <View key={`empty-${tier}`} pointerEvents="none" style={styles.podiumColumn} />)}
            </View>

            {standings.length ? <View style={styles.table}>
              {standings.map((person) => <StandingRow key={person.profileId} person={person} self={person.profileId === myId} verified={verified.has(person.profileId)} onOpen={setPreview} onProfile={openProfile} />)}
            </View> : null}
          </>}
        </ScrollView>}
      </View>
      <ShareImageSheet visible={sharing} onClose={() => setSharing(false)} title="Share top pourers" capture={capturePoster} aspectRatio={POSTER_EXPORT.width / POSTER_EXPORT.height} />
      <ProfilePreviewSheet person={preview} self={preview?.profileId === myId} verified={!!preview && verified.has(preview.profileId)} onClose={() => setPreview(null)} onProfile={openProfile} onSignIn={() => navigation.navigate('SignIn')} />

    </SafeAreaView>
  );
}

function PodiumColumn({ person, tier, verified, onOpen, onProfile }: { person: LeaderboardBartender; tier: number; verified: boolean; onOpen: (person: LeaderboardBartender) => void; onProfile: (profileId: string) => void }) {
  const top = tier === 0;
  const height = PLINTH_HEIGHTS[tier];
  const delay = RISE_DELAYS[tier];
  return <View style={styles.podiumColumn}>
    <Rise delay={delay + 120} distance={14} fade>
      <Pressable accessibilityRole="button" accessibilityLabel={`Number ${person.rank}, ${person.displayName}, ${person.serves} drinks served. View preview`} onPress={() => onOpen(person)} style={({ pressed }) => [styles.podiumTop, pressed && styles.pressed]}>
        <Pressable accessible={false} onPress={() => onProfile(person.profileId)} style={({ pressed }) => [styles.podiumRing, top && styles.podiumRingFirst, pressed && styles.pressed]}><ProfileAvatar name={person.displayName} size={top ? 64 : 50} uri={person.avatarUrl} /></Pressable>
        <View style={styles.podiumNameRow}>
          <Text numberOfLines={1} style={[styles.podiumName, top && styles.podiumNameFirst]}>{person.displayName}</Text>
          <ProfileFlag profileId={person.profileId} size={top ? 12 : 11} verifiedSize={verified ? (top ? 15 : 13) : undefined} />
        </View>
        <Served count={person.serves} large={top} style={styles.servedPodium} />
      </Pressable>
    </Rise>
    <View style={[styles.plinthClip, { height }]}>
      <Rise delay={delay} distance={height} spring>
        <View style={[styles.plinth, { height }, tier === 0 ? styles.plinthFirst : tier === 1 ? styles.plinthSecond : styles.plinthThird]}>
          <Text style={[styles.plinthNumber, top && styles.plinthNumberFirst]}>{person.rank}</Text>
        </View>
      </Rise>
    </View>
  </View>;
}

function StandingRow({ person, self, verified, onOpen, onProfile }: { person: LeaderboardBartender; self: boolean; verified: boolean; onOpen: (person: LeaderboardBartender) => void; onProfile: (profileId: string) => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`Number ${person.rank}, ${person.displayName}${self ? ' (you)' : ''}, ${person.serves} drinks served. View preview`} onPress={() => onOpen(person)} style={({ pressed }) => [styles.row, self && styles.rowSelf, pressed && styles.rowPressed]}>
    <Text style={styles.rowPlace}>{person.rank}</Text>
    {/* The photo goes straight to the full profile; the rest of the row opens the preview. */}
    <Pressable accessible={false} hitSlop={6} onPress={() => onProfile(person.profileId)} style={({ pressed }) => pressed && styles.pressed}><ProfileAvatar name={person.displayName} size={38} uri={person.avatarUrl} /></Pressable>
    <View style={styles.rowNameLine}>
      <Text numberOfLines={1} style={styles.rowName}>{person.displayName}</Text>
      <ProfileFlag profileId={person.profileId} size={11} verifiedSize={verified ? 14 : undefined} />
    </View>
    <Served count={person.serves} />
  </Pressable>;
}

/** A drink count with a small glass, instead of a "served" caption. */
function Served({ count, large = false, style }: { count: number; large?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.served, style]}>
    <Ionicons color={colors.faint} name="wine-outline" size={large ? 14 : 12} />
    <Text style={[styles.servedNumber, large && styles.servedNumberLarge]}>{formatCount(count)}</Text>
  </View>;
}

/** Poster podium: plinth heights and avatar sizes for places 1, 2 and 3. */
const POSTER_PLINTHS = [78, 56, 40] as const;
const POSTER_AVATARS = [54, 44, 44] as const;

/** The shareable top 5: a dark stage, a real 2-1-3 podium with #1 lit up, then #4 and #5 underneath. */
function TopFivePoster({ posterRef, people, verified }: { posterRef: React.RefObject<ViewInstance | null>; people: LeaderboardBartender[]; verified: Set<string> }) {
  const stamp = new Date().toLocaleDateString('en-NZ', { month: 'long', year: 'numeric' }).toUpperCase();
  const height = POSTER_WIDTH * 1.25;
  const podium = [1, 0, 2].map((tier) => ({ tier, person: people[tier] ?? null }));
  const rest = people.slice(3, 5);
  return <View ref={posterRef} collapsable={false} style={styles.poster}>
    <Svg style={StyleSheet.absoluteFill} width={POSTER_WIDTH} height={height}>
      <Defs>
        <SvgLinearGradient id="posterBase" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#1C1D21" />
          <Stop offset="1" stopColor="#0C0C0E" />
        </SvgLinearGradient>
        <RadialGradient id="posterGlow" cx={POSTER_WIDTH / 2} cy={height * .36} r={POSTER_WIDTH * .55} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity=".13" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width={POSTER_WIDTH} height={height} fill="url(#posterBase)" />
      <Rect x="0" y="0" width={POSTER_WIDTH} height={height} fill="url(#posterGlow)" />
    </Svg>

    <View style={styles.posterTop}>
      <Text style={styles.posterBrand}>drink2</Text>
      <Text style={styles.posterStamp}>{stamp}</Text>
    </View>
    <Text style={styles.posterTitle}>Top pourers</Text>

    <View style={styles.posterPodium}>
      {podium.map(({ tier, person }) => <View key={tier} style={styles.posterColumn}>
        {person ? <>
          {tier === 0 ? <Ionicons name="trophy" size={15} color="#F5C451" style={styles.posterCrown} /> : null}
          <View style={[styles.posterRing, tier === 0 && styles.posterRingFirst]}>
            <ProfileAvatar name={person.displayName} size={POSTER_AVATARS[tier]} uri={person.avatarUrl} round />
          </View>
          <View style={styles.posterNameRow}>
            <Text numberOfLines={1} style={[styles.posterPodiumName, tier === 0 && styles.posterPodiumNameFirst]}>{person.displayName}</Text>
            <ProfileFlag profileId={person.profileId} size={9} verifiedSize={verified.has(person.profileId) ? 12 : undefined} />
          </View>
          <Text style={[styles.posterPodiumCount, tier === 0 && styles.posterPodiumCountFirst]}>{formatCount(person.serves)}</Text>
        </> : null}
        <View style={[styles.posterPlinth, { height: POSTER_PLINTHS[tier] }, tier === 0 ? styles.posterPlinthFirst : tier === 1 ? styles.posterPlinthSecond : styles.posterPlinthThird]}>
          <Text style={[styles.posterPlinthNumber, tier === 0 && styles.posterPlinthNumberFirst]}>{tier + 1}</Text>
        </View>
      </View>)}
    </View>

    {rest.length ? <View style={styles.posterRest}>
      {rest.map((person, index) => <View key={person.profileId} style={[styles.posterRow, index > 0 && styles.posterRule]}>
        <Text style={styles.posterRank}>{person.rank}</Text>
        <ProfileAvatar name={person.displayName} size={28} uri={person.avatarUrl} round />
        <View style={styles.posterName}>
          <Text numberOfLines={1} style={styles.posterNameText}>{person.displayName}</Text>
          <ProfileFlag profileId={person.profileId} size={9} verifiedSize={verified.has(person.profileId) ? 12 : undefined} />
        </View>
        <Text style={styles.posterCount}>{formatCount(person.serves)}</Text>
      </View>)}
    </View> : null}

  </View>;
}

type RiseProps = PropsWithChildren<{ delay: number; distance: number; fade?: boolean; spring?: boolean; style?: StyleProp<ViewStyle> }>;

function Rise(props: RiseProps) {
  const reduced = useReducedMotion();
  const immediate = reduced || getPreferences().quiet_entrances;
  return Native ? <RiseNative {...props} immediate={immediate} /> : <RiseFallback {...props} immediate={immediate} />;
}

function RiseNative({ children, delay, distance, fade = false, spring = false, style, immediate }: RiseProps & { immediate: boolean }) {
  const motion = Native!;
  const progress = motion.useSharedValue(immediate ? 1 : 0);
  useEffect(() => {
    if (immediate) { progress.value = 1; return; }
    progress.value = motion.withDelay(delay, spring
      ? motion.withSpring(1, { damping: 15, stiffness: 120, mass: 0.9 })
      : motion.withTiming(1, { duration: 520, easing: motion.Easing.out(motion.Easing.cubic) }));
    return () => motion.cancelAnimation(progress);
  }, [delay, immediate, motion, progress, spring]);
  const animated = motion.useAnimatedStyle(() => ({
    opacity: fade ? Math.min(1, progress.value) : 1,
    transform: [{ translateY: distance * (1 - progress.value) }],
  }));
  const AnimatedView = motion.default.View;
  return <AnimatedView style={[style, animated]}>{children}</AnimatedView>;
}

function RiseFallback({ children, delay, distance, fade = false, spring = false, style, immediate }: RiseProps & { immediate: boolean }) {
  const progress = useRef(new Animated.Value(immediate ? 1 : 0)).current;
  useEffect(() => {
    if (immediate) { progress.setValue(1); return; }
    const animation = spring
      ? Animated.spring(progress, { toValue: 1, delay, damping: 15, stiffness: 120, mass: 0.9, useNativeDriver: true, isInteraction: false })
      : Animated.timing(progress, { toValue: 1, delay, duration: 520, useNativeDriver: true, isInteraction: false });
    animation.start();
    return () => animation.stop();
  }, [delay, immediate, progress, spring]);
  return <Animated.View style={[style, {
    opacity: fade ? progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }) : 1,
    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
  }]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  page: { flex: 1, backgroundColor: colors.canvas },
  // Sits mid-screen, fully behind the page (the safe-area insets at the top and bottom are not covered).
  posterStage: { position: 'absolute', top: 140, left: 0 },
  poster: { width: POSTER_WIDTH, height: POSTER_WIDTH * 1.25, backgroundColor: '#0C0C0E', overflow: 'hidden', paddingHorizontal: 24, paddingTop: 26, paddingBottom: 22 },
  posterTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  posterBrand: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 18, letterSpacing: -.6 },
  posterStamp: { color: '#8B8D95', fontFamily: fonts.bold, fontSize: 8, letterSpacing: 1.6 },
  posterTitle: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 27, letterSpacing: -1.2, marginTop: 10 },
  posterPodium: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 'auto' },
  posterColumn: { flex: 1, alignItems: 'center' },
  posterCrown: { marginBottom: 6 },
  posterRing: { padding: 2.5, borderRadius: 999, borderWidth: 1, borderColor: '#FFFFFF33' },
  posterRingFirst: { borderWidth: 2, borderColor: '#F5C451' },
  posterNameRow: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, marginTop: 8 },
  posterPodiumName: { flexShrink: 1, color: '#E6E7EB', fontFamily: fonts.semibold, fontSize: 10.5, textAlign: 'center' },
  posterPodiumNameFirst: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 11.5 },
  posterPodiumCount: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 15, letterSpacing: -.5, marginTop: 2, marginBottom: 8, fontVariant: ['tabular-nums'] },
  posterPodiumCountFirst: { fontSize: 19 },
  posterPlinth: { width: '100%', borderTopLeftRadius: 14, borderTopRightRadius: 14, alignItems: 'center', paddingTop: 8 },
  posterPlinthFirst: { backgroundColor: '#FFFFFF' },
  posterPlinthSecond: { backgroundColor: '#2B2C31' },
  posterPlinthThird: { backgroundColor: '#212226' },
  posterPlinthNumber: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 22, letterSpacing: -.8 },
  posterPlinthNumberFirst: { color: '#0C0C0E', fontSize: 28 },
  posterRest: { borderRadius: 16, backgroundColor: '#FFFFFF0D', borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF1A', paddingHorizontal: 12, marginTop: 12, marginBottom: 'auto' },
  posterRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 38 },
  posterRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#FFFFFF1A' },
  posterRank: { width: 12, color: '#8B8D95', fontFamily: fonts.bold, fontSize: 12, fontVariant: ['tabular-nums'] },
  posterName: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  posterNameText: { flexShrink: 1, color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 12.5 },
  posterCount: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 13, letterSpacing: -.3, fontVariant: ['tabular-nums'] },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingBottom: 4 },
  headerTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 16, letterSpacing: -.3 },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34, paddingBottom: 60 },
  stateIcon: { width: 54, height: 54, borderRadius: 19, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  stateTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 26, lineHeight: 36, letterSpacing: -1, marginTop: 20, textAlign: 'center' },
  stateMessage: { maxWidth: 280, color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, textAlign: 'center', marginTop: 8 },
  retryButton: { minHeight: 52, borderRadius: 18, backgroundColor: colors.ink, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  retryText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 4, paddingBottom: 40 },
  lockMark: { width: 72, height: 72, borderRadius: 24, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  lockEyebrow: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 1.8, marginTop: 22 },
  lockMessage: { maxWidth: 290, color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 8 },
  lockButton: { alignSelf: 'stretch', minHeight: 56, borderRadius: 999, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 28 },
  lockButtonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 15 },
  lockPrice: { color: colors.faint, fontFamily: fonts.medium, fontSize: 11, marginTop: 12 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 80 },
  emptyIcon: { width: 54, height: 54, borderRadius: 19, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: colors.ink, fontFamily: fonts.medium, fontSize: 17, letterSpacing: -.4, marginTop: 18 },
  podium: { marginTop: 18, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 10 },
  podiumColumn: { flex: 1, alignItems: 'center' },
  podiumTop: { alignItems: 'center', paddingBottom: 14, paddingHorizontal: 2 },
  pressed: { opacity: .7 },
  podiumRing: { padding: 3, borderRadius: 26, borderWidth: 1, borderColor: colors.line },
  podiumRingFirst: { borderWidth: 2, borderColor: colors.ink, borderRadius: 28 },
  podiumNameRow: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, marginTop: 10 },
  podiumName: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 12.5, letterSpacing: -.2, textAlign: 'center' },
  podiumNameFirst: { fontSize: 14, fontFamily: fonts.bold },
  plinthClip: { width: '100%', overflow: 'hidden' },
  plinth: { width: '100%', borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, alignItems: 'center', paddingTop: 12 },
  plinthFirst: { backgroundColor: colors.ink },
  plinthSecond: { backgroundColor: colors.surfacePressed },
  plinthThird: { backgroundColor: colors.surface },
  plinthNumber: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 27, lineHeight: 38, letterSpacing: -1.1 },
  plinthNumberFirst: { color: colors.inverse, fontSize: 35, lineHeight: 49, letterSpacing: -1.5 },
  table: { marginTop: 28 },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  rowSelf: { backgroundColor: colors.surface, marginHorizontal: -12, paddingHorizontal: 12, borderRadius: 16, borderBottomColor: 'transparent' },
  rowPressed: { opacity: .65 },
  served: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  servedPodium: { marginTop: 6 },
  servedNumber: { color: colors.ink, fontFamily: fonts.bold, fontSize: 14.5, letterSpacing: -.3, fontVariant: ['tabular-nums'] },
  servedNumberLarge: { fontSize: 20, letterSpacing: -.6 },
  rowPlace: { width: 22, color: colors.faint, fontFamily: fonts.bold, fontSize: 14, letterSpacing: -.3, fontVariant: ['tabular-nums'] },
  rowNameLine: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowName: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 14.5, letterSpacing: -.2 },
});
