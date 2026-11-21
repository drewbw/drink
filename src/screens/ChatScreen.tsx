import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentRef } from 'react';
import {
  ActivityIndicator, Animated, AppState, Easing, FlatList, KeyboardAvoidingView, Modal,
  PanResponder, Platform, Pressable, AccessibilityInfo, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { randomUUID } from 'expo-crypto';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { ProfileFlag } from '../components/ProfileFlag';
import { ChatMediaCard, DraftMediaCard, MomentQuote, ReplyStrip, RiseIn, SendArrow, TypingBubble } from '../components/ChatExtras';
import {
  CHAT_PAGE, chatClient, describeAttachment, listConversations, listMessages,
  readMessages, sendMessage, signMessageMedia, useLiveRows, useUnreadCounts,
  type ChatPerson, type Conversation, type Message, type ReplyMoment,
} from '../lib/chat';
import { supabase } from '../lib/supabase';
import { AppAlert as Alert } from '../lib/dialogs';
import { getVerifiedProfileIds, searchPotentialFriends } from '../lib/friends';
import { getSessionUser } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

const accent = '#2449B8';
// Real blur when the phone's build includes it; otherwise the header falls back to a soft fade.
const BlurKit = requireOptionalNativeModule('ExpoBlur') ? (require('expo-blur') as typeof import('expo-blur')) : null;
const clock = (date: string) => new Date(date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (date: string) => new Date(date).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });

