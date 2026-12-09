import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Reanimated, { FadeIn, FadeOut, LinearTransition, ZoomIn, ZoomOut, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import { ReactionMenu, type BubbleRect } from './ReactionMenu';
import { CrashPadSheet } from './CrashPadSheet';
import { ProfileAvatar } from './ProfileAvatar';
import { ProfileFlag } from './ProfileFlag';
import type { PersonRow } from '../lib/liveRows';
import { copyText } from '../lib/crashPad';
import { groupReactions, type PostReaction, type PostRead } from '../lib/eventPostSocial';
import { useReducedMotion } from '../lib/motionPreferences';
import { useVerifiedMember } from '../lib/verifiedMembers';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

export type FeedPost = { id: string; body: string; created_at: string; author: PersonRow | null };

const TIME = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

/** Tweet-style stamp: "now", "12m", "3h", then "Yesterday", then "23 Nov". */
export function postStamp(iso: string) {
  const date = new Date(iso);
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 12) return `${Math.floor(minutes / 60)}h`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(date); day.setHours(0, 0, 0, 0);
  const offset = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  if (offset === 0) return TIME.format(date);
  if (offset === 1) return 'Yesterday';
  return DAY.format(date);
}

/** "9:12 pm today", "9:12 pm yesterday", "9:12 pm, 23 Nov". */
export function readStamp(iso: string) {
  const date = new Date(iso);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(date); day.setHours(0, 0, 0, 0);
  const offset = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  return offset === 0 ? `${TIME.format(date)} today` : offset === 1 ? `${TIME.format(date)} yesterday` : `${TIME.format(date)}, ${DAY.format(date)}`;
}

type Props = {
  post: FeedPost;
  viewerId: string | null;
  reactions: PostReaction[];
  reads: PostRead[];
  onReact: (emoji: string | null) => void;
  /** Shows a small menu button on your own posts. */
  onDelete?: () => void;
  /** An unread dot beside the name. */
  fresh?: boolean;
  first?: boolean;
};

/**
 * An announcement, drawn like a post: avatar, name, verified tick, @handle and time, then the text in
 * the system font (like chat). Hold it for the chat reaction bar; reactions sit under it as pills and
 * "Seen by" opens the readers.
 */
export function EventPostItem({ post, viewerId, reactions, reads, onReact, onDelete, fresh = false, first = false }: Props) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const reduced = useReducedMotion();
  useStampClock(post.created_at);
  const row = useRef<ComponentRef<typeof View>>(null);
  const [menu, setMenu] = useState<BubbleRect | null>(null);
  const [readers, setReaders] = useState(false);
  const own = Boolean(viewerId && post.author?.id === viewerId);
  const mine = reactions.find((reaction) => reaction.profile_id === viewerId)?.emoji ?? null;
  const groups = groupReactions(reactions, viewerId);
  const others = reads.filter((read) => read.profile_id !== post.author?.id);
  const canReact = Boolean(viewerId);

  const openMenu = () => {
    if (!canReact) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    row.current?.measureInWindow((x, y, width, height) => { if (width && height) setMenu({ x, y, width, height }); });
  };
  const openProfile = (profileId: string) => { void Haptics.selectionAsync().catch(() => undefined); navigation.navigate('Profile', { profileId }); };
  const toggle = (emoji: string) => { void Haptics.selectionAsync().catch(() => undefined); onReact(mine === emoji ? null : emoji); };

  return <View style={[s.row, !first && s.divided]}>
    <Pressable accessibilityHint={canReact ? 'Hold to react' : undefined} accessibilityLabel={`${fresh ? 'New. ' : ''}${post.author?.display_name ?? 'Event member'}: ${post.body}. ${postStamp(post.created_at)}`} accessibilityActions={canReact ? [{ name: 'longpress', label: 'React' }] : undefined} delayLongPress={320} onAccessibilityAction={openMenu} onLongPress={openMenu} style={({ pressed }) => [s.press, pressed && canReact && s.pressed]}>
      <View collapsable={false} ref={row}>
        <PostContent fresh={fresh} onDelete={own ? onDelete : undefined} onProfile={post.author ? () => openProfile(post.author!.id) : undefined} post={post} />
      </View>
    </Pressable>

    {groups.length || others.length ? <Reanimated.View layout={reduced ? undefined : LinearTransition.springify().damping(18).stiffness(220)} style={s.meta}>
      {groups.length ? <View style={s.pills}>
        {groups.map((group) => <ReactionChip count={group.count} emoji={group.emoji} key={group.emoji} mine={group.mine} onPress={canReact ? () => toggle(group.emoji) : undefined} />)}
        {canReact ? <Reanimated.View entering={reduced ? undefined : FadeIn.duration(180)}>
          <Pressable accessibilityLabel="Add a reaction" accessibilityRole="button" hitSlop={6} onPress={openMenu} style={({ pressed }) => [s.addChip, pressed && s.chipPressed]}><Ionicons color={colors.muted} name="happy-outline" size={15} /><Ionicons color={colors.muted} name="add" size={11} style={s.addPlus} /></Pressable>
        </Reanimated.View> : null}
      </View> : null}
      {others.length ? <SeenBy onPress={() => { void Haptics.selectionAsync().catch(() => undefined); setReaders(true); }} reads={others} /> : null}
    </Reanimated.View> : null}

    {menu ? <Modal animationType="none" navigationBarTranslucent onRequestClose={() => setMenu(null)} statusBarTranslucent transparent visible>
      <ReactionMenu current={mine} mine={false} onClose={() => setMenu(null)} onCopy={() => copyText(post.body)} onPick={(emoji) => onReact(mine === emoji ? null : emoji)} rect={menu}>
        <View style={[s.lifted, { width: menu.width + 24 }]}><PostContent post={post} /></View>
      </ReactionMenu>
    </Modal> : null}

    <ReadersSheet onClose={() => setReaders(false)} onProfile={(profileId) => { setReaders(false); setTimeout(() => openProfile(profileId), 260); }} reactions={reactions} reads={others} visible={readers} />
  </View>;
}

