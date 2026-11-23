import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProfileAvatar } from './ProfileAvatar';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { VerifiedBadge } from './VerifiedBadge';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import Reanimated, {
  Easing, FadeIn, FadeOut, LinearTransition, ZoomIn, ZoomOut, cancelAnimation, interpolate, interpolateColor, useAnimatedReaction, useAnimatedStyle, useFrameCallback, useSharedValue,
  withDelay, withRepeat, withSequence, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { LIQUID } from '../lib/liquid';
import { getMoments } from '../lib/moments';
import { signMessageMedia, type Message, type Reaction, type ReplyMoment } from '../lib/chat';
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
  // A reused row showing a different moment starts again from that moment's own thumbnail.
  const [forId, setForId] = useState(reply.id);
  if (forId !== reply.id) { setForId(reply.id); setUri(reply.thumbnail_url); setAttempt(0); }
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
export function ReplyStrip({ reply, me, onClear, backdrop }: { reply: ReplyMoment; me: string | null; onClear: () => void; backdrop?: ReactNode }) {
  return <View style={s.strip}>
    {backdrop ?? <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.glassFallback]} />}
    <View style={s.bar} />
    <View style={s.quoteCopy}>
      <Text numberOfLines={1} style={s.quoteTitle}>Replying to {reply.author_name.split(' ')[0]}’s moment</Text>
      <Text numberOfLines={1} style={s.quoteBody}>{reply.caption || (reply.kind === 'video' ? 'Video' : 'Photo')}</Text>
    </View>
    <Thumb reply={reply} me={me} size={30} />
    <Pressable accessibilityRole="button" accessibilityLabel="Stop replying to this moment" hitSlop={10} onPress={onClear} style={s.clear}>
      <Ionicons name="close" size={16} color={colors.muted} />
    </Pressable>
  </View>;
}

/** A quick scale pop whenever `trigger` changes after mount (a count ticks, a tick doubles). */
export function useBoopStyle(trigger: unknown, amount = .26) {
  const reduced = useReducedMotion();
  const v = useSharedValue(0);
  const previous = useRef(trigger);
  useEffect(() => {
    if (Object.is(previous.current, trigger)) return;
    previous.current = trigger;
    if (reduced) return;
    v.value = withSequence(withTiming(1, { duration: 85, easing: Easing.out(Easing.quad) }), withSpring(0, LIQUID.boop));
  }, [reduced, trigger, v]);
  return useAnimatedStyle(() => ({ transform: [{ scale: 1 + v.value * amount }] }));
}

/** Wraps content so it boops when `trigger` changes. */
export function BoopView({ trigger, amount, style, children }: { trigger: unknown; amount?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const boop = useBoopStyle(trigger, amount);
  return <Reanimated.View style={[style, boop]}>{children}</Reanimated.View>;
}

/** Three dots that rise and fall in turn while the other person types, all driven by one clock. */
export function TypingBubble() {
  const reduced = useReducedMotion();
  const clock = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    clock.value = withRepeat(withTiming(1, { duration: 1150, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(clock);
  }, [clock, reduced]);
  return <View style={s.typingWrap} accessibilityLabel="Typing" accessibilityLiveRegion="polite">
    <View style={s.typing}>{[0, 1, 2].map((index) => <Dot key={index} index={index} clock={clock} />)}</View>
  </View>;
}

function Dot({ index, clock }: { index: number; clock: { value: number } }) {
  const style = useAnimatedStyle(() => {
    // Each dot rides the positive half of a sine wave, a beat behind the one before it.
    const phase = (clock.value - index * .16 + 1) % 1;
    const wave = phase < .5 ? Math.sin(phase * 2 * Math.PI) : 0;
    return { opacity: .4 + wave * .6, transform: [{ translateY: -3.5 * wave }, { scale: 1 + wave * .12 }] };
  });
  return <Reanimated.View style={[s.dot, style]} />;
}

/** Height of the typing bubble row, so an arriving message can grow from it rather than from nothing. */
export const TYPING_ROW_HEIGHT = 42;

/**
 * The typing bubble as a list row: it grows in with a spring, shrinks away when typing stops, and when
 * a real message arrives (`handoff`) its space hands over instantly while the bubble fades into the message.
 */
export function TypingSlot({ visible, handoff }: { visible: boolean; handoff: boolean }) {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  const h = useSharedValue(0);
  const t = useSharedValue(0);
  const shown = useRef(false);
  useEffect(() => {
    if (!visible && !shown.current) return;
    shown.current = visible;
    if (visible) {
      h.value = reduced ? 1 : withSpring(1, { damping: 26, stiffness: 280, mass: .8 });
      t.value = reduced ? withTiming(1, { duration: 140 }) : withSpring(1, { damping: 14, stiffness: 240, mass: .7 });
      return;
    }
    const unmount = (finished?: boolean) => { 'worklet'; if (finished) scheduleOnRN(setMounted, false); };
    if (handoff) {
      h.value = 0;
      t.value = withTiming(0, { duration: 180, easing: Easing.out(Easing.quad) }, unmount);
    } else {
      h.value = withTiming(0, { duration: reduced ? 120 : 220, easing: Easing.out(Easing.cubic) });
      t.value = withTiming(0, { duration: reduced ? 120 : 200, easing: Easing.out(Easing.cubic) }, unmount);
    }
  }, [h, handoff, reduced, t, visible]);
  const slot = useAnimatedStyle(() => ({ height: TYPING_ROW_HEIGHT * Math.min(1, Math.max(0, h.value)) }));
  const bubble = useAnimatedStyle(() => ({
    opacity: Math.min(1, t.value * 1.6),
    transform: reduced ? [] : [{ translateY: (1 - Math.min(1, t.value)) * 6 }, { scale: interpolate(t.value, [0, 1], [.55, 1]) }],
  }));
  if (!mounted) return null;
  return <Reanimated.View style={slot}>
    <Reanimated.View style={[s.typingFloat, bubble]}><TypingBubble /></Reanimated.View>
  </Reanimated.View>;
}

/**
 * iMessage-style send: a round button with a paper plane. Disabled it sits small and grey; when there is
 * something to send it springs up ~14% and turns blue (scaled by transform inside a fixed 44pt hit area, so the
 * composer layout never moves). It squishes under the finger, and the arrow launches upward and drops back in on send.
 */
// Face is 40pt when ready and 35pt (x0.875) when disabled: 1.14x bigger once there is something to send.
const SEND_IDLE_SCALE = .875;
export function SendArrow({ enabled, sending, label = 'Send message', onPress }: { enabled: boolean; sending: boolean; label?: string; onPress: () => void }) {
  const reduced = useReducedMotion();
  const on = useSharedValue(enabled ? 1 : 0);
  const press = useSharedValue(0);
  const launch = useSharedValue(0);
  useEffect(() => {
    const target = enabled || sending ? 1 : 0;
    on.value = reduced ? withTiming(target, { duration: 120 }) : withSpring(target, { damping: 12, stiffness: 300, mass: .6 });
  }, [enabled, on, reduced, sending]);
  const face = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(Math.min(1, Math.max(0, on.value)), [0, 1], ['#E4E5EA', ACCENT]),
    transform: [{ scale: (SEND_IDLE_SCALE + on.value * (1 - SEND_IDLE_SCALE)) * (1 - press.value * .12) }],
  }));
  const arrow = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, Math.abs(launch.value)),
    transform: [{ translateY: launch.value >= 0 ? -20 * launch.value : -14 * launch.value }],
  }));
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !enabled, busy: sending }} disabled={!enabled}
    onPressIn={() => { press.value = withSpring(1, LIQUID.pressIn); }}
    onPressOut={() => { press.value = withSpring(0, LIQUID.pressOut); }}
    onPress={() => {
      if (!reduced) launch.value = withSequence(withTiming(1, { duration: 130, easing: Easing.in(Easing.quad) }), withTiming(-1, { duration: 0 }), withSpring(0, LIQUID.boop));
      onPress();
    }} hitSlop={6} style={s.sendHit}>
    <Reanimated.View style={[s.send, face]}>
      {sending ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Reanimated.View style={arrow}><Ionicons name="paper-plane" size={18} color={enabled ? '#FFFFFF' : '#9A9DA8'} style={{ marginLeft: -1, marginTop: 1 }} /></Reanimated.View>}
    </Reanimated.View>
  </Pressable>;
}

export type EnterKind = 'sent' | 'incoming' | 'handoff';

/**
 * A message that just arrived. Its row grows from nothing (or from the typing bubble) so the rest of the
 * thread glides up instead of jumping, while the bubble itself rises out of the composer (sent) or
 * springs in from the left with a small overshoot (incoming). `played` makes sure a row that scrolls out
 * and back never replays its entrance; the wrapper keeps tracking its content's height afterwards.
 */
