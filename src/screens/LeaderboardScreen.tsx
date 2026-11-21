import { useCallback, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { ActivityIndicator, Animated, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { IconButton, SpringPressable } from '../components/Motion';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { getVerifiedProfileIds } from '../lib/friends';
import { getBartenderLeaderboard, getMyBartenderRank, type LeaderboardBartender, type MyBartenderRank } from '../lib/leaderboard';
import { useReducedMotion } from '../lib/motionPreferences';
import { nativeMotionAvailable } from '../lib/nativeMotion';
import { getPreferences } from '../lib/preferences';
import { getSessionUser } from '../lib/supabase';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Leaderboard'>;

const Native = nativeMotionAvailable ? (require('react-native-reanimated') as typeof import('react-native-reanimated')) : null;

const MEDALS = ['#C9A227', '#A7A9AC', '#B0764A'] as const;
const PLINTH_HEIGHTS = [116, 86, 66] as const;
/** Bronze rises first, gold last, so the eye lands on #1. */
const RISE_DELAYS = [300, 170, 60] as const;

function formatCount(value: number) {
  try { return value.toLocaleString('en-US'); } catch { return String(value); }
}

export function LeaderboardScreen({ navigation }: Props) {
  const [rows, setRows] = useState<LeaderboardBartender[]>([]);
  const [mine, setMine] = useState<MyBartenderRank | null>(null);
  const [myId, setMyId] = useState<string | null>(null);
  const [verified, setVerified] = useState<Set<string>>(() => new Set());
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const load = useCallback(async () => {
    try {
      const [leaders, me, session] = await Promise.all([
        getBartenderLeaderboard(),
        getMyBartenderRank().catch(() => null),
        getSessionUser().catch(() => null),
      ]);
      if (!mounted.current) return;
      setRows(leaders);
      setMine(me);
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

  useEffect(() => { void load(); }, [load]);

  const openProfile = useCallback((profileId: string) => {
    if (profileId === myId) navigation.push('Profile');
    else navigation.push('Profile', { profileId });
  }, [myId, navigation]);

  const retry = () => { setStatus('loading'); void load(); };
  const podium = rows.slice(0, 3);
  const standings = rows.slice(3);
  const leadServes = rows[0]?.serves ?? 0;
  const podiumOrder = [1, 0, 2].map((tier) => ({ person: podium[tier] ?? null, tier }));
  const showMine = status === 'ready' && mine?.rank != null;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <View style={styles.headerSide}>
          <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerButton} />
        </View>
        <Text accessibilityRole="header" style={styles.wordmark}>BARTENDERS</Text>
        <View style={styles.headerSide} />
      </View>

      {status === 'loading' ? <View style={styles.centered}><ActivityIndicator color={colors.ink} /></View>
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
          <View style={styles.intro}>
            <Text style={styles.title}>Top bartenders</Text>
            <Text style={styles.subtitle}>Drinks served across every event, all time.</Text>
          </View>

          {rows.length === 0 ? <View style={styles.empty}>
            <View style={styles.emptyIcon}><Ionicons color={colors.ink} name="wine-outline" size={22} /></View>
            <Text style={styles.emptyTitle}>No drinks poured yet</Text>
            <Text style={styles.stateMessage}>Serve a drink at an event to claim the first spot.</Text>
          </View> : <>
            <View style={styles.podium}>
              {podiumOrder.map(({ person, tier }) => person
                ? <PodiumColumn key={person.profileId} person={person} tier={tier} verified={verified.has(person.profileId)} onProfile={openProfile} />
                : <View key={`empty-${tier}`} pointerEvents="none" style={styles.podiumColumn} />)}
            </View>

            {standings.length ? <View style={styles.table}>
              <View style={styles.tableHead}>
                <Text style={styles.tableHeadPlace}>#</Text>
                <Text style={styles.tableHeadName}>BARTENDER</Text>
                <Text style={styles.tableHeadServes}>SERVED</Text>
              </View>
              {standings.map((person) => <StandingRow key={person.profileId} person={person} leadServes={leadServes} self={person.profileId === myId} verified={verified.has(person.profileId)} onProfile={openProfile} />)}
            </View> : null}
          </>}
        </ScrollView>}

      {showMine && mine ? <View style={styles.pillDock}>
        <View accessible accessibilityLabel={`Your rank: number ${mine.rank}, ${mine.serves} drinks served`} style={styles.pill}>
          <Text style={styles.pillLabel}>YOUR RANK</Text>
          <Text style={styles.pillRank}>#{formatCount(mine.rank ?? 0)}</Text>
          <View style={styles.pillDivider} />
          <Text style={styles.pillServes}>{formatCount(mine.serves)}</Text>
          <Text style={styles.pillServesLabel}>served</Text>
        </View>
      </View> : null}
    </SafeAreaView>
  );
}

function PodiumColumn({ person, tier, verified, onProfile }: { person: LeaderboardBartender; tier: number; verified: boolean; onProfile: (profileId: string) => void }) {
  const top = tier === 0;
  const height = PLINTH_HEIGHTS[tier];
  const delay = RISE_DELAYS[tier];
  return <View style={styles.podiumColumn}>
    <Rise delay={delay + 120} distance={14} fade>
      <Pressable accessibilityRole="button" accessibilityLabel={`Number ${person.rank}, ${person.displayName}, ${person.serves} drinks served. View profile`} onPress={() => onProfile(person.profileId)} style={({ pressed }) => [styles.podiumTop, pressed && styles.pressed]}>
        <View style={[styles.medal, { backgroundColor: MEDALS[tier] }]}><Ionicons color={colors.inverse} name={top ? 'trophy' : 'medal'} size={top ? 12 : 11} /></View>
        <View style={[styles.podiumRing, top && styles.podiumRingFirst]}><ProfileAvatar name={person.displayName} size={top ? 64 : 50} uri={person.avatarUrl} /></View>
        <View style={styles.podiumNameRow}>
          <Text numberOfLines={1} style={[styles.podiumName, top && styles.podiumNameFirst]}>{person.displayName}</Text>
          {verified ? <VerifiedBadge size={top ? 14 : 12} /> : null}
        </View>
        <Text numberOfLines={1} style={[styles.podiumServes, top && styles.podiumServesFirst]}>{formatCount(person.serves)}</Text>
        <Text style={styles.podiumServesLabel}>served</Text>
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

function StandingRow({ person, leadServes, self, verified, onProfile }: { person: LeaderboardBartender; leadServes: number; self: boolean; verified: boolean; onProfile: (profileId: string) => void }) {
  const share = leadServes ? Math.max(4, Math.round((person.serves / leadServes) * 100)) : 4;
  return <Pressable accessibilityRole="button" accessibilityLabel={`Number ${person.rank}, ${person.displayName}, ${person.serves} drinks served. View profile`} onPress={() => onProfile(person.profileId)} style={({ pressed }) => [styles.row, self && styles.rowSelf, pressed && styles.rowPressed]}>
    <Text style={styles.rowPlace}>{person.rank}</Text>
    <ProfileAvatar name={person.displayName} size={40} uri={person.avatarUrl} />
    <View style={styles.rowIdentity}>
      <View style={styles.rowNameLine}>
        <Text numberOfLines={1} style={styles.rowName}>{person.displayName}{self ? ' (you)' : ''}</Text>
        {verified ? <VerifiedBadge size={13} /> : null}
      </View>
      {person.handle ? <Text numberOfLines={1} style={styles.rowHandle}>@{person.handle}</Text> : null}
      <View style={styles.rowBarTrack}><View style={[styles.rowBarFill, { width: `${share}%` }]} /></View>
    </View>
    <View style={styles.rowServes}>
      <Text style={styles.rowServesNumber}>{formatCount(person.serves)}</Text>
      <Text style={styles.rowServesLabel}>served</Text>
    </View>
  </Pressable>;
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
  header: { height: 52, paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerSide: { width: 88, flexDirection: 'row', alignItems: 'center' },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -12 },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 2.3 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34, paddingBottom: 60 },
  stateIcon: { width: 54, height: 54, borderRadius: 19, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  stateTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 26, lineHeight: 36, letterSpacing: -1, marginTop: 20, textAlign: 'center' },
  stateMessage: { maxWidth: 280, color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, textAlign: 'center', marginTop: 8 },
  retryButton: { minHeight: 52, borderRadius: 18, backgroundColor: colors.ink, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  retryText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 8, paddingBottom: 32 },
  intro: { paddingBottom: 18, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 30, lineHeight: 40, letterSpacing: -1.2 },
  subtitle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, marginTop: 4 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 80 },
  emptyIcon: { width: 54, height: 54, borderRadius: 19, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: colors.ink, fontFamily: fonts.medium, fontSize: 17, letterSpacing: -.4, marginTop: 18 },
  podium: { marginTop: 26, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 8 },
  podiumColumn: { flex: 1, alignItems: 'center' },
  podiumTop: { alignItems: 'center', paddingBottom: 13, paddingHorizontal: 2 },
  pressed: { opacity: .7 },
  medal: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 9 },
  podiumRing: { padding: 3, borderRadius: 26, borderWidth: 1, borderColor: colors.line },
  podiumRingFirst: { borderWidth: 2, borderColor: colors.ink, borderRadius: 28 },
  podiumNameRow: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, marginTop: 9 },
  podiumName: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, textAlign: 'center' },
  podiumNameFirst: { fontSize: 12 },
  podiumServes: { color: colors.ink, fontFamily: fonts.medium, fontSize: 18, letterSpacing: -.7, marginTop: 6 },
  podiumServesFirst: { fontSize: 25 },
  podiumServesLabel: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8, marginTop: 1 },
  plinthClip: { width: '100%', overflow: 'hidden' },
  plinth: { width: '100%', borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, alignItems: 'center', paddingTop: 12 },
  plinthFirst: { backgroundColor: colors.ink },
  plinthSecond: { backgroundColor: colors.surfacePressed },
  plinthThird: { backgroundColor: colors.surface },
  plinthNumber: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 27, lineHeight: 38, letterSpacing: -1.1 },
  plinthNumberFirst: { color: colors.inverse, fontSize: 35, lineHeight: 49, letterSpacing: -1.5 },
  table: { marginTop: 30 },
  tableHead: { paddingBottom: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center' },
  tableHeadPlace: { width: 34, color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.2 },
  tableHeadName: { flex: 1, color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.2 },
  tableHeadServes: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.2 },
  row: { minHeight: 74, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  rowSelf: { backgroundColor: colors.surface, marginHorizontal: -12, paddingHorizontal: 12, borderRadius: 14, borderBottomColor: 'transparent' },
  rowPressed: { opacity: .65 },
  rowPlace: { width: 34, color: colors.ink, fontFamily: fonts.extraBold, fontSize: 15, letterSpacing: -.6 },
  rowIdentity: { flex: 1, marginLeft: 12, marginRight: 12 },
  rowNameLine: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  rowName: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  rowHandle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, marginTop: 2 },
  rowBarTrack: { height: 3, borderRadius: 2, backgroundColor: colors.surface, marginTop: 7, overflow: 'hidden' },
  rowBarFill: { height: 3, borderRadius: 2, backgroundColor: colors.ink },
  rowServes: { alignItems: 'flex-end' },
  rowServesNumber: { color: colors.ink, fontFamily: fonts.medium, fontSize: 16, letterSpacing: -.5 },
  rowServesLabel: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8, marginTop: 1 },
  pillDock: { paddingHorizontal: 24, paddingTop: 10, paddingBottom: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, backgroundColor: colors.canvas },
  pill: { minHeight: 52, alignSelf: 'stretch', borderRadius: 18, backgroundColor: colors.ink, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center' },
  pillLabel: { color: colors.onInk, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.4 },
  pillRank: { color: colors.inverse, fontFamily: fonts.extraBold, fontSize: 17, letterSpacing: -.6, marginLeft: 10 },
  pillDivider: { flex: 1 },
  pillServes: { color: colors.inverse, fontFamily: fonts.medium, fontSize: 16, letterSpacing: -.5 },
  pillServesLabel: { color: colors.onInk, fontFamily: fonts.regular, fontSize: 10, marginLeft: 5 },
});
