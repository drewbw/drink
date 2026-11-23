import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Reanimated, {
  Easing, Extrapolation, FadeIn, FadeOut, LinearTransition,
  interpolate, interpolateColor, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { ProfileFlag } from '../components/ProfileFlag';
import { useReducedMotion } from '../lib/motionPreferences';
import { PAGER, chatCardOffset, chatsOffset } from '../lib/homeSwipe';
import { SwipePage } from '../components/SwipePage';
import { CHAT_PAGE, listConversations, useLiveRows, useUnreadCounts, type Conversation } from '../lib/chat';
import { prefetchThread, type ChatSeed } from '../lib/chatCache';
import { supabase, getSessionUser } from '../lib/supabase';
import { AppAlert as Alert } from '../lib/dialogs';
import { getVerifiedProfileIds, searchPotentialFriends } from '../lib/friends';
import { normalise, searchPeople } from '../lib/peopleSearch';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

const accent = '#2449B8';
const unreadBlue = '#1673E6';
const pressedGrey = '#EDEDEA';
const fieldGrey = '#EFEFEC';
const ROW_HEIGHT = 80;
const AVATAR = 52;
const GUTTER = 16;
const clock = (date: string) => new Date(date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const stampFor = (date: string) => {
  const then = new Date(date);
  const now = new Date();
  if (then.toDateString() === now.toDateString()) return clock(date);
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (then.toDateString() === yesterday.toDateString()) return 'Yesterday';
  if (now.getTime() - then.getTime() < 6 * 864e5) return then.toLocaleDateString([], { weekday: 'long' });
  return then.toLocaleDateString([], { day: 'numeric', month: 'numeric', year: '2-digit' });
};

type InboxProps = NativeStackScreenProps<RootStackParamList, 'Chats'>;
type Match = Awaited<ReturnType<typeof searchPotentialFriends>>[number];

function useAccountId() {
  const [me, setMe] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void getSessionUser().then(({ data }) => { if (active) setMe(data.user?.id ?? null); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  return me;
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

/**
 * Inbox topics still leaving. realtime-js hands back a channel that is still closing for a reused topic (and its
 * subscribe() is then a no-op), and Home re-preloads this screen ~16ms after it is popped, so a remount waits here.
 */
const closingInboxChannels = new Map<string, Promise<unknown>>();
/** Who is typing to me right now, from my inbox channel. Each signal lapses after 5 seconds. */
function useInboxTyping(me: string | null) {
  const [typing, setTyping] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!me || !supabase) return;
    const client = supabase;
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const set = (peer: string, on: boolean) => {
      clearTimeout(timers.get(peer));
      setTyping((current) => {
        if (current.has(peer) === on) return current;
        const next = new Set(current); if (on) next.add(peer); else next.delete(peer); return next;
      });
      if (on) timers.set(peer, setTimeout(() => set(peer, false), 5000));
    };
    const topic = `dm-inbox:${me}`;
    let cancelled = false;
    let channel: ReturnType<typeof client.channel> | null = null;
    void Promise.resolve(closingInboxChannels.get(topic)).then(() => {
      if (cancelled) return;
      channel = client.channel(topic).on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (typeof payload?.from === 'string') set(payload.from, Boolean(payload.typing));
      }).subscribe();
    });
    return () => {
      cancelled = true; timers.forEach(clearTimeout);
      if (!channel) return;
      const removal: Promise<unknown> = client.removeChannel(channel).catch(() => undefined)
        .finally(() => { if (closingInboxChannels.get(topic) === removal) closingInboxChannels.delete(topic); });
      closingInboxChannels.set(topic, removal);
    };
  }, [me]);
  return typing;
}

/**
 * Keeps the inbox still while a stack transition is running. Data that lands mid-transition (a pop back
 * from a conversation, or the push into one) is parked and applied the moment the slide finishes; while
 * the inbox is hidden under a conversation it is applied straight away, silently. `live` is true only
 * when the inbox is focused and settled: the only time list motion (reorders, fades) may play.
 */
