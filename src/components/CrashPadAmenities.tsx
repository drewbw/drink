import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing as RNEasing, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { randomUUID } from 'expo-crypto';
import Reanimated, {
  Easing, FadeIn, FadeInDown, FadeOut, LinearTransition, interpolate, interpolateColor, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';

import { CrashPadSheet } from './CrashPadSheet';
import { SpringPressable, WiggleIcon } from './Motion';
import { OrderCollapseNative } from './OrderCollapseNative';
import { ProfileAvatar } from './ProfileAvatar';
import { SuccessTick } from './SuccessTick';
import {
  AMENITY_STEPS, amenityIcon, amenitySummary, isOpenRequest, shortAgo,
  type AmenityChoice, type AmenityRequest, type AmenityStatus,
} from '../lib/crashPadAmenities';
import { useReducedMotion } from '../lib/motionPreferences';
import { ORDER_TICKET_GAP, ORDER_UNDO_DURATION } from '../lib/orderCollapseMotion';
import { colors, fonts } from '../theme';
import { useEnteringPicker } from './ScreenMotion';

const GREEN = '#2E7D4F';
const AMBER = '#E39B2D';
const SPRING = { damping: 18, stiffness: 220 } as const;
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const selection = () => { void Haptics.selectionAsync().catch(() => undefined); };
/** Re-renders once a minute so "5m ago" labels keep counting while the list stays open. */
function useMinuteClock() {
  const [, setTick] = useState(0);
  useEffect(() => { const timer = setInterval(() => setTick((value) => value + 1), 60_000); return () => clearInterval(timer); }, []);
}

/* ----------------------------------------------------------------------------------------------- */
/* Guest: request sheet                                                                            */
/* ----------------------------------------------------------------------------------------------- */

/** A selectable chip that pops (squash, overshoot, settle) and fills with ink when picked. */
function AmenityChip({ label, icon, on, provided, onPress }: { label: string; icon: keyof typeof Ionicons.glyphMap; on: boolean; provided?: boolean; onPress: () => void }) {
  const reduced = useReducedMotion();
  const pop = useSharedValue(1);
  const fill = useSharedValue(on ? 1 : 0);
  useEffect(() => { fill.value = reduced ? (on ? 1 : 0) : withTiming(on ? 1 : 0, { duration: 180, easing: Easing.out(Easing.cubic) }); }, [fill, on, reduced]);
  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: pop.value }],
    backgroundColor: interpolateColor(fill.value, [0, 1], [colors.canvas, colors.ink]),
    borderColor: interpolateColor(fill.value, [0, 1], [colors.line, colors.ink]),
  }));
  const press = () => {
    selection();
    if (!reduced) pop.value = withSequence(withTiming(.9, { duration: 70 }), withSpring(1.06, { damping: 7, stiffness: 420 }), withSpring(1, SPRING));
    onPress();
  };
  return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={provided ? `${label}, your host has this` : label} onPress={press}>
    <Reanimated.View style={[s.chip, animated]}>
      <Ionicons color={on ? colors.inverse : colors.muted} name={on ? 'checkmark' : icon} size={15} />
      <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
      {provided && !on ? <View accessibilityLabel="Your host has this" style={s.providedDot} /> : null}
    </Reanimated.View>
  </Pressable>;
}

