import { MomentEmojiPicker } from '../components/MomentEmojiPicker';
import { ModalPresence } from '../components/SmoothModal';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SwipePage } from '../components/SwipePage';
import { ActivityIndicator, Animated, AppState, Easing, BackHandler, Linking, Pressable, StyleSheet, Text, View, type FlatListProps } from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { slideHomeFromMoments } from '../navigation/actions';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Boop } from '../components/Motion';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { MomentMedia } from '../components/MomentMedia';
import { MomentActivitySheet, MomentSettingsSheet, MomentSheet } from '../components/MomentSheets';
import { MomentReactionBurst, type BurstOrigin } from '../components/MomentReactionBurst';
import { ProfileFlag } from '../components/ProfileFlag';
import { useVerifiedMember } from '../lib/verifiedMembers';
import Reanimated, { cancelAnimation, Easing as ReEasing, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { MomentGallery } from '../components/MomentGallery';
import { MomentEmptyActions } from '../components/MomentEmptyActions';
import { MomentFeedPager, type MomentPagerHandle } from '../components/MomentFeedPager';
import { useReducedMotion } from '../lib/motionPreferences';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { AppAlert as Alert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { getFriends, type FriendProfile } from '../lib/friends';
import { markMomentActivityRead } from '../lib/activity';
import { getSessionUser, supabase } from '../lib/supabase';
import { MomentCaptionSheet } from '../components/MomentCaptionSheet';
import { deleteMoment, downloadMoment, momentLocalCopy, subscribeMomentChanges, getMomentSettings, getMomentSummary, getMoments, markMomentSeen, reactToMoment, reportMoment, setMomentRelation, updateMomentCaption, type Moment, type MomentFeedMode, type MomentSettings, type MomentSummary } from '../lib/moments';
import { mergeRecentEmoji } from '../lib/momentDesign';
import { getMomentPolls, voteMomentPoll, type MomentPoll } from '../lib/momentPolls';
import { compactCount, getMomentCommentCounts } from '../lib/momentComments';
import { MomentCommentsSheet } from '../components/MomentComments';
import { FeedPollLayer, PollVotersSheet } from '../components/MomentPollSticker';
import { FeedStickerLayer } from '../components/MomentStickers';
import { getMomentStickers, type MomentSticker } from '../lib/momentStickers';
import { syncMomentWidget } from '../lib/momentWidget';
import { groupMomentStories, storyStart } from '../lib/momentStories';
import { MOMENT_DEMO, demoMoments, isDemoMoment } from '../lib/momentDemo';
import { colors, fonts } from '../theme';
import type { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'Moments'>;
const screenMode = (mode?: MomentFeedMode): MomentFeedMode => mode === 'library' || mode === 'archive' ? 'library' : 'feed';
export function MomentsScreen({ navigation, route }: Props) {
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const headerHeight = insets.top + 56;
  const dockClearance = insets.bottom;
  const publicLatest = useRef<string | null | undefined>(undefined);
  const [mode, setMode] = useState<MomentFeedMode>(screenMode(route.params?.mode));
  const [archivePostId, setArchivePostId] = useState<string | null>(null);
  const galleryOffset = useRef(0);
  const preserveOnFocus = useRef(false);
  const rememberGalleryOffset = useCallback((offset: number) => { galleryOffset.current = offset; }, []);
  const detailReveal = useRef(new Animated.Value(1)).current;
  const [posts, setPosts] = useState<Moment[]>([]);
  // Poll stickers on the loaded moments, by moment id (fetched once each), and the poster's "who voted" sheet.
  const [polls, setPolls] = useState<Record<string, MomentPoll>>({});
  const pollsAsked = useRef(new Set<string>());
  const [votersPoll, setVotersPoll] = useState<MomentPoll | null>(null);
  const [stickers, setStickers] = useState<Record<string, MomentSticker[]>>({});
  // Comment counts for the sidebar, by moment id, and the moment whose comments are open.
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const countsAt = useRef(new Map<string, number>());
  const loadCommentCounts = useCallback((ids: string[], force = false) => {
    const now = Date.now();
    const wanted = ids.filter((id) => force || now - (countsAt.current.get(id) ?? 0) > 20_000);
    if (!wanted.length) return;
    wanted.forEach((id) => countsAt.current.set(id, now));
    void getMomentCommentCounts(wanted).then((found) => setCommentCounts((current) => ({ ...current, ...found })))
      .catch(() => { wanted.forEach((id) => countsAt.current.delete(id)); });
  }, []);
  const [commentsPost, setCommentsPost] = useState<Moment | null>(null);
  const [commentFocus, setCommentFocus] = useState<string | null>(null);
  const setCommentCount = useCallback((postId: string, count: number) => {
    setCommentCounts((current) => current[postId] === count ? current : { ...current, [postId]: count });
  }, []);
  const openComments = useCallback((post: Moment) => { setCommentFocus(null); setCommentsPost(post); }, []);
  useEffect(() => {
    const missing = posts.map((post) => post.id).filter((id) => !pollsAsked.current.has(id));
    if (!missing.length) return;
    loadCommentCounts(missing);
    missing.forEach((id) => pollsAsked.current.add(id));
    void Promise.all([getMomentPolls(missing), getMomentStickers(missing)]).then(([found, decor]) => {
      if (Object.keys(found).length) setPolls((current) => ({ ...current, ...found }));
      if (Object.keys(decor).length) setStickers((current) => ({ ...current, ...decor }));
    }).catch(() => { missing.forEach((id) => pollsAsked.current.delete(id)); });
  }, [posts]);
  const votePoll = useCallback((post: Moment, choice: number) => {
    // Your pick shows at once (a changed vote moves its count over too); the server's results replace it.
    let before: MomentPoll | undefined;
    setPolls((current) => {
      const poll = current[post.id];
      if (!poll) return current;
      before = poll;
      const counts = poll.counts && poll.my_vote != null ? poll.counts.map((count, index) => count + (index === choice ? 1 : 0) - (index === poll.my_vote ? 1 : 0)) : poll.counts;
      return { ...current, [post.id]: { ...poll, my_vote: choice, counts } };
    });
    void voteMomentPoll(post.id, choice).then((poll) => { if (poll) setPolls((current) => ({ ...current, [post.id]: poll })); })
      .catch((error: unknown) => {
        setPolls((current) => current[post.id] && before ? { ...current, [post.id]: before } : current);
        Alert.alert('Couldn’t vote', errorText(error));
      });
  }, []);
  const openVoters = useCallback((post: Moment) => {
    // Fresh numbers each time the poster looks.
    void getMomentPolls([post.id]).then((found) => {
      const poll = found[post.id];
      if (!poll) return;
      setPolls((current) => ({ ...current, [post.id]: poll }));
      setVotersPoll(poll);
    }).catch(() => undefined);
  }, []);
  const postsRef = useRef(posts); postsRef.current = posts;
  const archivePost = mode === 'library' ? posts.find((post) => post.id === archivePostId) : undefined;
  useEffect(() => {
    if (!archivePostId || reduced) { detailReveal.setValue(1); return; }
    detailReveal.setValue(.96);
    const entrance = Animated.spring(detailReveal, { toValue: 1, damping: 25, stiffness: 260, mass: .75, useNativeDriver: true });
    entrance.start(); return () => entrance.stop();
  }, [archivePostId, reduced, detailReveal]);
  const [settings, setSettings] = useState<MomentSettings | null>(null);
  const [summary, setSummary] = useState<MomentSummary | null>(null);
  const [newMoments, setNewMoments] = useState(false);
  const unseenRef = useRef<number | null>(null);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [height, setHeight] = useState(0);
  const pageGap = 0;
  const pageStride = height + pageGap;
  const pageStrideRef = useRef(pageStride); pageStrideRef.current = pageStride;
  const pageSeparator = useMemo(() => <View style={{ height: pageGap }} />, [pageGap]);
  const [current, setCurrent] = useState<string | null>(null);
  const currentRef = useRef(current); currentRef.current = current;
  // Several posts from one person within 10 minutes share one page: dots up top, tap the sides to step through.
  const stories = useMemo(() => groupMomentStories(mode === 'feed' ? posts : []), [mode, posts]);
  const pages = mode === 'feed' ? stories.leads : posts;
  const pagesRef = useRef(pages); pagesRef.current = pages;
  const [storyIndex, setStoryIndex] = useState<Record<string, number>>({});
  /** A moment opened from a notification: its page starts on it rather than the first unseen. */
  const storyTarget = useRef<string | null>(null);
  const shownIn = useCallback((leadId: string) => {
    const members = stories.members.get(leadId);
    if (!members) return undefined;
    return members[Math.min(members.length - 1, storyIndex[leadId] ?? storyStart(members))];
  }, [stories, storyIndex]);
  const currentPostId = current ? shownIn(current)?.id ?? current : null;
  // The page you land on keeps its starting post, so marking it seen doesn't hop you on to the next unseen one.
  useEffect(() => {
    if (!current || storyIndex[current] !== undefined) return;
    const members = stories.members.get(current);
    if (!members) return;
    const target = storyTarget.current ? members.findIndex((post) => post.id === storyTarget.current) : -1;
    if (target >= 0) storyTarget.current = null;
    setStoryIndex((value) => ({ ...value, [current]: target >= 0 ? target : storyStart(members) }));
  }, [current, stories, storyIndex]);
  const stepStory = useCallback((leadId: string, direction: 1 | -1) => {
    // A moment on its own is a group of one: its bar running out moves the feed on to the next moment.
    const members = stories.members.get(leadId) ?? [];
    const at = members.length ? Math.min(members.length - 1, storyIndex[leadId] ?? storyStart(members)) : 0;
    const next = at + direction;
    if (next >= 0 && next < members.length) {
      setBurst(null);
      setStoryIndex((value) => ({ ...value, [leadId]: next }));
      return;
    }
    // Past either end: on to the next (or back to the previous) page, as WhatsApp does.
    const page = pagesRef.current.findIndex((post) => post.id === leadId) + direction;
    if (page >= 0 && page < pagesRef.current.length) list.current?.scrollToOffset({ offset: page * pageStrideRef.current, animated: true });
  }, [stories, storyIndex]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const focused = useIsFocused();
  const [activity, setActivity] = useState<Moment | null>(null);
  const [options, setOptions] = useState<Moment | null>(null);
  const [captionPost, setCaptionPost] = useState<Moment | null>(null);
  const [emojiPost, setEmojiPost] = useState<Moment | null>(null);
  const [emoji, setEmoji] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const reacting = useRef(new Set<string>());
  /** The newest reaction picked while an earlier one for the same post was still saving. */
  const queuedReaction = useRef(new Map<string, string | null>());
  const [burst, setBurst] = useState<{ id: number; emoji: string; origin?: BurstOrigin; heroAt?: BurstOrigin } | null>(null);
  const burstSequence = useRef(0);
  // Each post's newest burst: taps queued behind a write start their own, so a failed write cancels the newest one.
  const postBursts = useRef(new Map<string, number>());
  const finishBurst = useCallback((id: number) => setBurst((currentBurst) => currentBurst?.id === id ? null : currentBurst), []);
  useEffect(() => { if (!focused || !active) setBurst(null); }, [focused, active]);
  const loadVersion = useRef(0);
  const loadingPage = useRef(false);
  const initialPost = useRef(route.params?.postId);
  const handledIntent = useRef<string | null>(null);
  const list = useRef<MomentPagerHandle>(null);
  // Dev only (see momentDemo): the made-up moments go on top of the feed once it has loaded.
  const demoAdded = useRef(false);
  useEffect(() => {
    if (!MOMENT_DEMO || mode !== 'feed' || loading || demoAdded.current) return;
    demoAdded.current = true;
    if (posts.some((post) => isDemoMoment(post.id))) return;
    setPosts((items) => [...demoMoments(), ...items]);
    setCurrent(demoMoments()[0].id);
  }, [mode, loading, posts]);
  const previousStride = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    if (previousStride.current && height && previousStride.current !== pageStride) {
      const index = Math.max(0, pagesRef.current.findIndex((post) => post.id === currentRef.current));
      list.current?.scrollToOffset({ offset: index * pageStride, animated: false });
    }
    previousStride.current = height ? pageStride : 0;
  }, [height, pageStride]);
  const [resharing, setResharing] = useState(false);
  const modalOpen = Boolean(activity || options || emojiPost || settingsOpen || captionPost || commentsPost);
  useFocusEffect(useCallback(() => {
    if (!archivePost || modalOpen) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { setArchivePostId(null); return true; });
    return () => back.remove();
  }, [archivePost?.id, modalOpen]));
  const beginScroll = useCallback(() => setBurst(null), []);
  const refresh = useCallback(async (append = false) => {
    if (append && (loadingPage.current || !postsRef.current.length)) return;
    const version = append ? loadVersion.current : ++loadVersion.current;
    loadingPage.current = true;
    if (!append) { setRefreshing(true); setFailed(false); setNewMoments(false); }
    try {
      // A full reload also re-reads the summary, so the "New moments" check compares against what this load
      // already shows (it used to keep the old baseline and offer the same posts again on the next poll).
      const [page, baseline] = await Promise.all([getMoments(mode, append ? postsRef.current.at(-1) : undefined), append ? null : getMomentSummary().catch(() => null)]);
      let next = page.posts;
      if (MOMENT_DEMO && mode === 'feed' && !append) next = [...demoMoments(), ...next];
      const target = initialPost.current;
      if (!append && target) {
        initialPost.current = undefined;
        storyTarget.current = target;
        if (!next.some((post) => post.id === target)) {
          const targeted = await getMoments(mode, undefined, target);
          next = [...targeted.posts, ...next];
          if (!targeted.posts.length) Alert.alert('Moment unavailable', 'It may have expired or been deleted.');
        } else next = [...next.filter((post) => post.id === target), ...next.filter((post) => post.id !== target)];
      }
      if (!mounted.current || version !== loadVersion.current) return;
      if (baseline) { unseenRef.current = baseline.unseen; publicLatest.current = baseline.public_latest; setSummary(baseline); }
      setPosts((previous) => append ? [...previous, ...next.filter((post) => !previous.some((old) => old.id === post.id))] : next);
      if (!append) { setStoryIndex({}); setCurrent(next[0]?.id ?? null); list.current?.scrollToOffset({ offset: 0, animated: false }); }
      setMore(page.hasMore);
    } catch {
      if (mounted.current && version === loadVersion.current) {
        setFailed(true);
        if (MOMENT_DEMO && mode === 'feed' && !append) { const demo = demoMoments(); setPosts(demo); setCurrent(demo[0].id); }
      }
    }
    finally { if (mounted.current && version === loadVersion.current) { setLoading(false); setRefreshing(false); loadingPage.current = false; } }
  }, [mode]);
  const refreshRef = useRef(refresh); refreshRef.current = refresh;
  const loadMeta = useCallback(async () => {
    const results = await Promise.allSettled([getMomentSettings(), getMomentSummary(), getFriends()]);
    if (!mounted.current) return;
    if (results[0].status === 'fulfilled') setSettings(results[0].value);
    if (results[1].status === 'fulfilled') { setSummary(results[1].value); unseenRef.current = results[1].value.unseen; publicLatest.current = results[1].value.public_latest; }
    if (results[2].status === 'fulfilled') setFriends(results[2].value);
  }, []);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; loadVersion.current++; }; }, []);
  // Reshare: a fresh local copy of the moment opens in the camera's draft, ready to caption and send.
  const reshare = useCallback(async (post: Moment) => {
    if (resharing) return;
    setResharing(true);
    try {
      const shared = await momentLocalCopy(post);
      if (!mounted.current) return;
      setOptions(null);
      preserveOnFocus.current = true;
      navigation.navigate('MomentCamera', { shared });
    } catch (error) { Alert.alert('Couldn’t reshare', errorText(error)); }
    finally { if (mounted.current) setResharing(false); }
  }, [navigation, resharing]);
  useFocusEffect(useCallback(() => {
    const intent = `${route.params?.postId ?? ''}:${route.params?.refreshKey ?? ''}`;
    const newIntent = handledIntent.current !== intent;
    if (newIntent) {
      handledIntent.current = intent;
      initialPost.current = route.params?.postId;
      const requestedMode = (route.params?.mode || route.params?.postId) ? screenMode(route.params?.mode) : undefined;
      if (requestedMode && requestedMode !== mode) { setArchivePostId(null); setPosts([]); setCurrent(null); setLoading(true); setMode(requestedMode); return; }
    }
    if (preserveOnFocus.current && !newIntent) {
      preserveOnFocus.current = false;
      setPosts((items) => mode === 'library' ? items : items.filter((post) => Date.parse(post.expires_at) > Date.now()));
      void loadMeta(); return;
    }
    preserveOnFocus.current = false;
    // Home preloads this screen and the feed was fetched then. Refreshing again on the swipe in
    // would flash the pull-to-refresh spinner and re-lay out cards mid-transition.
    const warm = prefetchedAt.current && Date.now() - prefetchedAt.current < 30_000 && !initialPost.current;
    prefetchedAt.current = 0;
    if (warm) { void loadMeta(); return; }
    void refreshRef.current(); void loadMeta(); void syncMomentWidget().catch(() => undefined);
  }, [loadMeta, mode, route.params?.refreshKey, route.params?.postId, route.params?.mode]));
  // Preloaded (mounted before it is focused): fetch the feed now, so the swipe in lands on a
  // ready page instead of a spinner followed by cards popping in.
  const prefetchedAt = useRef(0);
  const firstNavigation = useRef(true);
  useEffect(() => {
    const first = firstNavigation.current;
    firstNavigation.current = false;
    if (navigation.isFocused()) return;
    prefetchedAt.current = Date.now();
    // Built off screen (Android: the Home strip builds Moments beside Home; iOS: a preload): fetch once now, so the
    // first swipe to it lands on a ready feed.
    if (!first) return;
    handledIntent.current = `${route.params?.postId ?? ''}:${route.params?.refreshKey ?? ''}`;
    initialPost.current = route.params?.postId;
    void refreshRef.current(); void loadMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setActive(state === 'active');
      if (state === 'active' && focused) { void refreshRef.current(); void loadMeta(); }
    });
    return () => subscription.remove();
  }, [focused, loadMeta]);
  useEffect(() => {
    if (!focused || !active) return;
    const timer = setInterval(() => {
      void getMomentSummary().then((next) => {
        if (!mounted.current) return;
        const newDelivery = unseenRef.current !== null && next.unseen > unseenRef.current;
        // Only a public post the feed doesn't already hold is new (when the newest one is deleted or expires, the
        // "latest" falls back to an older post that is already on screen).
        const newPublic = publicLatest.current !== undefined && next.public_latest !== publicLatest.current && Boolean(next.public_latest)
          && !postsRef.current.some((post) => post.id === next.public_latest);
        if (mode === 'feed' && (newDelivery || newPublic)) setNewMoments(true);
        publicLatest.current = next.public_latest; unseenRef.current = next.unseen; setSummary(next);
      }).catch(() => undefined);
      setPosts((previous) => mode === 'library' ? previous : previous.filter((post) => Date.parse(post.expires_at) > Date.now()));
    }, 30_000);
    return () => clearInterval(timer);
  }, [mode, focused, active]);
  useEffect(() => {
    if (!focused || !active || !supabase) return;
    let live = true;
    let unsubscribe: (() => void) | null = null;
    void getSessionUser().then(({ data }) => {
      if (!live || !data.user) return;
      unsubscribe = subscribeMomentChanges(data.user.id, (payload) => {
        if (!live) return;
        if (payload.kind === 'deleted') setPosts((items) => items.filter((post) => post.id !== payload.postId));
        else if (payload.kind === 'new') { setNewMoments(true); void syncMomentWidget().catch(() => undefined); }
        else if (payload.kind === 'activity') { const post = postsRef.current.find((item) => item.id === payload.postId); if (post) void renewRef.current(post, true); }
        else if (payload.kind === 'preferences') { void loadMeta(); void refreshRef.current(); }
        // Someone commented on one of your moments: its count on the sidebar catches up.
        else if (payload.kind === 'comments' && typeof payload.postId === 'string') loadCommentCounts([payload.postId], true);
      });
    }).catch(() => undefined);
    return () => { live = false; unsubscribe?.(); };
  }, [focused, active, loadMeta, loadCommentCounts]);
  // The moment on screen keeps its comment count fresh (others may be commenting on it right now).
  useEffect(() => { if (currentPostId && focused && active) loadCommentCounts([currentPostId]); }, [currentPostId, focused, active, loadCommentCounts]);
  // A comment notification opens that moment with its comments showing, once it has loaded.
  const commentIntent = useRef('');
  useEffect(() => {
    const postId = route.params?.postId;
    if (!route.params?.comments || !postId) return;
    const intent = `${postId}:${route.params?.commentId ?? ''}:${route.params?.refreshKey ?? ''}`;
    if (commentIntent.current === intent) return;
    const post = posts.find((item) => item.id === postId);
    if (!post) return;
    commentIntent.current = intent;
    setCommentFocus(route.params?.commentId ?? null);
    setCommentsPost(post);
  }, [posts, route.params?.comments, route.params?.postId, route.params?.commentId, route.params?.refreshKey]);
  const onViewableItemsChanged = useRef(({ viewableItems }: Parameters<NonNullable<FlatListProps<Moment>['onViewableItemsChanged']>>[0]) => {
    const visible = viewableItems.find((item) => item.isViewable);
    setCurrent(visible?.item.id ?? null);
  }).current;
  const react = useCallback(async (post: Moment, value: string | null, origin?: BurstOrigin, heroAt?: BurstOrigin) => {
    if (!post.can_react) return;
    const burstId = ++burstSequence.current;
    postBursts.current.set(post.id, burstId);
    setBurst(value ? { id: burstId, emoji: value, origin, heroAt } : null);
    setPosts((items) => items.map((item) => item.id === post.id ? { ...item, my_reaction: value } : item));
    if (!value) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    // A second tap while the first is still saving (heart, then quickly un-heart or another emoji) used to be
    // dropped, leaving the first choice on screen. Now the latest choice is queued and sent once the first lands.
    if (reacting.current.has(post.id)) { queuedReaction.current.set(post.id, value); return; }
    reacting.current.add(post.id);
    let confirmed = post.my_reaction;
    let sending = value;
    try {
      for (;;) {
        await reactToMoment(post.id, sending);
        confirmed = sending;
        const sent = sending;
        if (mounted.current && sent) setSettings((old) => old ? { ...old, recent_emoji: mergeRecentEmoji(old.recent_emoji, sent) } : old);
        if (!queuedReaction.current.has(post.id)) break;
        const queued = queuedReaction.current.get(post.id) ?? null;
        queuedReaction.current.delete(post.id);
        if (queued === sending) break;
        sending = queued;
      }
      // Reacting means it was seen, even if the card was swiped past before the view timer ran: otherwise the
      // post stayed "unseen" and kept the Moments badge up for something already reacted to.
      if (!post.seen_at && !post.is_mine) void markMomentSeen(post.id).then(() => {
        void markMomentActivityRead(post.id, ['moment-post']).catch(() => undefined);
        if (mounted.current) setPosts((items) => items.map((item) => item.id === post.id && !item.seen_at ? { ...item, seen_at: new Date().toISOString() } : item));
      }).catch(() => undefined);
    } catch (error) {
      queuedReaction.current.delete(post.id);
      const restore = confirmed;
      if (mounted.current) { finishBurst(postBursts.current.get(post.id) ?? burstId); setPosts((items) => items.map((item) => item.id === post.id ? { ...item, my_reaction: restore } : item)); Alert.alert('Couldn’t send reaction', errorText(error)); }
    } finally { reacting.current.delete(post.id); postBursts.current.delete(post.id); }
  }, [finishBurst]);
  const seen = useCallback((id: string) => {
    setPosts((items) => items.map((item) => item.id === id ? { ...item, seen_at: new Date().toISOString() } : item));
    // Its "shared a moment" notification on Home is read now too.
    void markMomentActivityRead(id, ['moment-post']).catch(() => undefined);
  }, []);
  /** `keepMedia`: only the counts changed (someone viewed or reacted), so the media already showing stays as it is. */
  const renew = useCallback(async (post: Moment, keepMedia = false) => {
    if (MOMENT_DEMO && isDemoMoment(post.id)) return;
    try {
      const { posts: renewed } = await getMoments(post.is_mine ? Date.parse(post.expires_at) > Date.now() ? 'mine' : 'archive' : 'friends', undefined, post.id, !keepMedia);
      if (!mounted.current) return;
      // A renewed post carries freshly signed URLs; swapping them in reloaded the photo and restarted a playing video
      // every time a friend viewed or reacted to your moment.
      setPosts((items) => items.flatMap((item) => item.id !== post.id ? [item] : renewed.map((next) => keepMedia && item.media_url && next.media_path === item.media_path
        ? { ...next, media_url: item.media_url, thumbnail_url: item.thumbnail_url } : next)));
    } catch { /* The card retains an explicit retry affordance. */ }
  }, []);
  const renewRef = useRef(renew); renewRef.current = renew;
  const setRelation = async (post: Moment, patch: { hidden?: boolean; muted?: boolean; blocked?: boolean }) => {
    if (actionBusy) return; setActionBusy(true);
    try { setSettings(await setMomentRelation(post.author_id, patch)); setOptions(null); if (patch.hidden || patch.blocked) setPosts((items) => items.filter((item) => item.author_id !== post.author_id)); void syncMomentWidget().catch(() => undefined); }
    catch (error) { Alert.alert('Couldn’t update friend', errorText(error)); } finally { setActionBusy(false); }
  };
  const remove = (post: Moment) => Alert.alert('Delete this moment?', 'It will be removed from Moments. Saved copies cannot be recalled.', [{ text: 'Keep', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => {
    if (actionBusy) return; setActionBusy(true);
    void deleteMoment(post.id).then(() => { setPosts((items) => items.filter((item) => item.id !== post.id)); setOptions(null); void syncMomentWidget().catch(() => undefined); }).catch((error) => Alert.alert('Couldn’t finish deletion', errorText(error))).finally(() => setActionBusy(false));
  } }]);
  // Optimistic: show the new caption at once, restore it if the server rejects the edit.
  const editCaption = (post: Moment, caption: string) => {
    const previous = post.caption ?? '';
    setCaptionPost(null);
    setPosts((items) => items.map((item) => item.id === post.id ? { ...item, caption } : item));
    void updateMomentCaption(post.id, caption).then((saved) => {
      if (mounted.current && saved.caption !== caption) setPosts((items) => items.map((item) => item.id === post.id && item.caption === caption ? { ...item, caption: saved.caption } : item));
    }).catch((error) => {
      if (!mounted.current) return;
      setPosts((items) => items.map((item) => item.id === post.id && item.caption === caption ? { ...item, caption: previous } : item));
      Alert.alert('Couldn’t update caption', errorText(error));
    });
  };
  const selectMode = (next: MomentFeedMode) => { if (next === mode) { setArchivePostId(null); return; } initialPost.current = undefined; setArchivePostId(null); setBurst(null); setLoading(true); setPosts([]); setCurrent(null); setMode(next); };
  const openProfile = useCallback((post: Moment) => { preserveOnFocus.current = true; setBurst(null); navigation.navigate('Profile', post.is_mine ? undefined : { profileId: post.author_id }); }, [navigation]);
  const openEmoji = useCallback((post: Moment) => { setEmoji(''); setEmojiPost(post); }, []);
  // Empty state "Upload": pick here so cancelling leaves the person on Moments, then hand the file to the
  // camera screen's existing shared-media path (same prepare/edit/publish flow as a captured photo).
  const [picking, setPicking] = useState(false);
  const pickingRef = useRef(false);
  const uploadFromLibrary = useCallback(async () => {
    if (pickingRef.current) return;
    pickingRef.current = true; setPicking(true);
    try {
      const response = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: .9, allowsMultipleSelection: false, videoMaxDuration: 30, exif: false });
      const asset = response.canceled ? undefined : response.assets[0];
      if (!asset?.uri || !mounted.current) return;
      preserveOnFocus.current = true;
      navigation.navigate('MomentCamera', { shared: { uri: asset.uri, kind: asset.type === 'video' ? 'video' : 'photo', mimeType: asset.mimeType ?? undefined } });
    } catch (error) {
      if (!mounted.current) return;
      const permission = await ImagePicker.getMediaLibraryPermissionsAsync().catch(() => null);
      if (permission && !permission.granted && !permission.canAskAgain) Alert.alert('Photos access is off', 'Allow drink2 to use your photos in Settings to upload a moment.', [{ text: 'Not now', style: 'cancel' }, { text: 'Open Settings', onPress: () => void Linking.openSettings().catch(() => undefined) }]);
      else Alert.alert('Couldn’t open photos', errorText(error));
    } finally { pickingRef.current = false; if (mounted.current) setPicking(false); }
  }, [navigation]);
  const recent = useMemo(() => [...new Set([...(settings?.recent_emoji ?? []), '😂', '🥹', '🔥'])].filter((value) => value !== '❤️').slice(0, 3), [settings?.recent_emoji]);
  // Each page keeps the same story object (and step callback) until its own position changes, so a swipe
  // doesn't hand every memoised card new props and redraw the pages that are off screen.
  const stepStoryRef = useRef(stepStory); stepStoryRef.current = stepStory;
  const storyCache = useRef(new Map<string, { index: number; count: number; onStep: (direction: 1 | -1) => void }>());
  const storyFor = useCallback((id: string, index: number, count: number) => {
    const hit = storyCache.current.get(id);
    if (hit && hit.index === index && hit.count === count) return hit;
    const next = { index, count, onStep: (direction: 1 | -1) => stepStoryRef.current(id, direction) };
    storyCache.current.set(id, next);
    return next;
  }, []);
  const renderCard = useCallback(({ item: page }: { item: Moment }) => { const members = stories.members.get(page.id); const item = (members && shownIn(page.id)) || page; return <MomentCard key={item.id} post={item} height={height} bottomInset={dockClearance} current={current === page.id} active={focused && active && !modalOpen && current === page.id} recent={recent} onReaction={react} onEmoji={openEmoji} onActivity={setActivity} onSeen={seen} onRenew={renew} onProfile={openProfile} onOptions={setOptions} commentCount={commentCounts[item.id]} onComments={openComments} poll={polls[item.id]} stickers={stickers[item.id]} onVote={votePoll} onVoters={openVoters} story={members ? storyFor(page.id, members.indexOf(item), members.length) : mode === 'feed' ? storyFor(page.id, 0, 1) : undefined} />; }, [stories, shownIn, storyFor, mode, height, dockClearance, focused, active, modalOpen, current, recent, react, openEmoji, seen, renew, openProfile, polls, stickers, votePoll, openVoters, commentCounts, openComments]);
  const immersive = mode === 'feed' || Boolean(archivePost);
  const lastHeaderId = useRef<string | null>(null);
  if (current) lastHeaderId.current = current;
  const headerPost = immersive ? archivePost ?? posts.find((post) => post.id === (current ?? lastHeaderId.current)) ?? posts[0] : undefined;
  // A page beside Home: swipe right (or Home / back) and it slides off to the right, finger-driven and
  // continuous, with Home already in place underneath (see SwipePage).
  return <SwipePage name="Moments" navigation={navigation} enabled={!modalOpen} onClose={() => slideHomeFromMoments(navigation)}>
  <Animated.View style={[s.screen, immersive && s.screenDark]}>
    {/* Built beside Home in the Android strip: only sets the status bar while it is the page showing. */}
    <StatusBar style={immersive && focused ? "light" : "dark"} />
    <View style={s.feed} onLayout={(event) => setHeight(Math.max(0, Math.round(event.nativeEvent.layout.height)))}>
      {newMoments && mode === 'feed' ? <Pressable accessibilityRole="button" onPress={() => void refresh()} style={[s.newMoments, { top: headerHeight + 14 }]}><Ionicons name="arrow-up" size={13} color={colors.ink} /><Text style={s.newMomentsText}>New moments</Text></Pressable> : null}
      {height > 0 && posts.length ? (mode === 'library' ? archivePost ? <Animated.View style={{ flex: 1, transform: [{ scale: detailReveal }] }}>{renderCard({ item: archivePost })}</Animated.View> : <MomentGallery topInset={headerHeight} bottomInset={dockClearance} initialOffset={galleryOffset.current} onOffset={rememberGalleryOffset} posts={posts} refreshing={refreshing} onRefresh={() => void refresh()} onMore={() => { if (more) void refresh(true); }} onOpen={(post) => { setCurrent(post.id); setArchivePostId(post.id); }} /> : <MomentFeedPager ref={list} pageHeight={pageStride} ItemSeparatorComponent={pageSeparator} headerHeight={headerHeight} reduced={reduced} enabled={focused && active && !modalOpen} onSwipeStart={beginScroll} data={pages} renderItem={renderCard} keyExtractor={(post) => post.id} contentContainerStyle={{ paddingTop: 0 }} progressViewOffset={headerHeight} bounces={false} overScrollMode="never" showsVerticalScrollIndicator={false} initialNumToRender={2} maxToRenderPerBatch={2} windowSize={5} removeClippedSubviews={false} onViewableItemsChanged={onViewableItemsChanged} viewabilityConfig={{ itemVisiblePercentThreshold: 85 }} getItemLayout={(_data, index) => ({ length: height, offset: pageStride * index, index })} onEndReachedThreshold={.6} onEndReached={() => { if (more) void refresh(true); }} refreshing={refreshing} onRefresh={() => void refresh()} ListFooterComponent={loadingPage.current && more ? <ActivityIndicator color="#FFFFFF" style={{ height: 38 }} /> : undefined} />) : loading ? <View style={s.empty}><ActivityIndicator color={immersive ? '#FFFFFF' : colors.ink} /></View> : <View style={s.empty}>
        {failed ? <><Ionicons name="cloud-offline-outline" size={36} color="#BDBDB5" /><Text style={s.emptyTitle}>Couldn’t load moments</Text><Pressable accessibilityRole="button" onPress={() => void refresh()} style={s.emptyAction}><Text style={[s.emptyActionText, immersive && { color: '#FFFFFF' }]}>Retry</Text><Ionicons name="refresh-outline" size={18} color={immersive ? '#FFFFFF' : colors.ink} /></Pressable></> : <MomentEmptyActions dark={immersive} reduced={reduced} busy={picking} onUpload={() => void uploadFromLibrary()} onCamera={() => navigation.navigate('MomentCamera')} />}
      </View>}
    </View>
    {failed && posts.length ? <Pressable accessibilityRole="button" onPress={() => void refresh()} style={[s.retry, { bottom: dockClearance + 8 }]}><Text style={s.retryText}>Couldn’t refresh. Tap to retry.</Text></Pressable> : null}
    <View pointerEvents="box-none" style={[s.headerOverlay, { height: headerHeight }]}>
      <View pointerEvents="box-none" style={[s.header, { paddingTop: insets.top + 11, height: headerHeight }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Home" onPress={() => slideHomeFromMoments(navigation)} style={s.icon}><Ionicons name="home-outline" size={23} color={immersive ? "#FFFFFF" : colors.ink} /></Pressable>
        <View style={{ flex: 1 }} />
        {!headerPost && mode === 'library' && summary && summary.streak > 0 ? <View accessibilityLabel={`${summary.streak} day posting streak`} style={s.streak}><Ionicons name="flame" size={16} color="#C17036" /><Text style={s.streakText}>{summary.streak}</Text></View> : null}
        {!headerPost && mode === 'library' ? <Pressable accessibilityRole="button" accessibilityLabel="Moment settings" onPress={() => { if (settings) setSettingsOpen(true); else void loadMeta(); }} style={s.icon}><Ionicons name="settings-outline" size={22} color={colors.ink} /></Pressable> : null}
        {!headerPost ? <Pressable accessibilityRole="button" accessibilityLabel={mode === 'library' ? 'Show moments feed' : 'Your moments archive'} onPress={() => selectMode(mode === 'library' ? 'feed' : 'library')} style={s.icon}><Ionicons name={mode === 'library' ? 'albums-outline' : 'grid-outline'} size={21} color={immersive ? '#FFFFFF' : colors.ink} /></Pressable> : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Add moment" onPress={() => navigation.navigate('MomentCamera')} style={s.icon}><Ionicons name="add" size={28} color={immersive ? '#FFFFFF' : colors.ink} /></Pressable>
      </View>
    </View>
    {archivePost ? <Pressable accessibilityRole="button" accessibilityLabel="Back to archive" onPress={() => setArchivePostId(null)} style={[s.archiveBack, { top: headerHeight + 8 + (archivePost.kind === 'video' ? 52 : 0) }]}><Ionicons name="arrow-back" size={22} color="#FFFFFF" /></Pressable> : null}
    {burst ? <MomentReactionBurst key={burst.id} id={burst.id} emoji={burst.emoji} origin={burst.origin} heroAt={burst.heroAt} onFinished={finishBurst} /> : null}
    <ModalPresence>{activity ? <MomentActivitySheet post={activity} close={() => setActivity(null)} /> : null}</ModalPresence>
    <ModalPresence>{settingsOpen && settings ? <MomentSettingsSheet settings={settings} friends={friends} onSettings={(next) => { setSettings(next); void refresh(); }} close={() => setSettingsOpen(false)} /> : null}</ModalPresence>
    <PollVotersSheet onClose={() => setVotersPoll(null)} poll={votersPoll} />
    <MomentCommentsSheet post={commentsPost} focusComment={commentFocus} onCount={setCommentCount}
      onClose={() => { const closing = commentsPost; setCommentsPost(null); setCommentFocus(null); if (closing) loadCommentCounts([closing.id], true); }}
      onProfile={(profileId) => { preserveOnFocus.current = true; navigation.navigate('Profile', { profileId }); }} />
    <ModalPresence>{captionPost ? <MomentCaptionSheet initial={captionPost.caption ?? ''} close={() => setCaptionPost(null)} onSave={(caption) => editCaption(captionPost, caption)} /> : null}</ModalPresence>
    <ModalPresence>{emojiPost ?<MomentEmojiPicker close={() => setEmojiPost(null)} onPick={(value) => { void react(emojiPost, value); setEmojiPost(null); }} /> : null}</ModalPresence>
    <ModalPresence>{options ? <MomentSheet title="Moment" close={() => setOptions(null)}>
      <Option icon="grid-outline" title="Your moments archive" disabled={actionBusy} onPress={() => { setOptions(null); selectMode('library'); }} />
      {!isDemoMoment(options.id) ? <Option icon="repeat-outline" title={resharing ? 'Opening…' : options.is_mine ? 'Reshare' : `Reshare ${options.author_name.split(' ')[0]}’s moment`} disabled={actionBusy || resharing} onPress={() => void reshare(options)} /> : null}
      <Option icon="download-outline" title="Save to photos" disabled={actionBusy} onPress={() => { setActionBusy(true); void downloadMoment(options).then(() => { setOptions(null); Alert.alert('Saved', 'This moment is in your photos.'); }).catch((error) => Alert.alert('Couldn’t save', errorText(error))).finally(() => setActionBusy(false)); }} />
      {options.is_mine ? <><Option icon="create-outline" title="Edit caption" disabled={actionBusy} onPress={() => { setCaptionPost(options); setOptions(null); }} /><Option icon="eye-outline" title="Views & reactions" disabled={actionBusy} onPress={() => { setActivity(options); setOptions(null); }} /><Option icon="trash-outline" title="Delete moment" disabled={actionBusy} onPress={() => remove(options)} /></> : <>
        <Option icon="notifications-off-outline" title="Mute notifications" disabled={actionBusy} onPress={() => void setRelation(options, { muted: true })} />
        <Option icon="eye-off-outline" title="Hide their moments" disabled={actionBusy} onPress={() => void setRelation(options, { hidden: true })} />
        <Option icon="flag-outline" title="Report moment" disabled={actionBusy} onPress={() => Alert.alert('Report this moment', 'Choose the reason. Reports are stored for review.', [{ text: 'Cancel', style: 'cancel' }, ...['Harassment or bullying', 'Unsafe or harmful content', 'Spam'].map((reason) => ({ text: reason, onPress: () => { setActionBusy(true); void reportMoment(options.id, reason).then(() => { setOptions(null); Alert.alert('Report received', 'Your report has been saved.'); }).catch((error) => Alert.alert('Couldn’t report', errorText(error))).finally(() => setActionBusy(false)); } }))])} />
        <Option icon="ban-outline" title="Block future sharing" disabled={actionBusy} onPress={() => Alert.alert('Block future sharing?', 'New posts, reactions and notifications will stop. Earlier posts keep their original access until expiry.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Block', style: 'destructive', onPress: () => void setRelation(options, { blocked: true }) }])} />
      </>}
    </MomentSheet> : null}</ModalPresence>
  </Animated.View>
  </SwipePage>;
}
function Option({ icon, title, disabled, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; disabled: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={s.option}><Ionicons name={icon} size={19} color={colors.muted} /><Text style={s.optionText}>{title}</Text></Pressable>;
}
type CardProps = { post: Moment; height: number; bottomInset: number; current: boolean; active: boolean; recent: string[]; onReaction: (post: Moment, emoji: string | null, origin?: BurstOrigin, heroAt?: BurstOrigin) => void; onEmoji: (post: Moment) => void; onActivity: (post: Moment) => void; onSeen: (id: string) => void; onRenew: (post: Moment) => void; onProfile: (post: Moment) => void; onOptions: (post: Moment) => void; commentCount?: number; onComments: (post: Moment) => void; poll?: MomentPoll; stickers?: MomentSticker[]; onVote: (post: Moment, choice: number) => void; onVoters: (post: Moment) => void; story?: { index: number; count: number; onStep: (direction: 1 | -1) => void } };
/** Media aspect ratios already measured this session, keyed by the stored media file. */
const MEDIA_ASPECTS = new Map<string, number>();
const MAX_MEDIA_RENEWALS = 3;
/** How long a photo in a group stays up before the next one, as on WhatsApp. Videos stay for their length. */
const STORY_PHOTO_SECONDS = 5;
/**
 * The countdown along the top of every moment in the feed, just under the status bar and above the sender's name. A group's dots: the one showing stretches into a pill that
 * fills while it counts down, then moves on. A moment on its own gets one full-width bar; when it runs out the feed
 * scrolls on to the next moment.
 */
function StoryDots({ index, count, top, running, seconds, reduced, onDone }: { index: number; count: number; top: number; running: boolean; seconds: number; reduced: boolean; onDone: () => void }) {
  // Counts down on the UI thread as a scale (no layout, nothing per frame in JS), so it cannot cost the feed's
  // swipe a frame, and a busy JS thread cannot make the bar itself hitch.
  const progress = useSharedValue(0);
  const done = useRef(0);
  const doneRef = useRef(onDone); doneRef.current = onDone;
  useEffect(() => { cancelAnimation(progress); progress.value = 0; done.current = 0; }, [index, progress]);
  useEffect(() => {
    if (!running) return;
    // Picks up where it stopped (a sheet opened, the app went away, the video was paused).
    const from = progress.value;
    const finish = () => { if (done.current++ === 0) doneRef.current(); };
    progress.value = withTiming(1, { duration: Math.max(0, (1 - from) * seconds * 1000), easing: ReEasing.linear }, (finished) => { 'worklet'; if (finished) scheduleOnRN(finish); });
    return () => cancelAnimation(progress);
  }, [running, seconds, progress]);
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: progress.value }] }));
  return <View pointerEvents="none" accessibilityLabel={`Moment ${index + 1} of ${count}`} style={[s.storyDots, { top }]}>
    {Array.from({ length: count }, (_, at) => at === index
      ? <View key={at} style={[s.storyDot, s.storyPill]}>{reduced ? <View style={[s.storyFill, { width: '100%' }]} /> : <Reanimated.View style={[s.storyFill, s.storyFillLive, fill]} />}</View>
      : <View key={at} style={[s.storyDot, at < index && s.storyDotOn]} />)}
  </View>;
}
const MomentCard = memo(function MomentCard({ post, height, bottomInset, current, active, recent, onReaction, onEmoji, onActivity, onSeen, onRenew, onProfile, onOptions, commentCount, onComments, poll, stickers, onVote, onVoters, story }: CardProps) {
  const insets = useSafeAreaInsets();
  const headerHeight = insets.top + 56;
  const [loaded, setLoaded] = useState(false);
  const sent = useRef(false);
  const renewAt = useRef(0);
  // A file that keeps failing (deleted, or unplayable on this phone) is not asked for forever.
  const renewals = useRef(0);
  const lastTap = useRef(0);
  const ready = useCallback(() => setLoaded(true), []);
  const failed = useCallback(() => { setLoaded(false); if (renewals.current < MAX_MEDIA_RENEWALS && Date.now() - renewAt.current > 30_000) { renewals.current++; renewAt.current = Date.now(); onRenew(post); } }, [onRenew, post]);
  useEffect(() => { renewals.current = 0; }, [post.id]);
  useEffect(() => { setLoaded(false); sent.current = false; }, [post.id, post.media_url]);
  useEffect(() => {
    if (!active || !loaded || post.is_mine || post.seen_at || sent.current) return;
    const timer = setTimeout(() => {
      sent.current = true;
      void markMomentSeen(post.id).then(() => onSeen(post.id)).catch(() => { sent.current = false; });
    }, 900);
    return () => clearTimeout(timer);
  }, [active, loaded, post.id, post.is_mine, post.seen_at, onSeen]);
  // Two recent emoji beside the heart (your own pick on this moment always shows, taking the first spot).
  const quickReactions = post.my_reaction && post.my_reaction !== '❤️' && !recent.includes(post.my_reaction)
    ? [post.my_reaction, ...recent].slice(0, 2) : recent.slice(0, 2);
  // WhatsApp-style: media shaped like the phone screen (9:16 and taller) plays edge to edge,
  // with the header and caption over a soft fade. Everything else is shown whole on ink.
  // Remembered per media file, so a card that remounts (scrolling back, refresh) lays out at its
  // final shape on the first frame instead of jumping from framed to edge to edge.
  const [aspect, setAspectState] = useState<number | null>(() => MEDIA_ASPECTS.get(post.media_path) ?? null);
  const setAspect = useCallback((ratio: number) => { MEDIA_ASPECTS.set(post.media_path, ratio); setAspectState(ratio); }, [post.media_path]);
  const [footerHeight, setFooterHeight] = useState(0);
  const [videoPaused, setVideoPaused] = useState(false);
  // Holding anywhere on the moment pauses its countdown; letting go carries on without stepping.
  // Watched with raw touch events on the card so no child (buttons, media, tap zones) has to opt in.
  const [held, setHeld] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdStart = useCallback(() => { if (holdTimer.current) clearTimeout(holdTimer.current); holdTimer.current = setTimeout(() => setHeld(true), 200); }, []);
  const holdEnd = useCallback(() => { if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; } setHeld(false); }, []);
  useEffect(() => () => { if (holdTimer.current) clearTimeout(holdTimer.current); }, []);
  // A side tap that turned into a hold doesn't step on release.
  const hold = { onLongPress: () => undefined, delayLongPress: 250 };
  const reduced = useReducedMotion();
  useEffect(() => { setAspectState(MEDIA_ASPECTS.get(post.media_path) ?? null); }, [post.id, post.media_path]);
  const fullBleed = aspect !== null && aspect >= .42 && aspect <= .62;
  return <View style={[s.page, { height }]}>
    <View style={s.card} onTouchStart={holdStart} onTouchEnd={holdEnd} onTouchCancel={holdEnd}>
      {/* Held back until its shape is known, so the frame settles before anything is visible. */}
      <View style={[s.mediaFrame, fullBleed ? s.mediaFull : { top: headerHeight, bottom: footerHeight }, aspect === null && !loaded && s.mediaPending]}>
        <MomentMedia uri={post.media_url} thumbnail={post.thumbnail_url} cacheKey={post.media_path} thumbnailKey={post.thumbnail_path} current={current} kind={post.kind} active={active} fit={fullBleed ? 'cover' : 'contain'} onAspect={setAspect} controlsTop={fullBleed ? headerHeight + 8 : 8} onReady={ready} onError={failed} onPaused={setVideoPaused} />
      </View>
      {fullBleed ? <>
        <LinearGradient pointerEvents="none" colors={['#00000073', '#00000000']} style={[s.fadeTop, { height: headerHeight + 56 }]} />
        <LinearGradient pointerEvents="none" colors={['#00000000', '#0000008C']} style={[s.fadeBottom, { height: footerHeight + 90 }]} />
      </> : null}
      {/* Keyed on being the page in view, so coming back to a moment starts its countdown afresh. */}
      {story ? <StoryDots key={`${post.id}-${current ? 'on' : 'off'}`} index={story.index} count={story.count} top={insets.top + 3} reduced={reduced}
        running={active && loaded && !videoPaused && !held} seconds={post.kind === 'video' && post.duration > 0 ? Math.min(30, Math.max(3, post.duration)) : STORY_PHOTO_SECONDS}
        onDone={() => story.onStep(1)} /> : null}
      <View pointerEvents="box-none" style={[s.senderBand, { height: headerHeight, paddingTop: insets.top + 11 }]}><MomentAuthor post={post} onPress={() => onProfile(post)} /></View>
      <View pointerEvents="box-none" style={s.stage}>
        {post.kind === 'photo' ? <Pressable accessibilityLabel="Double tap to send a heart" onPress={(event) => { const now = Date.now(); const at = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY }; if (now - lastTap.current < 300 && post.can_react) onReaction(post, '❤️', at, at); lastTap.current = now; }} style={StyleSheet.absoluteFill} /> : null}
        {story && story.count > 1 ? <>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous moment" {...hold} onPress={() => story.onStep(-1)} style={[s.storyTap, { left: 0 }]} />
          <Pressable accessibilityRole="button" accessibilityLabel="Next moment" {...hold} onPress={() => story.onStep(1)} style={[s.storyTap, { right: 0 }]} />
        </> : null}
        <View pointerEvents="box-none" style={s.reactions}>
          {!post.is_mine && post.can_react ? <>
            <ReactionButton label={post.my_reaction === '❤️' ? 'Remove heart reaction' : 'Send heart reaction'} selected={post.my_reaction === '❤️'} onPress={(at) => onReaction(post, post.my_reaction === '❤️' ? null : '❤️', at)}>
              <Boop trigger={post.my_reaction === '❤️'}><Ionicons name={post.my_reaction === '❤️' ? 'heart' : 'heart-outline'} size={31} color={post.my_reaction === '❤️' ? '#FF5C6C' : '#FFFFFF'} style={s.iconShadow} /></Boop>
            </ReactionButton>
            {quickReactions.map((value) => <ReactionButton key={value} label={`React ${value}`} selected={post.my_reaction === value} onPress={(at) => onReaction(post, post.my_reaction === value ? null : value, at)}><Text allowFontScaling={false} style={[s.emoji, post.my_reaction === value && s.emojiChosen]}>{value}</Text></ReactionButton>)}
            <ReactionButton label="Choose any emoji reaction" selected={false} onPress={() => onEmoji(post)}><Ionicons name="add" size={34} color="#FFFFFF" style={s.iconShadow} /></ReactionButton>
          </> : null}
          {!post.is_mine ? <>
            <CommentButton count={commentCount} onPress={() => onComments(post)} />
            <ReactionButton label="Moment options" selected={false} onPress={() => onOptions(post)}><Ionicons name="ellipsis-horizontal" size={26} color="#FFFFFF" style={s.iconShadow} /></ReactionButton>
          </> : null}
        </View>
      </View>
      {stickers?.length && (aspect !== null || loaded) ? <FeedStickerLayer frame={fullBleed ? { top: 0, bottom: 0 } : { top: headerHeight, bottom: footerHeight }} stickers={stickers} /> : null}
      {poll && (aspect !== null || loaded) ? <FeedPollLayer
        frame={fullBleed ? { top: 0, bottom: 0 } : { top: headerHeight, bottom: footerHeight }}
        onOpenVoters={() => onVoters(post)} onVote={(choice) => onVote(post, choice)} poll={poll}
      /> : null}
      <View onLayout={(event) => { const next = Math.round(event.nativeEvent.layout.height); setFooterHeight((value) => value === next ? value : next); }} style={[s.footer, fullBleed && s.footerOver, { paddingBottom: bottomInset + 14 }]}>
        {post.caption ? <Text textBreakStrategy="simple" style={[s.caption, fullBleed && s.captionOver]}>{post.caption}</Text> : null}
        {/* Your own moment: views and reactions, comments and options together in one row of matching pills. */}
        {post.is_mine ? <View style={s.ownActions}>
          <Pressable accessibilityRole="button" accessibilityLabel="View private views and reactions" onPress={() => onActivity(post)} style={({ pressed }) => [s.footerPill, pressed && s.footerPillPressed]}><Ionicons name="eye-outline" size={18} color="#FFFFFFCC" /><Text style={s.activityText}>{post.view_count ?? 0}</Text><Ionicons name="heart-outline" size={17} color="#FFFFFFCC" /><Text style={s.activityText}>{post.reaction_count ?? 0}</Text><Ionicons name="chevron-up" size={15} color="#FFFFFF88" /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={commentCount ? `Comments, ${commentCount}` : 'Comments'} onPress={() => onComments(post)}
            style={({ pressed }) => [s.footerPill, pressed && s.footerPillPressed]}>
            <Ionicons name="chatbubble-ellipses-outline" size={17} color="#FFFFFFCC" />
            {commentCount ? <Text style={s.activityText}>{compactCount(commentCount)}</Text> : null}
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Moment options" onPress={() => onOptions(post)}
            style={({ pressed }) => [s.footerPill, s.footerRound, pressed && s.footerPillPressed]}>
            <Ionicons name="ellipsis-horizontal" size={18} color="#FFFFFFDD" />
          </Pressable>
        </View> : null}
      </View>
    </View>
  </View>;
});
const INK = '#11110F';