type Navigation = InboxProps['navigation'];
function useTransitionGate(navigation: Navigation) {
  const [live, setLive] = useState(false);
  const gate = useRef({ focused: navigation.isFocused(), moving: true, pending: new Map<string, () => void>() });
  useEffect(() => {
    const current = gate.current;
    let fallback: ReturnType<typeof setTimeout> | undefined;
    let blurredAt = 0;
    const settle = () => {
      clearTimeout(fallback);
      // Still sliding in from beside Home (the page moves itself, so the native transition ends at once).
      if (PAGER && current.focused && chatsOffset.value > .001) { fallback = setTimeout(settle, 80); return; }
      // A conversation card is still sliding in over us (it moves itself too): wait until it covers the inbox.
      if (PAGER && !current.focused && chatCardOffset.value > .001 && Date.now() - blurredAt < 800) { fallback = setTimeout(settle, 60); return; }
      current.moving = false;
      const queued = [...current.pending.values()];
      current.pending.clear();
      queued.forEach((apply) => apply());
      setLive(current.focused);
    };
    // A transition that never reports its end (an interrupted gesture) still releases the queue.
    const begin = () => { current.moving = true; setLive(false); clearTimeout(fallback); fallback = setTimeout(settle, 900); };
    const unsubscribe = [
      navigation.addListener('focus', () => { current.focused = true; begin(); }),
      // Losing focus means a screen is being pushed over the inbox: hold still until it has covered us.
      navigation.addListener('blur', () => { current.focused = false; blurredAt = Date.now(); begin(); }),
      navigation.addListener('transitionStart', begin),
      navigation.addListener('transitionEnd', settle),
    ];
    fallback = setTimeout(settle, 900);
    return () => { clearTimeout(fallback); unsubscribe.forEach((off) => off()); };
  }, [navigation]);
  const run = useCallback((key: string, apply: () => void, force = false) => {
    if (force || !gate.current.moving) apply(); else gate.current.pending.set(key, apply);
  }, []);
  /** Always waits for the next transition to finish (e.g. tidying up once a pushed screen covers the inbox). */
  const afterTransition = useCallback((key: string, apply: () => void) => { gate.current.pending.set(key, apply); }, []);
  return { live, run, afterTransition };
}

/**
 * The unread count on the right of a row. It pops in with a short, damped scale (no overshoot zoom) and
 * gives a small nudge when the count rises; it only moves while the inbox is focused and settled.
 */
const UnreadBadge = memo(function UnreadBadge({ count, animate }: { count: number; animate: boolean }) {
  const scale = useSharedValue(animate ? .6 : 1);
  const opacity = useSharedValue(animate ? 0 : 1);
  const last = useRef(count);
  useEffect(() => {
    if (!animate) { scale.value = 1; opacity.value = 1; return; }
    const ease = Easing.out(Easing.cubic);
    opacity.value = withTiming(1, { duration: 160, easing: ease });
    scale.value = withTiming(1, { duration: 220, easing: ease });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (count > last.current && animate) {
      scale.value = withSequence(withTiming(1.12, { duration: 120, easing: Easing.out(Easing.quad) }), withTiming(1, { duration: 200, easing: Easing.inOut(Easing.quad) }));
    }
    last.current = count;
  }, [count, animate, scale]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ scale: scale.value }] }));
  return <Reanimated.View exiting={animate ? FadeOut.duration(160) : undefined} style={[s.badge, style]}>
    <Text numberOfLines={1} allowFontScaling={false} style={s.badgeText}>{count > 99 ? '99+' : count}</Text>
  </Reanimated.View>;
});

/** iMessage-style press: a light grey wash across the whole row with the slightest give. */
function usePressWash(reduced: boolean) {
  const press = useSharedValue(0);
  const style = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(press.value, [0, 1], ['#FFFFFF', pressedGrey]),
    transform: [{ scale: 1 - press.value * .006 }],
  }));
  const handlers = {
    onPressIn: () => { press.value = reduced ? withTiming(1, { duration: 60 }) : withSpring(1, { damping: 30, stiffness: 600, mass: .5 }); },
    onPressOut: () => { press.value = reduced ? withTiming(0, { duration: 160 }) : withSpring(0, { damping: 24, stiffness: 240, mass: .7 }); },
  };
  return { style, handlers };
}