function useAccountId() {
  const [me, setMe] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void getSessionUser().then(({ data }) => { if (active) setMe(data.user?.id ?? null); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  return me;
}

function Action({ icon, label, onPress, disabled }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    disabled={disabled} onPress={onPress} style={({ pressed }) => [s.action, (pressed || disabled) && s.dim]}>
    <Ionicons name={icon} size={22} color={colors.ink} />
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

type InboxProps = NativeStackScreenProps<RootStackParamList, 'Chats'>;

/** Who is typing to me right now, from my inbox channel. Each signal lapses after 5 seconds. */
function useInboxTyping(me: string | null) {
  const [typing, setTyping] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!me || !supabase) return;
    const client = supabase;
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const set = (peer: string, on: boolean) => {
      clearTimeout(timers.get(peer));
      setTyping((current) => { const next = new Set(current); if (on) next.add(peer); else next.delete(peer); return next; });
      if (on) timers.set(peer, setTimeout(() => set(peer, false), 5000));
    };
    const channel = client.channel(`dm-inbox:${me}`).on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (typeof payload?.from === 'string') set(payload.from, Boolean(payload.typing));
    }).subscribe();
    return () => { timers.forEach(clearTimeout); void client.removeChannel(channel); };
  }, [me]);
  return typing;
}
export function ChatsScreen({ navigation }: InboxProps) {
  const me = useAccountId();
  const typingPeers = useInboxTyping(me);
  const { counts: unreadCounts } = useUnreadCounts(me);
  const [rows, setRows] = useState<Conversation[]>([]);
  const [older, setOlder] = useState<Conversation[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState(false);
  const homeSwipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => !search && gesture.numberActiveTouches === 1 &&
      gesture.dx < -12 && -gesture.dx > Math.abs(gesture.dy) * 1.8,
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dx < -46 || (gesture.dx < -18 && gesture.vx < -.32)) navigation.goBack();
    },
  }), [navigation, search]);
  const [term, setTerm] = useState('');
  const [matches, setMatches] = useState<Awaited<ReturnType<typeof searchPotentialFriends>>>([]);
  const [searchStatus, setSearchStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [searchRetry, setSearchRetry] = useState(0);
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
      setRows(next);
      setFailed(false);
    } catch {
      if (request === version.current) setFailed(true);
    } finally {
      if (request === version.current) setLoading(false);
    }
  };
  useLiveRows(`inbox-${me ?? 'initial'}`, watches, refresh);
  useEffect(() => {
    setMatches([]);
    if (!search || !term.trim()) { setSearchStatus('idle'); return; }
    let active = true;
    setSearchStatus('loading');
    const timer = setTimeout(() => {
      void searchPotentialFriends(term).then((next) => {
        if (active) { setMatches(next); setSearchStatus('done'); }
      }).catch(() => { if (active) setSearchStatus('error'); });
    }, 240);
    return () => { active = false; clearTimeout(timer); };
  }, [search, term, searchRetry]);
  const conversations = [...rows, ...older.filter((row) => !rows.some((recent) => recent.profile_id === row.profile_id))];
  const badges = useBadges(search ? matches : conversations);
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
  const open = (peerId: string) => {
    if (search) { setSearch(false); setTerm(''); }
    navigation.navigate('Chat', { peerId });
  };

  return <SafeAreaView style={s.screen} {...homeSwipe.panHandlers}>
    <View style={[s.toolbar, s.inboxToolbar]}>
      <View pointerEvents="none" style={s.centerTitle}><Text accessibilityRole="header" numberOfLines={1} style={s.title}>{search ? 'New chat' : 'Messages'}</Text></View>
      <Action icon="arrow-back" label="Go back" onPress={() => {
        if (search) { setSearch(false); setTerm(''); } else navigation.goBack();
      }} />
      {!search ? <Pressable accessibilityRole="button" onPress={() => setSearch(true)} style={s.newChat}>
        <Ionicons name="create-outline" size={17} color={colors.inverse} /><Text style={s.link}>New</Text>
      </Pressable> : null}
    </View>
    {search ? <>
      <View style={s.search}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput accessibilityLabel="Search by name or handle" placeholder="Name or @handle" placeholderTextColor={colors.muted}
          autoFocus autoCapitalize="none" autoCorrect={false} value={term} onChangeText={setTerm} style={s.searchInput} />
      </View>
      <FlatList key="people" keyboardShouldPersistTaps="handled" data={matches} keyExtractor={(row) => row.profile_id}
        ListEmptyComponent={searchStatus === 'loading' ? <ActivityIndicator color={accent} /> :
          searchStatus === 'error' ? <Hint retry={() => setSearchRetry((n) => n + 1)}>Couldn’t search. Tap to retry.</Hint> :
            searchStatus === 'done' ? <Hint>No matching profiles.</Hint> : undefined}
        renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => open(item.profile_id)} style={s.row}>
          <ProfileAvatar name={item.display_name} uri={item.avatar_url} size={46} />
          <View style={s.rowCopy}><Name name={item.display_name} verified={badges.has(item.profile_id)} profileId={item.profile_id} /><Text style={s.secondary}>@{item.handle}</Text></View>
        </Pressable>} />
    </> : <FlatList key="inbox" data={conversations} keyExtractor={(row) => row.profile_id}
      refreshing={loading && rows.length > 0} onRefresh={() => { setLoading(true); void refresh(); }}
      ListHeaderComponent={failed && rows.length ? <Hint retry={() => void refresh()}>Couldn’t refresh. Tap to retry.</Hint> : undefined}
      ListEmptyComponent={loading ? <ActivityIndicator color={accent} /> : failed ?
        <Hint retry={() => void refresh()}>Couldn’t load chats. Tap to retry.</Hint> : <Hint>Start a new chat to send a message.</Hint>}
      ListFooterComponent={hasMore && rows.length === CHAT_PAGE ?
        <Hint retry={loadingMore ? undefined : () => void more()}>{loadingMore ? 'Loading…' : 'Load earlier chats'}</Hint> : undefined}
      renderItem={({ item }) => {
        const mine = item.sender_id === me;
        const unreadCount = unreadCounts.get(item.profile_id) ?? (!mine && !item.read_at ? 1 : 0);
        const unread = unreadCount > 0;
        const preview = item.body || (item.media_kind === 'video' ? 'Video' : 'Photo');
        const stamp = new Date(item.created_at).toDateString() === new Date().toDateString() ? clock(item.created_at) : day(item.created_at);
        return <Pressable accessibilityRole="button" onPress={() => open(item.profile_id)} style={s.row}>
          <ProfileAvatar name={item.display_name} uri={item.avatar_url} size={50} />
          <View style={s.rowCopy}>
            <View style={s.rowHeading}><Name name={item.display_name} verified={badges.has(item.profile_id)} profileId={item.profile_id} /><Text style={s.meta}>{stamp}</Text></View>
            <View style={s.rowHeading}>
              {typingPeers.has(item.profile_id) ? <Text numberOfLines={1} style={[s.secondary, s.preview, s.typingText]}>typing…</Text>
                : <Text numberOfLines={1} style={[s.secondary, s.preview, unread && s.unreadText]}>{mine ? `You: ${preview}` : preview}</Text>}
              {unread ? <View accessible accessibilityLabel={`${unreadCount} unread`} style={s.count}><Text style={s.countText}>{unreadCount > 99 ? '99+' : unreadCount}</Text></View> :
                mine ? <Ionicons accessibilityLabel={item.read_at ? 'Read' : 'Delivered'} name="checkmark-done" size={17} color={item.read_at ? accent : colors.muted} /> : null}
            </View>
          </View>
        </Pressable>;
      }} />}
  </SafeAreaView>;
}

