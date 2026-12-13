import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { randomUUID } from 'expo-crypto';
import Reanimated, { cancelAnimation, FadeIn, FadeInDown, LinearTransition, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { AnnouncementSheet, SENT_HOLD_MS, fetchPosts, pageSize, type Post } from './EventPosts';
import { EventPostItem } from './EventPostItem';
import { SpringPressable } from './Motion';
import { liveClient, useLiveRows } from '../lib/liveRows';
import { getAnnouncementsSeen, markAnnouncementsSeen } from '../lib/crashPad';
import { usePostSocial } from '../lib/eventPostSocial';
import { useReducedMotion } from '../lib/motionPreferences';
import { AppAlert as Alert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { colors, fonts } from '../theme';
import { useEnteringPicker } from './ScreenMotion';
import { useAmbientMotion } from '../lib/motionActivity';

const PREVIEW = 3;
const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;

/** A soft placeholder bar that breathes while content loads. Sized like the content it stands in for. */
export function SkeletonBlock({ width = '100%', height, radius = 8, style }: { width?: DimensionValue; height: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const pulse = useSharedValue(0.55);
  const ambient = useAmbientMotion();
  useEffect(() => { if (!ambient) return; pulse.value = withRepeat(withTiming(1, { duration: 820 }), -1, true); return () => cancelAnimation(pulse); }, [ambient, pulse]);
  const animated = useAnimatedStyle(() => ({ opacity: pulse.value }));
  return <Reanimated.View style={[{ width, height, borderRadius: radius, backgroundColor: colors.surface }, animated, style]} />;
}

/**
 * Stayover announcements: the host posts short updates ("Breakfast at 9", "Door code changed"),
 * guests read them newest first with an unread dot. Built on the event announcement feed
 * (event_posts), its slide-up composer and its "posted" tick. Guests are pushed by the database.
 */
export function CrashPadAnnouncements({ eventId, viewerId, isHost, hostName, ended, composing, onCompose, onCloseComposer }: {
  eventId: string; viewerId: string | null; isHost: boolean; hostName: string; ended: boolean;
  composing: boolean; onCompose: () => void; onCloseComposer: () => void;
}) {
  // Rows that load after the page has landed crossfade in place rather than rising in.
  const pickEntering = useEnteringPicker();
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [older, setOlder] = useState<Post[]>([]);
  const [more, setMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState(false);
  // undefined = not read yet; null = never opened on this device.
  const [seenAt, setSeenAt] = useState<string | null | undefined>(viewerId ? undefined : null);
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [sent, setSent] = useState(false);
  const serial = useRef(0);
  const pending = useRef<string | null>(null);
  const locked = useRef(false);
  const reducedMotion = useRef(false);
  const hostFirst = firstName(hostName) ?? 'your host';
  const reduced = useReducedMotion();

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => { reducedMotion.current = value; });
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => { reducedMotion.current = value; });
    return () => listener.remove();
  }, []);
  useEffect(() => { if (composing) setSent(false); }, [composing]);

  const watches = useMemo(() => [{ table: 'event_posts', filter: `event_id=eq.${eventId}` }], [eventId]);
  const refresh = async () => {
    const request = ++serial.current;
    try {
      const next = await fetchPosts(eventId);
      if (request !== serial.current) return;
      setPosts(next); setFailed(false);
    } catch { if (request === serial.current) { setFailed(true); setPosts((current) => current ?? []); } }
  };
  useLiveRows(`crash-pad-posts-${eventId}`, watches, refresh);

  // Snapshot "last seen" once per visit (dots stay while you read), then record the newest as seen.
  useEffect(() => {
    if (!viewerId) return;
    let active = true;
    void getAnnouncementsSeen(eventId, viewerId).then((value) => { if (active) setSeenAt(value); });
    return () => { active = false; };
  }, [eventId, viewerId]);
  const newest = posts?.[0]?.created_at;
  useEffect(() => {
    if (viewerId && seenAt !== undefined && newest) void markAnnouncementsSeen(eventId, viewerId, newest);
  }, [eventId, newest, seenAt, viewerId]);

  const loadEarlier = async () => {
    const cursor = older.at(-1) ?? posts?.at(-1);
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await fetchPosts(eventId, cursor);
      setOlder((current) => [...current, ...next]);
      setMore(next.length === pageSize);
    } catch { Alert.alert('Couldn’t load earlier announcements', 'Try again.'); }
    finally { setLoadingMore(false); }
  };

  const publish = async () => {
    if (locked.current || !viewerId || !draft.trim()) return;
    locked.current = true;
    setPosting(true);
    const id = pending.current ?? randomUUID();
    pending.current = id;
    try {
      const { error } = await liveClient().from('event_posts').upsert({ id, event_id: eventId, author_id: viewerId, body: draft.trim() }, { onConflict: 'id', ignoreDuplicates: true });
      if (error) throw error;
      pending.current = null;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setSent(true);
      await new Promise((resolve) => setTimeout(resolve, reducedMotion.current ? 250 : SENT_HOLD_MS));
      setDraft('');
      onCloseComposer();
      await refresh();
    } catch (error) { Alert.alert('Couldn’t post', `${errorText(error)} Your draft is still here.`); }
    finally { locked.current = false; setPosting(false); }
  };

  const remove = (post: Post) => {
    void Haptics.selectionAsync().catch(() => undefined);
    Alert.alert('Delete this announcement?', 'Guests won’t see it any more.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void (async () => {
        const { error } = await liveClient().from('event_posts').delete().eq('id', post.id);
        if (error) { Alert.alert('Couldn’t delete', errorText(error)); return; }
        setOlder((current) => current.filter((row) => row.id !== post.id));
        setPosts((current) => current?.filter((row) => row.id !== post.id) ?? current);
        void refresh();
      })() },
    ]);
  };

  const loading = posts === null || seenAt === undefined;
  const display = useMemo(() => posts ? [...posts, ...older.filter((row) => !posts.some(({ id }) => id === row.id))] : [], [older, posts]);
  const unread = (post: Post) => !loading && post.author?.id !== viewerId && (!seenAt || post.created_at > seenAt);
  const unreadCount = display.filter(unread).length;
  const shown = useMemo(() => expanded ? display : display.slice(0, PREVIEW), [display, expanded]);
  const social = usePostSocial(eventId, shown, viewerId, () => Alert.alert('Couldn’t react', 'Check your connection and try again.'));
  const canPost = isHost && !ended && Boolean(viewerId);

  return <View>
    <View style={s.head}>
      <Text accessibilityRole="header" style={s.title}>Announcements</Text>
      {!loading && unreadCount ? <View style={s.newBadge}><View style={s.dot} /><Text style={s.newText}>{unreadCount} new</Text></View> : null}
      <View style={{ flex: 1 }} />
      {canPost ? <SpringPressable accessibilityLabel="Post an announcement" containerStyle={s.postWrap} onPress={onCompose} style={s.post}><Ionicons color={colors.ink} name="add" size={16} /><Text style={s.postText}>Post</Text></SpringPressable> : null}
    </View>

    {loading ? <View style={[s.card, s.feed]}>{[0, 1].map((index) => <View key={index} style={[s.skeletonRow, index > 0 && s.rowDivided]}>
      <SkeletonBlock height={40} radius={20} width={40} />
      <View style={{ flex: 1, gap: 8, paddingTop: 2 }}><SkeletonBlock height={12} width={index ? '42%' : '56%'} /><SkeletonBlock height={14} width={index ? '64%' : '88%'} /></View>
    </View>)}</View>
      : !display.length ? (canPost
        ? <SpringPressable accessibilityRole="button" onPress={onCompose} style={[s.card, s.empty]}>
          <View style={s.emptyIcon}><Ionicons color={colors.ink} name="megaphone-outline" size={18} /></View>
          <View style={{ flex: 1, minWidth: 0 }}><Text style={s.emptyTitle}>Post an update</Text><Text style={s.emptyBody}>Breakfast times, a new door code, anything guests should know. They’ll get a notification.</Text></View>
          <Ionicons color={colors.faint} name="chevron-forward" size={16} />
        </SpringPressable>
        : <View style={[s.card, s.empty]}><Ionicons color={colors.faint} name="megaphone-outline" size={18} /><Text style={[s.emptyBody, { flex: 1, marginTop: 0 }]}>{failed ? 'Couldn’t load announcements. Pull to refresh.' : isHost ? 'No announcements were posted.' : `Updates from ${hostFirst} will show up here.`}</Text></View>)
        : <Reanimated.View layout={reduced ? undefined : LinearTransition.springify().damping(20).stiffness(200)} style={[s.card, s.feed]}>
          {shown.map((post, index) => <Reanimated.View entering={pickEntering(reduced ? FadeIn.duration(160) : FadeInDown.springify().damping(18).stiffness(200).delay(Math.min(index, 4) * 40))} key={post.id} layout={reduced ? undefined : LinearTransition.springify().damping(20).stiffness(200)}>
            <EventPostItem first={index === 0} fresh={unread(post)} onDelete={() => remove(post)} onReact={(emoji) => social.react(post.id, emoji)} post={post} reactions={social.reactionsFor(post.id)} reads={social.readsFor(post.id)} viewerId={viewerId} />
          </Reanimated.View>)}
          {display.length > PREVIEW && !expanded ? <Pressable accessibilityRole="button" onPress={() => { void Haptics.selectionAsync(); setExpanded(true); }} style={[s.more, s.rowDivided]}><Text style={s.moreText}>Show all {display.length}{more && posts?.length === pageSize ? '+' : ''}</Text></Pressable>
            : expanded && more && posts?.length === pageSize ? <Pressable accessibilityRole="button" disabled={loadingMore} onPress={() => void loadEarlier()} style={[s.more, s.rowDivided]}><Text style={s.moreText}>{loadingMore ? 'Loading…' : 'Earlier announcements'}</Text></Pressable> : null}
        </Reanimated.View>}

    {isHost ? <AnnouncementSheet
      draft={draft}
      hint="Every guest gets a notification."
      onChange={(value) => { if (!locked.current) { pending.current = null; setDraft(value); } }}
      onClose={() => { if (!posting) onCloseComposer(); }}
      onSend={() => void publish()}
      open={composing}
      placeholder="Breakfast at 9. Door code changed to 4821…"
      posting={posting}
      sent={sent}
      successBody="Your guests have been notified."
    /> : null}
  </View>;
}

const s = StyleSheet.create({
  head: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16, letterSpacing: -.2 },
  newBadge: { minHeight: 24, borderRadius: 12, backgroundColor: colors.surface, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  newText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  postWrap: { alignSelf: 'auto' },
  post: { minHeight: 36, borderRadius: 18, backgroundColor: colors.surface, paddingLeft: 10, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 4 },
  postText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  card: { borderRadius: 20, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, overflow: 'hidden' },
  feed: { paddingHorizontal: 16 },
  skeletonRow: { flexDirection: 'row', gap: 12, paddingVertical: 16 },
  rowDivided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.ink },
  more: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  moreText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  empty: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingVertical: 16 },
  emptyIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 },
  emptyBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, marginTop: 2 },
});
