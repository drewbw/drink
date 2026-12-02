import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { randomUUID } from 'expo-crypto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, { Easing as ReEasing, interpolate, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import { liveClient, useLiveRows, type PersonRow } from '../lib/liveRows';
import { usePostSocial } from '../lib/eventPostSocial';
import { AppAlert as Alert } from '../lib/dialogs';
import { colors, fonts } from '../theme';
import { EventPostItem } from './EventPostItem';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { SuccessTick } from './SuccessTick';
import { useKeyboardInset } from './useKeyboardInset';

export type Post = { id: string; body: string; created_at: string; author: PersonRow | null };
export const pageSize = 12;
const LIMIT = 1000;
export const SENT_HOLD_MS = 1450;

export async function fetchPosts(eventId: string, before?: Post) {
  let query = liveClient().from('event_posts')
    // Name the author link explicitly: reactions and read receipts also join posts to profiles,
    // which makes a bare `profiles(...)` embed ambiguous and fails the whole query.
    .select('id,body,created_at,author:profiles!event_posts_author_id_fkey(id,display_name,handle,avatar_url)')
    .eq('event_id', eventId);
  if (before) query = query.or(`created_at.lt.${before.created_at},and(created_at.eq.${before.created_at},id.lt.${before.id})`);
  const { data, error } = await query.order('created_at', { ascending: false })
    .order('id', { ascending: false }).limit(pageSize);
  if (error) throw error;
  return (data ?? []) as unknown as Post[];
}

export function EventPosts({ eventId, viewerId, composing, onClose }: { eventId: string; viewerId: string | null; composing: boolean; onClose: () => void }) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [older, setOlder] = useState<Post[]>([]);
  const [more, setMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [sent, setSent] = useState(false);
  const [publishedId, setPublishedId] = useState<string>();
  const reveal = useRef(new Animated.Value(1)).current;
  const reducedMotion = useRef(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => { reducedMotion.current = value; });
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => { reducedMotion.current = value; });
    return () => { listener.remove(); reveal.stopAnimation(); };
  }, [reveal]);
  useEffect(() => { if (composing) setSent(false); }, [composing]);
  const serial = useRef(0);
  const pending = useRef<string | null>(null);
  const locked = useRef(false);
  const watches = useMemo(() => [{ table: 'event_posts', filter: `event_id=eq.${eventId}` }], [eventId]);
  const refresh = async () => {
    const request = ++serial.current;
    try {
      const next = await fetchPosts(eventId);
      if (request !== serial.current) return;
      setPosts(next);
      setFailed(false);
    } catch { if (request === serial.current) setFailed(true); }
  };
  useLiveRows(`event-posts-${eventId}`, watches, refresh);
  const loadEarlier = async () => {
    const cursor = older.at(-1) ?? posts.at(-1);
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
      const { error } = await liveClient().from('event_posts').upsert({
        id, event_id: eventId, author_id: viewerId, body: draft.trim(),
      }, { onConflict: 'id', ignoreDuplicates: true });
      if (error) throw error;
      pending.current = null;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      // The sheet plays its "sent" moment, then closes and the post settles into the feed.
      setSent(true);
      await new Promise((resolve) => setTimeout(resolve, reducedMotion.current ? 250 : SENT_HOLD_MS));
      setDraft('');
      if (!reducedMotion.current) { reveal.setValue(0); setPublishedId(id); }
      onClose();
      await refresh();
    } catch { Alert.alert('Couldn’t post', 'Your draft is still here. Tap send to retry.'); }
    finally { locked.current = false; setPosting(false); }
  };
  const revealed = Boolean(publishedId && posts.some((post) => post.id === publishedId));
  useEffect(() => {
    if (!revealed) return;
    const animation = Animated.timing(reveal, {
      toValue: 1, duration: 520, easing: Easing.bezier(.22, 1, .36, 1), useNativeDriver: true, isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [publishedId, reveal, revealed]);
  const display = useMemo(() => [...posts, ...older.filter((row) => !posts.some(({ id }) => id === row.id))], [older, posts]);
  const social = usePostSocial(eventId, display, viewerId, () => Alert.alert('Couldn’t react', 'Check your connection and try again.'));
  const remove = (post: Post) => {
    void Haptics.selectionAsync().catch(() => undefined);
    Alert.alert('Delete this announcement?', 'It disappears for everyone in the event.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void (async () => {
        const { error } = await liveClient().from('event_posts').delete().eq('id', post.id);
        if (error) { Alert.alert('Couldn’t delete', 'Try again in a moment.'); return; }
        setOlder((current) => current.filter((row) => row.id !== post.id));
        setPosts((current) => current.filter((row) => row.id !== post.id));
        void refresh();
      })() },
    ]);
  };

  return <View style={(display.length || failed) ? s.feed : undefined}>
    {failed ? <Text accessibilityRole="button" onPress={() => void refresh()} style={s.detail}>Couldn’t load announcements. Tap to retry.</Text> : null}
    {display.map((post, index) => <Animated.View key={post.id} style={post.id === publishedId ? {
      opacity: reveal,
      transform: [{ translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }],
    } : undefined}>
      <EventPostItem first={index === 0} onDelete={() => remove(post)} onReact={(emoji) => social.react(post.id, emoji)} post={post} reactions={social.reactionsFor(post.id)} reads={social.readsFor(post.id)} viewerId={viewerId} />
    </Animated.View>)}
    {more && posts.length === pageSize ? <Pressable accessibilityRole="button" disabled={loadingMore} onPress={() => void loadEarlier()} style={s.earlier}>
      <Text style={s.detail}>{loadingMore ? 'Loading…' : 'Earlier announcements'}</Text>
    </Pressable> : null}
    <AnnouncementSheet
      open={composing}
      draft={draft}
      posting={posting}
      sent={sent}
      onChange={(value) => { if (!locked.current) { pending.current = null; setDraft(value); } }}
      onSend={() => void publish()}
      onClose={() => { if (!posting) onClose(); }}
    />
  </View>;
}

