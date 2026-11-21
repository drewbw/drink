import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import Reanimated, { Easing, FadeIn, FadeOut, interpolate, interpolateColor, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { getMoments } from '../lib/moments';
import { signMessageMedia, type ReplyMoment } from '../lib/chat';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

const ACCENT = '#2449B8';
const CARD_WIDTH = 224;

// Moment thumbnails are signed and short-lived; fetch a fresh one once per moment per session.
const thumbs = new Map<string, { at: number; url: Promise<string | null> }>();
function momentThumbnail(reply: ReplyMoment, me: string | null, fresh = false) {
  const cached = thumbs.get(reply.id);
  if (cached && !fresh && Date.now() - cached.at < 4 * 60_000) return cached.url;
  const url = getMoments(reply.author_id === me ? 'mine' : 'friends', undefined, reply.id)
    .then(({ posts }) => posts.find((post) => post.id === reply.id)?.thumbnail_url ?? null)
    .catch(() => { thumbs.delete(reply.id); return null; });
  thumbs.set(reply.id, { at: Date.now(), url });
  return url;
}

function useMomentThumb(reply: ReplyMoment, me: string | null) {
  const [uri, setUri] = useState<string | null | undefined>(reply.thumbnail_url);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (reply.thumbnail_url && attempt === 0) return;
    let active = true;
    void momentThumbnail(reply, me, attempt > 0).then((next) => { if (active) setUri(next); });
    return () => { active = false; };
  }, [attempt, me, reply]);
  // An expired signed link gets one fresh fetch.
  const retry = () => { if (attempt < 1) setAttempt(1); else setUri(null); };
  return { uri, retry };
}

function Thumb({ reply, me, size }: { reply: ReplyMoment; me: string | null; size: number }) {
  const { uri, retry } = useMomentThumb(reply, me);
  return <View style={[s.thumb, { width: size, height: size * 1.25 }]}>
    {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory" onError={retry} />
      : uri === undefined ? <ActivityIndicator size="small" color={colors.muted} />
        : <Ionicons name={reply.kind === 'video' ? 'videocam-outline' : 'image-outline'} size={16} color={colors.muted} />}
    {reply.kind === 'video' && uri ? <View style={s.play}><Ionicons name="play" size={9} color="#FFFFFF" /></View> : null}
  </View>;
}

/** Quoted moment inside a message bubble, WhatsApp-style: a slim bar, who and what, and a thumbnail. */
export function MomentQuote({ reply, mine, me }: { reply: ReplyMoment; mine: boolean; me: string | null }) {
  const whose = reply.author_id === me ? 'Your moment' : `${reply.author_name.split(' ')[0]}’s moment`;
  return <View style={[s.quote, mine ? s.quoteMine : s.quoteTheirs]}>
    <View style={[s.bar, mine && s.barMine]} />
    <View style={s.quoteCopy}>
      <Text numberOfLines={1} style={[s.quoteTitle, mine && s.onAccent]}>{whose}</Text>
      <Text numberOfLines={1} style={[s.quoteBody, mine && s.onAccentSoft]}>{reply.caption || (reply.kind === 'video' ? 'Video' : 'Photo')}</Text>
    </View>
    <Thumb reply={reply} me={me} size={34} />
  </View>;
}

/** Shown above the composer while replying to a moment. */
export function ReplyStrip({ reply, me, onClear }: { reply: ReplyMoment; me: string | null; onClear: () => void }) {
  return <Reanimated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} style={s.strip}>
    <View style={s.bar} />
    <View style={s.quoteCopy}>
      <Text numberOfLines={1} style={s.quoteTitle}>Replying to {reply.author_name.split(' ')[0]}’s moment</Text>
      <Text numberOfLines={1} style={s.quoteBody}>{reply.caption || (reply.kind === 'video' ? 'Video' : 'Photo')}</Text>
    </View>
    <Thumb reply={reply} me={me} size={30} />
    <Pressable accessibilityRole="button" accessibilityLabel="Stop replying to this moment" hitSlop={10} onPress={onClear} style={s.clear}>
      <Ionicons name="close" size={16} color={colors.muted} />
    </Pressable>
  </Reanimated.View>;
}