export function MessageEnter({ id, kind, played, mine, children }: { id: string; kind: EnterKind; played: Set<string>; mine: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [animate] = useState(() => !played.has(id));
  useEffect(() => { played.add(id); }, [id, played]);
  const start = kind === 'handoff' ? TYPING_ROW_HEIGHT : 0;
  // -1 until measured: the content sits in flow so a remounted row never flashes at zero height.
  const measured = useSharedValue(-1);
  const grow = useSharedValue(animate ? 0 : 1);
  const p = useSharedValue(animate ? 0 : 1);
  const begin = (height: number) => {
    const first = measured.value < 0;
    measured.value = height;
    if (!first || !animate) return;
    if (reduced) { grow.value = 1; p.value = withTiming(1, { duration: 150 }); return; }
    grow.value = withSpring(1, { damping: 26, stiffness: 250, mass: .9 });
    p.value = kind === 'sent' ? withSpring(1, { damping: 15, stiffness: 210, mass: .75 })
      : withSpring(1, { damping: 13, stiffness: 230, mass: .7 });
  };
  const outer = useAnimatedStyle(() => {
    if (measured.value < 0) return animate ? { height: start } : {};
    const g = Math.min(1, Math.max(0, grow.value));
    return { height: start + (measured.value - start) * g };
  });
  const inner = useAnimatedStyle(() => {
    const floating = animate || measured.value >= 0;
    const base = { position: floating ? 'absolute' as const : 'relative' as const, opacity: interpolate(p.value, [0, .3], [0, 1], 'clamp') };
    if (reduced || !animate) return base;
    const v = p.value;
    const arc = Math.sin(Math.PI * Math.min(1, Math.max(0, v)));
    if (kind === 'sent') {
      const scale = interpolate(v, [0, 1], [.5, 1]);
      // Squashes a touch mid-flight, like it was squeezed out of the box, then settles round.
      return { ...base, transform: [{ translateY: (1 - v) * 46 }, { scaleX: scale * (1 + arc * .05) }, { scaleY: scale * (1 - arc * .06) }] };
    }
    const scale = interpolate(v, [0, 1], [kind === 'handoff' ? .72 : .78, 1]);
    return { ...base, transform: [{ translateX: (1 - v) * (kind === 'handoff' ? -6 : -26) }, { scale }] };
  });
  return <Reanimated.View style={outer}>
    <Reanimated.View onLayout={(event) => begin(event.nativeEvent.layout.height)}
      style={[s.enterInner, { transformOrigin: mine ? 'bottom right' : 'bottom left' }, inner]}>{children}</Reanimated.View>
  </Reanimated.View>;
}

/**
 * Wraps a composer accessory (reply strip, media draft). It springs open with a height animation and,
 * when its child goes away, keeps showing the last child while it springs shut. With `appear={false}`,
 * content that is already there when it first mounts (e.g. while the screen slides in) is simply in place.
 */
export function SpringReveal({ children, style, appear = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; appear?: boolean }) {
  const reduced = useReducedMotion();
  const open = children !== null && children !== undefined && children !== false;
  const kept = useRef<ReactNode>(children);
  if (open) kept.current = children;
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  const measured = useSharedValue(0);
  const skipFirst = useRef(open && !appear);
  const t = useSharedValue(skipFirst.current ? 1 : 0);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && skipFirst.current) { skipFirst.current = false; wasOpen.current = true; t.value = 1; return; }
    skipFirst.current = false;
    if (open) { wasOpen.current = true; t.value = reduced ? withTiming(1, { duration: 140 }) : withSpring(1, LIQUID.popup); return; }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    t.value = withTiming(0, { duration: reduced ? 110 : 190, easing: Easing.out(Easing.cubic) }, (finished) => {
      'worklet';
      if (finished) scheduleOnRN(setMounted, false);
    });
  }, [open, reduced, t]);
  const outer = useAnimatedStyle(() => (measured.value <= 0 && t.value >= 1 ? {} : { height: measured.value * Math.min(1, Math.max(0, t.value)) }));
  const inner = useAnimatedStyle(() => ({
    // Already open before its first layout: sit in flow, so the slot has its height on the very first frame.
    position: measured.value <= 0 && t.value >= 1 ? 'relative' as const : 'absolute' as const,
    opacity: Math.min(1, Math.max(0, t.value * 1.4)),
    transform: reduced ? [] : [{ translateY: (1 - t.value) * 12 }, { scale: .95 + .05 * t.value }],
  }));
  if (!mounted) return null;
  return <Reanimated.View style={[s.reveal, style, outer]}>
    <Reanimated.View onLayout={(event) => { measured.value = event.nativeEvent.layout.height; }} style={[s.revealInner, inner]}>
      {open ? children : kept.current}
    </Reanimated.View>
  </Reanimated.View>;
}

/** Delivery ticks: one while sending, and the second slides in beside it with a boop once delivered. */
export function Ticks({ double, read }: { double: boolean; read: boolean }) {
  const reduced = useReducedMotion();
  const second = useSharedValue(double ? 1 : 0);
  useEffect(() => {
    second.value = double ? (reduced ? withTiming(1, { duration: 120 }) : withSpring(1, LIQUID.boop)) : withTiming(0, { duration: 120 });
  }, [double, reduced, second]);
  const boop = useBoopStyle(`${double}-${read}`, .22);
  const slide = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, second.value)),
    transform: [{ translateX: (1 - second.value) * -5 }, { scale: .4 + .6 * second.value }],
  }));
  const color = read ? ACCENT : colors.muted;
  return <Reanimated.View style={[s.ticks, boop]} accessible accessibilityLabel={read ? 'Read' : double ? 'Delivered' : 'Sending'}>
    <Ionicons name="checkmark" size={15} color={color} />
    <Reanimated.View style={[s.tickSecond, slide]}><Ionicons name="checkmark" size={15} color={color} /></Reanimated.View>
  </Reanimated.View>;
}

/**
 * The press behind a bubble: after a beat it starts to sink as the long press builds (like iOS context
 * menus), and springs back with a hair of overshoot on release.
 *
 * When the long press opens the reaction menu there is no spring back: the sink freezes, its scale is
 * handed to the menu (whose lifted copy continues from exactly that size), and while `hidden` the
 * original is invisible and quietly reset to 1 so it reappears at rest when the copy goes away.
 * `onLongPress` returns whether a menu is opening.
 */
export function BubblePress({ onLongPress, hidden = false, children }: { onLongPress: (scale: number) => boolean | void; hidden?: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const press = useSharedValue(0);
  const handedOff = useRef(false);
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1 - press.value * SINK }] }));
  useEffect(() => {
    if (!hidden) return;
    // Already invisible (this effect runs after the commit that hid it), so snapping back can't be seen.
    cancelAnimation(press);
    press.value = 0;
    handedOff.current = false;
  }, [hidden, press]);
  const release = () => { press.value = reduced ? 0 : withSpring(0, LIQUID.pressOut); };
  return <Pressable accessibilityHint="Long press to react" delayLongPress={280} style={hidden ? x.hiddenOriginal : undefined}
    onPressIn={() => { handedOff.current = false; if (!reduced) press.value = withDelay(80, withTiming(1, { duration: 260, easing: Easing.out(Easing.quad) })); }}
    onPressOut={() => { if (!handedOff.current) release(); }}
    onLongPress={() => {
      cancelAnimation(press);
      const scale = 1 - press.value * SINK;
      if (onLongPress(scale) === false) { release(); return; }
      handedOff.current = true;
      // Safety net: if the menu never actually opened (measure failed), don't leave the bubble sunk.
      setTimeout(() => { if (handedOff.current && !hiddenRef.current) { handedOff.current = false; release(); } }, 500);
    }}>
    <Reanimated.View style={style}>{children}</Reanimated.View>
  </Pressable>;
}
const SINK = .045;

/** An inbox row: a soft squish and a highlight under the finger. */
export function SquishRow({ onPress, label, style, children }: { onPress: () => void; label?: string; style: StyleProp<ViewStyle>; children: ReactNode }) {
  const reduced = useReducedMotion();
  const press = useSharedValue(0);
  const motion = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(Math.min(1, Math.max(0, press.value)), [0, 1], ['#FFFFFF00', '#1B1D2410']),
    transform: [{ scale: 1 - press.value * .018 }],
  }));
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    onPressIn={() => { press.value = reduced ? withTiming(1, { duration: 60 }) : withDelay(40, withSpring(1, LIQUID.pressIn)); }}
    onPressOut={() => { press.value = reduced ? withTiming(0, { duration: 120 }) : withSpring(0, LIQUID.pressOut); }}>
    <Reanimated.View style={[style, motion]}>{children}</Reanimated.View>
  </Pressable>;
}

/**
 * The "jump to latest" pill that springs in over the thread when you have scrolled up. While the other
 * person is typing it widens to say so, instead of pulling you away from what you are reading.
 */