const NameLine = memo(function NameLine({ name, verified, profileId, unread, stacked }: { name: string; verified: boolean; profileId: string; unread?: boolean; stacked?: boolean }) {
  // `stacked`: the line sits in a column (above a handle), where `flex: 1` would stretch it vertically instead.
  return <View style={[s.nameRow, stacked && s.nameRowStacked]}>
    <Text numberOfLines={1} style={[s.name, unread && s.nameUnread]}>{name}</Text>
    {verified ? <View accessible accessibilityLabel="Verified"><VerifiedBadge size={15} /></View> : null}
    <ProfileFlag profileId={profileId} size={12} />
  </View>;
});

type RowProps = {
  item: Conversation; mine: boolean; unreadCount: number; typing: boolean; verified: boolean;
  animate: boolean; fresh: boolean; reduced: boolean; onOpen: (peerId: string, seed?: ChatSeed) => void;
};
const InboxRow = memo(function InboxRow({ item, mine, unreadCount, typing, verified, animate, fresh, reduced, onOpen }: RowProps) {
  const wash = usePressWash(reduced);
  const unread = unreadCount > 0;
  // A message deleted for everyone is a tombstone with no body or media: it must not read as "Photo".
  const body = item.deleted_at ? 'Message deleted' : item.body || (item.media_kind === 'video' ? 'Video' : item.media_kind === 'photo' ? 'Photo' : 'Message');
  const preview = mine ? `You: ${body}` : body;
  const stamp = stampFor(item.created_at);
  const label = [item.display_name, unread ? `${unreadCount} unread` : null, typing ? 'typing' : preview, stamp].filter(Boolean).join(', ');
  const fade = (ms: number) => (animate ? FadeIn.duration(ms) : undefined);
  const fadeOut = (ms: number) => (animate ? FadeOut.duration(ms) : undefined);
  return <Reanimated.View entering={fresh && animate ? FadeIn.duration(240) : undefined}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Opens the conversation"
      onPress={() => onOpen(item.profile_id, item)} {...wash.handlers}>
      <Reanimated.View style={[s.row, wash.style]}>
        <View style={s.gutter} />
        <ProfileAvatar name={item.display_name} uri={item.avatar_url} size={AVATAR} round />
        <View style={s.copy}>
          <View style={s.lineOne}>
            <NameLine name={item.display_name} verified={verified} profileId={item.profile_id} unread={unread} />
            <Text numberOfLines={1} style={s.time}>{stamp}</Text>
            <Ionicons name="chevron-forward" size={15} color={colors.faint} style={s.chevron} />
          </View>
          <View style={s.lineTwo}>
            <View style={s.previewSlot}>
              {typing ? <Reanimated.Text key="typing" entering={fade(160)} exiting={fadeOut(120)} numberOfLines={1} style={[s.preview, s.typing]}>typing…</Reanimated.Text>
                : <Reanimated.Text key={`preview-${item.id}`} entering={fade(180)} exiting={fadeOut(120)} numberOfLines={2}
                  style={[s.preview, unread && s.previewUnread]}>{preview}</Reanimated.Text>}
            </View>
            <View style={s.badgeSlot}>{unread ? <UnreadBadge count={unreadCount} animate={animate} /> : null}</View>
          </View>
        </View>
      </Reanimated.View>
    </Pressable>
  </Reanimated.View>;
});

const PersonRow = memo(function PersonRow({ person, verified, reduced, onOpen }: { person: Match; verified: boolean; reduced: boolean; onOpen: (peerId: string, seed?: ChatSeed) => void }) {
  const wash = usePressWash(reduced);
  return <Pressable accessibilityRole="button" accessibilityLabel={`Message ${person.display_name}, @${person.handle}`}
    onPress={() => onOpen(person.profile_id, { display_name: person.display_name, handle: person.handle, avatar_url: person.avatar_url })} {...wash.handlers}>
    <Reanimated.View style={[s.personRow, wash.style]}>
      <ProfileAvatar name={person.display_name} uri={person.avatar_url} size={40} round />
      <View style={s.personCopy}>
        <NameLine stacked name={person.display_name} verified={verified} profileId={person.profile_id} />
        <Text numberOfLines={1} style={s.handle}>@{person.handle}</Text>
      </View>
    </Reanimated.View>
  </Pressable>;
});