/** Slide-up composer. On send, the message lifts away and the button settles into a tick. */
export function AnnouncementSheet({ open, draft, posting, sent, onChange, onSend, onClose, hint = 'Shared with everyone in this event.', placeholder = 'Share an update with the group…', successBody = 'Everyone in the event can see it now.' }: {
  open: boolean; draft: string; posting: boolean; sent: boolean;
  onChange: (value: string) => void; onSend: () => void; onClose: () => void;
  hint?: string; placeholder?: string; successBody?: string;
}) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const ready = draft.trim().length > 0;
  const progress = useSharedValue(0);
  const tick = useSharedValue(0);
  useEffect(() => {
    if (sent) {
      progress.value = withTiming(1, { duration: 420, easing: ReEasing.bezier(.4, 0, .2, 1) });
      tick.value = withDelay(140, withSpring(1, { damping: 12, stiffness: 220, mass: .7 }));
    } else { progress.value = 0; tick.value = 0; }
  }, [progress, sent, tick]);

  const message = useAnimatedStyle(() => ({
    opacity: 1 - progress.value,
    transform: [{ translateY: -28 * progress.value }, { scale: 1 - .04 * progress.value }],
  }));
  const label = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, progress.value * 2.5) }));
  const check = useAnimatedStyle(() => ({ opacity: Math.min(1, tick.value * 1.4), transform: [{ scale: interpolate(tick.value, [0, 1], [.4, 1]) }] }));

  return <SmoothModal motion="sheet" scrimColor={colors.scrim} onRequestClose={onClose} statusBarTranslucent visible={open}>
    <View style={[s.sheetHost, { paddingBottom: keyboard }]}>
      <Pressable accessibilityLabel="Close announcement composer" disabled={posting} onPress={onClose} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={[s.sheet, { paddingBottom: keyboard ? 26 : Math.max(insets.bottom, 14) + 8 }]}>
        <SheetGrip style={s.grip} />
        <View style={s.sheetHead}>
          <View style={s.headCopy}>
            <Text accessibilityRole="header" style={s.sheetTitle}>New announcement</Text>
            <Text style={s.sheetHint}>{hint}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close announcement composer" disabled={posting} hitSlop={8} onPress={onClose} style={s.closeButton}>
            <Ionicons name="close" size={20} color={colors.ink} />
          </Pressable>
        </View>
        <View style={s.field}>
          <Reanimated.View style={message}>
            <TextInput accessibilityLabel="Announcement" autoFocus multiline maxLength={LIMIT} value={draft}
              onChangeText={onChange} placeholder={placeholder} placeholderTextColor={colors.muted}
              selectionColor={colors.ink} style={s.input} />
          </Reanimated.View>
        </View>
        <View style={s.footer}>
          <Text style={s.count}>{draft.length > LIMIT * .8 ? `${LIMIT - draft.length} left` : ''}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Post announcement" disabled={posting || !ready} onPress={onSend}
            style={({ pressed }) => [s.sendPill, (!ready && !sent) && s.disabled, sent && s.sendPillDone, pressed && s.pressed]}>
            {sent ? <Reanimated.View style={[s.sendInner, check]}><Ionicons name="checkmark" size={20} color={colors.inverse} /><Text style={s.sendText}>Posted</Text></Reanimated.View>
              : posting ? <ActivityIndicator color={colors.inverse} />
                : <Reanimated.View style={[s.sendInner, label]}><Text style={s.sendText}>Post</Text><Ionicons name="paper-plane" size={16} color={colors.inverse} /></Reanimated.View>}
          </Pressable>
        </View>
        {sent ? <PostedSuccess body={successBody} /> : null}
      </View>
    </View>
  </SmoothModal>;
}