export function JumpToLatest({ count, typing = false, bottom = 12, still = false, onPress }: { count: number; typing?: boolean; bottom?: number; still?: boolean; onPress: () => void }) {
  const reduced = useReducedMotion();
  const boop = useBoopStyle(count, .2);
  const label = `${count ? `${count} new ${count === 1 ? 'message' : 'messages'}. ` : ''}${typing ? 'Typing. ' : ''}Jump to latest`;
  // `still`: already there while the screen arrives (or the thread first loads), so it is simply in place.
  return <Reanimated.View entering={still ? undefined : reduced ? FadeIn.duration(120) : ZoomIn.springify().damping(14).stiffness(260)}
    exiting={reduced ? FadeOut.duration(100) : ZoomOut.duration(160)} layout={reduced ? undefined : LinearTransition.springify().damping(18).stiffness(260)}
    style={[s.jumpWrap, { bottom }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={8} onPress={onPress}
      style={({ pressed }) => [s.jump, typing && s.jumpWide, pressed && s.jumpPressed]}>
      {typing ? <Reanimated.Text entering={FadeIn.duration(180)} numberOfLines={1} style={s.jumpTyping}>typing…</Reanimated.Text> : null}
      <Ionicons name="chevron-down" size={20} color={colors.ink} />
      {count ? <Reanimated.View style={[s.jumpCount, boop]}><Text style={s.jumpCountText}>{count > 99 ? '99+' : count}</Text></Reanimated.View> : null}
    </Pressable>
  </Reanimated.View>;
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
  strip: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 12, marginTop: 6, paddingVertical: 7, paddingRight: 8, borderRadius: 14, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(17,17,15,0.06)' },
  // Shown behind the composer's floating cards only when there's no blur module.
  glassFallback: { backgroundColor: '#FFFFFFCC' },
  clear: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  typingWrap: { alignSelf: 'flex-start', marginVertical: 3 },
  typingFloat: { position: 'absolute', left: 0, bottom: 0, transformOrigin: 'bottom left' },
  enterInner: { left: 0, right: 0, bottom: 0 },
  reveal: { overflow: 'hidden' },
  revealInner: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  ticks: { width: 21, height: 15, flexShrink: 0, flexDirection: 'row', alignItems: 'center' },
  tickSecond: { position: 'absolute', left: 5, top: 0 },
  jumpWrap: { position: 'absolute', right: 14, bottom: 12, zIndex: 3 },
  jump: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: .14, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 4,
  },
  jumpPressed: { transform: [{ scale: .92 }] },
  jumpWide: { width: 'auto', minWidth: 40, flexDirection: 'row', gap: 3, paddingLeft: 14, paddingRight: 10 },
  jumpTyping: { color: ACCENT, fontFamily: fonts.medium, fontSize: 13, flexShrink: 0 },
  jumpCount: { position: 'absolute', top: -6, right: -4, minWidth: 19, height: 19, borderRadius: 10, paddingHorizontal: 5, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  jumpCountText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 10.5, lineHeight: 13 },
  cardImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  typing: { flexDirection: 'row', gap: 4, alignItems: 'center', height: 36, paddingHorizontal: 14, borderRadius: 19, borderBottomLeftRadius: 7, backgroundColor: '#e9e9ed' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#8E9099' },
  card: { width: CARD_WIDTH, borderRadius: 18, overflow: 'hidden', backgroundColor: '#E9E9ED', marginBottom: 4 },
  cardPressed: { opacity: .9 },
  cardState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 },
  cardStateText: { fontFamily: fonts.medium, fontSize: 12, color: colors.muted },
  videoCard: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#1B1B1E' },
  playLarge: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#FFFFFF33', alignItems: 'center', justifyContent: 'center', paddingLeft: 3 },
  videoLabel: { fontFamily: fonts.semibold, fontSize: 12, color: '#FFFFFFCC' },
  draft: { paddingHorizontal: 12, paddingTop: 6, alignItems: 'flex-start' },
  draftGlass: { padding: 4, borderRadius: 20, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(17,17,15,0.06)' },
  draftCard: { width: 96, height: 120, borderRadius: 16, overflow: 'hidden', backgroundColor: '#E9E9ED' },
  draftRemove: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: '#00000080', alignItems: 'center', justifyContent: 'center' },
  sendHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});

// Signed media links last five minutes; reuse one for four, then sign again.
const signed = new Map<string, { at: number; url: Promise<string>; value?: string }>();
function signedMedia(path: string) {
  const cached = signed.get(path);
  if (cached && Date.now() - cached.at < 4 * 60_000) return cached.url;
  const url = signMessageMedia(path);
  const entry: { at: number; url: Promise<string>; value?: string } = { at: Date.now(), url };
  signed.set(path, entry);
  url.then((value) => { entry.value = value; }, () => signed.delete(path));
  return url;
}
/** A link that is already signed and still fresh, so a second copy of a card can draw its photo on the first frame. */
function signedMediaNow(path: string) {
  const cached = signed.get(path);
  return cached && Date.now() - cached.at < 4 * 60_000 ? cached.value ?? null : null;
}


// Remember each photo's shape so a card that scrolls back into view starts at its real size.
const ratios = new Map<string, number>();

/** A sent photo or video as a proper card, iMessage-style, sized to the photo's own shape. The photo scales in once loaded. */
export function ChatMediaCard({ path, kind, pending, onPress, onLongPress }: { path: string; kind: 'photo' | 'video' | null; pending?: boolean; onPress: () => void; onLongPress?: () => void }) {
  const reduced = useReducedMotion();
  const [uri, setUri] = useState<string | null>(() => kind === 'video' || pending ? null : signedMediaNow(path));
  const [failed, setFailed] = useState(false);
  const [ratio, setRatio] = useState(() => ratios.get(path) ?? .8);
  const [forPath, setForPath] = useState(path);
  if (forPath !== path) { setForPath(path); setFailed(false); setUri(kind === 'video' || pending ? null : signedMediaNow(path)); setRatio(ratios.get(path) ?? .8); }
  useEffect(() => {
    if (kind === 'video' || pending) return;
    let active = true;
    void signedMedia(path).then((next) => { if (active) setUri((current) => current === next ? current : next); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [kind, path, pending]);
  const height = kind === 'video' ? 168 : Math.round(CARD_WIDTH / Math.min(1.6, Math.max(.62, ratio)));
  const h = useSharedValue(height);
  useEffect(() => { h.value = reduced ? height : withSpring(height, LIQUID.sheet); }, [h, height, reduced]);
  const loaded = useSharedValue(ratios.has(path) ? 1 : 0);
  const card = useAnimatedStyle(() => ({ height: h.value }));
  const photo = useAnimatedStyle(() => ({ opacity: Math.min(1, loaded.value * 1.5), transform: [{ scale: reduced ? 1 : .9 + .1 * loaded.value }] }));
  return <Pressable accessibilityRole="button" accessibilityLabel={kind === 'video' ? 'Play video' : 'Open photo'} onPress={onPress} onLongPress={onLongPress} delayLongPress={400}>
    {({ pressed }) => <Reanimated.View style={[s.card, card, pressed && s.cardPressed]}>
      {kind === 'video' ? <View style={s.videoCard}><View style={s.playLarge}><Ionicons name="play" size={22} color="#FFFFFF" /></View><Text style={s.videoLabel}>Video</Text></View>
        : uri && !failed ? <Reanimated.View style={[s.cardImage, photo]}><Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk"
          onLoad={(event) => {
            const { width, height: ih } = event.source;
            if (width && ih) { ratios.set(path, width / ih); setRatio(width / ih); }
            loaded.value = reduced ? withTiming(1, { duration: 140 }) : withSpring(1, LIQUID.popup);
          }} onError={() => setFailed(true)} /></Reanimated.View>
          : failed ? <View style={s.cardState}><Ionicons name="image-outline" size={22} color={colors.muted} /><Text style={s.cardStateText}>Tap to open</Text></View>
            : <View style={s.cardState}><ActivityIndicator color={colors.muted} /></View>}
    </Reanimated.View>}
  </Pressable>;
}

/** The attachment waiting to be sent: a real preview with a way to remove it. */
export function DraftMediaCard({ uri, video, disabled, onRemove, backdrop }: { uri: string; video: boolean; disabled?: boolean; onRemove: () => void; backdrop?: ReactNode }) {
  return <View style={s.draft}>
    {/* Its own small blurred card (no panel behind the composer), framing the preview. */}
    <View style={s.draftGlass}>
    {backdrop ?? <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.glassFallback]} />}
    <View style={s.draftCard}>
      {video ? <View style={s.videoCard}><Ionicons name="videocam" size={22} color="#FFFFFF" /></View> : <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />}
      <Pressable accessibilityRole="button" accessibilityLabel="Remove attachment" disabled={disabled} hitSlop={8} onPress={onRemove} style={s.draftRemove}>
        <Ionicons name="close" size={14} color="#FFFFFF" />
      </Pressable>
    </View>
    </View>
  </View>;
}


/** A short line describing a message, for quotes and reply strips. */
export function messagePreview(message: Message) {
  if (message.deleted_at) return 'Message deleted';
  return message.body || (message.media_kind === 'video' ? 'Video' : message.media_kind === 'photo' ? 'Photo' : message.reply_moment ? 'Moment reply' : 'Message');
}

/** Compact quote shown just above a bubble that replies to an earlier message. Tapping it jumps there. */
export function MessageQuote({ quoted, mine, me, peerName, onPress }: { quoted: Message | null; mine: boolean; me: string | null; peerName: string; onPress?: () => void }) {
  const who = !quoted ? 'Earlier message' : quoted.sender_id === me ? 'You' : peerName.split(' ')[0];
  return <Pressable accessibilityRole="button" accessibilityLabel={quoted ? `Replying to ${who}: ${messagePreview(quoted)}. Show message` : 'Reply to an earlier message'}
    disabled={!onPress} onPress={onPress} hitSlop={4} style={({ pressed }) => [x.msgQuote, mine ? x.msgQuoteMine : x.msgQuoteTheirs, pressed && x.pressed]}>
    <View style={x.msgQuoteHead}>
      <Ionicons name="arrow-undo" size={11} color={colors.muted} />
      <Text numberOfLines={1} style={x.msgQuoteWho}>{who}</Text>
    </View>
    {quoted ? <Text numberOfLines={2} style={x.msgQuoteBody}>{messagePreview(quoted)}</Text> : null}
  </Pressable>;
}

/** Shown above the composer while replying to a message (swipe right on a bubble). */
export function MessageReplyStrip({ message, me, peerName, onClear, backdrop }: { message: Message; me: string | null; peerName: string; onClear: () => void; backdrop?: ReactNode }) {
  const who = message.sender_id === me ? 'yourself' : peerName.split(' ')[0];
  return <View style={s.strip}>
    {backdrop ?? <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.glassFallback]} />}
    <View style={s.bar} />
    <View style={s.quoteCopy}>
      <Text numberOfLines={1} style={s.quoteTitle}>Replying to {who}</Text>
      <Text numberOfLines={1} style={s.quoteBody}>{messagePreview(message)}</Text>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel="Stop replying to this message" hitSlop={10} onPress={onClear} style={s.clear}>
      <Ionicons name="close" size={16} color={colors.muted} />
    </Pressable>
  </View>;
}