/** Three dots that rise and fall in turn while the other person types. */
export function TypingBubble() {
  const reduced = useReducedMotion();
  return <Reanimated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(140)} style={s.typingWrap} accessibilityLabel="Typing" accessibilityLiveRegion="polite">
    <View style={s.typing}>{[0, 1, 2].map((index) => <Dot key={index} index={index} reduced={reduced} />)}</View>
  </Reanimated.View>;
}

function Dot({ index, reduced }: { index: number; reduced: boolean }) {
  const t = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    t.value = withDelay(index * 160, withRepeat(withSequence(withTiming(1, { duration: 320, easing: Easing.inOut(Easing.quad) }), withTiming(0, { duration: 320, easing: Easing.inOut(Easing.quad) }), withTiming(0, { duration: 320 })), -1));
  }, [index, reduced, t]);
  const style = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [0, 1], [.35, 1]), transform: [{ translateY: interpolate(t.value, [0, 1], [0, -3.5]) }] }));
  return <Reanimated.View style={[s.dot, style]} />;
}

/** iMessage-style send: a calm round button with an up arrow; it fills in when there is something to send. */
export function SendArrow({ enabled, sending, onPress }: { enabled: boolean; sending: boolean; onPress: () => void }) {
  const on = useSharedValue(enabled ? 1 : 0);
  const press = useSharedValue(0);
  useEffect(() => { on.value = withTiming(enabled || sending ? 1 : 0, { duration: 180 }); }, [enabled, on, sending]);
  const face = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(on.value, [0, 1], ['#E4E5EA', ACCENT]),
    transform: [{ scale: 1 - press.value * .08 }],
  }));
  return <Pressable accessibilityRole="button" accessibilityLabel="Send message" accessibilityState={{ disabled: !enabled, busy: sending }} disabled={!enabled}
    onPressIn={() => { press.value = withTiming(1, { duration: 90 }); }} onPressOut={() => { press.value = withSpring(0, { damping: 14, stiffness: 320 }); }}
    onPress={onPress} hitSlop={6} style={s.sendHit}>
    <Reanimated.View style={[s.send, face]}>
      {sending ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="arrow-up" size={20} color={enabled ? '#FFFFFF' : '#9A9DA8'} />}
    </Reanimated.View>
  </Pressable>;
}

/** A just-sent message rises from the composer and settles, like iMessage. Older messages render still. */
export function RiseIn({ animate, children }: { animate: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const t = useSharedValue(animate && !reduced ? 0 : 1);
  useEffect(() => { if (animate && !reduced) t.value = withSpring(1, { damping: 20, stiffness: 230, mass: .8 }); }, [animate, reduced, t]);
  const style = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [0, .4], [0, 1], 'clamp'), transform: [{ translateY: (1 - t.value) * 26 }, { scale: .94 + t.value * .06 }] }));
  return <Reanimated.View style={style}>{children}</Reanimated.View>;
}

