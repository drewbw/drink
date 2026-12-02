import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Clipboard, FlatList, Keyboard, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Reanimated, { Easing, FadeIn, FadeInDown, FadeOut, LinearTransition, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { ProfileAvatar } from './ProfileAvatar';
import { ProfileFlag } from './ProfileFlag';
import { useVerifiedMember } from '../lib/verifiedMembers';
import { useKeyboardInset } from './useKeyboardInset';
import { AppAlert as Alert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { getMyProfile } from '../lib/profile';
import { useReducedMotion } from '../lib/motionPreferences';
import { playSound } from '../lib/sounds';
import type { Moment } from '../lib/moments';
import {
  addMomentComment, commentAge, COMMENT_MAX, COMMENT_QUICK_EMOJI, COMMENT_REACTIONS, COMMENT_REPORT_REASONS, compactCount, countComments,
  deleteMomentComment, reactToMomentComment, reportMomentComment, threadComments, useMomentComments, type MomentComment,
} from '../lib/momentComments';
import { colors, fonts } from '../theme';

type Me = { id: string; name: string; avatar: string | null };
const HEART = '#FF3B5C';
const ACCENT = '#2449B8';

/**
 * The comments on one moment, as a tall sheet over the moment: newest conversations first, replies tucked under
 * their comment ("View 3 replies"), a heart on every comment (long-press for any reaction, reply, copy, delete or
 * report), and a composer with quick emoji that stays above the keyboard. Live: what others write appears as they
 * post it.
 */
export function MomentCommentsSheet({ post, focusComment, onClose, onCount, onProfile }: {
  post: Moment | null;
  /** Opened from a notification about this comment: its thread opens and it glows briefly. */
  focusComment?: string | null;
  onClose: () => void;
  /** The live count, so the sidebar matches the sheet. */
  onCount: (postId: string, count: number) => void;
  onProfile: (profileId: string) => void;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const reduced = useReducedMotion();
  const postId = post?.id ?? null;
  const { data, error, loading, reload, update, hold, settle } = useMomentComments(postId);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<MomentComment | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<MomentComment | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [glow, setGlow] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const list = useRef<FlatList<ReturnType<typeof threadComments>[number]>>(null);
  const openedAt = useRef(Date.now());
  const sending = useRef(false);
  const [flights, setFlights] = useState(0);

  // Fresh state for each moment.
  useEffect(() => {
    if (!postId) return;
    openedAt.current = Date.now();
    setText(''); setReplyTo(null); setMenu(null); setExpanded(new Set()); setGlow(null);
  }, [postId]);
  useEffect(() => {
    if (!postId || me) return;
    void getMyProfile().then(({ profile }) => {
      if (profile) setMe({ id: profile.id, name: profile.display_name || profile.handle || 'You', avatar: profile.avatar_url ?? null });
    }).catch(() => undefined);
  }, [postId, me]);

  const comments = data?.comments ?? [];
  const threads = useMemo(() => threadComments(comments), [comments]);
  const count = countComments(comments);
  useEffect(() => { if (postId && data) onCount(postId, count); }, [postId, data, count, onCount]);

  // From a notification: open the thread holding that comment and let it glow for a moment.
  const focused = useRef<string | null>(null);
  useEffect(() => {
    if (!focusComment || !data || focused.current === focusComment) return;
    const target = data.comments.find((comment) => comment.id === focusComment);
    if (!target) return;
    focused.current = focusComment;
    if (target.parent_id) setExpanded((current) => new Set(current).add(target.parent_id!));
    setGlow(target.id);
    const timer = setTimeout(() => setGlow(null), 2200);
    return () => clearTimeout(timer);
  }, [focusComment, data]);

  const close = useCallback(() => { Keyboard.dismiss(); setMenu(null); onClose(); }, [onClose]);
  const canComment = data?.can_comment ?? false;

  const startReply = useCallback((comment: MomentComment) => {
    setMenu(null);
    setReplyTo(comment);
    setExpanded((current) => new Set(current).add(comment.parent_id ?? comment.id));
    setTimeout(() => input.current?.focus(), 60);
  }, []);

  const send = async () => {
    const body = text.trim();
    if (!post || !body || sending.current || body.length > COMMENT_MAX) return;
    sending.current = true;
    setFlights((count) => count + 1);
    const parent = replyTo;
    const temp: MomentComment = {
      id: `pending-${Date.now()}`, post_id: post.id, parent_id: parent ? parent.parent_id ?? parent.id : null,
      reply_to_name: parent?.parent_id && !parent.mine ? parent.author_name : null,
      author_id: me?.id ?? 'me', author_name: me?.name ?? 'You', avatar_url: me?.avatar ?? null, body,
      created_at: new Date().toISOString(), deleted: false, mine: true, by_author: post.is_mine, can_delete: false,
      reactions: {}, reaction_count: 0, my_reaction: null, pending: true,
    };
    setText(''); setReplyTo(null);
    hold();
    update((current) => [...current, temp]);
    if (temp.parent_id) setExpanded((current) => new Set(current).add(temp.parent_id!));
    else requestAnimationFrame(() => list.current?.scrollToOffset({ offset: 0, animated: !reduced }));
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    try {
      const saved = await addMomentComment(post.id, body, parent?.id);
      update((current) => current.map((comment) => comment.id === temp.id ? saved : comment));
      playSound('tap');
    } catch (cause) {
      update((current) => current.filter((comment) => comment.id !== temp.id));
      setText((current) => current || body);
      if (parent) setReplyTo(parent);
      Alert.alert('Couldn’t post your comment', errorText(cause));
    } finally {
      sending.current = false;
      settle();
    }
  };

  const react = useCallback((comment: MomentComment, emoji: string | null) => {
    if (comment.pending || comment.deleted) return;
    setMenu(null);
    const previous = comment.my_reaction;
    const next = previous === emoji ? null : emoji;
    void Haptics.selectionAsync().catch(() => undefined);
    const tally = { ...comment.reactions };
    if (previous) { tally[previous] = Math.max(0, (tally[previous] ?? 1) - 1); if (!tally[previous]) delete tally[previous]; }
    if (next) tally[next] = (tally[next] ?? 0) + 1;
    hold();
    update((current) => current.map((item) => item.id === comment.id
      ? { ...item, my_reaction: next, reactions: tally, reaction_count: Math.max(0, item.reaction_count + (next ? 1 : 0) - (previous ? 1 : 0)) } : item));
    void reactToMomentComment(comment.id, next)
      .then((saved) => update((current) => current.map((item) => item.id === comment.id ? { ...saved, pending: false } : item)))
      .catch((cause) => {
        update((current) => current.map((item) => item.id === comment.id ? comment : item));
        Alert.alert('Couldn’t react', errorText(cause));
      })
      .finally(settle);
  }, [hold, settle, update]);

  const remove = useCallback((comment: MomentComment) => {
    setMenu(null);
    Alert.alert('Delete comment?', comment.mine ? 'It will be removed for everyone.' : 'It will be removed from your moment for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => {
        const keepsThread = !comment.parent_id && comments.some((item) => item.parent_id === comment.id && !item.deleted);
        hold();
        update((current) => current
          .map((item) => item.id === comment.id && keepsThread ? { ...item, deleted: true, body: '', reactions: {}, reaction_count: 0, my_reaction: null, can_delete: false } : item)
          .filter((item) => keepsThread || item.id !== comment.id));
        void deleteMomentComment(comment.id)
          .catch((cause) => { Alert.alert('Couldn’t delete', errorText(cause)); })
          .finally(settle);
      } },
    ]);
  }, [comments, hold, settle, update]);

  const report = useCallback((comment: MomentComment) => {
    setMenu(null);
    Alert.alert('Report comment', 'Choose the reason. Reports are kept for review.', [
      ...COMMENT_REPORT_REASONS.map((reason) => ({ text: reason, onPress: () => {
        void reportMomentComment(comment.id, reason)
          .then(() => Alert.alert('Thanks for telling us', 'We’ll take a look.'))
          .catch((cause) => Alert.alert('Couldn’t report', errorText(cause)));
      } })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  }, []);

  const toggleThread = useCallback((id: string) => {
    setExpanded((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }, []);
  const openProfile = useCallback((profileId: string) => { close(); onProfile(profileId); }, [close, onProfile]);

  const sheetHeight = Math.max(320, Math.min(height * .8, height - keyboard - insets.top - 12));
  const remaining = COMMENT_MAX - text.length;
  const canSend = text.trim().length > 0 && remaining >= 0;

  return <SmoothModal visible={Boolean(post)} motion="sheet" transparent statusBarTranslucent onRequestClose={close}>
    <View style={[s.host, { paddingBottom: keyboard }]}>
      <Pressable accessibilityLabel="Close comments" onPress={close} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={[s.sheet, { height: sheetHeight }]}>
        <SheetGrip style={s.grip} />
        <View style={s.header}>
          <View style={s.headerSide} />
          <Text accessibilityRole="header" style={s.title}>{data ? count ? `${compactCount(count)} ${count === 1 ? 'comment' : 'comments'}` : 'Comments' : 'Comments'}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close comments" hitSlop={10} onPress={close} style={[s.headerSide, s.closeButton]}>
            <Ionicons name="close" size={22} color={colors.ink} />
          </Pressable>
        </View>
        <View style={s.divider} />

        {!data ? <View style={s.center}>
          {loading ? <ActivityIndicator color={colors.muted} /> : <>
            <Ionicons name="cloud-offline-outline" size={30} color="#BDBDB5" />
            <Text style={s.emptyBody}>{error || 'Couldn’t load comments.'}</Text>
            <Pressable accessibilityRole="button" onPress={() => void reload()} style={s.retry}><Text style={s.retryText}>Try again</Text></Pressable>
          </>}
        </View> : <FlatList
          ref={list}
          data={threads}
          keyExtractor={(thread) => thread.comment.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={threads.length ? s.listContent : s.emptyContent}
          ListEmptyComponent={<Reanimated.View entering={FadeIn.duration(220)} style={s.empty}>
            <Ionicons name="chatbubble-ellipses-outline" size={34} color="#C9C9C2" />
            <Text style={s.emptyTitle}>No comments yet</Text>
            <Text style={s.emptyBody}>{canComment ? 'Start the conversation.' : 'Comments are closed on this moment.'}</Text>
          </Reanimated.View>}
          renderItem={({ item: thread }) => <View>
            <CommentRow comment={thread.comment} glow={glow === thread.comment.id} fresh={Date.parse(thread.comment.created_at) > openedAt.current - 1000}
              canReply={canComment} onReply={startReply} onReact={react} onMenu={setMenu} onProfile={openProfile} reduced={reduced} />
            {thread.replies.length ? expanded.has(thread.comment.id) ? <>
              {thread.replies.map((reply) => <CommentRow key={reply.id} comment={reply} reply glow={glow === reply.id} fresh={Date.parse(reply.created_at) > openedAt.current - 1000}
                canReply={canComment} onReply={startReply} onReact={react} onMenu={setMenu} onProfile={openProfile} reduced={reduced} />)}
              <Pressable accessibilityRole="button" onPress={() => toggleThread(thread.comment.id)} style={s.threadToggle}>
                <View style={s.threadLine} /><Text style={s.threadText}>Hide replies</Text>
              </Pressable>
            </> : <Pressable accessibilityRole="button" onPress={() => toggleThread(thread.comment.id)} style={s.threadToggle}>
              <View style={s.threadLine} /><Text style={s.threadText}>View {thread.replies.length} {thread.replies.length === 1 ? 'reply' : 'replies'}</Text>
            </Pressable> : null}
          </View>}
        />}

        {canComment ? <View style={[s.composer, { paddingBottom: keyboard ? 22 : Math.max(insets.bottom, 12) }]}>
          {replyTo ? <Reanimated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)} style={s.replyBar}>
            <Text numberOfLines={1} style={s.replyText}>Replying to <Text style={s.replyName}>{replyTo.mine ? 'yourself' : replyTo.author_name}</Text></Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Cancel reply" hitSlop={10} onPress={() => setReplyTo(null)}><Ionicons name="close" size={16} color={colors.muted} /></Pressable>
          </Reanimated.View> : null}
          <View style={s.quickRow}>
            {COMMENT_QUICK_EMOJI.map((emoji) => <Pressable key={emoji} accessibilityRole="button" accessibilityLabel={`Add ${emoji}`} hitSlop={4}
              onPress={() => setText((current) => (current + emoji).slice(0, COMMENT_MAX))} style={({ pressed }) => [s.quick, pressed && s.pressed]}>
              <Text allowFontScaling={false} style={s.quickText}>{emoji}</Text>
            </Pressable>)}
          </View>
          <View style={s.inputRow}>
            <ProfileAvatar name={me?.name} uri={me?.avatar} size={34} round />
            <View style={s.field}>
              <TextInput
                ref={input}
                accessibilityLabel={replyTo ? `Reply to ${replyTo.author_name}` : 'Add a comment'}
                value={text}
                onChangeText={setText}
                placeholder={replyTo ? `Reply to ${replyTo.mine ? 'yourself' : replyTo.author_name.split(' ')[0]}…` : post?.is_mine ? 'Add a comment…' : `Add a comment for ${post?.author_name.split(' ')[0] ?? 'them'}…`}
                placeholderTextColor="#9A9A93"
                selectionColor={colors.ink}
                multiline
                maxLength={COMMENT_MAX + 20}
                style={s.input}
              />
              {remaining < 60 ? <Text style={[s.remaining, remaining < 0 && s.remainingOver]}>{remaining}</Text> : null}
              <Pressable accessibilityRole="button" accessibilityLabel="Post comment" accessibilityState={{ disabled: !canSend }} disabled={!canSend} onPress={() => void send()}
                style={({ pressed }) => [s.send, !canSend && s.sendOff, pressed && s.pressed]}>
                <SendPlane flights={flights} reduced={reduced} />
              </Pressable>
            </View>
          </View>
        </View> : data ? <View style={[s.closed, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          <Ionicons name="lock-closed-outline" size={14} color={colors.muted} /><Text style={s.closedText}>Comments are closed on this moment.</Text>
        </View> : null}

        {menu ? <CommentMenu comment={menu} canReply={canComment} onClose={() => setMenu(null)} onReact={react} onReply={startReply}
          onCopy={(comment) => { Clipboard.setString(comment.body); setMenu(null); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); }}
          onDelete={remove} onReport={report} bottom={Math.max(insets.bottom, 12)} /> : null}
      </View>
    </View>
  </SmoothModal>;
}

const CommentRow = memo(function CommentRow({ comment, reply = false, glow, fresh, canReply, onReply, onReact, onMenu, onProfile, reduced }: {
  comment: MomentComment; reply?: boolean; glow: boolean; fresh: boolean; canReply: boolean; reduced: boolean;
  onReply: (comment: MomentComment) => void; onReact: (comment: MomentComment, emoji: string | null) => void;
  onMenu: (comment: MomentComment) => void; onProfile: (profileId: string) => void;
}) {
  const pop = useSharedValue(1);
  const heartStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const lastTap = useRef(0);
  // The same marks as everywhere else beside a name: the blue tick, the Platinum diamond and their flag.
  const verified = useVerifiedMember(comment.deleted ? null : comment.author_id);
  const liked = Boolean(comment.my_reaction);
  const toggleHeart = () => {
    if (!reduced) pop.value = withSequence(withTiming(1.35, { duration: 110 }), withSpring(1, { damping: 8, stiffness: 260 }));
    onReact(comment, liked ? null : '❤️');
  };
  // Top three reactions on the comment, most-used first.
  const summary = Object.entries(comment.reactions).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([emoji]) => emoji);
  const label = `${comment.author_name}${verified ? ', verified' : ''}, ${commentAge(comment.created_at)}: ${comment.deleted ? 'comment deleted' : comment.body}`;
  return <Reanimated.View entering={fresh && !reduced ? FadeInDown.duration(240) : undefined} layout={reduced ? undefined : LinearTransition.duration(200)}
    style={[s.row, reply && s.replyRow, glow && s.rowGlow, comment.pending && s.rowPending]}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${comment.author_name}'s profile`} disabled={comment.deleted} onPress={() => onProfile(comment.author_id)}>
      <ProfileAvatar name={comment.author_name} uri={comment.deleted ? null : comment.avatar_url} size={reply ? 28 : 36} round />
    </Pressable>
    <Pressable accessibilityLabel={label} accessibilityHint={comment.deleted ? undefined : 'Double tap to like. Long press for more.'} disabled={comment.deleted || comment.pending}
      delayLongPress={320}
      onLongPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined); onMenu(comment); }}
      onPress={() => { const now = Date.now(); if (now - lastTap.current < 300 && !liked) toggleHeart(); lastTap.current = now; }}
      style={s.copy}>
      <View style={s.metaLine}>
        <Text numberOfLines={1} style={s.name}>{comment.deleted ? 'Deleted' : comment.author_name}</Text>
        {!comment.deleted ? <ProfileFlag profileId={comment.author_id} size={11} verifiedSize={verified ? 13 : undefined} /> : null}
        <Text style={s.age}>{comment.pending ? 'Posting…' : commentAge(comment.created_at)}</Text>
      </View>
      {comment.deleted ? <Text style={s.deleted}>This comment was deleted.</Text>
        : <Text style={s.body}>{comment.reply_to_name ? <Text style={s.mention}>@{comment.reply_to_name} </Text> : null}{comment.body}</Text>}
      {!comment.deleted ? <View style={s.actions}>
        {canReply && !comment.pending ? <Pressable accessibilityRole="button" accessibilityLabel={`Reply to ${comment.author_name}`} hitSlop={8} onPress={() => onReply(comment)}>
          <Text style={s.action}>Reply</Text>
        </Pressable> : null}
        {comment.reaction_count > 0 ? <Pressable accessibilityRole="button" accessibilityLabel={`${comment.reaction_count} reactions. Long press the comment to react.`} hitSlop={8} onPress={() => onMenu(comment)} style={s.summary}>
          <Text allowFontScaling={false} style={s.summaryEmoji}>{summary.join('')}</Text>
          <Text style={s.summaryCount}>{compactCount(comment.reaction_count)}</Text>
        </Pressable> : null}
      </View> : null}
    </Pressable>
    {!comment.deleted ? <Pressable accessibilityRole="button" accessibilityLabel={liked ? 'Remove your reaction' : 'Like comment'} accessibilityState={{ selected: liked }}
      disabled={comment.pending} hitSlop={10} onPress={toggleHeart} style={s.heart}>
      <Reanimated.View style={heartStyle}>
        {comment.my_reaction && comment.my_reaction !== '❤️'
          ? <Text allowFontScaling={false} style={s.heartEmoji}>{comment.my_reaction}</Text>
          : <Ionicons name={liked ? 'heart' : 'heart-outline'} size={17} color={liked ? HEART : '#A2A39E'} />}
      </Reanimated.View>
    </Pressable> : <View style={s.heart} />}
  </Reanimated.View>;
});

/**
 * The send button's paper plane. Each send it takes off up and to the right, out of the button, then glides back
 * in from the lower left and settles, ready for the next one.
 */
function SendPlane({ flights, reduced }: { flights: number; reduced: boolean }) {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const fade = useSharedValue(1);
  const tilt = useSharedValue(0);
  useEffect(() => {
    if (!flights || reduced) return;
    const away = { duration: 260, easing: Easing.in(Easing.cubic) };
    // Off: a little wind-up, then away up-right, tilting into the climb and fading as it leaves.
    x.value = withSequence(withTiming(-2, { duration: 70 }), withTiming(30, away), withTiming(-22, { duration: 0 }), withDelay(140, withSpring(0, { damping: 13, stiffness: 190, mass: .7 })));
    y.value = withSequence(withTiming(2, { duration: 70 }), withTiming(-30, away), withTiming(20, { duration: 0 }), withDelay(140, withSpring(0, { damping: 13, stiffness: 190, mass: .7 })));
    tilt.value = withSequence(withTiming(-8, { duration: 70 }), withTiming(-18, away), withTiming(12, { duration: 0 }), withDelay(140, withSpring(0, { damping: 11, stiffness: 170 })));
    fade.value = withSequence(withTiming(1, { duration: 70 }), withTiming(0, away), withDelay(140, withTiming(1, { duration: 180 })));
  }, [fade, flights, reduced, tilt, x, y]);
  const style = useAnimatedStyle(() => ({ opacity: fade.value, transform: [{ translateX: x.value }, { translateY: y.value }, { rotate: `${tilt.value}deg` }] }));
  return <Reanimated.View style={style}><Ionicons name="paper-plane" size={16} color="#FFFFFF" style={s.plane} /></Reanimated.View>;
}

/** Long-press panel: any reaction, then reply, copy, delete (yours, or anything on your moment) or report. */
function CommentMenu({ comment, canReply, bottom, onClose, onReact, onReply, onCopy, onDelete, onReport }: {
  comment: MomentComment; canReply: boolean; bottom: number; onClose: () => void;
  onReact: (comment: MomentComment, emoji: string | null) => void; onReply: (comment: MomentComment) => void;
  onCopy: (comment: MomentComment) => void; onDelete: (comment: MomentComment) => void; onReport: (comment: MomentComment) => void;
}) {
  return <View style={StyleSheet.absoluteFill}>
    <Reanimated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(120)} style={[StyleSheet.absoluteFill, s.menuScrim]}>
      <Pressable accessibilityLabel="Close comment options" onPress={onClose} style={StyleSheet.absoluteFill} />
    </Reanimated.View>
    <Reanimated.View entering={FadeInDown.duration(220)} exiting={FadeOut.duration(120)} style={[s.menu, { paddingBottom: bottom }]}>
      <Text numberOfLines={2} style={s.menuQuote}><Text style={s.menuQuoteName}>{comment.author_name} </Text>{comment.body}</Text>
      <View style={s.menuReactions}>
        {COMMENT_REACTIONS.map((emoji) => <Pressable key={emoji} accessibilityRole="button" accessibilityLabel={comment.my_reaction === emoji ? `Remove ${emoji}` : `React ${emoji}`}
          accessibilityState={{ selected: comment.my_reaction === emoji }} onPress={() => onReact(comment, emoji)}
          style={({ pressed }) => [s.menuEmoji, comment.my_reaction === emoji && s.menuEmojiOn, pressed && s.pressed]}>
          <Text allowFontScaling={false} style={s.menuEmojiText}>{emoji}</Text>
        </Pressable>)}
      </View>
      {canReply ? <MenuRow icon="arrow-undo-outline" label="Reply" onPress={() => onReply(comment)} /> : null}
      <MenuRow icon="copy-outline" label="Copy text" onPress={() => onCopy(comment)} />
      {comment.can_delete ? <MenuRow icon="trash-outline" label="Delete" destructive onPress={() => onDelete(comment)} /> : null}
      {!comment.mine ? <MenuRow icon="flag-outline" label="Report" onPress={() => onReport(comment)} /> : null}
    </Reanimated.View>
  </View>;
}