/** Shown above the composer while editing one of my messages: sending saves the edit instead. */
export function EditStrip({ message, onClear, backdrop }: { message: Message; onClear: () => void; backdrop?: ReactNode }) {
  return <View style={s.strip}>
    {backdrop ?? <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.glassFallback]} />}
    <View style={s.bar} />
    <Ionicons name="pencil" size={15} color={ACCENT} />
    <View style={s.quoteCopy}>
      <Text numberOfLines={1} style={s.quoteTitle}>Editing message</Text>
      <Text numberOfLines={1} style={s.quoteBody}>{messagePreview(message)}</Text>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel="Cancel editing" hitSlop={10} onPress={onClear} style={s.clear}>
      <Ionicons name="close" size={16} color={colors.muted} />
    </Pressable>
  </View>;
}

/** What a deleted message leaves behind, in place of its bubble. */
export function DeletedBubble({ mine }: { mine: boolean }) {
  return <View accessible accessibilityLabel="Message deleted" style={[x.deleted, mine ? x.deletedMine : x.deletedTheirs]}>
    <Ionicons name="ban-outline" size={13} color={colors.muted} />
    <Text style={x.deletedText}>Message deleted</Text>
  </View>;
}

/**
 * Smoothly swaps a message's content when it changes kind (e.g. a bubble deleted for everyone turns into its
 * tombstone): the old content shrinks and fades away in place while the row's height eases to the new
 * content, which fades up in its spot. Changing `token` triggers it; with `animate` false the swap is simply
 * in place, and under reduced motion it only crossfades. The old copy is non-interactive while it leaves.
 */
export function MessageMorph({ token, animate, mine, children }: { token: string; animate: boolean; mine: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const last = useRef({ token, node: children, width: 0, height: 0 });
  const ghost = useRef<{ node: ReactNode; width: number; height: number } | null>(null);
  const [, setVersion] = useState(0);
  if (last.current.token !== token) {
    ghost.current = animate && last.current.height > 0 ? { node: last.current.node, width: last.current.width, height: last.current.height } : null;
    last.current.token = token;
  }
  last.current.node = children;
  const t = useSharedValue(1);
  const from = useSharedValue(0);
  const to = useSharedValue(-1);
  const morphing = useSharedValue(0);
  useEffect(() => {
    const leaving = ghost.current;
    if (!leaving) return;
    const done = () => { ghost.current = null; setVersion((n) => n + 1); };
    from.value = leaving.height;
    morphing.value = 1;
    t.value = 0;
    t.value = withTiming(1, { duration: reduced ? 160 : 340, easing: Easing.out(Easing.cubic) }, (finished) => {
      'worklet';
      if (!finished) return;
      morphing.value = 0;
      scheduleOnRN(done);
    });
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  const leaving = ghost.current;
  const outer = useAnimatedStyle(() => morphing.value && to.value >= 0
    ? { height: from.value + (to.value - from.value) * Math.min(1, Math.max(0, t.value)), overflow: 'hidden' as const }
    : {});
  const incoming = useAnimatedStyle(() => ({
    opacity: morphing.value ? interpolate(t.value, [.3, 1], [0, 1], 'clamp') : 1,
    transform: reduced || !morphing.value ? [] : [{ scale: interpolate(t.value, [0, 1], [.92, 1]) }],
  }));
  const outgoing = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, .55], [1, 0], 'clamp'),
    transform: reduced ? [] : [{ scale: interpolate(t.value, [0, 1], [1, .82]) }],
  }));
  return <Reanimated.View style={[mine ? x.morphMine : x.morphTheirs, leaving ? { minWidth: leaving.width } : null, outer]}>
    <Reanimated.View onLayout={(event) => {
      const { width, height } = event.nativeEvent.layout;
      last.current.width = width; last.current.height = height; to.value = height;
    }} style={[mine ? x.morphMine : x.morphTheirs, incoming]}>{children}</Reanimated.View>
    {leaving ? <Reanimated.View pointerEvents="none" style={[x.morphGhost, mine ? x.morphGhostMine : x.morphGhostTheirs,
      { width: leaving.width, height: leaving.height, transformOrigin: mine ? 'top right' : 'top left' }, outgoing]}>
      {leaving.node}
    </Reanimated.View> : null}
  </Reanimated.View>;
}