/** Ink "Send request" pill that morphs into a green tick once the request lands. */
function SendButton({ ready, sending, sent, count, onPress }: { ready: boolean; sending: boolean; sent: boolean; count: number; onPress: () => void }) {
  const done = useSharedValue(0);
  useEffect(() => { done.value = sent ? withSpring(1, { damping: 13, stiffness: 200 }) : withTiming(0, { duration: 120 }); }, [done, sent]);
  const fill = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(done.value, [0, 1], [colors.ink, GREEN]) }));
  const label = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, done.value * 2), transform: [{ translateY: -10 * done.value }] }));
  const tick = useAnimatedStyle(() => ({ opacity: Math.min(1, done.value * 1.5), transform: [{ scale: interpolate(done.value, [0, 1], [.3, 1]) }, { rotate: `${interpolate(done.value, [0, 1], [-25, 0])}deg` }] }));
  return <SpringPressable accessibilityLabel={sent ? 'Request sent' : 'Send request'} accessibilityRole="button" disabled={!ready || sending || sent} haptic={false} onPress={onPress}>
    <Reanimated.View style={[s.send, fill, !ready && !sent && s.dim]}>
      {sending ? <ActivityIndicator color={colors.inverse} /> : <>
        <Reanimated.View style={[s.sendInner, label]}>
          <Text style={s.sendText}>Send request</Text>
          {count ? <View style={s.sendCount}><Text style={s.sendCountText}>{count}</Text></View> : <Ionicons color={colors.inverse} name="arrow-up" size={17} />}
        </Reanimated.View>
        <Reanimated.View pointerEvents="none" style={[s.sendDone, tick]}><Ionicons color={colors.inverse} name="checkmark-circle" size={22} /><Text style={s.sendText}>Sent</Text></Reanimated.View>
      </>}
    </Reanimated.View>
  </SpringPressable>;
}

export function AmenityRequestSheet({ visible, onClose, choices, hostName, onSend }: {
  visible: boolean; onClose: () => void; choices: AmenityChoice[]; hostName: string;
  /** Resolves when the request is saved; rejects with a message to show. */
  onSend: (input: { id: string; items: string[]; note: string }) => Promise<void>;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState(false);
  const [otherText, setOtherText] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingId = useRef<string | null>(null);
  const sendingRef = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    // A pending auto-close from the last send must not shut a sheet that has just been reopened.
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    if (!visible) return;
    setPicked([]); setOther(false); setOtherText(''); setNote(''); setSent(false); setError(null); pendingId.current = null;
  }, [visible]);
  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);

  const items = [...picked, ...(other && otherText.trim() ? [otherText.trim()] : [])];
  const ready = items.length > 0 || note.trim().length > 0;
  const toggle = (label: string) => { pendingId.current = null; setPicked((current) => current.includes(label) ? current.filter((item) => item !== label) : [...current, label]); };
  const send = async () => {
    if (!ready || sending || sent || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true); setError(null);
    const id = pendingId.current ?? randomUUID();
    pendingId.current = id;
    try {
      await onSend({ id, items, note });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setSent(true);
      closeTimer.current = setTimeout(() => { closeTimer.current = null; onClose(); }, reduced ? 500 : 1300);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Couldn’t send. Check your connection and try again.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
    } finally { sendingRef.current = false; setSending(false); }
  };

  const host = firstName(hostName);
  return <CrashPadSheet
    footer={<View style={{ gap: 8 }}>
      {error ? <Reanimated.Text entering={FadeIn.duration(160)} style={s.error}>{error}</Reanimated.Text> : null}
      <SendButton count={items.length} onPress={() => void send()} ready={ready} sending={sending} sent={sent} />
    </View>}
    kicker="ASK YOUR HOST"
    onClose={() => { if (!sending) onClose(); }}
    title="Request something"
    visible={visible}
  >
    <View style={s.chips}>
      {choices.map((choice) => <AmenityChip icon={choice.icon} key={choice.label} label={choice.label} on={picked.includes(choice.label)} onPress={() => toggle(choice.label)} provided={choice.provided} />)}
      <AmenityChip icon="add" label="Something else" on={other} onPress={() => { pendingId.current = null; setOther((value) => !value); }} />
    </View>
    {choices.some((choice) => choice.provided) ? <View style={s.legend}><View style={s.providedDot} /><Text style={s.legendText}>{host} listed these as provided</Text></View> : null}
    {other ? <Reanimated.View entering={reduced ? undefined : FadeInDown.springify().damping(18)} exiting={reduced ? undefined : FadeOut.duration(120)}>
      <Text style={s.label}>WHAT DO YOU NEED?</Text>
      <TextInput accessibilityLabel="Something else" autoFocus maxLength={60} onChangeText={(value) => { pendingId.current = null; setOtherText(value); }} placeholder="Oat milk, a fan, an adapter…" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={s.input} value={otherText} />
    </Reanimated.View> : null}
    <Text style={s.label}>NOTE (OPTIONAL)</Text>
    <TextInput accessibilityLabel="Note" maxLength={280} multiline onChangeText={(value) => { pendingId.current = null; setNote(value); }} placeholder="No rush. Leave it by the door…" placeholderTextColor={colors.faint} selectionColor={colors.ink} style={[s.input, s.note]} value={note} />
  </CrashPadSheet>;
}