/** Someone you haven't messaged yet, found from the inbox search: same size and look as a conversation row. */
const SuggestedRow = memo(function SuggestedRow({ person, verified, reduced, onOpen }: { person: Match; verified: boolean; reduced: boolean; onOpen: (peerId: string, seed?: ChatSeed) => void }) {
  const wash = usePressWash(reduced);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${person.display_name}, @${person.handle}`} accessibilityHint="Starts a new conversation"
    onPress={() => onOpen(person.profile_id, { display_name: person.display_name, handle: person.handle, avatar_url: person.avatar_url })} {...wash.handlers}>
    <Reanimated.View style={[s.row, wash.style]}>
      <View style={s.gutter} />
      <ProfileAvatar name={person.display_name} uri={person.avatar_url} size={AVATAR} round />
      <View style={[s.copy, s.suggestedCopy]}>
        <View style={s.lineOne}>
          <NameLine name={person.display_name} verified={verified} profileId={person.profile_id} />
          <Ionicons name="chevron-forward" size={15} color={colors.faint} style={s.chevron} />
        </View>
        <Text numberOfLines={1} style={s.preview}>@{person.handle}</Text>
      </View>
    </Reanimated.View>
  </Pressable>;
});

/** Placeholder rows at the final row size, so the list lands without a jump. */
function Skeleton({ reduced }: { reduced: boolean }) {
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (!reduced) pulse.value = withRepeat(withTiming(.45, { duration: 800, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [pulse, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: pulse.value }));
  return <Reanimated.View accessible accessibilityLabel="Loading messages" style={style}>
    {Array.from({ length: 8 }, (_, index) => <View key={index} style={s.row}>
      <View style={s.gutter} />
      <View style={s.skeletonAvatar} />
      <View style={s.copy}>
        <View style={s.lineOne}><View style={[s.bone, { width: `${42 + ((index * 17) % 24)}%` }]} /><View style={[s.bone, s.boneTime]} /></View>
        <View style={s.previewSlot}><View style={[s.bone, s.bonePreview]} /><View style={[s.bone, s.bonePreview, { width: `${50 + ((index * 23) % 30)}%` }]} /></View>
      </View>
    </View>)}
  </Reanimated.View>;
}

function BarButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress}
    style={({ pressed }) => [s.barButton, pressed && s.barButtonPressed]}>
    <Ionicons name={icon} size={icon === 'create-outline' ? 25 : 27} color={colors.ink} />
  </Pressable>;
}

function Hint({ children, retry }: { children: string; retry?: () => void }) {
  return <Text accessibilityRole={retry ? 'button' : undefined} onPress={retry} style={s.hint}>{children}</Text>;
}

export function ChatsScreen({ navigation }: InboxProps) {
  const me = useAccountId();
  const reduced = useReducedMotion();
  const { live, run, afterTransition } = useTransitionGate(navigation);
  const typingNow = useInboxTyping(me);
  const [typingPeers, setTypingPeers] = useState(typingNow);
  // Both stay subscribed underneath an open conversation, so the inbox is already current when you come back.
  const { counts: liveCounts, loaded: countsLoaded } = useUnreadCounts(me, { whileBlurred: true });
  const [rows, setRows] = useState<Conversation[]>([]);
  const [older, setOlder] = useState<Conversation[]>([]);
  const [unreadCounts, setUnreadCounts] = useState(liveCounts);
  // Applied together with the counts (both wait for a running slide), so rows never briefly lose their unread state.
  const [countsReady, setCountsReady] = useState(countsLoaded);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [composing, setComposing] = useState(false);
  const [term, setTerm] = useState('');
  const [matches, setMatches] = useState<Match[]>([]);
  const [searchStatus, setSearchStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [searchRetry, setSearchRetry] = useState(0);
  const [people, setPeople] = useState<Match[]>([]);
  const [peopleStatus, setPeopleStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const loaded = useRef(false);
  const version = useRef(0);

  const watches = useMemo(() => me ? [
    { table: 'direct_messages', filter: `sender_id=eq.${me}` },
    { table: 'direct_messages', filter: `recipient_id=eq.${me}` },
  ] : [], [me]);
  const refresh = async () => {
    const request = ++version.current;
    try {
      const next = await listConversations();
      if (request !== version.current) return;
      // The first load fills the skeleton immediately; later updates wait for any running transition.
      run('rows', () => { setRows(next); setFailed(false); setLoading(false); setRefreshing(false); loaded.current = true; }, !loaded.current);
    } catch {
      if (request === version.current) { setFailed(true); setLoading(false); setRefreshing(false); }
    }
  };
  useLiveRows(`inbox-${me ?? 'initial'}`, watches, refresh, { whileBlurred: true });
  useEffect(() => { run('counts', () => { setUnreadCounts(liveCounts); setCountsReady(countsLoaded); }, !loaded.current); }, [liveCounts, countsLoaded, run]);
  // Typing dots wait for any slide to finish too, so no row re-renders mid-transition.
  useEffect(() => { run('typing', () => setTypingPeers(typingNow)); }, [typingNow, run]);

  useEffect(() => {
    setMatches([]);
    if (!composing || !term.trim()) { setSearchStatus('idle'); return; }
    let active = true;
    setSearchStatus('loading');
    const timer = setTimeout(() => {
      void searchPotentialFriends(term).then((next) => {
        if (active) { setMatches(next); setSearchStatus('done'); }
      }).catch(() => { if (active) setSearchStatus('error'); });
    }, 240);
    return () => { active = false; clearTimeout(timer); };
  }, [composing, term, searchRetry]);

  const conversations = useMemo(() => [...rows, ...older.filter((row) => !rows.some((recent) => recent.profile_id === row.profile_id))], [rows, older]);
  const needle = query.trim().toLocaleLowerCase().replace(/^@/, '');
  const visible = useMemo(() => needle ? conversations.filter((row) =>
    row.display_name.toLocaleLowerCase().includes(needle) || row.handle.toLocaleLowerCase().includes(needle) ||
    (row.body ?? '').toLocaleLowerCase().includes(needle)) : conversations, [conversations, needle]);
  // People you haven't messaged yet, when the search is very close to their name or handle.
  const peopleTerm = composing ? '' : normalise(query).length >= 2 ? query.trim() : '';
  useEffect(() => {
    if (!peopleTerm) { setPeople([]); setPeopleStatus('idle'); return; }
    const controller = new AbortController();
    setPeopleStatus('loading');
    const timer = setTimeout(() => {
      void searchPeople(peopleTerm, { me, limit: 24, signal: controller.signal }).then((next) => {
        if (!controller.signal.aborted) { setPeople(next); setPeopleStatus('done'); }
      }).catch(() => { if (!controller.signal.aborted) { setPeople([]); setPeopleStatus('error'); } });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [peopleTerm, me]);
  const others = useMemo(() => {
    if (!peopleTerm) return [];
    const inList = new Set(conversations.map((row) => row.profile_id));
    return people.filter((person) => !inList.has(person.profile_id)).slice(0, 8);
  }, [people, conversations, peopleTerm]);
  const badgeSource = useMemo(() => composing ? matches : [...conversations, ...others], [composing, matches, conversations, others]);
  const badges = useBadges(badgeSource);

  // A conversation that turns up after the first load fades in; the rest of the list just settles around it.
  const known = useRef<Set<string> | null>(null);
  const fresh = useMemo(() => {
    const ids = new Set<string>();
    if (!rows.length) return ids;
    if (!known.current) { known.current = new Set(conversations.map((row) => row.profile_id)); return ids; }
    for (const row of conversations) if (!known.current.has(row.profile_id)) { ids.add(row.profile_id); known.current.add(row.profile_id); }
    return ids;
  }, [conversations, rows.length]);

  const more = async () => {
    const cursor = older.at(-1) ?? rows.at(-1);
    if (!cursor || rows.length < CHAT_PAGE || !hasMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await listConversations(cursor);
      setOlder((current) => [...current, ...next.filter((row) => !current.some((other) => other.profile_id === row.profile_id))]);
      setHasMore(next.length === CHAT_PAGE);
    } catch { Alert.alert('Couldn’t load more chats', 'Try again.'); }
    finally { setLoadingMore(false); }
  };

  const composingRef = useRef(composing);
  composingRef.current = composing;
  const open = useCallback((peerId: string, seed?: ChatSeed) => {
    // Seed the person and start loading the thread first, so it is usually in place before the slide ends.
    void prefetchThread(peerId, seed);
    navigation.navigate('Chat', { peerId });
    // Leave the new-message view only once the conversation covers it, so nothing swaps mid-push.
    if (composingRef.current) afterTransition('compose', () => { setComposing(false); setTerm(''); });
  }, [navigation, afterTransition]);
  const startCompose = () => { setComposing(true); setTerm(''); };
  const cancelCompose = () => { setComposing(false); setTerm(''); };

  // Large title that scrolls away; the small centred title and hairline fade in as it leaves.
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => { scrollY.value = event.contentOffset.y; });
  const smallTitle = useAnimatedStyle(() => ({ opacity: interpolate(scrollY.value, [26, 44], [0, 1], Extrapolation.CLAMP) }));
  const largeTitle = useAnimatedStyle(() => ({ opacity: interpolate(scrollY.value, [0, 32], [1, 0], Extrapolation.CLAMP) }));
  const hairline = useAnimatedStyle(() => ({ opacity: interpolate(scrollY.value, [36, 56], [0, 1], Extrapolation.CLAMP) }));

  const animate = live && !reduced;
  const reorder = useMemo(() => LinearTransition.duration(320).easing(Easing.out(Easing.cubic)), []);
  const crossfadeIn = reduced ? FadeIn.duration(120) : FadeIn.duration(180);
  const crossfadeOut = FadeOut.duration(120);

  const header = <View>
    <Reanimated.Text accessibilityRole="header" style={[s.largeTitle, largeTitle]}>Messages</Reanimated.Text>
    <View style={s.searchField}>
      <Ionicons name="search" size={17} color={colors.muted} />
      <TextInput accessibilityLabel="Search conversations" placeholder="Search" placeholderTextColor={colors.muted}
        autoCapitalize="none" autoCorrect={false} returnKeyType="search" value={query} onChangeText={setQuery} style={s.searchInput} />
      {query ? <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={12} onPress={() => setQuery('')}>
        <Ionicons name="close-circle" size={17} color={colors.faint} />
      </Pressable> : null}
    </View>
    {failed && rows.length ? <Hint retry={() => void refresh()}>Couldn’t refresh. Tap to retry.</Hint> : null}
  </View>;

  const otherPeople = peopleTerm && !(loading && !rows.length) && (others.length || peopleStatus === 'loading') ? <View>
    <View style={s.sectionHead}>
      <Text accessibilityRole="header" style={s.sectionTitle}>Other people</Text>
      {peopleStatus === 'loading' ? <Text style={s.sectionStatus}>Searching…</Text> : null}
    </View>
    {others.map((person) => <SuggestedRow key={person.profile_id} person={person} verified={badges.has(person.profile_id)} reduced={reduced} onOpen={open} />)}
  </View> : undefined;

  const empty = loading && !failed ? <Skeleton reduced={reduced} />
    : failed ? <Hint retry={() => { setLoading(true); setFailed(false); void refresh(); }}>Couldn’t load chats. Tap to retry.</Hint>
      : needle ? (peopleTerm && (others.length || peopleStatus === 'loading') ? undefined : <Text style={s.noResults}>No results for “{query.trim()}”</Text>)
        : <View style={s.empty}>
          <View style={s.emptyIcon}><Ionicons name="chatbubbles-outline" size={38} color={colors.ink} /></View>
          <Text accessibilityRole="header" style={s.emptyTitle}>No messages yet</Text>
          <Text style={s.emptyBody}>Start a conversation with a friend.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="New message" onPress={startCompose}
            style={({ pressed }) => [s.emptyButton, pressed && s.emptyButtonPressed]}>
            <Ionicons name="create-outline" size={18} color={colors.inverse} /><Text style={s.emptyButtonText}>New message</Text>
          </Pressable>
        </View>;

  // A page beside Home: swipe left (or the back arrow / system back) and it slides off to the left, finger-driven
  // and continuous, with Home already in place underneath (see SwipePage). Off while composing a new message.
  return <SwipePage name="Chats" navigation={navigation} enabled={!composing}>
  <SafeAreaView edges={['top', 'left', 'right']} style={s.screen}>
    <View style={s.bar}>
      {composing ? <Reanimated.View key="compose-bar" entering={crossfadeIn} exiting={crossfadeOut} style={s.barContent}>
        <View style={s.barButton} />
        <Text accessibilityRole="header" numberOfLines={1} style={s.barTitle}>New Message</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel new message" hitSlop={6} onPress={cancelCompose}
          style={({ pressed }) => [s.cancel, pressed && s.barButtonPressed]}>
          <Text style={s.cancelText}>Cancel</Text>
        </Pressable>
      </Reanimated.View> : <Reanimated.View key="inbox-bar" entering={crossfadeIn} exiting={crossfadeOut} style={s.barContent}>
        <BarButton icon="chevron-back" label="Go back" onPress={() => navigation.goBack()} />
        <Reanimated.Text importantForAccessibility="no" accessibilityElementsHidden numberOfLines={1} style={[s.barTitle, smallTitle]}>Messages</Reanimated.Text>
        <BarButton icon="create-outline" label="New message" onPress={startCompose} />
      </Reanimated.View>}
      <Reanimated.View pointerEvents="none" style={[s.barLine, composing ? s.barLineOn : hairline]} />
    </View>

    {composing ? <Reanimated.View key="compose" entering={crossfadeIn} exiting={crossfadeOut} style={s.flex}>
      <View style={s.toField}>
        <Text style={s.toLabel}>To:</Text>
        <TextInput accessibilityLabel="Search by name or handle" placeholder="Name or @handle" placeholderTextColor={colors.faint}
          autoFocus autoCapitalize="none" autoCorrect={false} value={term} onChangeText={setTerm} style={s.toInput} />
      </View>
      <Reanimated.FlatList keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" data={matches} keyExtractor={(row) => row.profile_id}
        ListEmptyComponent={searchStatus === 'loading' ? <Hint>Searching…</Hint> :
          searchStatus === 'error' ? <Hint retry={() => setSearchRetry((n) => n + 1)}>Couldn’t search. Tap to retry.</Hint> :
            searchStatus === 'done' ? <Hint>No matching profiles.</Hint> : undefined}
        renderItem={({ item }) => <PersonRow person={item} verified={badges.has(item.profile_id)} reduced={reduced} onOpen={open} />} />
    </Reanimated.View> : <Reanimated.View key="inbox" entering={crossfadeIn} style={s.flex}>
      <Reanimated.FlatList data={loading && !rows.length ? [] : visible} keyExtractor={(row) => row.profile_id}
        onScroll={onScroll} scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        // List motion plays only when the inbox is focused and settled: never during a push or pop.
        itemLayoutAnimation={animate && !needle ? reorder : undefined}
        extraData={[unreadCounts, countsReady, typingPeers, badges, animate, fresh, others, peopleStatus]}
        refreshing={refreshing} onRefresh={() => { setRefreshing(true); void refresh(); }}
        contentContainerStyle={s.listContent}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={needle ? otherPeople : hasMore && rows.length === CHAT_PAGE ?
          <Hint retry={loadingMore ? undefined : () => void more()}>{loadingMore ? 'Loading…' : 'Load earlier chats'}</Hint> : undefined}
        renderItem={({ item }) => {
          const mine = item.sender_id === me;
          return <InboxRow item={item} mine={mine}
            // The live count is authoritative once loaded (no entry = nothing unread). The row's last message is
            // only a first-paint guess: it lags behind reads and sends, and showed an old message as "new".
            unreadCount={unreadCounts.get(item.profile_id) ?? (!countsReady && !mine && !item.read_at && !item.deleted_at ? 1 : 0)}
            typing={typingPeers.has(item.profile_id)} verified={badges.has(item.profile_id)}
            animate={animate} fresh={fresh.has(item.profile_id)} reduced={reduced} onOpen={open} />;
        }} />
    </Reanimated.View>}
  </SafeAreaView>
  </SwipePage>;
}

const line = StyleSheet.hairlineWidth;
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  bar: { height: 48, justifyContent: 'center', backgroundColor: colors.canvas, zIndex: 1 },
  barContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6 },
  barButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  barButtonPressed: { opacity: .4 },
  barTitle: { position: 'absolute', left: 64, right: 64, textAlign: 'center', fontFamily: fonts.bold, color: colors.ink, fontSize: 17 },
  barLine: { position: 'absolute', left: 0, right: 0, bottom: 0, height: line, backgroundColor: '#D5D6D2' },
  barLineOn: { opacity: 1 },
  cancel: { minHeight: 44, minWidth: 64, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: 10 },
  cancelText: { color: colors.ink, fontSize: 17 },
  listContent: { flexGrow: 1, paddingBottom: 32 },
  // Manrope's natural line box is ~1.37em; a tighter lineHeight clips the glyph tops on Android.
  // The app's display face (Manrope regular, tight tracking), as on the profile name and celebration titles.
  largeTitle: { fontFamily: fonts.regular, color: colors.ink, fontSize: 36, lineHeight: 50, letterSpacing: -1.6, paddingHorizontal: 16, paddingTop: 6 },
  searchField: { flexDirection: 'row', alignItems: 'center', gap: 7, marginHorizontal: 16, marginTop: 16, marginBottom: 18, height: 38, borderRadius: 19, paddingHorizontal: 12, backgroundColor: fieldGrey },
  searchInput: { flex: 1, height: 38, paddingVertical: 0, color: colors.ink, fontSize: 16.5 },
  row: { height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center' },
  gutter: { width: GUTTER, alignItems: 'center', justifyContent: 'center' },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: unreadBlue },
  badgeText: { color: '#FFFFFF', fontSize: 12, lineHeight: 15, fontWeight: '700', includeFontPadding: false, fontVariant: ['tabular-nums'] },
  badgeSlot: { minWidth: 20, alignItems: 'flex-end', paddingTop: 2 },
  // Top-aligned so the name's cap height sits on the avatar's top edge (avatar top = (80 - 52) / 2 = 14).
  copy: { flex: 1, alignSelf: 'stretch', justifyContent: 'flex-start', paddingTop: 15, marginLeft: 12, paddingRight: 14, borderBottomWidth: line, borderBottomColor: '#D5D6D2' },
  lineOne: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 23 },
  lineTwo: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 1 },
  nameRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  nameRowStacked: { flex: 0 },
  name: { flexShrink: 1, fontFamily: fonts.regular, color: colors.ink, fontSize: 16.5, lineHeight: 23 },
  nameUnread: { fontFamily: fonts.semibold },
  time: { color: colors.muted, fontSize: 14 },
  chevron: { marginLeft: -2, marginRight: -3 },
  // System font, matching the message bubbles; always two lines tall so every row is the same height.
  previewSlot: { flex: 1, height: 40, justifyContent: 'flex-start' },
  preview: { color: colors.muted, fontSize: 15, lineHeight: 20 },
  previewUnread: { color: '#3B3C38' },
  typing: { color: accent, fontWeight: '500' },
  skeletonAvatar: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, backgroundColor: fieldGrey },
  bone: { height: 11, borderRadius: 6, backgroundColor: fieldGrey },
  boneTime: { width: 44, marginLeft: 'auto' },
  bonePreview: { width: '88%', marginTop: 6 },
  personRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16 },
  personCopy: { flex: 1, alignSelf: 'stretch', justifyContent: 'center', gap: 2, paddingRight: 16, borderBottomWidth: line, borderBottomColor: '#D5D6D2' },
  handle: { color: colors.muted, fontSize: 14 },
  // Name and @handle centred on the avatar (no two-line preview to make room for).
  suggestedCopy: { justifyContent: 'center', paddingTop: 0, paddingBottom: 2 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingTop: 22, paddingBottom: 6 },
  sectionTitle: { fontFamily: fonts.bold, color: colors.ink, fontSize: 15 },
  sectionStatus: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13 },
  toField: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, minHeight: 48, borderBottomWidth: line, borderBottomColor: '#D5D6D2' },
  toLabel: { color: colors.muted, fontSize: 16 },
  toInput: { flex: 1, minHeight: 48, color: colors.ink, fontSize: 16 },
  hint: { color: colors.muted, fontFamily: fonts.medium, textAlign: 'center', padding: 14, fontSize: 13 },
  noResults: { color: colors.muted, textAlign: 'center', fontSize: 15, paddingTop: 48, paddingHorizontal: 32 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40, paddingBottom: 80 },
  emptyIcon: { width: 84, height: 84, borderRadius: 42, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  emptyTitle: { fontFamily: fonts.bold, color: colors.ink, fontSize: 20 },
  emptyBody: { color: colors.muted, fontSize: 15, marginTop: 6, textAlign: 'center' },
  emptyButton: { marginTop: 22, minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 20, borderRadius: 23, backgroundColor: colors.ink },
  emptyButtonPressed: { opacity: .85, transform: [{ scale: .97 }] },
  emptyButtonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 15 },
});