const s = StyleSheet.create({
  thumb: { borderRadius: 6, overflow: 'hidden', backgroundColor: '#E2E3E8', alignItems: 'center', justifyContent: 'center' },
  play: { position: 'absolute', width: 16, height: 16, borderRadius: 8, backgroundColor: '#00000066', alignItems: 'center', justifyContent: 'center' },
  quote: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, padding: 6, paddingLeft: 0, marginBottom: 6, overflow: 'hidden' },
  quoteMine: { backgroundColor: '#FFFFFF24' },
  quoteTheirs: { backgroundColor: '#FFFFFFB3' },
  bar: { width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: ACCENT },
  barMine: { backgroundColor: '#FFFFFFCC' },
  quoteCopy: { flex: 1, minWidth: 0 },
  quoteTitle: { fontWeight: '600', fontSize: 12.5, color: ACCENT },
  quoteBody: { fontSize: 12.5, color: colors.muted, marginTop: 1 },
  onAccent: { color: '#FFFFFF' },
  onAccentSoft: { color: '#FFFFFFCC' },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 12, marginTop: 4, paddingVertical: 7, paddingRight: 8, borderRadius: 14, backgroundColor: colors.surface, overflow: 'hidden' },
  clear: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  typingWrap: { alignSelf: 'flex-start', marginVertical: 3 },
  typing: { flexDirection: 'row', gap: 4, alignItems: 'center', height: 36, paddingHorizontal: 14, borderRadius: 19, borderBottomLeftRadius: 7, backgroundColor: '#e9e9ed' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#8E9099' },
  card: { width: CARD_WIDTH, borderRadius: 18, overflow: 'hidden', backgroundColor: '#E9E9ED', marginBottom: 4 },
  cardPressed: { opacity: .9 },
  cardState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 },
  cardStateText: { fontFamily: fonts.medium, fontSize: 12, color: colors.muted },
  videoCard: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#1B1B1E' },
  playLarge: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#FFFFFF33', alignItems: 'center', justifyContent: 'center', paddingLeft: 3 },
  videoLabel: { fontFamily: fonts.semibold, fontSize: 12, color: '#FFFFFFCC' },
  draft: { paddingHorizontal: 14, paddingTop: 6 },
  draftCard: { width: 96, height: 120, borderRadius: 16, overflow: 'hidden', backgroundColor: '#E9E9ED' },
  draftRemove: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: '#00000080', alignItems: 'center', justifyContent: 'center' },
  sendHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});

// Signed media links last five minutes; reuse one for four, then sign again.
const signed = new Map<string, { at: number; url: Promise<string> }>();
function signedMedia(path: string) {
  const cached = signed.get(path);
  if (cached && Date.now() - cached.at < 4 * 60_000) return cached.url;
  const url = signMessageMedia(path);
  signed.set(path, { at: Date.now(), url });
  url.catch(() => signed.delete(path));
  return url;
}


/** A sent photo or video as a proper card, iMessage-style, sized to the photo's own shape. */
export function ChatMediaCard({ path, kind, pending, onPress }: { path: string; kind: 'photo' | 'video' | null; pending?: boolean; onPress: () => void }) {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [ratio, setRatio] = useState(.8);
  useEffect(() => {
    if (kind === 'video' || pending) return;
    let active = true;
    void signedMedia(path).then((next) => { if (active) setUri(next); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [kind, path, pending]);
  const height = Math.round(CARD_WIDTH / Math.min(1.6, Math.max(.62, ratio)));
  return <Pressable accessibilityRole="button" accessibilityLabel={kind === 'video' ? 'Play video' : 'Open photo'} onPress={onPress} style={({ pressed }) => [s.card, { height: kind === 'video' ? 168 : height }, pressed && s.cardPressed]}>
    {kind === 'video' ? <View style={s.videoCard}><View style={s.playLarge}><Ionicons name="play" size={22} color="#FFFFFF" /></View><Text style={s.videoLabel}>Video</Text></View>
      : uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={180} onLoad={(event) => { const { width, height: h } = event.source; if (width && h) setRatio(width / h); }} onError={() => setFailed(true)} />
        : failed ? <View style={s.cardState}><Ionicons name="image-outline" size={22} color={colors.muted} /><Text style={s.cardStateText}>Tap to open</Text></View>
          : <View style={s.cardState}><ActivityIndicator color={colors.muted} /></View>}
  </Pressable>;
}

/** The attachment waiting to be sent: a real preview with a way to remove it. */
export function DraftMediaCard({ uri, video, disabled, onRemove }: { uri: string; video: boolean; disabled?: boolean; onRemove: () => void }) {
  return <Reanimated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(140)} style={s.draft}>
    <View style={s.draftCard}>
      {video ? <View style={s.videoCard}><Ionicons name="videocam" size={22} color="#FFFFFF" /></View> : <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />}
      <Pressable accessibilityRole="button" accessibilityLabel="Remove attachment" disabled={disabled} hitSlop={8} onPress={onRemove} style={s.draftRemove}>
        <Ionicons name="close" size={14} color="#FFFFFF" />
      </Pressable>
    </View>
  </Reanimated.View>;
}