/** While a post's stamp is still relative ("now", "12m", "3h"), re-render each minute so it keeps counting. */
function useStampClock(iso: string) {
  const [, setTick] = useState(0);
  const recent = Date.now() - new Date(iso).getTime() < 12 * 3_600_000;
  useEffect(() => {
    if (!recent) return;
    const timer = setInterval(() => setTick((value) => value + 1), 60_000);
    return () => clearInterval(timer);
  }, [recent]);
}

function PostContent({ post, fresh = false, onProfile, onDelete }: { post: FeedPost; fresh?: boolean; onProfile?: () => void; onDelete?: () => void }) {
  const verified = useVerifiedMember(post.author?.id);
  const author = post.author;
  return <View style={s.content}>
    <Pressable accessibilityLabel={author ? `Open ${author.display_name}'s profile` : undefined} accessibilityRole={onProfile ? 'button' : undefined} disabled={!onProfile} hitSlop={4} onPress={onProfile} style={s.avatar}>
      <ProfileAvatar name={author?.display_name} size={40} uri={author?.avatar_url} />
    </Pressable>
    <View style={s.copy}>
      <View style={s.byline}>
        <Text numberOfLines={1} onPress={onProfile} style={s.name}>{author?.display_name ?? 'Event member'}</Text>
        <ProfileFlag profileId={author?.id} size={12} verifiedSize={verified ? 15 : undefined} />
        <Text numberOfLines={1} style={s.handle}>{author?.handle ? <>@{author.handle}<Text style={s.dotSep}> · </Text></> : null}{postStamp(post.created_at)}</Text>
        {fresh ? <View accessibilityLabel="New" style={s.freshDot} /> : null}
        {onDelete ? <Pressable accessibilityLabel="Delete announcement" accessibilityRole="button" hitSlop={10} onPress={onDelete} style={({ pressed }) => [s.more, pressed && s.chipPressed]}><Ionicons color={colors.faint} name="ellipsis-horizontal" size={16} /></Pressable> : null}
      </View>
      <Text selectable={false} style={s.body}>{post.body}</Text>
    </View>
  </View>;
}

/** One emoji with its count. Springs in, and gives a small bounce when the count changes. */
function ReactionChip({ emoji, count, mine, onPress }: { emoji: string; count: number; mine: boolean; onPress?: () => void }) {
  const reduced = useReducedMotion();
  const bounce = useSharedValue(1);
  const last = useRef(count);
  useEffect(() => {
    if (last.current === count) return;
    last.current = count;
    if (reduced) return;
    bounce.value = withSequence(withTiming(1.18, { duration: 90 }), withSpring(1, { damping: 9, stiffness: 320, mass: .6 }));
  }, [bounce, count, reduced]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: bounce.value }] }));
  return <Reanimated.View entering={reduced ? FadeIn.duration(120) : ZoomIn.springify().damping(12).stiffness(280)} exiting={reduced ? FadeOut.duration(100) : ZoomOut.duration(140)} layout={reduced ? undefined : LinearTransition.springify().damping(18).stiffness(240)}>
    <Pressable accessibilityLabel={`${emoji} ${count}${mine ? ', including you' : ''}`} accessibilityRole="button" accessibilityState={{ selected: mine }} disabled={!onPress} hitSlop={4} onPress={onPress} style={({ pressed }) => [s.chip, mine && s.chipMine, pressed && s.chipPressed]}>
      <Reanimated.View style={[s.chipInner, pop]}>
        <Text style={s.chipEmoji}>{emoji}</Text>
        <Text style={[s.chipCount, mine && s.chipCountMine]}>{count}</Text>
      </Reanimated.View>
    </Pressable>
  </Reanimated.View>;
}

/** "Seen by 4" with up to three small overlapping faces. */
function SeenBy({ reads, onPress }: { reads: PostRead[]; onPress: () => void }) {
  const faces = reads.slice(0, 3);
  return <Pressable accessibilityHint="Shows who has seen this" accessibilityLabel={`Seen by ${reads.length}`} accessibilityRole="button" hitSlop={8} onPress={onPress} style={({ pressed }) => [s.seen, pressed && s.chipPressed]}>
    <View style={[s.faces, { width: 18 + (faces.length - 1) * 11 }]}>
      {faces.map((read, index) => <View key={read.profile_id} style={[s.face, { left: index * 11, zIndex: faces.length - index }]}><ProfileAvatar name={read.profile?.display_name} size={18} uri={read.profile?.avatar_url} /></View>)}
    </View>
    <Text style={s.seenText}>Seen by {reads.length}</Text>
  </Pressable>;
}