type ThreadProps = NativeStackScreenProps<RootStackParamList, 'Chat'>;
export function ChatScreen(props: ThreadProps) {
  return <ChatThread key={props.route.params.peerId} {...props} />;
}

const viewability = { viewAreaCoveragePercentThreshold: 55, minimumViewTime: 300 };

function ChatThread({ navigation, route }: ThreadProps) {
  const { peerId } = route.params;
  const [replyTo, setReplyTo] = useState<ReplyMoment | null>(route.params.replyMoment ?? null);
  const incomingReplyId = route.params.replyMoment?.id;
  useEffect(() => { if (route.params.replyMoment) { setReplyTo(route.params.replyMoment); input.current?.focus(); } }, [incomingReplyId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [justSent, setJustSent] = useState<string | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);
  const typingChannel = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);
  const inboxChannel = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);
  const lastTypingSent = useRef(0);
  const me = useAccountId();
  const focused = useIsFocused();
  const [person, setPerson] = useState<ChatPerson | null>(null);
  const [rows, setRows] = useState<Message[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const firstPageLoaded = useRef(false);
  const [body, setBody] = useState('');
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset>();
  const [sending, setSending] = useState(false);
  const [media, setMedia] = useState<Message | null>(null);
  const draftId = useRef<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const draftRevision = useRef(0);
  // Typing indicator: a lightweight realtime signal between the two people. Nothing is stored.
  useEffect(() => {
    if (!me || !supabase) return;
    const client = supabase;
    let clearTimer: ReturnType<typeof setTimeout> | undefined;
    const channel = client.channel(`dm-typing:${[me, peerId].sort().join(':')}`, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (payload?.from !== peerId) return;
        clearTimeout(clearTimer);
        setPeerTyping(Boolean(payload.typing));
        if (payload.typing) clearTimer = setTimeout(() => setPeerTyping(false), 5000);
      })
      .subscribe();
    typingChannel.current = channel;
    const inbox = client.channel(`dm-inbox:${peerId}`, { config: { broadcast: { self: false } } }).subscribe();
    inboxChannel.current = inbox;
    return () => {
      clearTimeout(clearTimer);
      const done = { type: 'broadcast' as const, event: 'typing', payload: { from: me, typing: false } };
      void channel.send(done).catch(() => undefined); void inbox.send(done).catch(() => undefined);
      typingChannel.current = null; inboxChannel.current = null;
      void client.removeChannel(channel); void client.removeChannel(inbox);
    };
  }, [me, peerId]);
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
  const requestVersion = useRef(0);
  const visible = useRef<Message[]>([]);
  const reading = useRef(new Set<string>());
  const viewed = useRef(new Set<string>());
  const markRef = useRef<() => void>(() => undefined);
  const watches = useMemo(() => [{ table: 'direct_messages', filter: `sender_id=eq.${peerId}` },
    ...(me ? [{ table: 'direct_messages', filter: `sender_id=eq.${me}` }] : [])], [me, peerId]);
  const badges = useBadges([{ profile_id: peerId }]);
  const list = useRef<FlatList<Message>>(null);
  const rowsRef = useRef<Message[]>([]);
  rowsRef.current = rows;
  const blurTarget = useRef<ComponentRef<typeof View>>(null);

  const merge = useCallback((next: Message[]) => setRows((previous) => {
    const merged = new Map(previous.map((row) => [row.id, row]));
    for (const row of next) {
      const old = merged.get(row.id);
      merged.set(row.id, old?.read_at && !row.read_at ? old : row);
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
      const [next, profile] = await Promise.all([
        listMessages(me, peerId),
        person ? null : chatClient().from('profiles').select('id,display_name,handle,avatar_url').eq('id', peerId).single(),
      ]);
      if (request !== requestVersion.current) return;
      if (profile?.error) throw profile.error;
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
    finally { if (request === requestVersion.current) setReady(true); }
  };
  useLiveRows(`chat-${peerId}-${me ?? 'initial'}`, watches, refresh);
  useEffect(() => {
    if (me) return;
    const timer = setTimeout(() => { setReady(true); setFailed(true); }, 8000);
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
    if (!me || sendLock.current || (!body.trim() && !asset)) return;
    sendLock.current = true;
    const text = body.trim();
    const attachment = asset;
    const reply = replyTo;
    const revision = draftRevision.current;
    const id = draftId.current ?? randomUUID();
    draftId.current = id;
    // Text appears instantly, like iMessage; media waits for its upload.
    const optimistic = !attachment;
    if (optimistic) {
      merge([{ id, sender_id: me, recipient_id: peerId, body: text, media_path: null, media_kind: null, created_at: new Date().toISOString(), read_at: null, reply_moment: reply, pending: true }]);
      setJustSent(id);
      setBody(''); setReplyTo(null);
      list.current?.scrollToOffset({ offset: 0, animated: true });
    } else setSending(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    signalTyping(false);
    try {
      const sent = await sendMessage(id, me, peerId, text, attachment, reply);
      merge([sent]);
      if (!optimistic) {
        setJustSent(sent.id);
        if (draftRevision.current === revision) setBody('');
        setReplyTo(null);
        list.current?.scrollToOffset({ offset: 0, animated: true });
      }
      draftId.current = null;
      setAsset(undefined);
    } catch (error) {
      if (optimistic) {
        // Put it back exactly as it was so nothing typed is lost.
        setRows((current) => current.filter((row) => row.id !== id));
        setBody((current) => current && current !== text ? `${text}\n${current}` : text);
        setReplyTo((current) => current ?? reply);
      }
      const denied = typeof error === 'object' && error !== null && 'code' in error && error.code === '42501';
      Alert.alert('Couldn’t send message', denied ? 'This person’s settings don’t allow you to message them.' : 'Your message is back in the box. Tap send to retry.');
    }
    finally { sendLock.current = false; setSending(false); }
  };
  const latestSent = rows.find((row) => row.sender_id === me)?.id;
  const latestSentRow = rows.find((row) => row.sender_id === me);
  const canSend = Boolean(me && person && !sending && (body.trim() || asset));

  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.screen}>
    <SafeAreaView style={s.flex}>
      <View style={s.flex}>
      <BlurTarget target={blurTarget}>
      {failed ? <View style={{ paddingTop: TOOLBAR_HEIGHT }}><Hint retry={() => void refresh()}>Couldn’t refresh. Tap to retry.</Hint></View> : null}
      {!ready ? <ActivityIndicator style={s.initial} color={accent} /> : !rows.length ? <View style={s.initial}>
        {peerTyping ? <View style={{ paddingHorizontal: 16 }}><TypingBubble /></View> : person && !failed ? <Hint>{replyTo ? `Reply to ${person.display_name.split(' ')[0]}’s moment.` : 'Send a message to start the conversation.'}</Hint> : null}
      </View> : <FlatList ref={list} inverted data={rows} keyExtractor={(row) => row.id}
        maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 72 }}
        onViewableItemsChanged={visibleChanged} viewabilityConfig={viewability}
        keyboardShouldPersistTaps="handled" contentContainerStyle={s.threadList}
        ListHeaderComponent={peerTyping ? <TypingBubble /> : undefined}
        ListFooterComponent={hasMore ? <Hint retry={loadingMore ? undefined : () => void older()}>{loadingMore ? 'Loading…' : 'Load older messages'}</Hint> : undefined}
        renderItem={({ item, index }) => {
          const mine = item.sender_id === me;
          const previous = rows[index + 1];
          const newGroup = !previous || new Date(previous.created_at).toDateString() !== new Date(item.created_at).toDateString()
            || new Date(item.created_at).getTime() - new Date(previous.created_at).getTime() > 45 * 60 * 1000;
          return <View>
            {newGroup ? <Text style={s.date}>{day(item.created_at)} · {clock(item.created_at)}</Text> : null}
            <RiseIn animate={item.id === justSent}><View style={[s.message, mine ? s.messageMine : s.messageTheirs]}>
              {item.media_path ? <ChatMediaCard path={item.media_path} kind={item.media_kind} pending={item.pending} onPress={() => setMedia(item)} /> : null}
              {item.body || item.reply_moment ? <View style={[s.bubble, mine ? s.mine : s.theirs]}>
                {item.reply_moment ? <MomentQuote reply={item.reply_moment} mine={mine} me={me} /> : null}
                {item.body ? <Text selectable style={[s.messageText, mine && s.white]}>{item.body}</Text> : null}
              </View> : null}
              {item.id === latestSent ? <View style={s.receiptRow}>
                <Ionicons name={latestSentRow?.pending ? 'checkmark' : 'checkmark-done'} size={15} color={item.read_at ? accent : colors.muted} />
                <Text style={s.receipt}>{latestSentRow?.pending ? 'Sending' : item.read_at ? `Read ${clock(item.read_at)}` : 'Delivered'}</Text>
              </View> : null}
            </View></RiseIn>
          </View>;
        }} />}
      </BlurTarget>
        <View style={[s.toolbar, s.threadToolbar, s.frosted]}>
          {/* One clean blur behind the header. */}
          {BlurKit ? <BlurKit.BlurView pointerEvents="none" blurTarget={blurTarget} blurMethod="dimezisBlurViewSdk31Plus" intensity={55} tint="light" style={s.blurLayer} />
            : <View pointerEvents="none" style={[s.blurLayer, s.blurFallback]} />}
        <Action icon="arrow-back" label="Go back" onPress={() => navigation.goBack()} />
        <Pressable accessibilityRole="button" accessibilityLabel={`View ${person?.display_name ?? 'member'} profile`}
          disabled={!person} onPress={() => navigation.push('Profile', { profileId: peerId })} style={s.threadPerson}>
          <ProfileAvatar name={person?.display_name} uri={person?.avatar_url} size={37} />
          <View style={s.flex}><Name name={person?.display_name ?? 'Chat'} verified={badges.has(peerId)} profileId={peerId} />
            {person ? <Text numberOfLines={1} style={s.meta}>@{person.handle}</Text> : null}</View>
        </Pressable>
        </View>
      </View>
      {asset ? <DraftMediaCard uri={asset.uri} video={asset.type === 'video'} disabled={sending} onRemove={() => { draftId.current = null; setAsset(undefined); }} /> : null}
      {replyTo ? <ReplyStrip reply={replyTo} me={me} onClear={() => setReplyTo(null)} /> : null}
      <View style={s.composer}>
        <Action icon="add-circle-outline" label="Attach photo or video" disabled={sending || !person} onPress={() => void pick()} />
        <TextInput ref={input} accessibilityLabel="Message" placeholder={replyTo ? 'Reply…' : 'Message'} placeholderTextColor={colors.muted} multiline autoFocus={Boolean(route.params.replyMoment)}
          maxLength={4000} value={body} editable={Boolean(person)}
          onChangeText={(value) => { draftRevision.current++; draftId.current = null; setBody(value); signalTyping(value.trim().length > 0); }}
          onBlur={() => signalTyping(false)} style={s.input} />
        <SendArrow enabled={canSend} sending={sending} onPress={() => void send()} />
      </View>
    </SafeAreaView>
    {media ? <MediaViewer message={media} close={() => setMedia(null)} /> : null}
  </KeyboardAvoidingView>;
}

/** On Android the blur samples this view; elsewhere it's a plain container. */
function BlurTarget({ target, children }: { target: React.RefObject<ComponentRef<typeof View> | null>; children: React.ReactNode }) {
  if (BlurKit && Platform.OS === 'android') return <BlurKit.BlurTargetView ref={target} style={s.flex}>{children}</BlurKit.BlurTargetView>;
  return <View ref={target} style={s.flex}>{children}</View>;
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
              <Hint>Video playback needs a DRINK2 build with video support.</Hint> :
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
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  inboxToolbar: { marginBottom: 17 },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, minHeight: 56 },
  action: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  dim: { opacity: 0.36 },
  newChat: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, backgroundColor: colors.ink, borderRadius: 19 },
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
  unreadText: { color: colors.ink, fontFamily: fonts.medium },
  meta: { fontFamily: fonts.regular, color: colors.muted, fontSize: 11 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: accent },
  count: { minWidth: 21, height: 21, borderRadius: 11, paddingHorizontal: 6, backgroundColor: accent, alignItems: 'center', justifyContent: 'center' },
  countText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14 },
  hint: { color: colors.muted, fontFamily: fonts.medium, textAlign: 'center', padding: 14, fontSize: 13 },
  threadToolbar: { justifyContent: 'flex-start', gap: 5, paddingBottom: 6, zIndex: 1, backgroundColor: colors.canvas },
  headerFade: { position: 'absolute', top: '100%', left: 0, right: 0, height: 18 },
  threadPerson: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 46 },
  initial: { flex: 1, justifyContent: 'center', paddingTop: TOOLBAR_HEIGHT },
  // Inverted list: bottom padding sits under the floating header.
  threadList: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: TOOLBAR_HEIGHT + 8 },
  date: { color: colors.muted, fontFamily: fonts.medium, alignSelf: 'center', fontSize: 11, marginTop: 16, marginBottom: 9 },
  message: { marginVertical: 3, maxWidth: '84%' },
  messageMine: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  messageTheirs: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  bubble: { borderRadius: 19, paddingVertical: 9, paddingHorizontal: 13 },
  mine: { backgroundColor: accent, borderBottomRightRadius: 7 },
  theirs: { backgroundColor: '#e9e9ed', borderBottomLeftRadius: 7 },
  // The system font reads naturally at message sizes, like iMessage and WhatsApp.
  messageText: { fontSize: 16.5, lineHeight: 22, color: colors.ink },
  white: { color: '#fff' },
  receipt: { fontFamily: fonts.medium, color: colors.muted, fontSize: 11 },
  receiptRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 4, marginRight: 3 },
  typingText: { color: accent, fontFamily: fonts.medium },
  frosted: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: 'transparent' },
  fade: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  blurLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderBottomLeftRadius: 16, borderBottomRightRadius: 16, overflow: 'hidden' },
  blurFallback: { backgroundColor: '#FFFFFFE6' },
  attachment: { flexDirection: 'row', alignItems: 'center', minHeight: 42, gap: 8, paddingRight: 8 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 7, paddingHorizontal: 12, paddingVertical: 7 },
  input: { flex: 1, backgroundColor: colors.surface, borderRadius: 24, color: colors.ink, fontSize: 16.5, minHeight: 44, maxHeight: 124, paddingHorizontal: 17, paddingTop: 10, paddingBottom: 10 },
  draftAttachment: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 18, backgroundColor: colors.surface },
  thumb: { width: 34, height: 34, borderRadius: 7 },
  viewer: { flex: 1, justifyContent: 'center' },
});