/* ----------------------------------------------------------------------------------------------- */
/* Status tracker                                                                                  */
/* ----------------------------------------------------------------------------------------------- */

const stepIndex = (status: AmenityStatus) => status === 'delivered' ? 2 : status === 'on_the_way' ? 1 : 0;

/** Requested -> On the way -> Delivered, with a fill that springs along the rail. */
function StatusRail({ status }: { status: AmenityStatus }) {
  const reduced = useReducedMotion();
  const index = stepIndex(status);
  const progress = useSharedValue(index);
  useEffect(() => { progress.value = reduced ? index : withSpring(index, { damping: 16, stiffness: 140 }); }, [index, progress, reduced]);
  const bar = useAnimatedStyle(() => ({ width: `${(progress.value / 2) * 100}%` }));
  return <View accessible accessibilityLabel={`Status: ${AMENITY_STEPS[index].label}`} style={s.rail}>
    <View style={s.railTrack}><Reanimated.View style={[s.railFill, bar, status === 'delivered' && { backgroundColor: GREEN }]} /></View>
    <View style={s.railSteps}>
      {AMENITY_STEPS.map((step, i) => {
        const reached = i <= index;
        const current = i === index;
        return <View key={step.status} style={[s.railStep, i === 1 && { alignItems: 'center' }, i === 2 && { alignItems: 'flex-end' }]}>
          <View style={[s.railDot, reached && s.railDotOn, status === 'delivered' && reached && { backgroundColor: GREEN, borderColor: GREEN }]}>
            {reached ? <Ionicons color={colors.inverse} name={i === 2 ? 'checkmark' : i === 1 ? 'walk' : 'paper-plane'} size={9} /> : null}
          </View>
          <Text style={[s.railLabel, current && s.railLabelOn]}>{step.label}</Text>
        </View>;
      })}
    </View>
  </View>;
}

function ItemPills({ items }: { items: string[] }) {
  return <View style={s.pills}>{items.map((item) => <View key={item} style={s.pill}><Ionicons color={colors.muted} name={amenityIcon(item)} size={12} /><Text numberOfLines={1} style={s.pillText}>{item}</Text></View>)}</View>;
}

/* ----------------------------------------------------------------------------------------------- */
/* Guest: my requests                                                                              */
/* ----------------------------------------------------------------------------------------------- */