function MenuRow({ icon, label, destructive = false, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; destructive?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.menuRow, pressed && s.menuRowPressed]}>
    <Ionicons name={icon} size={19} color={destructive ? '#D93A3A' : colors.ink} />
    <Text style={[s.menuLabel, destructive && s.menuDestructive]}>{label}</Text>
  </Pressable>;
}

const s = StyleSheet.create({
  host: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: colors.canvas, overflow: 'hidden' },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginTop: 10 },
  header: { height: 46, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 },
  headerSide: { width: 40, height: 40 },
  closeButton: { alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, textAlign: 'center', color: colors.ink, fontFamily: fonts.bold, fontSize: 15, letterSpacing: -.2 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 32 },
  retry: { minHeight: 40, paddingHorizontal: 18, borderRadius: 20, justifyContent: 'center', backgroundColor: colors.surface },
  retryText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  listContent: { paddingTop: 8, paddingBottom: 12 },
  emptyContent: { flexGrow: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 32, paddingBottom: 30 },
  emptyTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 17, marginTop: 6 },
  emptyBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, textAlign: 'center', lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, paddingLeft: 16, paddingRight: 8, paddingVertical: 9 },
  replyRow: { paddingLeft: 63, paddingVertical: 7 },
  rowGlow: { backgroundColor: '#EEF3FF' },
  rowPending: { opacity: .55 },
  copy: { flex: 1, minWidth: 0 },
  metaLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  name: { flexShrink: 1, color: colors.ink, fontFamily: fonts.bold, fontSize: 12.5 },
  age: { color: colors.faint, fontFamily: fonts.medium, fontSize: 11.5 },
  body: { marginTop: 2, color: colors.ink, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  mention: { color: ACCENT, fontFamily: fonts.semibold },
  deleted: { marginTop: 2, color: colors.faint, fontFamily: fonts.regular, fontSize: 13.5, fontStyle: 'italic' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 6, minHeight: 18 },
  action: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 12 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, height: 22, borderRadius: 11, backgroundColor: colors.surface },
  summaryEmoji: { fontSize: 12, lineHeight: 16 },
  summaryCount: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11.5, fontVariant: ['tabular-nums'] },
  heart: { width: 36, minHeight: 36, alignItems: 'center', paddingTop: 6 },
  heartEmoji: { fontSize: 16, lineHeight: 20 },
  threadToggle: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 63, paddingVertical: 6, marginBottom: 4 },
  threadLine: { width: 24, height: StyleSheet.hairlineWidth * 2, backgroundColor: '#CFCFC9' },
  threadText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 12 },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, paddingTop: 8, paddingHorizontal: 12, backgroundColor: colors.canvas },
  replyBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 6, paddingBottom: 8 },
  replyText: { flex: 1, color: colors.muted, fontFamily: fonts.medium, fontSize: 12.5 },
  replyName: { color: colors.ink, fontFamily: fonts.semibold },
  quickRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4, paddingBottom: 8 },
  quick: { width: 36, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17 },
  quickText: { fontSize: 22, lineHeight: 28 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 9 },
  field: { flex: 1, minHeight: 42, maxHeight: 128, borderRadius: 21, paddingLeft: 15, paddingRight: 5, flexDirection: 'row', alignItems: 'flex-end', backgroundColor: colors.surface },
  input: { flex: 1, minHeight: 42, maxHeight: 124, paddingTop: 11, paddingBottom: 10, color: colors.ink, fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 20, textAlignVertical: 'top' },
  remaining: { alignSelf: 'center', marginHorizontal: 6, color: colors.muted, fontFamily: fonts.semibold, fontSize: 11, fontVariant: ['tabular-nums'] },
  remainingOver: { color: '#D93A3A' },
  send: { width: 32, height: 32, borderRadius: 16, marginBottom: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink, overflow: 'hidden' },
  sendOff: { backgroundColor: '#C9C9C2' },
  plane: { marginLeft: -2, marginBottom: -1 },
  closed: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  closedText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12.5 },
  pressed: { opacity: .6 },
  menuScrim: { backgroundColor: '#11110F33' },
  menu: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 16, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: colors.canvas,
    shadowColor: '#000', shadowOpacity: .14, shadowRadius: 18, shadowOffset: { width: 0, height: -4 }, elevation: 12 },
  menuQuote: { paddingHorizontal: 20, color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  menuQuoteName: { color: colors.ink, fontFamily: fonts.semibold },
  menuReactions: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  menuEmoji: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  menuEmojiOn: { backgroundColor: '#E1E8FA', borderWidth: 1.5, borderColor: ACCENT },
  menuEmojiText: { fontSize: 24, lineHeight: 30 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50, paddingHorizontal: 22 },
  menuRowPressed: { backgroundColor: colors.surface },
  menuLabel: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15 },
  menuDestructive: { color: '#D93A3A' },
});