/** The tapbacks on a bubble, as a small pill on its top corner. */
export function ReactionPill({ reactions, me, mine, onPress, still = false, enter = true }: { reactions: Reaction[]; me: string | null; mine: boolean; onPress: () => void; still?: boolean; enter?: boolean }) {
  const reduced = useReducedMotion();
  const emoji: string[] = [];
  for (const reaction of reactions) if (!emoji.includes(reaction.emoji)) emoji.push(reaction.emoji);
  const reacted = reactions.some((reaction) => reaction.profile_id === me);
  // A thin space between emojis so several reactions don't touch.
  const shown = emoji.slice(0, 3).join(' ');
  const emojiBoop = useBoopStyle(shown, .3);
  const countBoop = useBoopStyle(reactions.length, .35);
  // `still`: a static copy (the lifted bubble in the reaction menu) must look exactly like the original, so no entrance.
  // `enter={false}`: present when the thread loads (or while the screen slides in), so it appears in place.
  // The pill used to be an absolute child of the bubble, and Yoga caps an absolute child's width at its (column)
  // parent's width: on a short bubble ("ok") the emoji text wrapped and the second emoji was cut off by the pill's
  // fixed height. Now it sits in a touch-transparent row slot spanning the bubble (+10 each side) and sizes to its
  // own content (every emoji plus the count, one line, never shrunk). It hangs on its usual corner; if it is wider
  // than the slot it flips to the other corner so it grows toward the middle of the screen, never off its edge.
  const [slotWidth, setSlotWidth] = useState(0);
  const [pillWidth, setPillWidth] = useState(0);
  const flip = slotWidth > 0 && pillWidth > slotWidth;
  return <View pointerEvents="box-none" onLayout={(event) => setSlotWidth(Math.round(event.nativeEvent.layout.width))}
    style={[x.pillSlot, mine !== flip ? x.pillStart : x.pillEnd]}>
    <Reanimated.View onLayout={(event) => setPillWidth(Math.round(event.nativeEvent.layout.width))} entering={still || !enter ? undefined : reduced ? FadeIn.duration(120) : ZoomIn.springify().damping(11).stiffness(300).mass(.6)}
      exiting={still ? undefined : reduced ? FadeOut.duration(100) : ZoomOut.duration(150)} style={x.pillWrap}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${reactions.length} ${reactions.length === 1 ? 'reaction' : 'reactions'}: ${emoji.join(' ')}`} hitSlop={6} onPress={onPress} style={[x.pill, reacted && x.pillReacted]}>
        <Reanimated.Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[x.pillEmoji, emojiBoop]}>{shown}</Reanimated.Text>
        {reactions.length > 1 ? <Reanimated.Text numberOfLines={1} maxFontSizeMultiplier={1.3} entering={reduced || still || !enter ? undefined : ZoomIn.springify().damping(12).stiffness(320)} style={[x.pillCount, countBoop]}>{reactions.length}</Reanimated.Text> : null}
      </Pressable>
    </Reanimated.View>
  </View>;
}

export type ReactionPerson = { name: string; avatarUrl: string | null; verified: boolean };

const reactionTime = (date: string) => {
  const at = new Date(date);
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return at.toDateString() === new Date().toDateString() ? time : `${at.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
};

/**
 * Who reacted to a message: a slide-up sheet listing each reaction with the person, their badge and when.
 * Tapping your own reaction removes it. Pass `reactions={null}` to close; the last list stays during the exit.
 */
export function ReactionSheet({ reactions, people, me, onRemove, onClose }: {
  reactions: Reaction[] | null; people: (profileId: string) => ReactionPerson; me: string | null;
  onRemove: (emoji: string) => void; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const open = Boolean(reactions?.length);
  const kept = useRef<Reaction[]>([]);
  if (reactions?.length) kept.current = reactions;
  const list = kept.current;
  // Grouped by emoji (most used first), newest reaction first within each.
  const groups = useMemo(() => {
    const byEmoji = new Map<string, Reaction[]>();
    for (const reaction of list) byEmoji.set(reaction.emoji, [...(byEmoji.get(reaction.emoji) ?? []), reaction]);
    return [...byEmoji.entries()].map(([emoji, rows]) => ({ emoji, rows: rows.sort((a, b) => b.created_at.localeCompare(a.created_at)) }))
      .sort((a, b) => b.rows.length - a.rows.length);
  }, [list]);
  return <SmoothModal motion="sheet" scrimColor={colors.scrim} onRequestClose={onClose} statusBarTranslucent visible={open}>
    <View style={x.sheetHost}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close reactions" onPress={onClose} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={[x.sheet, { paddingBottom: Math.max(insets.bottom, 14) + 8, maxHeight: height * .7 }]}>
        <SheetGrip style={x.grip} />
        <View style={x.sheetHead}>
          <Text accessibilityRole="header" style={x.sheetTitle}>Reactions</Text>
          <View style={x.sheetSummary}>
            {groups.map(({ emoji, rows }) => <View key={emoji} style={x.summaryChip}>
              <Text style={x.summaryEmoji}>{emoji}</Text><Text style={x.summaryCount}>{rows.length}</Text>
            </View>)}
          </View>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} contentContainerStyle={x.sheetList}>
          {groups.flatMap(({ emoji, rows }) => rows.map((reaction) => {
            const person = people(reaction.profile_id);
            const mine = reaction.profile_id === me;
            return <Pressable key={`${emoji}:${reaction.profile_id}`} disabled={!mine} accessibilityRole={mine ? 'button' : undefined}
              accessibilityLabel={mine ? `You reacted ${emoji}. Tap to remove` : `${person.name} reacted ${emoji}`}
              onPress={() => onRemove(emoji)} style={({ pressed }) => [x.reactor, pressed && x.reactorPressed]}>
              <ProfileAvatar name={person.name} uri={person.avatarUrl} size={42} />
              <View style={x.reactorCopy}>
                <View style={x.reactorName}>
                  <Text numberOfLines={1} style={x.reactorNameText}>{mine ? 'You' : person.name}</Text>
                  {person.verified ? <View accessible accessibilityLabel="Verified"><VerifiedBadge size={15} /></View> : null}
                </View>
                <Text numberOfLines={1} style={x.reactorMeta}>{mine ? `Tap to remove · ${reactionTime(reaction.created_at)}` : reactionTime(reaction.created_at)}</Text>
              </View>
              <Text style={x.reactorEmoji}>{emoji}</Text>
            </Pressable>;
          }))}
        </ScrollView>
      </View>
    </View>
  </SmoothModal>;
}

export const QUICK_REACTIONS =['❤️', '👍', '👎', '😂', '😮', '😢'];
const MORE_REACTIONS = ['🔥', '🎉', '🙏', '😍', '🥂', '🍸', '🍻', '👏', '💯', '😅', '🤣', '😭', '😡', '🤔', '😎', '🥳', '👀', '✨', '💀', '🙌', '🤝', '😘', '🤯', '✅'];
const EMOJI_SIZE = 42;
const BAR_HEIGHT = 52;
const LIFT = 1.035;
/** How far the lifted copy rises as it lifts. */
const LIFT_RISE = 4;
const ACTION_ROW = 44;
/** Space between the bubble, the bar and the actions, and the margin kept from the visible area's edges. */
const GAP = 10;
const EDGE = 8;

export type BubbleRect = { x: number; y: number; width: number; height: number };

/**
 * Where the tapback parts go, in the overlay's space. `top`/`bottom` bound the visible area (below the status bar,
 * above the keyboard or the home indicator). Three stackings are tried, each with the bubble moved as little as
 * possible to fit: bar above + actions below (the usual), bar + actions both above (a bubble low on screen, e.g.
 * just over the keyboard), bar + actions both below (a bubble high on screen). The one needing the smallest move
 * wins. A bubble too tall for any of them (a long message) slides to just under the bar and the actions pin to
 * the bottom edge over it, so every action is always on screen.
 */
function placeMenu({ rect, top, bottom, lifts, actionCount, gridHeight }: {
  rect: BubbleRect; top: number; bottom: number; lifts: boolean; actionCount: number; gridHeight: number;
}) {
  const actionsHeight = actionCount * ACTION_ROW + Math.max(0, actionCount - 1) * StyleSheet.hairlineWidth;
  // One slot for the actions or the emoji grid, whichever is taller, so toggling the grid never moves anything.
  const slot = Math.max(actionsHeight, gridHeight);
  // The lifted copy's on-screen box: scaled about its centre and risen a little.
  const grow = lifts ? (LIFT - 1) * rect.height / 2 : 0;
  const bubbleTop = rect.y - grow - (lifts ? LIFT_RISE : 0);
  const bubbleHeight = rect.height + grow * 2;
  const stackings = [
    { kind: 'split' as const, min: top + BAR_HEIGHT + GAP, max: bottom - bubbleHeight - GAP - slot },
    { kind: 'over' as const, min: top + slot + GAP + BAR_HEIGHT + GAP, max: bottom - bubbleHeight },
    { kind: 'under' as const, min: top, max: bottom - bubbleHeight - GAP - BAR_HEIGHT - GAP - slot },
  ];
  let kind: 'split' | 'over' | 'under' | 'overflow' = 'overflow';
  let shift = top + BAR_HEIGHT + GAP - bubbleTop;
  let best = Infinity;
  for (const stacking of stackings) {
    if (stacking.min > stacking.max) continue;
    const move = Math.min(stacking.max, Math.max(stacking.min, bubbleTop)) - bubbleTop;
    if (Math.abs(move) < best - .5) { best = Math.abs(move); kind = stacking.kind; shift = move; }
  }
  const at = bubbleTop + shift;
  const end = at + bubbleHeight;
  let barTop: number, actionsTop: number, gridTop: number;
  if (kind === 'split') { barTop = at - GAP - BAR_HEIGHT; actionsTop = gridTop = end + GAP; }
  else if (kind === 'over') { barTop = at - GAP - BAR_HEIGHT; actionsTop = barTop - GAP - actionsHeight; gridTop = barTop - GAP - gridHeight; }
  else if (kind === 'under') { barTop = end + GAP; actionsTop = gridTop = barTop + BAR_HEIGHT + GAP; }
  else { barTop = top; actionsTop = bottom - actionsHeight; gridTop = bottom - gridHeight; }
  // Whatever happens, nothing leaves the visible area (the bar wins over the slot if the area is tiny).
  const clamp = (value: number, height: number, floor = top) => Math.max(floor, Math.min(bottom - height, value));
  barTop = clamp(barTop, BAR_HEIGHT);
  const below = kind === 'under' || kind === 'overflow' || kind === 'split' ? barTop + BAR_HEIGHT + GAP : top;
  actionsTop = clamp(actionsTop, actionsHeight, kind === 'over' ? top : Math.min(below, bottom - actionsHeight));
  gridTop = clamp(gridTop, gridHeight, kind === 'over' ? top : Math.min(below, bottom - gridHeight));
  return { barTop, actionsTop, gridTop, gridHeight, shift, barBelow: kind === 'under' };
}

/**
 * iMessage-style tapback menu: the page dims, the pressed bubble lifts in place, and a bar of
 * emoji springs out above it. `children` is a copy of the bubble drawn at its on-screen spot; the
 * caller hides the original for exactly as long as this is mounted, so there is only ever one bubble.
 *
 * The copy sits in a box of the original's measured size, anchored to the same side, so it lays out
 * identically. It starts at `startScale` (the press sink the long press ended on) and springs straight
 * to the lifted size; closing settles it back to exactly 1 at the same spot before unmounting.
 * `frame` is this overlay's container in window space, measured with the bubble, so the very first
 * frame is already placed correctly (no invisible measuring frame while the original is hidden).
 */
export function ReactionMenu({ rect: windowRect, frame: initialFrame, startScale = 1, keyboardInset = 0, keyboardRest, mine, current, onPick, onReply, onCopy, onEdit, onDelete, onClose, children }: {
  rect: BubbleRect; frame?: BubbleRect; startScale?: number;
  /** How much of the bottom of the window the keyboard covers when the menu opens (0 when it is down). */
  keyboardInset?: number;
  /** The keyboard's height once it has come to rest (-1 while it is moving), so the menu re-fits if it opens or closes. */
  keyboardRest?: SharedValue<number>;
  mine: boolean; current: string | null; onPick: (emoji: string) => void;
  onReply?: () => void; onCopy?: () => void;
  /** My own text message, still inside the edit window. */
  onEdit?: () => void;
  /** My own message: delete it for everyone (the caller confirms). */
  onDelete?: () => void;
  onClose: () => void; children: ReactNode;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  const scale = useSharedValue(reduced ? 1 : startScale);
  // How far the lifted copy moves (up or down) so the bubble, bar and actions all fit in the visible area.
  const shift = useSharedValue(0);
  const insets = useSafeAreaInsets();
  const [keyboard, setKeyboard] = useState(keyboardInset);
  useAnimatedReaction(() => (keyboardRest ? keyboardRest.value : -1), (next, previous) => {
    if (next >= 0 && next !== previous) scheduleOnRN(setKeyboard, next);
  }, [keyboardRest]);
  const [more, setMore] = useState(false);
  const closing = useRef(false);
  const root = useRef<ComponentRef<typeof View>>(null);
  // Rendered in-tree (not in a Modal) so closing never toggles the system bars and jolts the chat.
  // The bubble is measured in window space, so convert it into this overlay's own space first.
  const [frame, setFrame] = useState<BubbleRect | null>(initialFrame ?? null);
  const W = frame?.width ?? windowWidth;
  const H = frame?.height ?? windowHeight;
  const rect = frame ? { ...windowRect, x: windowRect.x - frame.x, y: windowRect.y - frame.y } : windowRect;
  useEffect(() => {
    if (!frame) return;
    if (t.value > 0 || closing.current) return;
    t.value = reduced ? withTiming(1, { duration: 140 }) : withSpring(1, { damping: 18, stiffness: 260, mass: .7 });
    // One continuous spring from the pressed size into the lift, with no stop at 1 on the way.
    if (!reduced) scale.value = withSpring(LIFT, { damping: 17, stiffness: 240, mass: .7 });
  }, [frame, reduced, t, scale]);
  const close = (after?: () => void) => {
    if (closing.current) return;
    closing.current = true;
    const settle = { duration: 170, easing: Easing.out(Easing.cubic) };
    t.value = withTiming(0, settle);
    // Back to exactly 1.0 (not the sunk size) at its own spot, so the swap to the original is invisible.
    scale.value = reduced ? 1 : withTiming(1, settle);
    shift.value = withTiming(0, settle);
    // Unmount first, then apply the action on the next frame so the list re-render can't stall the fade.
    setTimeout(() => { onClose(); if (after) requestAnimationFrame(after); }, 175);
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => sub.remove();
  });
  const barWidth = Math.min(W - 24, (QUICK_REACTIONS.length + 1) * EMOJI_SIZE + 12);
  const left = Math.max(12, Math.min(W - barWidth - 12, mine ? rect.x + rect.width - barWidth : rect.x));
  const actionCount = [onReply, onCopy, onEdit, onDelete].filter(Boolean).length;
  const layout = placeMenu({
    // The chat lifts itself by padding, so measure the keyboard against the whole screen (the first frame) and
    // also against this overlay, whichever is tighter, so the bottom edge is right however the overlay is laid out.
    rect, top: insets.top + EDGE, bottom: Math.min(H - insets.bottom, (initialFrame?.height ?? H) - keyboard) - EDGE, lifts: !reduced, actionCount,
    gridHeight: Math.ceil(MORE_REACTIONS.length / Math.max(1, Math.floor((barWidth - 16) / EMOJI_SIZE))) * EMOJI_SIZE + 16,
  });
  const { barTop, actionsTop, gridTop } = layout;
  const origin = `${layout.barBelow ? 'top' : 'bottom'} ${mine ? 'right' : 'left'}`;
  // The lifted copy glides to wherever it has to be for everything to fit, on the same spring as the lift.
  useEffect(() => {
    if (!frame || closing.current) return;
    shift.value = reduced ? withTiming(layout.shift, { duration: 140 }) : withSpring(layout.shift, { damping: 17, stiffness: 240, mass: .7 });
  }, [frame, layout.shift, reduced, shift]);

  const dim = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [0, 1], [0, 1], 'clamp') }));
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: (reduced ? 0 : -LIFT_RISE * Math.max(0, t.value)) + shift.value }, { scale: scale.value }] }));
  const pop = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [0, .5], [0, 1], 'clamp'), transform: [{ scale: interpolate(t.value, [0, 1], [.35, 1]) }] }));
  const fade = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [.4, 1], [0, 1], 'clamp') }));
  const pick = (emoji: string) => {
    void Haptics.selectionAsync().catch(() => undefined);
    close(() => onPick(emoji));
  };
  const custom = Boolean(current && !QUICK_REACTIONS.includes(current));
  const menuActions: { label: string; icon: keyof typeof Ionicons.glyphMap; run: () => void; destructive?: boolean }[] = [];
  if (onReply) menuActions.push({ label: 'Reply', icon: 'arrow-undo-outline', run: onReply });
  if (onCopy) menuActions.push({ label: 'Copy', icon: 'copy-outline', run: onCopy });
  if (onEdit) menuActions.push({ label: 'Edit', icon: 'pencil-outline', run: onEdit });
  if (onDelete) menuActions.push({ label: 'Delete for everyone', icon: 'trash-outline', run: onDelete, destructive: true });
  return <View ref={root} collapsable={false} style={[StyleSheet.absoluteFill, x.overlay, !frame && x.unmeasured]}
    onLayout={() => root.current?.measureInWindow((fx, fy, fw, fh) => {
      if (!fw || !fh) return;
      setFrame((old) => old && Math.abs(old.x - fx) < .5 && Math.abs(old.y - fy) < .5 && Math.abs(old.width - fw) < .5 && Math.abs(old.height - fh) < .5 ? old : { x: fx, y: fy, width: fw, height: fh });
    })}>
    <Pressable accessibilityRole="button" accessibilityLabel="Close reactions" style={StyleSheet.absoluteFill} onPress={() => close()}>
      <Reanimated.View style={[StyleSheet.absoluteFill, x.dim, dim]} />
    </Pressable>
    <Reanimated.View pointerEvents="none" style={[x.lifted, { left: rect.x, top: rect.y, width: rect.width, height: rect.height }, lift]}>
      {/* A hair wider than measured so sub-pixel rounding can never re-wrap the text; anchored to the bubble's side. */}
      <View style={[x.liftedAnchor, mine ? x.liftedMine : x.liftedTheirs, { width: rect.width + 1 }]}>{children}</View>
    </Reanimated.View>
    <Reanimated.View style={[x.bar, { left, top: barTop, width: barWidth, transformOrigin: origin }, pop]}>
      {QUICK_REACTIONS.map((emoji) => <Pressable key={emoji} accessibilityRole="button" accessibilityLabel={current === emoji ? `Remove ${emoji}` : `React ${emoji}`}
        accessibilityState={{ selected: current === emoji }} onPress={() => pick(emoji)}
        style={({ pressed }) => [x.emoji, current === emoji && x.emojiOn, pressed && x.emojiPressed]}>
        <Text style={x.emojiText}>{emoji}</Text>
      </Pressable>)}
      <Pressable accessibilityRole="button" accessibilityLabel={custom && !more ? `Remove ${current}` : 'More reactions'} accessibilityState={{ expanded: more }}
        onPress={() => {
          if (custom && !more && current) { pick(current); return; }
          void Haptics.selectionAsync().catch(() => undefined);
          setMore((open) => !open);
        }}
        style={({ pressed }) => [x.emoji, x.moreButton, (more || custom) && x.emojiOn, pressed && x.emojiPressed]}>
        {custom && !more ? <Text style={x.emojiText}>{current}</Text> : <Ionicons name={more ? 'close' : 'add'} size={22} color={colors.muted} />}
      </Pressable>
    </Reanimated.View>
    {more ? <Reanimated.View entering={reduced ? FadeIn.duration(120) : ZoomIn.springify().damping(16).stiffness(280)}
      style={[x.grid, { left, top: gridTop, width: barWidth, height: layout.gridHeight }, fade]}>
      {MORE_REACTIONS.map((emoji) => <Pressable key={emoji} accessibilityRole="button" accessibilityLabel={current === emoji ? `Remove ${emoji}` : `React ${emoji}`}
        onPress={() => pick(emoji)} style={({ pressed }) => [x.gridEmoji, current === emoji && x.emojiOn, pressed && x.emojiPressed]}>
        <Text style={x.emojiText}>{emoji}</Text>
      </Pressable>)}
    </Reanimated.View> : null}
    {/* The actions and the full emoji grid share one slot (sized for the larger), so opening the grid never re-flows the menu. */}
    {actionCount > 0 && !more ? <Reanimated.View style={[x.actions, mine ? { right: Math.max(12, W - rect.x - rect.width) } : { left: Math.max(12, rect.x) }, { top: actionsTop }, fade]}>
      {menuActions.map((action, index) => <View key={action.label}>
        {index ? <View style={x.actionLine} /> : null}
        <Pressable accessibilityRole="button" onPress={() => close(action.run)} style={({ pressed }) => [x.actionRow, pressed && x.emojiPressed]}>
          <Text style={[x.actionText, action.destructive && x.actionDestructive]}>{action.label}</Text>
          <Ionicons name={action.icon} size={17} color={action.destructive ? DESTRUCTIVE : colors.ink} />
        </Pressable>
      </View>)}
    </Reanimated.View> : null}
  </View>;
}