export function GuestAmenityRequests({ requests, hostName, onRequest, onCancel, ended }: {
  requests: AmenityRequest[]; hostName: string; ended: boolean; onRequest: () => void; onCancel: (request: AmenityRequest) => void;
}) {
  // Rows that load after the page has landed crossfade in place rather than rising in.
  const pickEntering = useEnteringPicker();
  const reduced = useReducedMotion();
  const [showAll, setShowAll] = useState(false);
  useMinuteClock();
  const visible = useMemo(() => requests.filter((request) => request.status !== 'cancelled'), [requests]);
  if (!visible.length) return null;
  const open = visible.filter(isOpenRequest);
  const done = visible.filter((request) => request.status === 'delivered');
  const shown = [...open, ...(showAll ? done : done.slice(0, Math.max(0, 2 - open.length)))];
  const host = firstName(hostName);
  return <View>
    <View style={s.head}>
      <Text accessibilityRole="header" style={s.title}>Your requests</Text>
      {open.length ? <View style={s.badge}><View style={[s.badgeDot, { backgroundColor: AMBER }]} /><Text style={s.badgeText}>{open.length} open</Text></View> : null}
      <View style={{ flex: 1 }} />
      {!ended ? <SpringPressable accessibilityLabel="Request something else" onPress={onRequest} style={s.headButton}><Ionicons color={colors.ink} name="add" size={16} /><Text style={s.headButtonText}>Ask</Text></SpringPressable> : null}
    </View>
    <Reanimated.View layout={reduced ? undefined : LinearTransition.springify().damping(20).stiffness(200)} style={s.stack}>
      {shown.map((request, index) => <Reanimated.View entering={pickEntering(reduced ? FadeIn.duration(150) : FadeInDown.springify().damping(18).stiffness(200).delay(Math.min(index, 4) * 40))} key={request.id} layout={reduced ? undefined : LinearTransition.springify().damping(20).stiffness(200)} style={[s.card, request.status === 'delivered' && s.cardQuiet]}>
        <View style={s.cardTop}>
          <Text numberOfLines={2} style={[s.cardTitle, s.flex]}>{amenitySummary(request)}</Text>
          <Text style={s.meta}>{shortAgo(request.delivered_at ?? request.on_the_way_at ?? request.created_at)}</Text>
        </View>
        {request.items.length > 3 ? <ItemPills items={request.items} /> : null}
        {request.note && request.items.length ? <Text numberOfLines={3} style={s.noteText}>“{request.note}”</Text> : null}
        <StatusRail status={request.status} />
        {request.status === 'requested' ? <View style={s.cardFoot}>
          <Text style={[s.meta, s.flex]}>Waiting for {host}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Cancel request: ${amenitySummary(request)}`} hitSlop={8} onPress={() => onCancel(request)}><Text style={s.cancel}>Cancel</Text></Pressable>
        </View> : request.status === 'on_the_way' ? <Text style={s.meta}>{host} is bringing it now.</Text> : null}
      </Reanimated.View>)}
    </Reanimated.View>
    {done.length > shown.length - open.length ? <Pressable accessibilityRole="button" onPress={() => { selection(); setShowAll(true); }} style={s.more}><Text style={s.moreText}>Show {done.length - (shown.length - open.length)} delivered</Text></Pressable> : null}
  </View>;
}

/* ----------------------------------------------------------------------------------------------- */
/* Host: inbox                                                                                     */
/* ----------------------------------------------------------------------------------------------- */

type Person = { name: string; avatar: string | null };

/** The secondary step: a small pill that springs and flashes green when the host heads off with it. */
function OnTheWayButton({ onPress }: { onPress: () => void }) {
  const flash = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(flash.value, [0, 1], [colors.surface, GREEN]) }));
  const press = () => {
    flash.value = withSequence(withTiming(1, { duration: 140 }), withDelay(260, withTiming(0, { duration: 260 })));
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    onPress();
  };
  return <SpringPressable accessibilityLabel="Mark on the way" accessibilityRole="button" haptic={false} onPress={press} scaleTo={.92}>
    <Reanimated.View style={[s.advance, style]}>
      <Ionicons color={colors.ink} name="walk-outline" size={13} />
      <Text style={s.advanceText}>On the way</Text>
    </Reanimated.View>
  </SpringPressable>;
}

/** The same values the bar's order ticket animates when it is marked delivered (EventDetailsScreen). */
function createDelivered() {
  const wash = new Animated.Value(0);
  const label = new Animated.Value(0);
  const squish = new Animated.Value(0);
  const fade = new Animated.Value(1);
  return {
    wash, label, squish, fade,
    // The card gives like a jelly when the request lands: a little wider and shorter, then it wobbles back.
    squishStyle: { transform: [
      { scaleX: squish.interpolate({ inputRange: [-1, 0, 1], outputRange: [.985, 1, 1.022] }) },
      { scaleY: squish.interpolate({ inputRange: [-1, 0, 1], outputRange: [1.02, 1, .955] }) },
    ] },
    washStyle: { opacity: wash },
    servedStyle: { opacity: wash },
    labelStyle: { opacity: label, transform: [{ translateY: label.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] },
    fadeStyle: { opacity: fade },
  };
}

/**
 * The ink for "Delivered" spreads out of the button like a drop: a circle centred on the button that
 * grows past the card's far corner. The card's rounded, clipped frame trims it to shape.
 */
function washDrop(box: { w: number; h: number }, button: { x: number; y: number; w: number; h: number }, wash: Animated.Value) {
  const cx = button.w ? button.x + button.w / 2 : box.w / 2;
  const cy = button.h ? button.y + button.h / 2 : box.h - 43;
  const radius = Math.hypot(Math.max(cx, box.w - cx), Math.max(cy, box.h - cy)) + 4;
  return {
    position: 'absolute' as const, left: cx - radius, top: cy - radius, width: radius * 2, height: radius * 2, borderRadius: radius, backgroundColor: colors.ink,
    opacity: wash.interpolate({ inputRange: [0, .08, 1], outputRange: [0, 1, 1] }),
    transform: [{ scale: wash.interpolate({ inputRange: [0, 1], outputRange: [.04, 1] }) }],
  };
}

/**
 * One open request in the host's inbox. "Mark as delivered" plays the bar's delivered moment: the card
 * squishes, ink spreads out of the button, the success tick lands, then the card collapses out of the
 * list. The save runs alongside; a failed save drains the ink back and leaves the request open.
 * There is no Undo: set_crash_pad_amenity_status treats delivered as closed.
 */
function InboxCard({ request, person, ended, onOnTheWay, onDeliver, onDelivered }: {
  request: AmenityRequest; person: Person; ended: boolean;
  onOnTheWay: () => void; onDeliver: () => Promise<boolean>; onDelivered: () => void;
}) {
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<'idle' | 'held'>('idle');
  const [collapsing, setCollapsing] = useState(false);
  // Once the ink has flooded the card, the card's own frame (fill + hairline) turns ink too, so nothing
  // light is left to rim the card when it shrinks and fades away.
  const [inked, setInked] = useState(false);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [button, setButton] = useState({ x: 0, y: 0, w: 0, h: 0 });
  const [cel] = useState(createDelivered);
  const active = useRef(true);
  const working = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settled = useRef(onDelivered); settled.current = onDelivered;
  useEffect(() => { active.current = true; return () => {
    active.current = false;
    if (timer.current) clearTimeout(timer.current);
    for (const value of [cel.wash, cel.label, cel.squish, cel.fade]) value.stopAnimation();
  }; }, [cel]);

  const leave = () => {
    if (!active.current) return;
    if (!reduced) { setCollapsing(true); return; }
    // Reduced motion: a quick fade, then the row simply goes.
    Animated.timing(cel.fade, { toValue: 0, duration: 180, useNativeDriver: true, isInteraction: false }).start(({ finished }) => { if (finished && active.current) settled.current(); });
  };

  const rollBack = () => {
    if (!active.current) return;
    if (timer.current) clearTimeout(timer.current);
    // Hand the light frame back before the ink drains, so the retreating drop reveals the card.
    setInked(false);
    Animated.parallel([
      Animated.timing(cel.wash, { toValue: 0, duration: reduced ? 120 : 240, easing: RNEasing.in(RNEasing.cubic), useNativeDriver: true, isInteraction: false }),
      Animated.timing(cel.label, { toValue: 0, duration: reduced ? 0 : 160, useNativeDriver: true, isInteraction: false }),
    ]).start(() => {
      if (!active.current) return;
      setPhase('idle');
      working.current = false;
    });
  };

  const deliver = () => {
    if (phase !== 'idle' || working.current || ended) return;
    working.current = true;
    setPhase('held');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    const timing = (value: Animated.Value, delay: number, duration: number, easing = RNEasing.bezier(.22, 1, .36, 1)) => Animated.timing(value, {
      toValue: 1, delay: reduced ? 0 : delay, duration: reduced ? 0 : duration, easing, useNativeDriver: true, isInteraction: false,
    });
    Animated.parallel([
      // Squish, then a gooey settle while the ink floods out of the button like a drop spreading.
      reduced ? timing(cel.squish, 0, 0) : Animated.sequence([
        Animated.timing(cel.squish, { toValue: 1, duration: 90, easing: RNEasing.out(RNEasing.quad), useNativeDriver: true, isInteraction: false }),
        Animated.spring(cel.squish, { toValue: 0, damping: 7, stiffness: 260, mass: .6, useNativeDriver: true, isInteraction: false }),
      ]),
      timing(cel.label, 320, 380),
    ]).start();
    const wash = reduced
      ? Animated.timing(cel.wash, { toValue: 1, duration: 160, easing: RNEasing.out(RNEasing.quad), useNativeDriver: true, isInteraction: false })
      : timing(cel.wash, 40, 420, RNEasing.bezier(.25, .9, .3, 1));
    wash.start(({ finished }) => { if (finished && active.current) setInked(true); });

    // Optimistic: the moment plays now; the card only leaves once both the beat and the save are done.
    let held = false, saved = false;
    const next = () => { if (held && saved) leave(); };
    timer.current = setTimeout(() => { held = true; next(); }, ORDER_UNDO_DURATION);
    void onDeliver().then((ok) => { saved = ok; if (ok) next(); else rollBack(); }, () => rollBack());
  };

  const fresh = request.status === 'requested';
  const idle = phase === 'idle';
  return <OrderCollapseNative collapsing={collapsing} radius={20} onCollapsed={() => { working.current = false; settled.current(); }}>
    <Animated.View style={reduced ? cel.fadeStyle : undefined}>
      <Animated.View style={cel.squishStyle}>
        <View onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          if (Math.abs(width - box.w) > 1 || Math.abs(height - box.h) > 1) setBox({ w: width, h: height });
        }} style={[s.card, s.inboxCard, fresh && s.cardHot, (inked || collapsing) && s.cardInked]}>
          <View style={s.cardTop}>
            <ProfileAvatar name={person.name} size={32} uri={person.avatar} />
            <View style={s.flex}>
              <Text numberOfLines={1} style={s.cardTitle}>{firstName(person.name)} <Text style={s.metaInline}>· {shortAgo(request.created_at)}</Text></Text>
              <Text style={[s.meta, fresh && { color: AMBER, fontFamily: fonts.semibold }]}>{fresh ? 'New request' : 'On the way'}</Text>
            </View>
            {fresh && !ended ? <View pointerEvents={idle ? 'auto' : 'none'}><OnTheWayButton onPress={onOnTheWay} /></View> : null}
          </View>
          {request.items.length ? <ItemPills items={request.items} /> : null}
          {request.note ? <Text numberOfLines={4} style={s.noteText}>“{request.note}”</Text> : null}
          {!ended ? <View onLayout={(event) => {
            const { x, y, width, height } = event.nativeEvent.layout;
            if (Math.abs(x - button.x) > 1 || Math.abs(y - button.y) > 1 || Math.abs(width - button.w) > 1 || Math.abs(height - button.h) > 1) setButton({ x, y, w: width, h: height });
          }}>
            <SpringPressable accessibilityLabel="Mark as delivered" accessibilityRole="button" disabled={!idle} onPress={deliver} style={s.doneOrder}>
              <Text style={s.doneOrderText}>Mark as delivered</Text>
              <WiggleIcon color={colors.inverse} name="checkmark" size={18} />
            </SpringPressable>
          </View> : null}

          <Animated.View pointerEvents="none" style={box.w && !reduced ? washDrop(box, button, cel.wash) : [s.inboxWash, cel.washStyle]} />
          <Animated.View pointerEvents="none" accessibilityElementsHidden={idle} importantForAccessibility={idle ? 'no-hide-descendants' : 'auto'} style={[s.served, cel.servedStyle]}>
            <View style={s.servedMark}>{!idle ? <SuccessTick size={44} delay={140} /> : null}</View>
            <Animated.View style={cel.labelStyle}><Text accessibilityLiveRegion="polite" style={s.servedText}>Delivered</Text></Animated.View>
          </Animated.View>
        </View>
      </Animated.View>
    </Animated.View>
  </OrderCollapseNative>;
}

export function HostAmenityInbox({ requests, people, ended, onAdvance, onDeliver, onDelivered, failed }: {
  requests: AmenityRequest[] | null; people: Record<string, Person>; ended: boolean; failed?: boolean;
  onAdvance: (request: AmenityRequest, next: 'on_the_way') => void;
  /** Saves the delivery; resolves false (after telling the host) when it fails. */
  onDeliver: (request: AmenityRequest) => Promise<boolean>;
  /** The card has finished leaving: move the request to the delivered list. */
  onDelivered: (request: AmenityRequest) => void;
}) {
  // Rows that load after the page has landed crossfade in place rather than rising in.
  const pickEntering = useEnteringPicker();
  const reduced = useReducedMotion();
  const [showDone, setShowDone] = useState(false);
  useMinuteClock();
  // Requests mid "delivered" moment stay in the open list as they were tapped, even once the live
  // feed reports them delivered, until their card has collapsed away.
  const [leaving, setLeaving] = useState<Record<string, AmenityRequest>>({});
  const rows = requests ?? [];
  const open = [...rows.filter((request) => isOpenRequest(request) && !leaving[request.id]), ...Object.values(leaving)]
    .sort((a, b) => (a.status === b.status ? a.created_at.localeCompare(b.created_at) : a.status === 'requested' ? -1 : 1));
  const done = rows.filter((request) => request.status === 'delivered' && !leaving[request.id]);
  const pending = open.filter((request) => request.status === 'requested' && !leaving[request.id]).length;
  // Siblings follow the collapse frame by frame; a layout transition on top would make them lag behind it.
  const animating = Object.keys(leaving).length > 0;
  const layout = reduced || animating ? undefined : LinearTransition.springify().damping(20).stiffness(200);
  const forget = (id: string) => setLeaving((current) => { if (!current[id]) return current; const next = { ...current }; delete next[id]; return next; });
  const deliver = async (request: AmenityRequest) => {
    setLeaving((current) => ({ ...current, [request.id]: request }));
    const ok = await onDeliver(request).catch(() => false);
    if (!ok) forget(request.id);
    return ok;
  };
  const delivered = (request: AmenityRequest) => { onDelivered(request); forget(request.id); };
  return <View>
    <View style={s.head}>
      <Text accessibilityRole="header" style={s.title}>Amenity requests</Text>
      {pending ? <Reanimated.View entering={reduced ? undefined : FadeIn.springify()} style={[s.badge, s.badgeHot]}><View style={[s.badgeDot, { backgroundColor: colors.inverse }]} /><Text style={[s.badgeText, { color: colors.inverse }]}>{pending} new</Text></Reanimated.View> : null}
    </View>
    {requests === null ? <View style={[s.card, s.empty]}><ActivityIndicator color={colors.muted} /></View>
      : !open.length && !done.length ? <View style={[s.card, s.empty]}>
        <View style={s.emptyIcon}><Ionicons color={colors.ink} name="gift-outline" size={18} /></View>
        <Text style={[s.meta, s.flex]}>{failed ? 'Couldn’t load requests. Pull to refresh.' : 'Guests can ask for a towel, a charger or anything else. Requests land here and on your phone.'}</Text>
      </View>
        : <Reanimated.View layout={layout} style={s.inboxStack}>
          {open.map((request, index) => <Reanimated.View entering={pickEntering(reduced ? FadeIn.duration(150) : FadeInDown.springify().damping(18).stiffness(200).delay(Math.min(index, 4) * 40))} exiting={reduced || leaving[request.id] ? undefined : FadeOut.duration(160)} key={request.id} layout={layout}>
            <InboxCard ended={ended} onDeliver={() => deliver(request)} onDelivered={() => delivered(request)} onOnTheWay={() => onAdvance(request, 'on_the_way')} person={people[request.guest_id] ?? { name: 'A guest', avatar: null }} request={request} />
          </Reanimated.View>)}
          {done.length ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: showDone }} onPress={() => { selection(); setShowDone((value) => !value); }} style={[s.card, s.doneRow, s.inboxGap]}>
            <Ionicons color={GREEN} name="checkmark-circle" size={18} />
            <Text style={[s.meta, s.flex, { color: colors.ink }]}>{done.length} delivered</Text>
            <Ionicons color={colors.faint} name={showDone ? 'chevron-up' : 'chevron-down'} size={16} />
          </Pressable> : null}
          {showDone ? done.map((request) => <Reanimated.View entering={reduced ? undefined : FadeIn.duration(180)} key={request.id} layout={layout} style={[s.card, s.cardQuiet, s.doneItem, s.inboxGap]}>
            <ProfileAvatar name={(people[request.guest_id] ?? { name: 'Guest' }).name} size={24} uri={people[request.guest_id]?.avatar ?? null} />
            <Text numberOfLines={1} style={[s.meta, s.flex, { color: colors.ink }]}>{amenitySummary(request)}</Text>
            <Text style={s.meta}>{shortAgo(request.delivered_at ?? request.updated_at)}</Text>
          </Reanimated.View>) : null}
        </Reanimated.View>}
  </View>;
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  dim: { opacity: .45 },
  // Sheet
  chips: { marginTop: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, borderRadius: 20, borderWidth: 1, paddingLeft: 12, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 13 },
  chipTextOn: { color: colors.inverse, fontFamily: fonts.semibold },
  providedDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: GREEN },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  legendText: { color: colors.faint, fontFamily: fonts.regular, fontSize: 11 },
  label: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginTop: 20, marginBottom: 8 },
  input: { minHeight: 48, borderRadius: 14, backgroundColor: colors.surface, paddingHorizontal: 14, paddingVertical: 12, color: colors.ink, fontFamily: fonts.medium, fontSize: 15 },
  note: { minHeight: 84, textAlignVertical: 'top' },
  error: { color: '#B3261E', fontFamily: fonts.medium, fontSize: 12, textAlign: 'center' },
  send: { minHeight: 56, borderRadius: 28, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  sendInner: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sendDone: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  sendText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 15 },
  sendCount: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF26', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  sendCountText: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 12 },
  // Sections
  head: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16, letterSpacing: -.2 },
  badge: { minHeight: 24, borderRadius: 12, backgroundColor: colors.surface, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  badgeHot: { backgroundColor: colors.ink },
  badgeDot: { width: 7, height: 7, borderRadius: 4 },
  badgeText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  headButton: { minHeight: 36, borderRadius: 18, backgroundColor: colors.surface, paddingLeft: 10, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 4 },
  headButtonText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  stack: { gap: 8 },
  card: { borderRadius: 20, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, padding: 16, gap: 12 },
  cardHot: { borderColor: colors.ink, borderWidth: 1.5, boxShadow: '0 6px 18px rgba(17, 17, 15, 0.08)' },
  cardQuiet: { backgroundColor: colors.surface, borderColor: colors.surface },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  meta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18 },
  metaInline: { color: colors.faint, fontFamily: fonts.regular, fontSize: 12 },
  noteText: { color: colors.ink, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  cancel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 12, textDecorationLine: 'underline' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: { maxWidth: '100%', minHeight: 28, borderRadius: 14, backgroundColor: colors.surface, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 4 },
  pillText: { flexShrink: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 12 },
  advance: { minHeight: 32, borderRadius: 16, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 4 },
  advanceText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  // Host inbox: each open card carries its own gap (inside the collapse) so the gap closes with the card.
  inboxStack: { marginBottom: -ORDER_TICKET_GAP },
  inboxGap: { marginBottom: ORDER_TICKET_GAP },
  inboxCard: { overflow: 'hidden' },
  cardInked: { backgroundColor: colors.ink, borderColor: colors.ink, boxShadow: [] },
  // Matches the bar's "Mark as delivered" button on the order ticket (EventDetailsScreen doneOrder).
  doneOrder: { minHeight: 54, paddingVertical: 8, gap: 6, borderRadius: 18, backgroundColor: colors.ink, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  doneOrderText: { flexShrink: 1, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  inboxWash: { ...StyleSheet.absoluteFill, backgroundColor: colors.ink },
  served: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 8 },
  servedMark: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  servedText: { textAlign: 'center', color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 1.4 },
  empty: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 16 },
  emptyIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  doneItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  more: { minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  moreText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  // Status rail
  rail: { position: 'relative' },
  railTrack: { position: 'absolute', left: 8, right: 8, top: 6.5, height: 3, borderRadius: 2, backgroundColor: colors.line, overflow: 'hidden' },
  railFill: { height: 3, borderRadius: 2, backgroundColor: colors.ink },
  railSteps: { flexDirection: 'row' },
  railStep: { flex: 1, gap: 6 },
  railDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center' },
  railDotOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  railLabel: { color: colors.faint, fontFamily: fonts.medium, fontSize: 11 },
  railLabelOn: { color: colors.ink, fontFamily: fonts.semibold },
});