function timeAgo(iso: string) {
  // Intl.DateTimeFormat.format throws on an invalid date, which would take the whole card down.
  if (!Number.isFinite(Date.parse(iso))) return '';
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  // "Yesterday" by the calendar, not "24-47 hours ago" (which called a post from two nights ago yesterday).
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  return new Date(iso).toDateString() === yesterday.toDateString() ? 'Yesterday' : new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short' }).format(new Date(iso));
}

/** Sender line, WhatsApp-style: avatar, name with the blue tick when earned, and when it was posted. */
function MomentAuthor({ post, onPress }: { post: Moment; onPress: () => void }) {
  const verified = useVerifiedMember(post.author_id);
  const name = post.is_mine ? 'My moment' : post.author_name;
  return <Pressable accessibilityRole="button" accessibilityLabel={`${post.is_mine ? 'Open your profile' : `Open ${post.author_name}'s profile`}${verified ? ', verified' : ''}`} onPress={onPress} style={s.author}>
    <ProfileAvatar name={post.author_name} uri={post.avatar_url} size={32} inverse />
    <View style={s.authorCopy}>
      <View style={s.authorLine}>
        <Text numberOfLines={1} style={s.authorName}>{name}</Text>
        <ProfileFlag profileId={post.author_id} size={12} verifiedSize={verified ? 15 : undefined} />
      </View>
      <Text numberOfLines={1} style={s.authorTime}>{timeAgo(post.published_at)}</Text>
    </View>
  </Pressable>;
}

/** Comments on the sidebar: the bubble squashes on touch, with the count under it. */
function CommentButton({ count, onPress }: { count?: number; onPress: () => void }) {
  const pop = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const total = count ?? 0;
  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={total ? `Comments, ${total}` : 'Comments'}
    hitSlop={4}
    onPressIn={() => { pop.value = withTiming(.82, { duration: 90, easing: ReEasing.out(ReEasing.quad) }); }}
    onPressOut={() => { pop.value = withSpring(1, { damping: 12, stiffness: 320 }); }}
    onPress={onPress}
    style={s.commentButton}
  >
    <Reanimated.View style={style}><Ionicons name="chatbubble-ellipses-outline" size={28} color="#FFFFFF" style={s.iconShadow} /></Reanimated.View>
    {total ? <Text allowFontScaling={false} style={s.commentCount}>{compactCount(total)}</Text> : null}
  </Pressable>;
}

/** Reaction buttons squash on touch and spring past full size when a reaction fires. */
function ReactionButton({ label, selected, onPress, children }: { label: string; selected: boolean; onPress: (at: BurstOrigin) => void; children: React.ReactNode }) {
  const pop = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ selected }}
    hitSlop={4}
    onPressIn={() => { pop.value = withTiming(.78, { duration: 90, easing: ReEasing.out(ReEasing.quad) }); }}
    onPressOut={() => { pop.value = withSpring(1, { damping: 12, stiffness: 320 }); }}
    onPress={(event) => {
      pop.value = withSequence(withTiming(1.45, { duration: 130, easing: ReEasing.out(ReEasing.back(3)) }), withSpring(1, { damping: 7, stiffness: 240, mass: .6 }));
      onPress({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY });
    }}
    style={[s.reaction, selected && s.reactionSelected]}
  ><Reanimated.View style={style}>{children}</Reanimated.View></Pressable>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  screenDark: { backgroundColor: INK },
  headerOverlay: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 5 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingTop: 3, justifyContent: 'space-between' },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  streak: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  streakText: { fontFamily: fonts.semibold, fontSize: 14, color: '#9B6238' },
  feed: { flex: 1, minHeight: 0, overflow: 'hidden' },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 36 },
  emptyTitle: { fontFamily: fonts.medium, color: colors.muted, fontSize: 18, letterSpacing: -.5, marginTop: 20, textAlign: 'center' },
  emptyAction: { minHeight: 48, flexDirection: 'row', gap: 12, alignItems: 'center', marginTop: 16 },
  emptyActionText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15 },
  newMoments: { position: 'absolute', top: 14, alignSelf: 'center', zIndex: 5, backgroundColor: '#FFFFFF', borderRadius: 22, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 6, elevation: 3 },
  newMomentsText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  page: { width: '100%' },
  storyDots: { position: 'absolute', left: 0, right: 0, zIndex: 2, flexDirection: 'row', gap: 3, paddingHorizontal: 12 },
  storyDot: { flex: 1, height: 2, borderRadius: 999, backgroundColor: '#FFFFFF33' },
  storyDotOn: { backgroundColor: '#FFFFFFB3' },
  storyPill: { overflow: 'hidden' },
  storyFill: { height: '100%', borderRadius: 999, backgroundColor: '#FFFFFFB3' },
  storyFillLive: { width: '100%', transformOrigin: 'left center' },
  storyTap: { position: 'absolute', top: 0, bottom: 0, width: '30%' },
  card: { flex: 1, overflow: 'hidden', backgroundColor: INK },
  stage: { flex: 1, minHeight: 0 },
  mediaFrame: { position: 'absolute', left: 0, right: 0 }, mediaPending: { opacity: 0 },
  mediaFull: { top: 0, bottom: 0 },
  fadeTop: { position: 'absolute', top: 0, left: 0, right: 0 },
  fadeBottom: { position: 'absolute', bottom: 0, left: 0, right: 0 },
  footerOver: { backgroundColor: 'transparent' },
  captionOver: { textShadowColor: '#00000066', textShadowRadius: 8, textShadowOffset: { width: 0, height: 1 } },
  footer: { paddingHorizontal: 22, paddingTop: 12, alignItems: 'center', gap: 10, backgroundColor: INK },
  caption: { color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, letterSpacing: -.2, textAlign: 'center', alignSelf: 'stretch', transform: [{ translateY: -5 }] },
  iconShadow: { textShadowColor: '#00000099', textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } },
  emoji: { fontSize: 27, lineHeight: 34 },
  authorCopy: { flexShrink: 1, minWidth: 0 },
  authorLine: { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 },
  authorTime: { color: '#FFFFFF99', fontFamily: fonts.medium, fontSize: 11, marginTop: 1 },
  senderSlot: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  senderGroup: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', borderRadius: 24, backgroundColor: '#00000045' },
  senderAvatar: { width: 40, height: 44, alignItems: 'flex-start', justifyContent: 'center', marginRight: 6 },
  author: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%', minHeight: 44 },
  authorName: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 15, color: '#FFFFFF' },
  moreButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  archiveBack: { position: 'absolute', left: 10, zIndex: 6, width: 44, height: 44, borderRadius: 22, backgroundColor: '#00000045', justifyContent: 'center', alignItems: 'center' },
  reactions: { position: 'absolute', right: 8, bottom: 60, gap: 4, alignItems: 'center' },
  reaction: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  reactionSelected: {},
  commentButton: { width: 50, minHeight: 50, paddingVertical: 4, alignItems: 'center', justifyContent: 'center' },
  commentCount: { marginTop: 1, color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 12, textShadowColor: '#00000099', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  emojiChosen: { fontSize: 32, lineHeight: 38 },
  senderBand: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 64 },
  ownActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  footerPill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 40, minWidth: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: '#FFFFFF14', borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF1F' },
  footerRound: { width: 40, paddingHorizontal: 0 },
  footerPillPressed: { opacity: .7, transform: [{ scale: .96 }] },
  activityText: { fontFamily: fonts.medium, fontSize: 13, color: '#FFFFFFDD' },
  retry: { position: 'absolute', alignSelf: 'center', padding: 8, backgroundColor: '#FFFFFF', borderRadius: 16, zIndex: 6 },
  retryText: { fontFamily: fonts.medium, fontSize: 13, color: colors.muted, textAlign: 'center' },
  emojiChoices: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginBottom: 20 },
  emojiChoice: { width: 56, height: 58, alignItems: 'center', justifyContent: 'center' },
  option: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 14 },
  optionText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 14 },
});