const REPLY_AT = 52;
const DESTRUCTIVE = '#D93A3A';
const REPLY_MAX = 96;

/** Rubber band: follows the finger 1:1 at first, then resists more the further it goes, never passing `limit`. */
function rubber(distance: number, limit: number) {
  'worklet';
  if (distance <= 0) return 0;
  const free = REPLY_AT * .9;
  if (distance <= free) return distance;
  const over = distance - free;
  const room = limit - free;
  return free + room * (1 - 1 / (over * .55 / room + 1));
}

/**
 * Swipe a bubble right to reply. The bubble follows the finger with rubber-banding, the arrow fills and
 * pops at the threshold with a haptic, and on release everything springs home carrying the fling's speed.
 */
export function SwipeToReply({ enabled, onReply, children }: { enabled: boolean; onReply: () => void; children: ReactNode }) {
  const offset = useSharedValue(0);
  const armedValue = useSharedValue(0);
  const armed = useRef(false);
  const latest = useRef({ enabled, onReply });
  latest.current = { enabled, onReply };
  const pan = useMemo(() => {
    const settle = (velocity = 0) => {
      armed.current = false;
      armedValue.value = withTiming(0, { duration: 160 });
      offset.value = withSpring(0, { damping: 17, stiffness: 280, mass: .65, velocity });
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => latest.current.enabled && g.dx > 10 && g.dx > Math.abs(g.dy) * 1.7,
      onPanResponderGrant: () => { armed.current = false; cancelAnimation(offset); },
      onPanResponderMove: (_, g) => {
        const shown = rubber(g.dx, REPLY_MAX);
        offset.value = shown;
        const now = shown >= REPLY_AT;
        if (now !== armed.current) {
          armed.current = now;
          // No haptics on swipes (owner's rule): the reply arrow's pop is the only signal.
          armedValue.value = now ? withSequence(withTiming(1.25, { duration: 90 }), withSpring(1, LIQUID.boop)) : withTiming(0, { duration: 120 });
        }
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_, g) => { if (armed.current) latest.current.onReply(); settle(-Math.abs(g.vx) * 600); },
      onPanResponderTerminate: () => settle(),
    });
  }, [armedValue, offset]);
  const row = useAnimatedStyle(() => ({ transform: [{ translateX: offset.value }] }));
  const arrow = useAnimatedStyle(() => ({
    opacity: interpolate(offset.value, [8, REPLY_AT * .8], [0, 1], 'clamp'),
    backgroundColor: interpolateColor(Math.min(1, armedValue.value), [0, 1], ['#ECEDF0', '#DCE3F8']),
    transform: [
      { translateX: interpolate(offset.value, [0, REPLY_MAX], [-26, 14], 'clamp') },
      { scale: interpolate(offset.value, [0, REPLY_AT], [.35, 1], 'clamp') * (1 + Math.max(0, armedValue.value - 1) + armedValue.value * .08) },
      { rotate: `${interpolate(offset.value, [0, REPLY_AT], [-40, 0], 'clamp')}deg` },
    ],
  }));
  return <View {...pan.panHandlers}>
    <View pointerEvents="none" style={x.replyArrowWrap}>
      <Reanimated.View style={[x.replyArrow, arrow]}><Ionicons name="arrow-undo" size={15} color={colors.muted} /></Reanimated.View>
    </View>
    <Reanimated.View style={row}>{children}</Reanimated.View>
  </View>;
}

