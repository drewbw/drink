import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentRef } from 'react';
import {
  ActivityIndicator, AppState, Clipboard, FlatList, Keyboard, Modal,
  Platform, Pressable, StyleSheet, Text, TextInput, View, type ListRenderItemInfo,
} from 'react-native';
import Reanimated, {
  FadeIn, FadeOut, LayoutAnimationConfig,
  KeyboardState, cancelAnimation, useAnimatedKeyboard, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withDelay, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { randomUUID } from 'expo-crypto';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { ProfileFlag } from '../components/ProfileFlag';
import { PresenceSubtitle } from '../components/PresenceSubtitle';
import {
  BubblePress, ChatMediaCard, DraftMediaCard, JumpToLatest, MessageEnter, MessageQuote, MessageReplyStrip, MomentQuote,
  Pulse, ReactionMenu, ReactionPill, ReactionSheet, ReplyStrip, SendArrow, SpringReveal, SwipeToReply, Ticks, TypingSlot,
  DictationMic, DictationWaves, DICTATION_BAND_SPACE, DICTATION_PILL_HEIGHT, DeletedBubble, EditStrip, MessageMorph,
  type BubbleRect, type EnterKind, type ReactionPerson,
} from '../components/ChatExtras';
import { useReducedMotion } from '../lib/motionPreferences';
import { getThread, pendingThread, saveThread } from '../lib/chatCache';
import { SOFT_FADE } from '../components/ScreenMotion';
import { useCardLanded } from '../components/SwipePage';
import { useDictation } from '../lib/dictation';
import { playSendSound, preloadSendSound } from '../lib/sendSound';
import {
  CHAT_PAGE, EditWindowClosed, canEditMessage, chatClient, deleteMessage, describeAttachment, editMessage, listMessages, listReactions,
  newerMessage, readMessages, sendMessage, setReaction, signMessageMedia, tombstone, useLiveRows,
  type ChatPerson, type Message, type Reaction, type ReplyMoment,
} from '../lib/chat';
import { supabase } from '../lib/supabase';
import { AppAlert as Alert } from '../lib/dialogs';
import { getVerifiedProfileIds } from '../lib/friends';
import { getSessionUser } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { pushProfile } from '../navigation/actions';
import { colors, fonts } from '../theme';

const accent = '#2449B8';
/** Shared realtime topics still being torn down by a chat that just closed; a reopen waits for these. */
const closingChannels = new Map<string, Promise<unknown>>();
// Real blur when the phone's build includes it; otherwise the header falls back to a soft fade.
const BlurKit = requireOptionalNativeModule('ExpoBlur') ? (require('expo-blur') as typeof import('expo-blur')) : null;
/**
 * NO DARK BLURS (Android release). expo-blur's Android path (dimezis BlurView 3.1, `dimezisBlurViewSdk31Plus`):
 * - It only really blurs on API 31+; below that it paints the tint colour as a plain background. We skip the native
 *   view there and paint our own near-white fill, so what you get never depends on that branch.
 * - On 31+ it blurs what the *inner* dimezis BlurTarget records (its children), not the BlurTargetView host's own
 *   background. Transparent pixels in that recording (the chat is a transparent card) blur to black/grey. So the
 *   target's FIRST CHILD is an opaque white sheet (see BlurTarget): every sampled pixel is opaque and light.
 * - With no resolvable target it also falls back to the tint background, so we never mount a blur without one.
 * - Every blur uses a white tint and gets a translucent white veil on top, so even a bad frame reads as white glass.
 */
const ANDROID_BLUR_OK = Platform.OS !== 'android' || (typeof Platform.Version === 'number' && Platform.Version >= 31);
/** A blur may mount only when it is known to be safe: module present, API 31+ on Android, and a live target view. */
function blurReady(target: React.RefObject<ComponentRef<typeof View> | null>) {
  return Boolean(BlurKit) && ANDROID_BLUR_OK && (Platform.OS !== 'android' || target.current != null);
}
const clock = (date: string) => new Date(date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (date: string) => new Date(date).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
/** A read time, with the day when it wasn't today (a bare "Read 11:40 PM" from yesterday reads as just now). */
const readStamp = (date: string) => new Date(date).toDateString() === new Date().toDateString() ? clock(date) : `${day(date)}, ${clock(date)}`;

function useAccountId() {
  const [me, setMe] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void getSessionUser().then(({ data }) => { if (active) setMe(data.user?.id ?? null); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  return me;
}

function Action({ icon, label, onPress, disabled, size = 22 }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; disabled?: boolean; size?: number;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    disabled={disabled} onPress={onPress} style={({ pressed }) => [s.action, (pressed || disabled) && s.dim]}>
    <Ionicons name={icon} size={size} color={colors.ink} />
  </Pressable>;
}

function Hint({ children, retry }: { children: string; retry?: () => void }) {
  return <Text accessibilityRole={retry ? 'button' : undefined} onPress={retry} style={s.hint}>{children}</Text>;
}

function useBadges(ids: readonly { profile_id: string }[]) {
  const key = [...new Set(ids.map((row) => row.profile_id))].sort().join(',');
  const [badges, setBadges] = useState<Set<string>>(new Set());
  useEffect(() => {
    let active = true;
    void getVerifiedProfileIds(key ? key.split(',').map((profile_id) => ({ profile_id })) : [])
      .then((next) => { if (active) setBadges(next); }).catch(() => undefined);
    return () => { active = false; };
  }, [key]);
  return badges;
}

function Name({ name, verified, profileId }: { name: string; verified?: boolean; profileId?: string | null }) {
  return <View style={s.nameRow}>
    <Text numberOfLines={1} style={s.name}>{name}</Text>
    {verified ? <View accessible accessibilityLabel="Verified"><VerifiedBadge size={17} /></View> : null}
    <ProfileFlag profileId={profileId} size={13} />
  </View>;
}

/** The intro leaving as the first message lands: fades, drifts up and shrinks a touch. */
const introExit = () => {
  'worklet';
  const ease = { duration: 260 };
  return {
    initialValues: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
    animations: { opacity: withTiming(0, { duration: 200 }), transform: [{ translateY: withTiming(-22, ease) }, { scale: withTiming(.92, ease) }] },
  };
};

/**
 * A fresh conversation: who you're about to talk to, centred in the empty thread. It floats over the
 * (empty) list rather than sitting in its flow, so when the first bubble arrives the intro just lifts
 * away and the bubble enters at its real spot with nothing to collapse or jump.
 */
function ChatIntro({ person, verified, replying, top, bottom, animate }: {
  person: { id: string; display_name: string; handle: string; avatar_url?: string | null }; verified: boolean; replying: boolean; top: number; bottom: number;
  /** Whether the screen had already landed when the intro mounted. Mounted during the slide, it is simply there. */
  animate: boolean;
}) {
  const reduced = useReducedMotion();
  const [enter] = useState(animate);
  const first = person.display_name.split(' ')[0];
  // After the screen has landed it only crossfades in (no rise), so it never reads as a second arrival.
  return <Reanimated.View pointerEvents="none" entering={enter ? FadeIn.duration(reduced ? 140 : SOFT_FADE) : undefined}
    exiting={reduced ? FadeOut.duration(120) : introExit} style={[s.intro, { paddingTop: top, paddingBottom: bottom }]}>
    <ProfileAvatar name={person.display_name} uri={person.avatar_url} size={92} />
    <View style={s.introNameRow}>
      <Text numberOfLines={1} style={s.introName}>{person.display_name}</Text>
      {verified ? <View accessible accessibilityLabel="Verified"><VerifiedBadge size={22} /></View> : null}
      <ProfileFlag profileId={person.id} size={17} />
    </View>
    <Text numberOfLines={1} style={s.introHandle}>@{person.handle}</Text>
    <Text style={s.introHint}>{replying ? `Reply to ${first}’s moment.` : `Say hi to ${first}`}</Text>
  </Reanimated.View>;
}

// The Messages inbox (ChatsScreen) lives in ./ChatsInbox.

/** Final-size placeholder bubbles for a thread we know has messages but have not loaded yet. */
const SKELETON: readonly { mine: boolean; width: number; height: number }[] = [
  { mine: false, width: 172, height: 40 }, { mine: false, width: 232, height: 62 }, { mine: true, width: 148, height: 40 },
  { mine: true, width: 210, height: 40 }, { mine: false, width: 124, height: 40 }, { mine: true, width: 238, height: 62 }, { mine: true, width: 104, height: 40 },
];
function ThreadSkeleton({ top, bottom, reduced }: { top: number; bottom: number; reduced: boolean }) {
  return <Reanimated.View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
    exiting={FadeOut.duration(reduced ? 100 : 160)} style={[s.skeleton, { paddingTop: top, paddingBottom: bottom }]}>
    {SKELETON.map((bubble, index) => <View key={index}
      style={[s.skeletonBubble, bubble.mine ? s.skeletonMine : s.skeletonTheirs, { width: bubble.width, height: bubble.height }]} />)}
  </Reanimated.View>;
}

/**
 * Android's blur (dimezis, sampling the BlurTargetView) can draw stale or blank for a frame while the screen is
 * moving, so the header and composer glass sit under a solid canvas cover until the push ends, then it fades away.
 */
const CoverContext = createContext<SharedValue<number> | null>(null);
/** False until the screen has landed: the blur views (each a live native sampler) mount only then, so none of
 * them is created, laid out or drawn during the slide. Until then the glass is the same solid cover. */
const GlassOnContext = createContext(true);
function BlurCover({ style }: { style: ComponentProps<typeof View>['style'] }) {
  const cover = useContext(CoverContext);
  const fade = useAnimatedStyle(() => ({ opacity: cover ? cover.value : 0 }));
  if (!cover) return null;
  return <Reanimated.View pointerEvents="none" style={[style, s.cover, fade]} />;
}
const NEEDS_COVER = Platform.OS === 'android' && Boolean(BlurKit);

type ThreadProps = NativeStackScreenProps<RootStackParamList, 'Chat'>;
export function ChatScreen(props: ThreadProps) {
  // Leaving pops the whole thread at once: no row, receipt or skeleton plays its own exit animation inside the
  // screen while it slides away (those ghost views fought the native pop and flickered).
  return <LayoutAnimationConfig skipExiting><ChatThread key={props.route.params.peerId} {...props} /></LayoutAnimationConfig>;
}

const viewability = { viewAreaCoveragePercentThreshold: 55, minimumViewTime: 300 };

function ChatThread({ navigation, route }: ThreadProps) {
  const { peerId } = route.params;
  // Whatever we already know about this thread (an earlier visit or the inbox prefetch), read before the first
  // render so the conversation is already in place as the screen slides in.
  const [cached] = useState(() => getThread(peerId));
  const [replyTo, setReplyTo] = useState<ReplyMoment | null>(route.params.replyMoment ?? null);
  // Keyed on the params object, not the moment id: replying to the same moment again (after the first reply was
  // sent, with this chat still in the stack) must bring the quote back.
  const incomingReplyId = route.params.replyMoment;
  // The keyboard never opens during the push: a moment reply focuses once the screen has landed (see `settle`).
  useEffect(() => { if (route.params.replyMoment) { setReplyTo(route.params.replyMoment); setReplyMessage(null); if (settledRef.current) input.current?.focus(); } }, [incomingReplyId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Swipe-to-reply: the earlier message being quoted (exclusive with a moment reply).
  const [replyMessage, setReplyMessage] = useState<Message | null>(null);
  // Editing one of my messages: the composer holds its text and sending saves the edit. Whatever was in the
  // composer before is set aside and comes back afterwards.
  const [editing, setEditing] = useState<Message | null>(null);
  const editStash = useRef<{ body: string; asset?: ImagePicker.ImagePickerAsset; replyTo: ReplyMoment | null; replyMessage: Message | null } | null>(null);
  const [reactions, setReactions] = useState<Map<string, Reaction[]>>(() => cached?.reactions ?? new Map());
  const [menu, setMenu] = useState<{ message: Message; rect: BubbleRect; frame?: BubbleRect; scale: number; keyboard: number } | null>(null);
  const screenRef = useRef<ComponentRef<typeof View>>(null);
  // The message whose reactions are listed in the "who reacted" sheet.
  const [reactionSheet, setReactionSheet] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const bubbleRefs = useRef(new Map<string, ComponentRef<typeof View>>());
  const reactionsChanged = useRef<() => void>(() => undefined);
  const reactionVersion = useRef(0);
  const reactionSends = useRef(new Map<string, Promise<void>>());
  const [peerTyping, setPeerTyping] = useState(false);
  const typingChannel = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);
  const inboxChannel = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);
  const lastTypingSent = useRef(0);
  const me = useAccountId();
  const focused = useIsFocused();
  const [person, setPerson] = useState<ChatPerson | null>(cached?.person ?? null);
  const [rows, setRows] = useState<Message[]>(() => cached?.rows ?? []);
  // `ready`: there is a thread to show (cached or loaded). `loaded`: the first network refresh has finished.
  const [ready, setReady] = useState(Boolean(cached?.rows));
  const [loaded, setLoaded] = useState(false);
  const fromCache = useRef(Boolean(cached?.rows)).current;
  const [failed, setFailed] = useState(false);
  const [hasMore, setHasMore] = useState(cached?.hasMore ?? true);
  // `settled`: the push transition has ended. Nothing animates in (or opens the keyboard) before it.
  const [settled, setSettled] = useState(false);
  const settledRef = useRef(false);
  const focusOnSettle = useRef(Boolean(route.params.replyMoment));
  const [loadingMore, setLoadingMore] = useState(false);
  const firstPageLoaded = useRef(false);
  const [body, setBody] = useState('');
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset>();
  const [sending, setSending] = useState(false);
  const [media, setMedia] = useState<Message | null>(null);
  const draftId = useRef<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const draftRevision = useRef(0);
  // Voice dictation (system speech recognition). Hidden where the native module is missing, e.g. Expo Go.
  const bodyRef = useRef(body); bodyRef.current = body;
  const dictation = useDictation({
    getText: () => bodyRef.current,
    setText: (value) => { draftRevision.current++; draftId.current = null; bodyRef.current = value; setBody(value); signalTyping(value.trim().length > 0); },
    enabled: focused && settled && Boolean(person) && !sending,
  });
  // Load the "sent" swoosh before the first send so it plays with no lag.
  useEffect(() => { preloadSendSound(); }, []);
  // While dictating into a box that already has words, the waveform is a slim band under them.
  const waveBand = dictation.listening && body.length > 0;
  // Typing indicator: a lightweight realtime signal between the two people. Nothing is stored.
  useEffect(() => {
    // Realtime channels join once the card has landed, so their setup never competes with the slide.
    if (!me || !supabase || !settled) return;
    const client = supabase;
    let clearTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    let channel: ReturnType<typeof client.channel> | null = null;
    let inbox: ReturnType<typeof client.channel> | null = null;
    const typingTopic = `dm-typing:${[me, peerId].sort().join(':')}`;
    const inboxTopic = `dm-inbox:${peerId}`;
    // These topics are shared with the other person, so they can't be made unique. Reopening a chat quickly
    // would otherwise attach to the previous, still-closing channel and go deaf: wait for that removal first.
    void Promise.all([closingChannels.get(typingTopic), closingChannels.get(inboxTopic)]).then(() => {
      if (cancelled) return;
      channel = client.channel(typingTopic, { config: { broadcast: { self: false } } })
        .on('broadcast', { event: 'typing' }, ({ payload }) => {
          if (payload?.from !== peerId) return;
          clearTimeout(clearTimer);
          setPeerTyping(Boolean(payload.typing));
          if (payload.typing) clearTimer = setTimeout(() => setPeerTyping(false), 5000);
        })
        .on('broadcast', { event: 'reaction' }, ({ payload }) => { if (payload?.from === peerId) reactionsChanged.current(); })
        .subscribe();
      typingChannel.current = channel;
      inbox = client.channel(inboxTopic, { config: { broadcast: { self: false } } }).subscribe();
      inboxChannel.current = inbox;
    });
    return () => {
      cancelled = true;
      clearTimeout(clearTimer);
      const done = { type: 'broadcast' as const, event: 'typing', payload: { from: me, typing: false } };
      typingChannel.current = null; inboxChannel.current = null;
      for (const [topic, ch] of [[typingTopic, channel], [inboxTopic, inbox]] as const) {
        if (!ch) continue;
        void ch.send(done).catch(() => undefined);
        const removal = client.removeChannel(ch).catch(() => undefined).finally(() => { if (closingChannels.get(topic) === removal) closingChannels.delete(topic); });
        closingChannels.set(topic, removal);
      }
    };
  }, [me, peerId, settled]);
  const signalTyping = (typing: boolean) => {
    const channel = typingChannel.current;
    if (!channel || !me) return;
    const now = Date.now();
    if (typing && now - lastTypingSent.current < 2500) return;
    lastTypingSent.current = typing ? now : 0;
    void channel.send({ type: 'broadcast', event: 'typing', payload: { from: me, typing } }).catch(() => undefined);
    void inboxChannel.current?.send({ type: 'broadcast', event: 'typing', payload: { from: me, typing } }).catch(() => undefined);
  };
  // A message from them ends their typing state.
  const newestFromPeer = rows.find((row) => row.sender_id === peerId)?.id;
  useEffect(() => { setPeerTyping(false); }, [newestFromPeer]);
  const sendLock = useRef(false);
  const sendQueue = useRef<Promise<void>>(Promise.resolve());
  /** What a failed send last put back in the box (so a second failure appends in order), and when it alerted. */
  const restoredBody = useRef<string | null>(null);
  const sendFailAlertAt = useRef(0);
  const requestVersion = useRef(0);
  const visible = useRef<Message[]>([]);
  const reading = useRef(new Set<string>());
  const viewed = useRef(new Set<string>());
  const markRef = useRef<() => void>(() => undefined);
  const watches = useMemo(() => [{ table: 'direct_messages', filter: `sender_id=eq.${peerId}` },
    ...(me ? [{ table: 'direct_messages', filter: `sender_id=eq.${me}` }] : [])], [me, peerId]);
  const badges = useBadges(me ? [{ profile_id: peerId }, { profile_id: me }] : [{ profile_id: peerId }]);
  // My own name and photo, for my row in the reactions sheet.
  const [myProfile, setMyProfile] = useState<ChatPerson | null>(null);
  useEffect(() => {
    if (!me) return;
    let active = true;
    void Promise.resolve(chatClient().from('profiles').select('id,display_name,handle,avatar_url').eq('id', me).maybeSingle())
      .then(({ data }) => { if (active && data) setMyProfile(data); }).catch(() => undefined);
    return () => { active = false; };
  }, [me]);
  const reactionPerson = (profileId: string): ReactionPerson => {
    const profile = profileId === me ? myProfile : profileId === peerId ? person : null;
    return { name: profile?.display_name ?? (profileId === me ? 'You' : 'Member'), avatarUrl: profile?.avatar_url ?? null, verified: badges.has(profileId) };
  };
  const list = useRef<FlatList<Message>>(null);
  const rowsRef = useRef<Message[]>([]);
  rowsRef.current = rows;
  const blurTarget = useRef<ComponentRef<typeof View>>(null);
  const reduced = useReducedMotion();
  const cover = useSharedValue(NEEDS_COVER ? 1 : 0);
  // Android: the conversation is a JS card (CardPage) that says when it has landed; iOS: the native push's end.
  const onCardLanded = useCardLanded();
  const glassOn = settled || !NEEDS_COVER;
  useEffect(() => {
    const settle = () => {
      if (settledRef.current) return;
      settledRef.current = true;
      setSettled(true);
      // The blur views mount with this render; the cover lifts a beat later, once they have drawn a frame.
      cover.value = reduced ? 0 : withDelay(70, withTiming(0, { duration: 160 }));
      if (focusOnSettle.current) { focusOnSettle.current = false; input.current?.focus(); }
    };
    const off = onCardLanded ? onCardLanded(settle) : navigation.addListener('transitionEnd', (event) => { if (!event.data.closing) settle(); });
    // In case the landing never reports (no animation, an interrupted gesture, opened without a push).
    const fallback = setTimeout(settle, 750);
    return () => { off(); clearTimeout(fallback); };
  }, [navigation]); // eslint-disable-line react-hooks/exhaustive-deps
  // Entrances (new rows, receipts, the jump pill) only play once the screen has landed and the thread has loaded.
  const live = settled && loaded;

  // Which rows just arrived, so they (and only they) get an entrance. Rows loaded with the thread,
  // older pages, and big catch-up batches after being away render still.
  const played = useRef(new Set<string>()).current;
  const entering = useRef(new Map<string, EnterKind>()).current;
  const known = useRef<Set<string> | null>(null);
  const handoffAt = useRef(0);
  const unseenArrivals = useRef(0);
  const peerTypingNow = useRef(peerTyping);
  peerTypingNow.current = peerTyping;
  useMemo(() => {
    // Rows from the cache and from the first load are the thread itself, not arrivals.
    if (!loaded) return;
    if (!known.current) { known.current = new Set(rows.map((row) => row.id)); return; }
    const seen = known.current;
    const newest = rows.find((row) => seen.has(row.id))?.created_at ?? '';
    const arrivals = rows.filter((row) => !seen.has(row.id));
    arrivals.forEach((row) => seen.add(row.id));
    if (!settledRef.current) return; // nothing grows in while the screen is still sliding
    const fresh = arrivals.filter((row) => row.created_at >= newest);
    // Every new message from them counts toward the "jump to latest" pill, even several landing at once.
    unseenArrivals.current += fresh.filter((row) => row.sender_id !== me).length;
    if (fresh.length > 3) return;
    for (const row of fresh) {
      if (row.sender_id === me) entering.set(row.id, 'sent');
      else if (peerTypingNow.current && !handoffAt.current) { entering.set(row.id, 'handoff'); handoffAt.current = Date.now(); }
      else entering.set(row.id, 'incoming');
    }
  }, [rows, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  // Only a message that ends a typing spell hands over from the typing bubble.
  const typingHandoff = Date.now() - handoffAt.current < 1500;
  useEffect(() => { if (peerTyping) handoffAt.current = 0; }, [peerTyping]);

  // Scroll position (the list is inverted, so 0 is the newest message) and the "jump to latest" pill.
  const [scrolledUp, setScrolledUp] = useState<'bottom' | 'up' | 'far'>('bottom');
  const scrolledUpRef = useRef(scrolledUp);
  const [unseen, setUnseen] = useState(0);
  const onScroll = (y: number) => {
    const next = y > 900 ? 'far' : y > 140 ? 'up' : 'bottom';
    if (next === scrolledUpRef.current) return;
    scrolledUpRef.current = next;
    setScrolledUp(next);
    if (next === 'bottom') setUnseen(0);
  };
  const newestId = rows[0]?.id;
  // Glide to the newest edge, but only for someone already reading there: never pull a reader out of history.
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const followLatest = useCallback(() => {
    if (scrolledUpRef.current !== 'bottom') return;
    const go = () => { if (scrolledUpRef.current === 'bottom') list.current?.scrollToOffset({ offset: 0, animated: !reduced }); };
    requestAnimationFrame(go);
    // Once more after the row has finished growing in, in case the list held its place while it grew.
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(go, reduced ? 160 : 320);
  }, [reduced]);
  useEffect(() => () => clearTimeout(settleTimer.current), []);
  useEffect(() => {
    const count = unseenArrivals.current;
    unseenArrivals.current = 0;
    if (!newestId || !count) return;
    if (scrolledUpRef.current !== 'bottom') { setUnseen((n) => n + count); return; }
    const kind = entering.get(newestId);
    if (kind === 'incoming' || kind === 'handoff') followLatest();
  }, [entering, followLatest, newestId, rows]);
  useEffect(() => { if (peerTyping) followLatest(); }, [followLatest, peerTyping]);
  const jumpToLatest = () => { setUnseen(0); list.current?.scrollToOffset({ offset: 0, animated: !reduced }); };

  // The keyboard lifts the list and composer together, frame by frame, from Reanimated's keyboard tracker.
  // The composer floats over the bottom of the list (blurred), so it also owns the home-indicator inset.
  const keyboard = useAnimatedKeyboard({ isStatusBarTranslucentAndroid: true, isNavigationBarTranslucentAndroid: true });
  const bottomInset = useSafeAreaInsets().bottom;
  // Android can report a stale height (left over from the last keyboard) while it is actually closed,
  // which used to open the chat with the composer floating halfway up. Only trust the height while the
  // keyboard is genuinely opening, open or closing.
  // While the screen pops, the lift is held where it was (`hold` >= 0), so nothing re-lays out mid-slide.
  const hold = useSharedValue(-1);
  const keyboardHeight = useDerivedValue(() => {
    if (hold.value >= 0) return hold.value;
    const state = keyboard.state.value;
    return state === KeyboardState.OPENING || state === KeyboardState.OPEN || state === KeyboardState.CLOSING ? Math.max(0, keyboard.height.value) : 0;
  });
  // The keyboard's height once it is at rest (-1 while it moves), for the long-press menu to fit itself above.
  const keyboardRest = useDerivedValue(() => {
    const state = keyboard.state.value;
    if (state === KeyboardState.OPEN) return Math.max(0, Math.round(keyboard.height.value));
    return state === KeyboardState.OPENING || state === KeyboardState.CLOSING ? -1 : 0;
  });
  const lift = useAnimatedStyle(() => ({ paddingBottom: keyboardHeight.value }));
  const composerInset = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, bottomInset - keyboardHeight.value) }));
  // Whether the keyboard covers the inset, so the list's bottom padding matches the composer (flips once per open/close).
  const [keyboardUp, setKeyboardUp] = useState(false);
  useAnimatedReaction(() => keyboardHeight.value > bottomInset / 2 + 1, (up, was) => {
    if (up !== was) scheduleOnRN(setKeyboardUp, up);
  }, [bottomInset]);
  // Going back (header arrow, system back): get everything still first, then let the native pop run untouched.
  // Android only; iOS pops natively (and its swipe can't be deferred). Before the pop: the keyboard is dismissed
  // with the composer held in place, and the blur glass goes under its solid cover (dimezis samples a view that is
  // being torn down during the slide, so the header/composer flashed blank or stale). Inside the Android card that
  // all happens in the same frame as the back and the card slides out at once; without a card (never, today) the
  // pop waits two frames for it to paint.
  const inCard = Boolean(onCardLanded) && Platform.OS === 'android';
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let state: 'idle' | 'waiting' | 'released' = 'idle';
    let frame = 0;
    const off = navigation.addListener('beforeRemove', (event) => {
      if (state === 'released') return;
      if (inCard) {
        // The card (CardPage) owns the slide out and holds the pop itself: get still in the same frame, no wait.
        if (hold.value < 0) hold.value = keyboardHeight.value;
        if (keyboardHeight.value > 0) Keyboard.dismiss();
        if (NEEDS_COVER) { cancelAnimation(cover); cover.value = 1; }
        return;
      }
      event.preventDefault();
      if (state === 'waiting') return;
      state = 'waiting';
      hold.value = keyboardHeight.value;
      if (keyboardHeight.value > 0) Keyboard.dismiss();
      if (NEEDS_COVER) { cancelAnimation(cover); cover.value = 1; }
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => { state = 'released'; navigation.dispatch(event.data.action); });
      });
    });
    return () => { off(); cancelAnimationFrame(frame); };
  }, [navigation]); // eslint-disable-line react-hooks/exhaustive-deps
  // Height of the floating composer (without the inset), so the newest message always clears it.
  const [composerHeight, setComposerHeight] = useState(INPUT_MIN + 14);
  const composerSpace = composerHeight + (keyboardUp ? 0 : bottomInset);

  // The message box grows and shrinks with a spring, measured from a hidden copy of the text.
  const inputHeight = useSharedValue(INPUT_MIN);
  const [inputScrolls, setInputScrolls] = useState(false);
  // Dictating into an empty box swells the pill so the voice waveform has room to really move.
  const pillMin = dictation.listening && !body ? DICTATION_PILL_HEIGHT : INPUT_MIN;
  const pillMinRef = useRef(pillMin); pillMinRef.current = pillMin;
  const mirrorHeight = useRef(INPUT_MIN);
  const measureInput = (height: number) => {
    mirrorHeight.current = height;
    const target = Math.min(INPUT_MAX, Math.max(pillMinRef.current, Math.ceil(height)));
    inputHeight.value = reduced ? target : withSpring(target, { damping: 20, stiffness: 320, mass: .7 });
    const scrolls = height > INPUT_MAX;
    if (scrolls !== inputScrolls) setInputScrolls(scrolls);
  };
  const inputBox = useAnimatedStyle(() => ({ height: inputHeight.value }));
  useEffect(() => { measureInput(mirrorHeight.current); }, [pillMin]); // eslint-disable-line react-hooks/exhaustive-deps

  const merge = useCallback((next: Message[]) => setRows((previous) => {
    const merged = new Map(previous.map((row) => [row.id, row]));
    for (const row of next) {
      merged.set(row.id, newerMessage(merged.get(row.id), row));
    }
    return [...merged.values()].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  }), []);
  markRef.current = () => {
    if (!me || !focused || AppState.currentState !== 'active') return;
    const ids = visible.current.filter((row) => row.recipient_id === me && !row.read_at && !reading.current.has(row.id) && !viewed.current.has(row.id)).map((row) => row.id);
    if (!ids.length) return;
    ids.forEach((id) => reading.current.add(id));
    void readMessages(ids).then(() => { ids.forEach((id) => viewed.current.add(id)); })
      .catch(() => undefined).finally(() => { ids.forEach((id) => reading.current.delete(id)); });
  };
  const visibleChanged = useRef<NonNullable<ComponentProps<typeof FlatList<Message>>['onViewableItemsChanged']>>(({ viewableItems }) => {
    visible.current = viewableItems.filter((item) => item.isViewable).map((item) => item.item);
    markRef.current();
  }).current;

  const refresh = async () => {
    if (!me) return;
    const request = ++requestVersion.current;
    try {
      // The inbox started this thread loading on row press; use that instead of asking twice.
      const prefetch = firstPageLoaded.current ? undefined : pendingThread(peerId);
      const early = prefetch ? await prefetch : null;
      if (request !== requestVersion.current) return;
      const knownPerson = person ?? early?.person ?? null;
      const [next, profile] = await Promise.all([
        early?.rows ? early.rows.slice() : listMessages(me, peerId),
        knownPerson ? null : chatClient().from('profiles').select('id,display_name,handle,avatar_url').eq('id', peerId).single(),
      ]);
      if (request !== requestVersion.current) return;
      if (profile?.error) throw profile.error;
      if (!person && knownPerson) setPerson(knownPerson);
      if (profile?.data) setPerson(profile.data);
      // If more arrived than one page while away, keep paging back until we meet what's loaded.
      const loaded = new Set(rowsRef.current.map((row) => row.id));
      let page = next;
      for (let guard = 0; loaded.size && page.length === CHAT_PAGE && !page.some((row) => loaded.has(row.id)) && guard < 10; guard++) {
        page = await listMessages(me, peerId, page.at(-1));
        if (request !== requestVersion.current) return;
        next.push(...page);
      }
      merge(next);
      if (!firstPageLoaded.current) {
        firstPageLoaded.current = true;
        setHasMore(next.length === CHAT_PAGE);
      }
      setFailed(false);
      markRef.current();
    } catch { if (request === requestVersion.current) setFailed(true); }
    finally { if (request === requestVersion.current) { setReady(true); setLoaded(true); } }
  };
  // Keep the cache current, so the next visit opens already in place.
  useEffect(() => {
    if (loaded && !failed) saveThread(peerId, { rows, person, reactions, hasMore });
  }, [failed, hasMore, loaded, peerId, person, reactions, rows]);
  useLiveRows(`chat-${peerId}-${me ?? 'initial'}`, watches, refresh);

  // Reactions on the loaded messages, kept live by realtime (RLS limits events to my chats)
  // plus a nudge from the other person over the pair channel.
  // Pills present when reactions first load (or while the screen slides in) appear in place; later ones pop in.
  const [reactionsFetched, setReactionsFetched] = useState(false);
  const [reactionsLive, setReactionsLive] = useState(false);
  useEffect(() => { if (reactionsFetched && settled) setReactionsLive(true); }, [reactionsFetched, settled]);
  const refreshReactions = async () => {
    if (!me) return;
    const request = ++reactionVersion.current;
    try {
      const next = await listReactions(peerId, rowsRef.current.at(-1)?.created_at ?? null);
      if (request !== reactionVersion.current) return;
      const grouped = new Map<string, Reaction[]>();
      for (const reaction of next) grouped.set(reaction.message_id, [...(grouped.get(reaction.message_id) ?? []), reaction]);
      setReactions(grouped);
      setReactionsFetched(true);
    } catch { /* Keep what's shown; the next change or focus retries. */ }
  };
  reactionsChanged.current = () => { void refreshReactions(); };
  const reactionWatches = useMemo(() => [{ table: 'direct_message_reactions' }], []);
  useLiveRows(`chat-reactions-${peerId}-${me ?? 'initial'}`, reactionWatches, refreshReactions);
  const react = (message: Message, emoji: string) => {
    if (!me) return;
    const current = reactions.get(message.id)?.find((reaction) => reaction.profile_id === me)?.emoji;
    const next = current === emoji ? null : emoji;
    reactionVersion.current++;
    setReactions((map) => {
      const updated = new Map(map);
      const others = (updated.get(message.id) ?? []).filter((reaction) => reaction.profile_id !== me);
      const list = next ? [...others, { message_id: message.id, profile_id: me, emoji: next, created_at: new Date().toISOString() }] : others;
      if (list.length) updated.set(message.id, list); else updated.delete(message.id);
      return updated;
    });
    // One message's reaction changes go out in order: a quick react-then-remove sent side by side could land
    // reversed on the server and leave the reaction that was just taken off.
    const job = (reactionSends.current.get(message.id) ?? Promise.resolve()).then(() => setReaction(message.id, next));
    const settled = job.then(() => undefined, () => undefined);
    reactionSends.current.set(message.id, settled);
    void settled.then(() => { if (reactionSends.current.get(message.id) === settled) reactionSends.current.delete(message.id); });
    void job.then(() => {
      void typingChannel.current?.send({ type: 'broadcast', event: 'reaction', payload: { from: me, message: message.id } }).catch(() => undefined);
    }).catch(() => {
      Alert.alert('Couldn’t react', 'Check your connection and try again.');
      void refreshReactions();
    });
  };
  // `scale` is where the press sink stopped; the lifted copy starts from it. The measured node sits outside
  // the sink transform, so the rect is always the bubble's true resting size. The overlay's own container
  // is measured in the same pass so the menu can be placed on its first frame.
  const openMenu = (message: Message, scale = 1) => {
    if (message.pending || message.deleted_at || !me || menu) return false;
    const node = bubbleRefs.current.get(message.id);
    if (!node) return false;
    node.measureInWindow((x, y, width, height) => {
      if (!width || !height) return;
      const show = (frame?: BubbleRect) => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
        // The keyboard stays up (as in iMessage); the menu fits itself into the area above it.
        setMenu({ message, rect: { x, y, width, height }, frame, scale, keyboard: Math.max(0, keyboardHeight.value) });
      };
      const root = screenRef.current;
      if (!root) { show(); return; }
      root.measureInWindow((fx, fy, fw, fh) => show(fw && fh ? { x: fx, y: fy, width: fw, height: fh } : undefined));
    });
    return true;
  };
  const startReply = (message: Message) => {
    if (message.pending || message.deleted_at) return;
    if (editing) finishEditing();
    setReplyTo(null);
    setReplyMessage(message);
    input.current?.focus();
  };
  const rowsById = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const jumpTo = (id: string) => {
    const index = rowsRef.current.findIndex((row) => row.id === id);
    if (index < 0) return;
    list.current?.scrollToIndex({ index, animated: true, viewPosition: .5 });
    setHighlight(id);
    setTimeout(() => setHighlight((current) => current === id ? null : current), 1200);
  };
  const firstName = person?.display_name.split(' ')[0] ?? 'them';
  const startEdit = (message: Message) => {
    if (!canEditMessage(message, me)) {
      Alert.alert('Too late to edit', 'Messages can only be edited for 15 minutes after they’re sent.');
      return;
    }
    dictation.detach();
    if (!editStash.current) editStash.current = { body: bodyRef.current, asset, replyTo, replyMessage };
    setAsset(undefined); setReplyTo(null); setReplyMessage(null);
    draftRevision.current++; draftId.current = null;
    bodyRef.current = message.body;
    setBody(message.body);
    setEditing(message);
    requestAnimationFrame(() => input.current?.focus());
  };
  /** Leaves edit mode. `restore` brings back what was in the composer before; otherwise the box keeps `keep`. */
  const finishEditing = (restore = true, keep = '') => {
    dictation.detach();
    const stash = editStash.current;
    editStash.current = null;
    setEditing(null);
    const next = restore ? stash?.body ?? '' : keep;
    draftRevision.current++; draftId.current = null;
    bodyRef.current = next;
    setBody(next);
    if (restore && stash) {
      if (stash.asset) setAsset(stash.asset);
      if (stash.replyTo) setReplyTo(stash.replyTo); else if (stash.replyMessage) setReplyMessage(stash.replyMessage);
    }
  };
  const editTooLate = (text: string) => {
    finishEditing(false, text);
    Alert.alert('Too late to edit', 'Messages can only be edited for 15 minutes after they’re sent. Your text is still in the box if you’d like to send it as a new message.');
  };
  const saveEdit = async (target: Message) => {
    if (sendLock.current) return;
    const text = body.trim();
    const current = rowsRef.current.find((row) => row.id === target.id) ?? target;
    if (current.deleted_at) { finishEditing(); return; }
    if (!text) { Alert.alert('Message can’t be empty', 'Type something, or delete the message instead.'); return; }
    if (text === current.body) { finishEditing(); return; }
    if (!canEditMessage(current, me)) { editTooLate(text); return; }
    sendLock.current = true;
    signalTyping(false);
    setRows((list) => list.map((row) => row.id === current.id ? { ...row, body: text, edited_at: new Date().toISOString() } : row));
    finishEditing();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    try {
      merge([await editMessage(current.id, text)]);
    } catch (error) {
      setRows((list) => list.map((row) => row.id === current.id ? current : row));
      if (error instanceof EditWindowClosed) editTooLate(text);
      else Alert.alert('Couldn’t save your edit', 'Check your connection and try again.');
    } finally { sendLock.current = false; }
  };
  const removeMessage = async (message: Message) => {
    const previous = rowsRef.current.find((row) => row.id === message.id) ?? message;
    if (previous.deleted_at) return;
    const previousReactions = reactions.get(message.id);
    if (editing?.id === message.id) finishEditing();
    if (replyMessage?.id === message.id) setReplyMessage(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    reactionVersion.current++;
    setRows((list) => list.map((row) => row.id === message.id ? tombstone(row) : row));
    setReactions((map) => { if (!map.has(message.id)) return map; const next = new Map(map); next.delete(message.id); return next; });
    try {
      merge([await deleteMessage(previous)]);
      // Their open chat refreshes from realtime; the nudge also drops the removed reactions straight away.
      void typingChannel.current?.send({ type: 'broadcast', event: 'reaction', payload: { from: me, message: message.id } }).catch(() => undefined);
    } catch {
      setRows((list) => list.map((row) => row.id === message.id ? previous : row));
      if (previousReactions) setReactions((map) => new Map(map).set(message.id, previousReactions));
      Alert.alert('Couldn’t delete message', 'Check your connection and try again.');
    }
  };
  const confirmDelete = (message: Message) => {
    Alert.alert('Delete for everyone?', `This message will be removed for you and ${firstName}.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void removeMessage(message); } },
    ]);
  };
  // If the message being edited is deleted meanwhile (e.g. from another phone), stop editing it.
  const editingGone = editing ? Boolean(rowsById.get(editing.id)?.deleted_at) : false;
  useEffect(() => { if (editingGone) finishEditing(); }, [editingGone]); // eslint-disable-line react-hooks/exhaustive-deps
  const renderBubble = (item: Message, mine: boolean, live: boolean) => item.deleted_at ? <DeletedBubble mine={mine} /> : <>
    {item.media_path ? <ChatMediaCard path={item.media_path} kind={item.media_kind} pending={item.pending}
      onPress={() => { if (live) setMedia(item); }} onLongPress={live ? () => rowActions.current.openMenu(item) : undefined} /> : null}
    {item.body || item.reply_moment ? <View style={[s.bubble, mine ? s.mine : s.theirs]}>
      {item.reply_moment ? <MomentQuote reply={item.reply_moment} mine={mine} me={me} /> : null}
      {item.body ? <Text style={[s.messageText, mine && s.white]}>{item.body}</Text> : null}
    </View> : null}
  </>;
  useEffect(() => {
    if (me) return;
    const timer = setTimeout(() => { setReady(true); setLoaded(true); setFailed(true); }, 8000);
    return () => clearTimeout(timer);
  }, [me]);
  useEffect(() => { if (focused) markRef.current(); }, [focused]);

  const older = async () => {
    const cursor = rows.at(-1);
    if (!me || !cursor || !hasMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await listMessages(me, peerId, cursor);
      merge(next);
      setHasMore(next.length === CHAT_PAGE);
      setTimeout(() => reactionsChanged.current(), 0);
    } catch { Alert.alert('Couldn’t load older messages', 'Try again.'); }
    finally { setLoadingMore(false); }
  };

  const pick = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.85 });
      if (!result.canceled && !sendLock.current) {
        describeAttachment(result.assets[0]);
        draftId.current = null;
        setAsset(result.assets[0]);
      }
    } catch (error) { Alert.alert('Couldn’t attach media', error instanceof Error ? error.message : 'Try another photo or video.'); }
  };
  const send = async () => {
    if (editing) { await saveEdit(editing); return; }
    if (!me || sendLock.current || (!body.trim() && !asset)) return;
    dictation.detach(); // late speech results must not refill the cleared box
    sendLock.current = true;
    const text = body.trim();
    const attachment = asset;
    const reply = replyTo;
    const quoted = replyMessage;
    const revision = draftRevision.current;
    const id = draftId.current ?? randomUUID();
    draftId.current = id;
    // Text appears instantly, like iMessage; media waits for its upload.
    const optimistic = !attachment;
    // A text send is in the thread (and out of the box) at once, so the next message can be typed and sent straight
    // away (it used to ignore that tap until the first reached the server). Sends still go out one after another.
    const previousSend = sendQueue.current;
    if (optimistic) {
      merge([{ id, sender_id: me, recipient_id: peerId, body: text, media_path: null, media_kind: null, created_at: new Date().toISOString(), read_at: null, reply_moment: reply, reply_to_message_id: quoted?.id ?? null, pending: true }]);
      bodyRef.current = '';
      restoredBody.current = null;
      setBody(''); setReplyTo(null); setReplyMessage(null);
      draftId.current = null;
      sendLock.current = false;
      list.current?.scrollToOffset({ offset: 0, animated: true });
      playSendSound(); // the bubble launches now
    } else setSending(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    signalTyping(false);
    const job = previousSend.then(() => sendMessage(id, me, peerId, text, attachment, reply, quoted?.id));
    sendQueue.current = job.then(() => undefined, () => undefined);
    try {
      const sent = await job;
      merge([sent]);
      if (!optimistic) {
        playSendSound(); // media bubbles launch once the upload lands
        if (draftRevision.current === revision) setBody('');
        setReplyTo(null); setReplyMessage(null);
        list.current?.scrollToOffset({ offset: 0, animated: true });
      }
      if (!optimistic) { draftId.current = null; setAsset(undefined); }
    } catch (error) {
      if (optimistic) {
        // Put it back exactly as it was so nothing typed is lost. Retrying just this text reuses its id, so a send
        // that did land (only the reply was lost) is not doubled; merged with newer typing it is a new message.
        // Several quick sends failing together (offline) come back in the order they were sent: the box then holds
        // only earlier failed messages, so this one goes after them (it used to land first, reversing them).
        const restored = restoredBody.current;
        const combine = (current: string) => !current ? text : current === restored ? `${current}\n${text}`
          : current === text ? text : `${text}\n${current}`;
        const typed = bodyRef.current;
        const next = combine(typed);
        draftId.current = next === text ? id : null;
        draftRevision.current++;
        bodyRef.current = next;
        restoredBody.current = next;
        setRows((current) => current.filter((row) => row.id !== id));
        setBody((current) => combine(current));
        setReplyTo((current) => current ?? reply);
        if (quoted) setReplyMessage((current) => current ?? quoted);
      }
      const denied = typeof error === 'object' && error !== null && 'code' in error && error.code === '42501';
      // Queued sends failing back to back (offline) raise one alert, not one stacked dialog per message.
      if (optimistic && Date.now() - sendFailAlertAt.current < 4000) return;
      if (optimistic) sendFailAlertAt.current = Date.now();
      Alert.alert('Couldn’t send message', denied ? 'This person’s settings don’t allow you to message them.' : 'Your message is back in the box. Tap send to retry.');
    }
    finally { if (!optimistic) { sendLock.current = false; setSending(false); } }
  };
  const latestSent = rows.find((row) => row.sender_id === me && !row.deleted_at)?.id;
  // The previous latest keeps its receipt slot one more round so it can fold away smoothly.
  const receipts = useRef<{ latest?: string; previous?: string }>({});
  if (latestSent !== receipts.current.latest) receipts.current = { latest: latestSent, previous: receipts.current.latest };
  const canSend = Boolean(me && person && !sending && (editing ? body.trim() : body.trim() || asset));
  // Rows render through a stable renderItem, so a keystroke in the composer (or the scroll pill, the keyboard, the
  // composer growing) no longer re-renders every bubble in the thread. Cells re-render when their row or anything
  // listed in rowExtraData changes; the handlers they hold always reach the latest closures through rowActions.
  const rowActions = useRef({ startReply, jumpTo, openMenu });
  rowActions.current = { startReply, jumpTo, openMenu };
  const renderRowLatest = ({ item, index }: ListRenderItemInfo<Message>) => {
    const mine = item.sender_id === me;
    const previous = rows[index + 1];
    const newGroup = !previous || new Date(previous.created_at).toDateString() !== new Date(item.created_at).toDateString()
      || new Date(item.created_at).getTime() - new Date(previous.created_at).getTime() > 45 * 60 * 1000;
    const quoted = item.reply_to_message_id ? rowsById.get(item.reply_to_message_id) ?? null : null;
    const deleted = Boolean(item.deleted_at);
    const itemReactions = deleted ? undefined : reactions.get(item.id);
    const edited = Boolean(item.edited_at) && !deleted;
    const receipt = item.id === latestSent;
    const content = <>
      {newGroup ? <Text style={s.date}>{day(item.created_at)} · {clock(item.created_at)}</Text> : null}
      <SwipeToReply enabled={!item.pending && !deleted && Boolean(person)} onReply={() => rowActions.current.startReply(item)}>
      <View style={[s.message, mine ? s.messageMine : s.messageTheirs, itemReactions?.length && !item.reply_to_message_id ? s.reacted : null]}>
        {item.reply_to_message_id || deleted ? <MessageMorph token={item.reply_to_message_id ? 'quote' : 'none'} animate={live} mine={mine}>
          {item.reply_to_message_id ? <MessageQuote quoted={quoted} mine={mine} me={me} peerName={person?.display_name ?? ''}
            onPress={quoted ? () => rowActions.current.jumpTo(quoted.id) : undefined} /> : null}
        </MessageMorph> : null}
        <Pulse active={highlight === item.id}>
          {/* Measured outside the press transform; hidden (not unmounted) while the reaction menu shows its copy. */}
          <View ref={(node) => { if (node) bubbleRefs.current.set(item.id, node); else bubbleRefs.current.delete(item.id); }}
            collapsable={false} style={[mine ? s.messageMine : s.messageTheirs, itemReactions?.length && item.reply_to_message_id ? s.reactedUnderQuote : null]}>
            <BubblePress hidden={menu?.message.id === item.id} onLongPress={(scale) => rowActions.current.openMenu(item, scale)}>
              <View style={mine ? s.messageMine : s.messageTheirs}>
                <MessageMorph token={deleted ? 'deleted' : 'message'} animate={live} mine={mine}>{renderBubble(item, mine, true)}</MessageMorph>
                {itemReactions?.length ? <ReactionPill enter={reactionsLive} reactions={itemReactions} me={me} mine={mine} onPress={() => setReactionSheet(item.id)} /> : null}
              </View>
            </BubblePress>
          </View>
        </Pulse>
        {edited && !(mine && receipt) ? <Reanimated.Text entering={reduced || !live ? undefined : FadeIn.duration(200)} style={s.edited}>Edited</Reanimated.Text> : null}
        {mine && (receipt || (live && item.id === receipts.current.previous)) ? <SpringReveal appear={live} style={s.receiptSlot}>{receipt ? <View style={s.receiptRow}>
          <Ticks double={!item.pending} read={Boolean(item.read_at)} />
          <Reanimated.Text key={`${item.pending ? 'sending' : item.read_at ? 'read' : 'delivered'}${edited ? '-edited' : ''}`} entering={reduced || !live ? undefined : FadeIn.duration(200)}
            numberOfLines={1} maxFontSizeMultiplier={1.4} style={s.receipt}>
            {edited ? 'Edited · ' : ''}{item.pending ? 'Sending' : item.read_at ? `Read ${readStamp(item.read_at)}` : 'Delivered'}
          </Reanimated.Text>
        </View> : null}</SpringReveal> : null}
      </View></SwipeToReply>
    </>;
    const kind = entering.get(item.id);
    return kind ? <MessageEnter id={item.id} kind={kind} played={played} mine={mine}>{content}</MessageEnter> : <View>{content}</View>;
  };
  const renderRowRef = useRef(renderRowLatest); renderRowRef.current = renderRowLatest;
  const renderRow = useCallback((info: ListRenderItemInfo<Message>) => renderRowRef.current(info), []);
  const menuMessageId = menu?.message.id;
  const rowExtraData = useMemo(() => [rows, me, person, reactions, highlight, menuMessageId, live, reactionsLive, reduced], [rows, me, person, reactions, highlight, menuMessageId, live, reactionsLive, reduced]);

  return <CoverContext.Provider value={NEEDS_COVER ? cover : null}><GlassOnContext.Provider value={glassOn}>
  <Reanimated.View ref={screenRef} collapsable={false} style={[s.screen, lift]}>
    <SafeAreaView edges={['top', 'left', 'right']} style={s.flex}>
      <View style={s.flex}>
      <BlurTarget target={blurTarget}>
      {failed ? <View style={{ paddingTop: TOOLBAR_HEIGHT }}><Hint retry={() => void refresh()}>Couldn’t refresh. Tap to retry.</Hint></View> : null}
      {/* The list is mounted even while empty (typing shows in its header) so the first message enters in place. */}
      {/* Inverted, so it opens at the newest message with no scrolling. From the cache it is in place on the first
          frame; otherwise placeholder bubbles hold the space and the thread crossfades in over them. */}
      {!ready ? (cached?.hasMessages ? <ThreadSkeleton top={TOOLBAR_HEIGHT} bottom={composerSpace + 12} reduced={reduced} /> : null)
        : <Reanimated.View style={s.flex} entering={fromCache ? undefined : FadeIn.duration(reduced ? 120 : 200)}>
        <LayoutAnimationConfig skipEntering>
        <FlatList ref={list} inverted data={rows} keyExtractor={(row) => row.id} extraData={rowExtraData}
        maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 72 }}
        onViewableItemsChanged={visibleChanged} viewabilityConfig={viewability}
        keyboardShouldPersistTaps="handled" contentContainerStyle={[s.threadList, { paddingTop: composerSpace + 12 }]}
        onScroll={(event) => onScroll(event.nativeEvent.contentOffset.y)} scrollEventThrottle={48}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          list.current?.scrollToOffset({ offset: averageItemLength * index, animated: true });
          setTimeout(() => list.current?.scrollToIndex({ index, animated: true, viewPosition: .5 }), 260);
        }}
        ListHeaderComponent={<TypingSlot visible={peerTyping} handoff={typingHandoff} />}
        ListFooterComponent={hasMore ? <Hint retry={loadingMore ? undefined : () => void older()}>{loadingMore ? 'Loading…' : 'Load older messages'}</Hint> : undefined}
        renderItem={renderRow} />
        </LayoutAnimationConfig>
        </Reanimated.View>}
      </BlurTarget>
      {/* Only once the load has confirmed the thread is empty, so it never flashes over an existing chat. */}
      {ready && !failed && !rows.length && person
        ? <ChatIntro person={person} verified={badges.has(peerId)} replying={Boolean(replyTo)} top={TOOLBAR_HEIGHT} bottom={composerSpace} animate={settled} /> : null}
        <View style={[s.toolbar, s.threadToolbar, s.frosted]}>
          {/* One clean, light blur behind the header, like an iOS navigation bar (the app is light-only). */}
          {BlurKit && glassOn && blurReady(blurTarget) ? <>
            {/* systemChromeMaterialLight = pure white overlay (~87% at 90) on Android, light material on iOS. */}
            <BlurKit.BlurView pointerEvents="none" blurTarget={blurTarget} blurMethod="dimezisBlurViewSdk31Plus" intensity={90} tint="systemChromeMaterialLight" style={s.blurLayer} />
            {Platform.OS === 'android' ? <View pointerEvents="none" style={[s.blurLayer, s.whiteVeil]} /> : null}
          </> : <View pointerEvents="none" style={[s.blurLayer, BlurKit && NEEDS_COVER && !glassOn ? s.cover : s.blurFallback]} />}
          <BlurCover style={s.blurLayer} />
        <Action icon="arrow-back" label="Go back" onPress={() => navigation.goBack()} />
        <Pressable accessibilityRole="button" accessibilityLabel={`View ${person?.display_name ?? 'member'} profile`}
          disabled={!person} onPress={() => pushProfile(navigation, peerId)} style={s.threadPerson}>
          <ProfileAvatar name={person?.display_name} uri={person?.avatar_url} size={37} />
          <View style={s.flex}><Name name={person?.display_name ?? 'Chat'} verified={badges.has(peerId)} profileId={peerId} />
            {/* Presence subscribes once the card has landed; until then just the handle, in the same place. */}
            {person ? settled ? <PresenceSubtitle peerId={peerId} handle={person.handle} style={s.meta} />
              : <Text numberOfLines={1} style={s.meta}>@{person.handle}</Text> : null}</View>
        </Pressable>
        </View>
        {rows.length > 0 && (unseen > 0 || scrolledUp === 'far' || (peerTyping && scrolledUp !== 'bottom'))
          ? <JumpToLatest still={!live} count={unseen} typing={peerTyping && scrolledUp !== 'bottom'} bottom={composerSpace + 12} onPress={jumpToLatest} /> : null}
      {/* No panel behind the composer: the dock is fully transparent and messages scroll visibly around the controls.
          Only the controls themselves are glass (each its own small BlurView, a sibling of the BlurTargetView). */}
      <Reanimated.View pointerEvents="box-none" style={[s.composerDock, composerInset]}>
        <View pointerEvents="box-none" onLayout={(event) => { const next = Math.round(event.nativeEvent.layout.height); if (Math.abs(next - composerHeight) > 1) setComposerHeight(next); }}>
      <SpringReveal appear={settled}>{asset ? <DraftMediaCard backdrop={<Glass target={blurTarget} radius={20} />} uri={asset.uri} video={asset.type === 'video'} disabled={sending} onRemove={() => { draftId.current = null; setAsset(undefined); }} /> : null}</SpringReveal>
      <SpringReveal appear={settled}>{editing ? <EditStrip backdrop={<Glass target={blurTarget} radius={14} />} message={editing} onClear={() => finishEditing()} />
        : replyTo ? <ReplyStrip backdrop={<Glass target={blurTarget} radius={14} />} reply={replyTo} me={me} onClear={() => setReplyTo(null)} />
        : replyMessage ? <MessageReplyStrip backdrop={<Glass target={blurTarget} radius={14} />} message={replyMessage} me={me} peerName={person?.display_name ?? ''} onClear={() => setReplyMessage(null)} /> : null}</SpringReveal>
      <View pointerEvents="box-none" style={s.composer}>
        {/* A plain white disc with a hairline (reads on the white canvas and over bubbles alike), same height as the pill. */}
        <View style={s.plusCircle}>
          <Action icon="add" size={26} label="Attach photo or video" disabled={sending || !person || Boolean(editing)} onPress={() => void pick()} />
        </View>
        {/* The pill itself is the blur: clear white frosted glass, the messages scrolling behind it read through. */}
        <Reanimated.View style={[s.inputBox, inputBox]}>
          <Glass target={blurTarget} radius={22} clear />
          <Text pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
            onLayout={(event) => measureInput(event.nativeEvent.layout.height)} style={[s.inputText, s.inputMirror, s.inputWithMic, waveBand && s.inputWithWaves]}>
            {body.endsWith('\n') || !body ? `${body} ` : body}
          </Text>
          <TextInput ref={input} accessibilityLabel="Message" placeholder={dictation.listening ? '' : editing ? 'Edit message' : replyTo || replyMessage ? 'Reply…' : 'Message'} placeholderTextColor={colors.muted} multiline
            maxLength={4000} value={body} editable={Boolean(person)} scrollEnabled={inputScrolls}
            onChangeText={(value) => { dictation.detach(); draftRevision.current++; draftId.current = null; setBody(value); signalTyping(value.trim().length > 0); }}
            onBlur={() => signalTyping(false)} style={[s.inputText, s.input, s.inputWithMic, waveBand && s.inputWithWaves]} />
          {/* Live voice waveform: centred where the placeholder sits, or a slim band under the dictated words. */}
          {dictation.listening ? <DictationWaves level={dictation.level} band={waveBand} /> : null}
          {dictation.available || __DEV__ ? <View style={s.micSlot}>
            <DictationMic listening={dictation.listening} level={dictation.level} disabled={!person || sending} onPress={dictation.toggle} />
          </View> : null}
        </Reanimated.View>
        <SendArrow enabled={canSend} sending={sending} label={editing ? 'Save edit' : undefined} onPress={() => void send()} />
      </View>
        </View>
      </Reanimated.View>
      </View>
    </SafeAreaView>
    {media ? <MediaViewer message={media} close={() => setMedia(null)} /> : null}
    {menu ? <ReactionMenu rect={menu.rect} frame={menu.frame} startScale={menu.scale} keyboardInset={menu.keyboard} keyboardRest={keyboardRest} mine={menu.message.sender_id === me}
      current={reactions.get(menu.message.id)?.find((reaction) => reaction.profile_id === me)?.emoji ?? null}
      onPick={(emoji) => react(menu.message, emoji)} onReply={() => startReply(menu.message)}
      onCopy={menu.message.body ? () => Clipboard.setString(menu.message.body) : undefined}
      onEdit={canEditMessage(menu.message, me) ? () => startEdit(menu.message) : undefined}
      onDelete={menu.message.sender_id === me ? () => confirmDelete(menu.message) : undefined}
      onClose={() => setMenu(null)}>
      {/* The same parts as the row's bubble (media, quote, text, reaction pill) in the same alignment view. */}
      <View style={menu.message.sender_id === me ? s.messageMine : s.messageTheirs}>
        {renderBubble(menu.message, menu.message.sender_id === me, false)}
        {reactions.get(menu.message.id)?.length ? <ReactionPill still reactions={reactions.get(menu.message.id) ?? []} me={me} mine={menu.message.sender_id === me} onPress={() => undefined} /> : null}
      </View>
    </ReactionMenu> : null}
    <ReactionSheet reactions={reactionSheet ? reactions.get(reactionSheet) ?? null : null} people={reactionPerson} me={me}
      onClose={() => setReactionSheet(null)}
      onRemove={(emoji) => {
        const message = reactionSheet ? rowsById.get(reactionSheet) : undefined;
        setReactionSheet(null);
        if (message) requestAnimationFrame(() => react(message, emoji));
      }} />
  </Reanimated.View>
  </GlassOnContext.Provider></CoverContext.Provider>;
}

/**
 * A rounded patch of light blur filling its parent (which clips to the same radius). Same target and method as the
 * header so it renders on Android. Android uses the "light" tint (#F9F9F9 at ~55% for intensity 70) plus a thin
 * white veil: white frosted glass with the messages still reading through. Whenever a blur isn't known to be safe
 * (no module, API < 31, no target yet) it's a translucent near-white fill instead, never a native blur.
 *
 * `clear` (the message pill) is the see-through version. On Android expo-blur ties both the tint and the radius to
 * `intensity`: "light" overlays #F9F9F9 at alpha 255 * intensity/100 * 0.78, and the blur radius is
 * intensity / blurReductionFactor. Intensity 40 gives #F9F9F9 at ~31% (alpha 79); reduction factor 3 keeps a
 * moderate frost (radius ~13, vs 17.5 for the default glass). A 10% white veil on top makes it ~38% white over the
 * blurred (always opaque, white-backed) target: clearly white glass, never grey, with the bubbles reading through.
 */
function Glass({ target, radius, clear = false }: { target: React.RefObject<ComponentRef<typeof View> | null>; radius: number; clear?: boolean }) {
  const shape = [StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' as const }];
  const on = useContext(GlassOnContext);
  if (BlurKit && !on) return <View pointerEvents="none" style={[shape, NEEDS_COVER ? s.cover : s.glassFallback]} />;
  const android = Platform.OS === 'android';
  return blurReady(target) && BlurKit ? <>
    <BlurKit.BlurView pointerEvents="none" blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus"
      intensity={android ? (clear ? 40 : 70) : 90} blurReductionFactor={clear ? 3 : 4}
      tint={clear && !android ? 'systemUltraThinMaterialLight' : 'light'} style={shape} />
    {android ? <View pointerEvents="none" style={[shape, clear ? s.clearVeil : s.whiteVeil]} /> : null}
    <BlurCover style={shape} />
  </> : <View pointerEvents="none" style={[shape, s.glassFallback]} />;
}

/** On Android the blur samples this view; elsewhere it's a plain container. */
function BlurTarget({ target, children }: { target: React.RefObject<ComponentRef<typeof View> | null>; children: React.ReactNode }) {
  // The chat is a transparent card on Android, so the blur's source must paint its own opaque white: a
  // dimezis blur of see-through pixels renders black. The host's backgroundColor alone is NOT enough: it is drawn by
  // the ExpoBlurTargetView host, while dimezis samples only what the inner BlurTarget records (its children). So the
  // first child is an opaque white sheet behind everything, inside the sampled content.
  if (BlurKit && Platform.OS === 'android') return <BlurKit.BlurTargetView ref={target} style={[s.flex, { backgroundColor: colors.canvas }]}>
    <View pointerEvents="none" collapsable={false} style={[StyleSheet.absoluteFill, s.blurSource]} />
    {children}
  </BlurKit.BlurTargetView>;
  return <View ref={target} style={[s.flex, { backgroundColor: colors.canvas }]}>{children}</View>;
}

function MediaViewer({ message, close }: { message: Message; close: () => void }) {
  const [uri, setUri] = useState('');
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
    setUri('');
    void signMessageMedia(message.media_path!).then((url) => { if (active) setUri(url); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [message, retry]);
  return <Modal animationType="fade" visible onRequestClose={close}>
    <SafeAreaView style={s.screen}>
      <View style={s.toolbar}><Action icon="close" label="Close attachment" onPress={close} /></View>
      <View style={s.viewer}>
        {failed ? <Hint retry={() => setRetry((n) => n + 1)}>Couldn’t open attachment. Tap to retry.</Hint> :
          !uri ? <ActivityIndicator color={accent} /> : message.media_kind === 'video' ?
            requireOptionalNativeModule('ExpoVideo') ? <ChatVideo uri={uri} onError={() => setFailed(true)} /> :
              <Hint>Video playback needs a drink2 build with video support.</Hint> :
            <Image accessibilityLabel="Photo attachment" source={{ uri }} style={StyleSheet.absoluteFill} cachePolicy="memory" contentFit="contain" onError={() => setFailed(true)} />}
      </View>
    </SafeAreaView>
  </Modal>;
}

function ChatVideo({ uri, onError }: { uri: string; onError: () => void }) {
  const { useVideoPlayer, VideoView } = require('expo-video') as typeof import('expo-video');
  const player = useVideoPlayer(uri, (video) => video.play());
  useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }) => { if (status === 'error') onError(); });
    if (player.status === 'error') onError();
    return () => sub.remove();
  }, [onError, player]);
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />;
}

const line = StyleSheet.hairlineWidth;
const TOOLBAR_HEIGHT = 62;
const INPUT_MIN = 44;
const INPUT_MAX = 124;
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  inboxToolbar: { marginBottom: 17 },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, minHeight: 56 },
  action: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  dim: { opacity: 0.36 },
  newChat: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, backgroundColor: colors.ink, borderRadius: 19 },
  newChatPressed: { transform: [{ scale: .94 }], opacity: .9 },
  link: { fontFamily: fonts.semibold, color: colors.inverse, fontSize: 12 },
  centerTitle: { position: 'absolute', left: 105, right: 105, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.bold, color: colors.ink, fontSize: 17 },
  search: { marginHorizontal: 24, marginBottom: 12, borderRadius: 15, paddingHorizontal: 13, backgroundColor: colors.surface, flexDirection: 'row', gap: 10, alignItems: 'center' },
  searchInput: { flex: 1, minHeight: 48, fontFamily: fonts.regular, color: colors.ink, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 74, paddingHorizontal: 24 },
  rowCopy: { flex: 1, alignSelf: 'stretch', justifyContent: 'center', gap: 4, borderBottomWidth: line, borderBottomColor: '#d5d6d9', paddingVertical: 9 },
  rowHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  nameRow: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  name: { flexShrink: 1, fontFamily: fonts.semibold, color: colors.ink, fontSize: 15 },
  secondary: { fontFamily: fonts.regular, color: colors.muted, fontSize: 14 },
  preview: { flex: 1 },
  previewSlot: { flex: 1, minHeight: 20, justifyContent: 'center' },
  // System font, matching the message bubbles.
  previewText: { color: colors.muted, fontSize: 14.5 },
  previewUnread: { color: colors.ink, fontWeight: '600' },
  previewTyping: { color: accent, fontWeight: '500' },
  unreadText: { color: colors.ink, fontFamily: fonts.medium },
  meta: { fontFamily: fonts.regular, color: colors.muted, fontSize: 11 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: accent },
  count: { minWidth: 21, height: 21, borderRadius: 11, paddingHorizontal: 6, backgroundColor: accent, alignItems: 'center', justifyContent: 'center' },
  countText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14 },
  hint: { color: colors.muted, fontFamily: fonts.medium, textAlign: 'center', padding: 14, fontSize: 13 },
  threadToolbar: { justifyContent: 'flex-start', gap: 5, paddingBottom: 6, zIndex: 1, backgroundColor: colors.canvas },
  headerFade: { position: 'absolute', top: '100%', left: 0, right: 0, height: 18 },
  threadPerson: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 46 },
  skeleton: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', paddingHorizontal: 16, gap: 6 },
  skeletonBubble: { borderRadius: 19 },
  skeletonMine: { alignSelf: 'flex-end', backgroundColor: '#2449B814', borderBottomRightRadius: 7 },
  skeletonTheirs: { alignSelf: 'flex-start', backgroundColor: '#F0F0F3', borderBottomLeftRadius: 7 },
  cover: { backgroundColor: colors.canvas },
  intro: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  introNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14, maxWidth: '100%' },
  introName: { flexShrink: 1, fontFamily: fonts.bold, color: colors.ink, fontSize: 25, lineHeight: 32, letterSpacing: -.3 },
  introHandle: { fontFamily: fonts.medium, color: colors.muted, fontSize: 15, marginTop: 2 },
  introHint: { fontFamily: fonts.regular, color: colors.muted, fontSize: 13.5, marginTop: 14 },
  // Inverted list: bottom padding sits under the floating header.
  threadList: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: TOOLBAR_HEIGHT + 8 },
  date: { color: colors.muted, fontFamily: fonts.medium, alignSelf: 'center', fontSize: 11, marginTop: 16, marginBottom: 9 },
  message: { marginVertical: 3, maxWidth: '84%' },
  messageMine: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  messageTheirs: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  // Room above for the reaction pill on the bubble's top corner.
  reacted: { marginTop: 15 },
  // With a reply quote above, the pill's room goes between the quote and the bubble (the quote already has 3 below
  // it), otherwise the pill on the bubble's top corner sat over the quote's last line.
  reactedUnderQuote: { marginTop: 12 },
  bubble: { borderRadius: 19, paddingVertical: 9, paddingHorizontal: 13 },
  mine: { backgroundColor: accent, borderBottomRightRadius: 7 },
  theirs: { backgroundColor: '#e9e9ed', borderBottomLeftRadius: 7 },
  // The system font reads naturally at message sizes, like iMessage and WhatsApp.
  messageText: { fontSize: 16.5, lineHeight: 22, color: colors.ink },
  white: { color: '#fff' },
  edited: { fontFamily: fonts.medium, color: colors.muted, fontSize: 11, paddingTop: 3, marginHorizontal: 4 },
  receipt: { flexShrink: 0, fontFamily: fonts.medium, color: colors.muted, fontSize: 11 },
  // Wide enough that "Read 12:45 PM" never wraps under a short bubble; the row sits at the right edge.
  receiptSlot: { alignSelf: 'stretch', minWidth: 150 },
  receiptRow: { alignSelf: 'flex-end', flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', gap: 3, paddingTop: 4, marginRight: 3 },
  typingText: { color: accent, fontFamily: fonts.medium },
  frosted: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: 'transparent' },
  fade: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  blurLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderBottomLeftRadius: 16, borderBottomRightRadius: 16, overflow: 'hidden' },
  blurFallback: { backgroundColor: '#FFFFFFE6' },
  attachment: { flexDirection: 'row', alignItems: 'center', minHeight: 42, gap: 8, paddingRight: 8 },
  composerDock: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 2, backgroundColor: 'transparent' },
  glassFallback: { backgroundColor: '#FFFFFFE0' },
  /** Over every Android blur: keeps the glass reading white whatever the sampler produced. */
  whiteVeil: { backgroundColor: 'rgba(255,255,255,0.22)' },
  /** Opaque, light backing inside the blur target, so the blur never samples transparent (black) pixels. */
  blurSource: { backgroundColor: colors.canvas },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 7, paddingHorizontal: 12, paddingVertical: 7 },
  /** Over the clear (message pill) glass on Android: a lighter touch so the messages behind read through. */
  clearVeil: { backgroundColor: 'rgba(255,255,255,0.10)' },
  // The plus: a solid white disc, the same 44 height as the pill, with a hairline so it reads on the white canvas.
  plusCircle: { width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: '#FFFFFF', borderWidth: line, borderColor: 'rgba(17,17,15,0.12)' },
  // The pill is its own glass: no fill, just the blur and a hairline so the edge reads on white.
  inputBox: { flex: 1, borderRadius: 22, overflow: 'hidden', borderWidth: line, borderColor: 'rgba(17,17,15,0.08)' },
  // Shared by the input and its hidden measuring copy so both wrap the same way.
  inputText: { fontSize: 16.5, lineHeight: 22, paddingHorizontal: 17, paddingTop: 11, paddingBottom: 11 },
  input: { flex: 1, color: colors.ink, textAlignVertical: 'top' },
  inputMirror: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0 },
  // Room on the right of the text for the dictation mic (input and its measuring copy alike).
  inputWithMic: { paddingRight: 46 },
  // Room under the words for the dictation waveform band.
  inputWithWaves: { paddingBottom: 11 + DICTATION_BAND_SPACE },
  micSlot: { position: 'absolute', right: 5, bottom: 5 },
  draftAttachment: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 18 },
  thumb: { width: 34, height: 34, borderRadius: 7 },
  viewer: { flex: 1, justifyContent: 'center' },
});