/** The sheet becomes the same ink-and-white "Delivered" moment used across the app. */
function PostedSuccess({ body }: { body: string }) {
  const veil = useSharedValue(0);
  const copy = useSharedValue(0);
  useEffect(() => {
    veil.value = withTiming(1, { duration: 260, easing: ReEasing.bezier(.22, 1, .36, 1) });
    copy.value = withDelay(300, withTiming(1, { duration: 520, easing: ReEasing.bezier(.22, 1, .36, 1) }));
  }, [copy, veil]);
  const veilStyle = useAnimatedStyle(() => ({ opacity: veil.value }));
  const text = useAnimatedStyle(() => ({ opacity: copy.value, transform: [{ translateY: 10 * (1 - copy.value) }] }));
  return <Reanimated.View accessibilityLiveRegion="polite" style={[s.success, veilStyle]}>
    <SuccessTick size={76} delay={100} />
    <Reanimated.View style={[s.successCopy, text]}>
      <Text style={s.successTitle}>Announcement posted</Text>
      <Text style={s.successBody}>{body}</Text>
    </Reanimated.View>
  </Reanimated.View>;
}

const s = StyleSheet.create({
  success: { ...StyleSheet.absoluteFill, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', gap: 18 },
  successCopy: { alignItems: 'center', gap: 4 },
  successTitle: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 19, letterSpacing: -.4 },
  successBody: { color: '#FFFFFFB3', fontFamily: fonts.regular, fontSize: 13 },
  feed: { marginTop: 20, marginBottom: 8 },
  sheetHost: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, backgroundColor: colors.canvas },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 14 },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 14 },
  headCopy: { flex: 1 },
  sheetTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 19, letterSpacing: -.4 },
  sheetHint: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, marginTop: 3 },
  closeButton: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  field: { borderRadius: 20, backgroundColor: colors.surface, minHeight: 132, justifyContent: 'center' },
  input: { minHeight: 132, maxHeight: 220, textAlignVertical: 'top', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, fontFamily: fonts.regular, color: colors.ink, fontSize: 16, lineHeight: 23 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
  count: { color: colors.muted, fontFamily: fonts.medium, fontSize: 11 },
  sendPill: { minWidth: 112, height: 48, borderRadius: 999, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  sendPillDone: { backgroundColor: '#1E8E5A' },
  sendInner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sendText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  pressed: { transform: [{ scale: .97 }] },
  disabled: { opacity: .38 },
  detail: { fontFamily: fonts.regular, color: colors.muted, fontSize: 11 },
  earlier: { minHeight: 44, justifyContent: 'center' },
});