/** A quick pulse to point out a message after jumping to it from a quote. */
export function Pulse({ active, children }: { active: boolean; children: ReactNode }) {
  const t = useSharedValue(0);
  useEffect(() => {
    if (active) t.value = withSequence(withTiming(1, { duration: 160 }), withDelay(260, withTiming(0, { duration: 420 })));
  }, [active, t]);
  const style = useAnimatedStyle(() => ({ opacity: 1 - t.value * .35, transform: [{ scale: 1 + t.value * .04 }] }));
  return <Reanimated.View style={style}>{children}</Reanimated.View>;
}

const x = StyleSheet.create({
  pressed: { opacity: .7 },
  msgQuote: { maxWidth: 250, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 6, marginBottom: 3, backgroundColor: '#F1F2F4', borderWidth: StyleSheet.hairlineWidth, borderColor: '#E1E2E6' },
  msgQuoteMine: { alignSelf: 'flex-end', borderBottomRightRadius: 5 },
  msgQuoteTheirs: { alignSelf: 'flex-start', borderBottomLeftRadius: 5 },
  msgQuoteHead: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  msgQuoteWho: { fontSize: 11.5, fontWeight: '600', color: colors.muted },
  msgQuoteBody: { fontSize: 13.5, lineHeight: 18, color: '#3C3D42', marginTop: 1 },
  pillSlot: { position: 'absolute', top: -15, left: -10, right: -10, zIndex: 2, flexDirection: 'row' },
  pillStart: { justifyContent: 'flex-start' },
  pillEnd: { justifyContent: 'flex-end' },
  pillWrap: { flexShrink: 0 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0, minWidth: 28, minHeight: 26, paddingHorizontal: 7, borderRadius: 13, backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: colors.canvas,
    shadowColor: '#000', shadowOpacity: .14, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 2,
  },
  pillReacted: { backgroundColor: '#E8EDFB' },
  pillEmoji: { fontSize: 14, lineHeight: 20, flexShrink: 0 },
  pillCount: { fontSize: 11.5, fontWeight: '600', color: colors.muted, marginLeft: 3, flexShrink: 0 },
  overlay: { zIndex: 50, elevation: 50 },
  unmeasured: { opacity: 0 },
  dim: { backgroundColor: '#11110F52' },
  hiddenOriginal: { opacity: 0 },
  liftedAnchor: { position: 'absolute', top: 0 },
  liftedMine: { right: 0, alignItems: 'flex-end' },
  liftedTheirs: { left: 0, alignItems: 'flex-start' },
  lifted: { position: 'absolute', shadowColor: '#000', shadowOpacity: .18, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } },
  bar: {
    position: 'absolute', height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FFFFFF',
    shadowColor: '#000', shadowOpacity: .16, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  emoji: { width: EMOJI_SIZE, height: EMOJI_SIZE, borderRadius: EMOJI_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  emojiOn: { backgroundColor: '#E1E8FA' },
  emojiPressed: { opacity: .6 },
  emojiText: { fontSize: 25, lineHeight: 31 },
  moreButton: { backgroundColor: '#F1F2F4' },
  grid: {
    position: 'absolute', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', padding: 8, borderRadius: 22, backgroundColor: '#FFFFFF',
    shadowColor: '#000', shadowOpacity: .16, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  gridEmoji: { width: EMOJI_SIZE, height: EMOJI_SIZE, borderRadius: EMOJI_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  actions: {
    position: 'absolute', minWidth: 170, borderRadius: 14, backgroundColor: '#FFFFFFF2', overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: .14, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 6,
  },
  actionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 18, paddingHorizontal: 15, height: 44 },
  actionText: { fontSize: 15.5, color: colors.ink },
  actionDestructive: { color: DESTRUCTIVE },
  actionLine: { height: StyleSheet.hairlineWidth, backgroundColor: '#D6D7DB' },
  sheetHost: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingTop: 10, backgroundColor: colors.canvas },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 14 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 20, marginBottom: 8 },
  sheetTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 19, letterSpacing: -.4 },
  sheetSummary: { flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 },
  summaryChip: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 28, paddingHorizontal: 9, borderRadius: 14, backgroundColor: colors.surface },
  summaryEmoji: { fontSize: 14, lineHeight: 20 },
  summaryCount: { fontSize: 12, fontWeight: '600', color: colors.muted },
  sheetList: { paddingHorizontal: 8, paddingBottom: 4 },
  reactor: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingHorizontal: 12, borderRadius: 16 },
  reactorPressed: { backgroundColor: colors.surface },
  reactorCopy: { flex: 1, minWidth: 0, gap: 2 },
  reactorName: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  reactorNameText: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 15 },
  reactorMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12 },
  reactorEmoji: { fontSize: 24, lineHeight: 30 },
  deleted: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 19, paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: '#DDDEE3' },
  deletedMine: { alignSelf: 'flex-end', borderBottomRightRadius: 7 },
  deletedTheirs: { alignSelf: 'flex-start', borderBottomLeftRadius: 7 },
  deletedText: { fontSize: 14.5, fontStyle: 'italic', color: colors.muted },
  morphMine: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  morphTheirs: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  morphGhost: { position: 'absolute', top: 0 },
  morphGhostMine: { right: 0, alignItems: 'flex-end' },
  morphGhostTheirs: { left: 0, alignItems: 'flex-start' },
  replyArrowWrap: { position: 'absolute', left: -6, top: 0, bottom: 0, justifyContent: 'center' },
  replyArrow: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ECEDF0' },
});