/** Everyone who has seen a post, newest first, each with a mini profile. Tap one to open them. */
export function ReadersSheet({ visible, reads, reactions, onClose, onProfile }: { visible: boolean; reads: PostRead[]; reactions: PostReaction[]; onClose: () => void; onProfile: (profileId: string) => void }) {
  return <CrashPadSheet kicker="SEEN BY" onClose={onClose} title={reads.length === 1 ? '1 person' : `${reads.length} people`} visible={visible}>
    <View style={s.readers}>
      {reads.map((read, index) => <Reanimated.View entering={FadeIn.delay(Math.min(index, 8) * 30).duration(220)} key={read.profile_id}>
        <ReaderRow emoji={reactions.find((reaction) => reaction.profile_id === read.profile_id)?.emoji ?? null} onPress={() => onProfile(read.profile_id)} read={read} />
      </Reanimated.View>)}
    </View>
  </CrashPadSheet>;
}

function ReaderRow({ read, emoji, onPress }: { read: PostRead; emoji: string | null; onPress: () => void }) {
  const verified = useVerifiedMember(read.profile_id);
  const person = read.profile;
  return <Pressable accessibilityLabel={`${person?.display_name ?? 'Member'}, seen ${readStamp(read.read_at)}`} accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.reader, pressed && s.readerPressed]}>
    <View>
      <ProfileAvatar name={person?.display_name} size={44} uri={person?.avatar_url} />
      {emoji ? <View style={s.readerEmoji}><Text style={s.readerEmojiText}>{emoji}</Text></View> : null}
    </View>
    <View style={s.readerCopy}>
      <View style={s.readerName}><Text numberOfLines={1} style={s.name}>{person?.display_name ?? 'Member'}</Text><ProfileFlag profileId={read.profile_id} size={12} verifiedSize={verified ? 15 : undefined} /></View>
      <Text numberOfLines={1} style={s.handle}>{person?.handle ? `@${person.handle}` : ''}</Text>
    </View>
    <View style={s.readerWhen}>
      <Ionicons color={colors.faint} name="checkmark-done" size={14} />
      <Text style={s.readerTime}>{readStamp(read.read_at)}</Text>
    </View>
  </Pressable>;
}

const s = StyleSheet.create({
  row: { paddingVertical: 14 },
  divided: { borderTopColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth },
  press: { borderRadius: 16, marginHorizontal: -8, paddingHorizontal: 8, paddingVertical: 2 },
  pressed: { backgroundColor: colors.surface },
  content: { flexDirection: 'row', gap: 12 },
  avatar: { paddingTop: 1 },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  byline: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 20 },
  name: { flexShrink: 1, fontFamily: fonts.semibold, color: colors.ink, fontSize: 14 },
  handle: { flexShrink: 2, fontFamily: fonts.regular, color: colors.muted, fontSize: 12 },
  dotSep: { color: colors.faint },
  freshDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.ink, marginLeft: 2 },
  more: { marginLeft: 'auto', width: 28, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  // System font on purpose, like chat messages.
  body: { color: colors.ink, fontSize: 15.5, lineHeight: 22 },
  meta: { marginLeft: 52, marginTop: 10, gap: 10 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  chip: { minHeight: 30, borderRadius: 15, paddingHorizontal: 10, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.surface, justifyContent: 'center' },
  chipMine: { backgroundColor: '#E8EEFB', borderColor: '#BFD0F4' },
  chipPressed: { opacity: .7 },
  chipInner: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  chipEmoji: { fontSize: 15, lineHeight: 20 },
  chipCount: { fontSize: 12.5, fontWeight: '600', color: colors.muted },
  chipCountMine: { color: '#1F4FB8' },
  addChip: { width: 38, height: 30, borderRadius: 15, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
  addPlus: { marginLeft: -2, marginTop: -8 },
  seen: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 24, borderRadius: 12 },
  faces: { height: 20 },
  face: { position: 'absolute', top: 0, borderRadius: 11, borderWidth: 1.5, borderColor: colors.canvas, backgroundColor: colors.canvas },
  seenText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12 },
  lifted: { backgroundColor: colors.canvas, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 12, marginHorizontal: -12, marginVertical: -10 },
  readers: { marginTop: 10, gap: 2 },
  reader: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, paddingHorizontal: 8, marginHorizontal: -8 },
  readerPressed: { backgroundColor: colors.surface },
  readerEmoji: { position: 'absolute', right: -4, bottom: -3, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: .12, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  readerEmojiText: { fontSize: 12, lineHeight: 16 },
  readerCopy: { flex: 1, minWidth: 0, gap: 2 },
  readerName: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  readerWhen: { alignItems: 'flex-end', gap: 2 },
  readerTime: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11 },
});