const DICTATION_BLUE = '#1673E6';
/**
 * Dictation mic inside the message pill. Idle it's a quiet outline; while listening it fills blue (matching the
 * waveform in the pill), and a soft ring breathes around it and swells with the voice level (still, under reduced motion).
 */
export function DictationMic({ listening, level, disabled, onPress }: {
  listening: boolean; level: SharedValue<number>; disabled?: boolean; onPress: () => void;
}) {
  const reduced = useReducedMotion();
  const on = useSharedValue(listening ? 1 : 0);
  const press = useSharedValue(0);
  const breath = useSharedValue(0);
  useEffect(() => {
    on.value = reduced ? withTiming(listening ? 1 : 0, { duration: 120 }) : withSpring(listening ? 1 : 0, LIQUID.boop);
    if (listening && !reduced) breath.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.sin) }), -1, true);
    else { cancelAnimation(breath); breath.value = withTiming(0, { duration: 150 }); }
  }, [breath, listening, on, reduced]);
  const face = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(Math.min(1, Math.max(0, on.value)), [0, 1], ['rgba(22,115,230,0)', DICTATION_BLUE]),
    transform: [{ scale: (1 + on.value * .04) * (1 - press.value * .12) }],
  }));
  const ring = useAnimatedStyle(() => ({
    opacity: on.value * (reduced ? .2 : .14 + level.value * .18 + breath.value * .07),
    transform: [{ scale: reduced ? 1.18 : 1.08 + breath.value * .14 + level.value * .32 }],
  }));
  return <Pressable accessibilityRole="button" accessibilityLabel={listening ? 'Stop dictation' : 'Dictate message'}
    accessibilityState={{ disabled, selected: listening }} disabled={disabled} hitSlop={6}
    onPressIn={() => { press.value = withSpring(1, LIQUID.pressIn); }}
    onPressOut={() => { press.value = withSpring(0, LIQUID.pressOut); }}
    onPress={onPress} style={[micStyles.micHit, disabled && { opacity: .45 }]}>
    <Reanimated.View pointerEvents="none" style={[micStyles.micRing, ring]} />
    <Reanimated.View style={[micStyles.mic, face]}>
      <Ionicons name={listening ? 'mic' : 'mic-outline'} size={19} color={listening ? '#FFFFFF' : colors.ink} />
    </Reanimated.View>
  </Pressable>;
}

const WAVE_ROW_HEIGHT = 56; // tallest bar, in the centred (empty box) layout
const WAVE_BAR_WIDTH = 3;
const WAVE_MIC_CLEARANCE = 46; // the mic's slot on the right of the pill, plus a little air
const WAVE_BAND_SCALE = .42; // the slim band under the text is a bit under half as tall...
const WAVE_BAND_DROP = 15; // ...and sits this much lower, near the bottom edge of the pill
const WAVE_BOTTOM = 7; // the row's bottom inset in the pill
/** While dictating into an empty box the glass pill swells to this height, so the waveform has room to move. */
export const DICTATION_PILL_HEIGHT = WAVE_ROW_HEIGHT + WAVE_BOTTOM * 2;
/** Extra bottom padding the text needs while the waveform is a band under it. */
export const DICTATION_BAND_SPACE = 24;

/**
 * Live voice waveform for dictation, drawn over the message pill (place it inside the pill, after the input).
 * A row of thin blue bars spanning ~75% of the pill, centred (nudged left only as far as needed to clear the
 * mic). Centre bars are tallest and the edges taper in a lens shape. The caller swells the pill to
 * DICTATION_PILL_HEIGHT while the box is empty, so silence reads as a row of small dots and speech throws the
 * bars almost to the pill's edges.
 *
 * `band` = the box already has words: the waveform shrinks into a slim band along the bottom of the pill
 * (the caller adds DICTATION_BAND_SPACE bottom padding to the text) so the words appearing above stay fully
 * readable. With an empty box it sits in the middle, where the placeholder would be.
 *
 * Everything runs on the UI thread: one frame clock drives every bar through per-bar phase offsets, so there
 * are no React re-renders while listening. Under reduced motion the bars stand still at the voice level.
 */
export function DictationWaves({ level, band }: { level: SharedValue<number>; band: boolean }) {
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const clock = useSharedValue(0);
  const mode = useSharedValue(band ? 1 : 0);
  useFrameCallback((frame) => { clock.value = frame.timeSinceFirstFrame / 1000; }, !reduced);
  useEffect(() => {
    mode.value = reduced ? withTiming(band ? 1 : 0, { duration: 120 }) : withSpring(band ? 1 : 0, { damping: 18, stiffness: 260, mass: .7 });
  }, [band, mode, reduced]);
  const rowWidth = Math.max(0, Math.min(width * .75, width - WAVE_MIC_CLEARANCE - 8));
  // Centre on the pill, shifted left only if the right end would run into the mic.
  const centre = Math.min(width / 2, width - WAVE_MIC_CLEARANCE - rowWidth / 2);
  const count = Math.max(0, Math.min(36, Math.round((rowWidth + 2) / 5.6)));
  const bars = useMemo(() => Array.from({ length: count }, (_, index) => {
    const x = count > 1 ? (index / (count - 1)) * 2 - 1 : 0;
    return {
      key: index,
      shape: .14 + .86 * Math.sqrt(Math.max(0, 1 - x * x)), // lens envelope
      f1: 5.5 + Math.random() * 6.5, // rad/s: roughly 0.9 to 1.9 bobs a second
      f2: 13 + Math.random() * 9,
      f3: 24 + Math.random() * 16, // fast flicker, only while there's voice
      p1: Math.random() * Math.PI * 2,
      p2: Math.random() * Math.PI * 2,
      p3: Math.random() * Math.PI * 2,
    };
  }), [count]);
  // Only moves the row; each bar shrinks its own height for the band, so the rounded caps never squash.
  const row = useAnimatedStyle(() => ({ transform: [{ translateY: mode.value * WAVE_BAND_DROP }] }));
  return <Reanimated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(160)} pointerEvents="none"
    style={micStyles.wavesLayer} onLayout={(event) => { const next = Math.round(event.nativeEvent.layout.width); if (next !== width) setWidth(next); }}>
    {count ? <Reanimated.View style={[micStyles.waves, { left: centre - rowWidth / 2, width: rowWidth }, row]}>
      {bars.map(({ key, ...bar }) => <WaveBar key={key} {...bar} clock={clock} level={level} mode={mode} reduced={reduced} />)}
    </Reanimated.View> : null}
  </Reanimated.View>;
}

function WaveBar({ shape, f1, f2, f3, p1, p2, p3, clock, level, mode, reduced }: {
  shape: number; f1: number; f2: number; f3: number; p1: number; p2: number; p3: number;
  clock: SharedValue<number>; level: SharedValue<number>; mode: SharedValue<number>; reduced: boolean;
}) {
  const bar = useAnimatedStyle(() => {
    // `level` is already curved (see dictation.ts): near 0 in silence, well up the scale for normal speech.
    const lv = Math.min(1, Math.max(0, level.value));
    const voice = .07 + .93 * lv;
    const t = clock.value;
    // Each bar bobs on its own rhythm; the louder the voice, the wider the swing and the faster the flicker,
    // so speech looks lively and bar-by-bar while silence is a calm row of small dots.
    const swing = .3 + .45 * lv;
    const slow = (.5 + .5 * Math.sin(t * f1 + p1)) * (.7 + .3 * Math.sin(t * f2 + p2));
    const flicker = .5 + .5 * Math.sin(t * f3 + p3);
    const bob = reduced ? 1 : (1 - swing) + swing * slow + lv * .28 * (flicker - .5);
    const band = 1 - mode.value * (1 - WAVE_BAND_SCALE);
    // Real height (not scale) keeps fully rounded ends; never shorter than a round dot.
    return { height: Math.max(WAVE_BAR_WIDTH, Math.min(WAVE_ROW_HEIGHT, WAVE_ROW_HEIGHT * shape * voice * bob * band)) };
  });
  return <Reanimated.View style={[micStyles.waveBar, bar]} />;
}

const micStyles = StyleSheet.create({
  wavesLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  // Bottom-anchored so it stays put while the pill grows: centred in the swollen DICTATION_PILL_HEIGHT pill.
  waves: { position: 'absolute', bottom: WAVE_BOTTOM, height: WAVE_ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  waveBar: { width: WAVE_BAR_WIDTH, height: WAVE_ROW_HEIGHT, borderRadius: WAVE_BAR_WIDTH / 2, backgroundColor: DICTATION_BLUE },
  micHit: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  mic: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  micRing: { position: 'absolute', width: 34, height: 34, borderRadius: 17, backgroundColor: DICTATION_BLUE },
});
