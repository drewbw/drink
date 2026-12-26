import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture, usePinchGesture, useRotationGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import Reanimated, { useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { LIQUID, tapHaptic } from '../lib/liquid';
import { POLL_OPTION_MAX, POLL_QUESTION_MAX, pollReady, type MomentPoll, type MomentPollDraft, type PollStyle } from '../lib/momentPolls';
import { useReducedMotion } from '../lib/motionPreferences';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';
import { ProfileAvatar } from './ProfileAvatar';
import { SheetGrip, SmoothModal } from './SmoothModal';

/**
 * Poll themes: a clean card (white, or dark) with one accent for the choice circles and result bars. The keys are
 * the ones stored with each poll.
 */
export const POLL_STYLES: Record<PollStyle, { label: string; card: string; text: string; muted: string; track: string; ring: string; accent: string; line: string; gradient: [string, string, string] }> = {
  lime: { label: 'Green', card: '#FFFFFF', text: '#111B21', muted: '#667781', track: '#E9EDEF', ring: '#C4CDD2', accent: '#1DAA61', line: '#E9EDEF', gradient: ['#00B37A', '#3CC96A', '#A6E84B'] },
  ocean: { label: 'Blue', card: '#FFFFFF', text: '#111B21', muted: '#667781', track: '#E9EDEF', ring: '#C4CDD2', accent: '#0A84FF', line: '#E9EDEF', gradient: ['#5B3CF5', '#3D7BFF', '#28C8F0'] },
  sunset: { label: 'Coral', card: '#FFFFFF', text: '#111B21', muted: '#667781', track: '#E9EDEF', ring: '#C4CDD2', accent: '#FF5A3C', line: '#E9EDEF', gradient: ['#FF3C83', '#FF7A45', '#FFC24B'] },
  mono: { label: 'Dark', card: '#1F2C34', text: '#E9EDEF', muted: '#8696A0', track: '#2E3E48', ring: '#54656F', accent: '#21C063', line: '#2E3E48', gradient: ['#0B3D2E', '#14634A', '#21C063'] },
};
const STYLE_ORDER: PollStyle[] = ['lime', 'ocean', 'sunset', 'mono'];
const themeOf = (style: PollStyle | undefined) => POLL_STYLES[style ?? 'lime'] ?? POLL_STYLES.lime;
type Palette = (typeof POLL_STYLES)[PollStyle] & { onAccent: string };
/** The colours a card is drawn with: the theme's own, or (gradient on) white on the theme's gradient. */
function paletteOf(style: PollStyle | undefined, gradient: boolean): Palette {
  const base = themeOf(style);
  if (!gradient) return { ...base, onAccent: '#FFFFFF' };
  return { ...base, text: '#FFFFFF', muted: '#FFFFFFD9', ring: '#FFFFFFA6', track: '#FFFFFF40', accent: '#FFFFFF', line: '#FFFFFF4D', onAccent: base.gradient[1] };
}
/** The card's surface: flat, or one smooth gradient across the whole card. */
function CardSurface({ style, gradient }: { style: PollStyle | undefined; gradient: boolean }) {
  if (!gradient) return null;
  return <LinearGradient colors={themeOf(style).gradient} end={{ x: 1, y: 1 }} pointerEvents="none" start={{ x: 0, y: 0 }} style={s.surface} />;
}

/** Sticker width before any pinch: big enough to read and tap, small enough to leave the photo showing. */
export const pollStickerWidth = (screenWidth: number) => Math.round(Math.min(280, screenWidth * .72));

type StickerProps = {
  question: string;
  options: string[];
  style: PollStyle;
  width: number;
  /** Results per option, or null while you haven't voted. Voters can tap another option to change their vote. */
  counts?: number[] | null;
  myVote?: number | null;
  total?: number;
  onVote?: (choice: number) => void;
  /** The poster's own poll: its footer opens who voted. */
  onOpenVoters?: () => void;
  /** The bold gradient band behind the question. */
  gradient?: boolean;
};

/** The question and "Select one". */
function PollHeader({ theme, children }: { theme: Palette; gradient?: boolean; children: (ink: string, muted: string) => React.ReactNode }) {
  return <>{children(theme.text, theme.muted)}</>;
}

/**
 * The poll card: question, "Select one", then each option with a choice circle; once you've voted (or on your own
 * poll) a thin bar fills under each option with its count, and the footer shows the votes.
 */
export function PollSticker({ question, options, style, width, counts, myVote, total, onVote, onOpenVoters, gradient = false }: StickerProps) {
  const theme = paletteOf(style, gradient);
  const showing = Array.isArray(counts);
  const most = showing ? Math.max(1, ...counts!) : 1;
  const sum = showing ? counts!.reduce((a, b) => a + b, 0) : 0;
  return <View style={[s.card, { width, backgroundColor: gradient ? theme.gradient[1] : theme.card }]}>
    <CardSurface gradient={gradient} style={style} />
    <PollHeader gradient={gradient} theme={theme}>{(ink, muted) => <>
      <Text style={[s.question, { color: ink }]}>{question || 'Ask a question'}</Text>
      <View style={s.meta}>
        <Ionicons color={muted} name="checkmark-done" size={14} />
        <Text style={[s.metaText, { color: muted }]}>Select one</Text>
      </View>
    </>}</PollHeader>
    <View style={s.options}>
      {options.map((option, index) => <PollOption
        chosen={myVote === index} count={showing ? counts![index] : null} delay={index * 60} disabled={!onVote}
        key={index} label={option || `Option ${index + 1}`} onPress={() => { if (myVote === index) return; tapHaptic(); onVote?.(index); }}
        share={showing ? counts![index] / most : null} theme={theme}
      />)}
    </View>
    {onOpenVoters || onVote || showing ? <View style={[s.footer, { borderTopColor: theme.line }]}>
      {onOpenVoters ? <Pressable accessibilityRole="button" hitSlop={6} onPress={onOpenVoters} style={s.footerTap}>
        <Text style={[s.footerText, { color: theme.accent }]}>View votes{sum ? ` · ${sum}` : ''}</Text>
      </Pressable> : <Text style={[s.footerText, { color: showing ? theme.muted : theme.accent }]}>
        {showing ? `${total ?? sum} ${(total ?? sum) === 1 ? 'vote' : 'votes'}${onVote && myVote != null ? ' · tap to change' : ''}` : 'Tap to vote'}
      </Text>}
    </View> : <View style={s.endSpace} />}
  </View>;
}

function PollOption({ label, share, count, chosen, disabled, onPress, theme, delay }: {
  label: string; share: number | null; count: number | null; chosen: boolean; disabled: boolean; onPress: () => void;
  theme: Palette; delay: number;
}) {
  const reduced = useReducedMotion();
  const fill = useSharedValue(0);
  const tick = useSharedValue(chosen ? 1 : 0);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (share == null) { fill.value = 0; return; }
    fill.value = reduced ? share : withDelay(delay, withSpring(share, LIQUID.settle));
  }, [delay, fill, reduced, share]);
  useEffect(() => { tick.value = reduced ? (chosen ? 1 : 0) : withSpring(chosen ? 1 : 0, LIQUID.boop); }, [chosen, reduced, tick]);
  const fillStyle = useAnimatedStyle(() => ({ width: Math.max(0, fill.value) * width }));
  const dotStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, tick.value), transform: [{ scale: tick.value }] }));
  return <Pressable
    accessibilityLabel={count == null ? label : `${label}, ${count} ${count === 1 ? 'vote' : 'votes'}${chosen ? ', your vote' : ''}`}
    accessibilityRole="radio" accessibilityState={{ checked: chosen, disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.option, pressed && !disabled && s.optionPressed]}
  >
    <View style={s.optionRow}>
      <View style={[s.ring, { borderColor: chosen ? theme.accent : theme.ring }]}>
        <Reanimated.View style={[s.ringFill, { backgroundColor: theme.accent }, dotStyle]}>
          <Ionicons color={theme.onAccent} name="checkmark" size={13} />
        </Reanimated.View>
      </View>
      <Text numberOfLines={2} style={[s.optionText, { color: theme.text }]}>{label}</Text>
      {count != null ? <Text style={[s.count, { color: theme.muted }]}>{count}</Text> : null}
    </View>
    {share != null ? <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={[s.track, { backgroundColor: theme.track }]}>
      <Reanimated.View style={[s.trackFill, { backgroundColor: theme.accent }, fillStyle]} />
    </View> : null}
  </Pressable>;
}

// ---- The editor --------------------------------------------------------------------------------------------

/**
 * Making (or editing) a poll: the card itself, with the question and options typed straight in (empty, with
 * placeholders), up to four options, and a row of themes. Over a dim of the photo (no blur).
 */
export function PollEditor({ initial, onDone, onRemove, onCancel }: {
  initial: MomentPollDraft | null; onDone: (poll: MomentPollDraft) => void; onRemove?: () => void; onCancel: () => void;
}) {
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [question, setQuestion] = useState(initial?.question ?? '');
  const [options, setOptions] = useState<string[]>(initial?.options?.length ? initial.options : ['', '']);
  const [style, setStyle] = useState<PollStyle>(initial?.style && POLL_STYLES[initial.style] ? initial.style : 'lime');
  const [gradient, setGradient] = useState(initial?.gradient ?? false);
  const theme = paletteOf(style, gradient);
  const width = pollStickerWidth(screenWidth);
  const ready = pollReady({ question, options });
  const appear = useSharedValue(reduced ? 1 : 0);
  useEffect(() => { appear.value = reduced ? 1 : withSpring(1, LIQUID.popup); }, [appear, reduced]);
  const cardStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, appear.value * 1.5), transform: [{ scale: .92 + appear.value * .08 }] }));
  const setOption = (index: number, value: string) => setOptions((list) => list.map((item, i) => i === index ? value : item));
  const done = () => {
    if (!ready) return;
    onDone({
      question: question.trim(), options: options.map((o) => o.trim()).filter(Boolean), style, gradient,
      x: initial?.x ?? .5, y: initial?.y ?? .42, scale: initial?.scale ?? 1, rotation: initial?.rotation ?? 0,
    });
  };

  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.editor}>
    <Pressable accessibilityLabel="Cancel poll" onPress={onCancel} style={StyleSheet.absoluteFill} />
    <View pointerEvents="box-none" style={[s.editorTop, { paddingTop: insets.top + 10 }]}>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={onRemove ?? onCancel} style={s.editorText}>
        <Text style={s.editorTextLabel}>{onRemove ? 'Remove' : 'Cancel'}</Text>
      </Pressable>
      <Text style={s.editorTitle}>Poll</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !ready }} disabled={!ready} onPress={done} style={[s.done, !ready && s.doneOff]}>
        <Text style={s.doneText}>Done</Text>
      </Pressable>
    </View>

    <View pointerEvents="box-none" style={s.editorCenter}>
      <Reanimated.View style={[s.card, { width, backgroundColor: gradient ? theme.gradient[1] : theme.card }, cardStyle]}>
        <CardSurface gradient={gradient} style={style} />
        <PollHeader gradient={gradient} theme={theme}>{(ink, muted) => <>
          <TextInput
            accessibilityLabel="Poll question" autoFocus={!initial} maxLength={POLL_QUESTION_MAX} multiline onChangeText={setQuestion}
            placeholder="Ask a question" placeholderTextColor={muted} selectionColor={gradient ? '#FFFFFF' : theme.accent} style={[s.question, s.input, { color: ink }]}
            submitBehavior="blurAndSubmit" value={question}
          />
          <View style={s.meta}>
            <Ionicons color={muted} name="checkmark-done" size={14} />
            <Text style={[s.metaText, { color: muted }]}>Select one</Text>
          </View>
        </>}</PollHeader>
        <View style={s.options}>
          {options.map((option, index) => <View key={index} style={[s.option, s.optionRow, s.editRow, { borderBottomColor: theme.line }]}>
            <View style={[s.ring, { borderColor: theme.ring }]} />
            <TextInput
              accessibilityLabel={`Option ${index + 1}`} maxLength={POLL_OPTION_MAX} onChangeText={(value) => setOption(index, value)}
              placeholder={`Option ${index + 1}`} placeholderTextColor={theme.muted} selectionColor={theme.accent}
              style={[s.optionText, s.input, { color: theme.text }]} value={option}
            />
            {options.length > 2 ? <Pressable accessibilityLabel={`Remove option ${index + 1}`} accessibilityRole="button" hitSlop={8} onPress={() => setOptions((list) => list.filter((_, i) => i !== index))}>
              <Ionicons color={theme.muted} name="close" size={18} />
            </Pressable> : null}
          </View>)}
          {options.length < 4 ? <Pressable accessibilityRole="button" onPress={() => setOptions((list) => [...list, ''])} style={[s.option, s.optionRow]}>
            <Ionicons color={theme.accent} name="add" size={20} style={s.addIcon} />
            <Text style={[s.optionText, { color: theme.accent, fontFamily: fonts.semibold }]}>Add option</Text>
          </Pressable> : null}
        </View>
      </Reanimated.View>
    </View>

    <View pointerEvents="box-none" style={[s.swatches, { paddingBottom: Math.max(insets.bottom, 12) + 14 }]}>
      {STYLE_ORDER.map((key) => <Pressable accessibilityLabel={`${POLL_STYLES[key].label} theme`} accessibilityRole="radio" accessibilityState={{ checked: style === key }} key={key} onPress={() => setStyle(key)} style={[s.swatchRing, style === key && s.swatchRingOn]}>
        {gradient ? <LinearGradient colors={POLL_STYLES[key].gradient} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={s.swatch} />
          : <View style={[s.swatch, { backgroundColor: POLL_STYLES[key].card }]}><View style={[s.swatchDot, { backgroundColor: POLL_STYLES[key].accent }]} /></View>}
      </Pressable>)}
      <View style={s.swatchDivider} />
      <Pressable accessibilityLabel="Gradient" accessibilityRole="switch" accessibilityState={{ checked: gradient }} onPress={() => setGradient((on) => !on)} style={[s.gradientToggle, gradient && s.gradientToggleOn]}>
        <LinearGradient colors={theme.gradient} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={s.gradientChip} />
        <Text style={[s.gradientText, gradient && s.gradientTextOn]}>Gradient</Text>
      </Pressable>
    </View>
  </KeyboardAvoidingView>;
}

// ---- On the draft: drag, pinch, twist, bin ----------------------------------------------------------------

const SNAP_ANGLE = .07; // ~4 degrees: close enough to level snaps straight
const SNAP_CENTER = .025;
const BIN_SIZE = 58;

export type StickerTransform = { x: number; y: number; scale: number; rotation: number };

/**
 * Anything placed on the draft photo (the poll, emoji, time, text, labels). One finger drags it; two fingers
 * pinch to resize and twist to rotate, all at once. It snaps level and to the centre line (a guide shows), and
 * dropping it on the bin that appears at the bottom while you drag removes it. A tap calls `onTap`.
 */
export function TransformLayer({ transform, box, onChange, onTap, onRemove, onDragging, label, hint, minScale = .5, maxScale = 2, children }: {
  transform: StickerTransform; box: { top: number; left: number; width: number; height: number };
  onChange: (next: StickerTransform) => void; onTap?: () => void; onRemove: () => void; onDragging: (dragging: boolean) => void;
  label: string; hint: string; minScale?: number; maxScale?: number; children: React.ReactNode;
}) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const x = useSharedValue(transform.x);
  const y = useSharedValue(transform.y);
  const scale = useSharedValue(transform.scale);
  const rotation = useSharedValue(transform.rotation);
  const start = useSharedValue(transform);
  const moved = useSharedValue(0);
  const active = useSharedValue(0);
  const overBin = useSharedValue(0);
  const snappedCenter = useSharedValue(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const binX = screenWidth / 2;
  const binY = screenHeight - Math.max(insets.bottom, 12) - 60;

  useEffect(() => {
    if (active.value) return;
    x.value = transform.x; y.value = transform.y; scale.value = transform.scale; rotation.value = transform.rotation;
  }, [active, rotation, scale, transform.rotation, transform.scale, transform.x, transform.y, x, y]);

  const finish = (removing: boolean, tapped: boolean, next: StickerTransform) => {
    onDragging(false);
    if (removing) { onRemove(); return; }
    if (tapped) { onTap?.(); return; }
    onChange(next);
  };
  const begin = () => {
    'worklet';
    if (active.value === 0) {
      start.value = { x: x.value, y: y.value, scale: scale.value, rotation: rotation.value };
      moved.value = 0;
      scheduleOnRN(onDragging, true);
    }
    active.value += 1;
  };
  const end = () => {
    'worklet';
    active.value = Math.max(0, active.value - 1);
    if (active.value > 0) return;
    const removing = overBin.value > .5;
    overBin.value = withTiming(0, { duration: 160 });
    const level = Math.abs(rotation.value) < SNAP_ANGLE;
    if (level) rotation.value = withSpring(0, LIQUID.settle);
    scheduleOnRN(finish, removing, moved.value < 8, { x: x.value, y: y.value, scale: scale.value, rotation: level ? 0 : rotation.value });
  };

  const pan = usePanGesture({
    minDistance: 0, maxPointers: 2,
    onActivate: () => { begin(); },
    onUpdate: (event) => {
      moved.value = Math.max(moved.value, Math.abs(event.translationX) + Math.abs(event.translationY));
      let nextX = Math.min(1, Math.max(0, start.value.x + event.translationX / Math.max(1, box.width)));
      const nearCenter = Math.abs(nextX - .5) < SNAP_CENTER;
      if (nearCenter) nextX = .5;
      snappedCenter.value = nearCenter;
      x.value = nextX;
      y.value = Math.min(1, Math.max(0, start.value.y + event.translationY / Math.max(1, box.height)));
      const near = Math.hypot(event.absoluteX - binX, event.absoluteY - binY) < 70 ? 1 : 0;
      if (near !== Math.round(overBin.value)) overBin.value = withSpring(near, LIQUID.thumb);
    },
    onDeactivate: () => { end(); },
  });
  const pinch = usePinchGesture({
    onActivate: () => { begin(); },
    onUpdate: (event) => { moved.value = 99; scale.value = Math.min(maxScale, Math.max(minScale, start.value.scale * event.scale)); },
    onDeactivate: () => { end(); },
  });
  const rotate = useRotationGesture({
    onActivate: () => { begin(); },
    onUpdate: (event) => {
      moved.value = 99;
      let next = start.value.rotation + event.rotation;
      next = Math.atan2(Math.sin(next), Math.cos(next));
      rotation.value = Math.abs(next) < SNAP_ANGLE ? 0 : next;
    },
    onDeactivate: () => { end(); },
  });
  const gesture = useSimultaneousGestures(pan, pinch, rotate);

  const place = useAnimatedStyle(() => {
    const cx = box.left + x.value * box.width;
    const cy = box.top + y.value * box.height;
    const shrink = 1 - overBin.value * .55;
    return {
      opacity: size.width ? 1 - overBin.value * .35 : 0,
      transform: [{ translateX: cx - size.width / 2 }, { translateY: cy - size.height / 2 }, { rotate: `${rotation.value}rad` }, { scale: scale.value * shrink * (active.value ? 1.02 : 1) }],
    };
  });
  const guide = useAnimatedStyle(() => ({ opacity: active.value && snappedCenter.value ? withTiming(1, { duration: 90 }) : withTiming(0, { duration: 160 }) }));
  const bin = useAnimatedStyle(() => ({
    opacity: active.value ? withTiming(1, { duration: 140 }) : withTiming(0, { duration: 140 }),
    transform: [{ scale: (active.value ? 1 : .6) + overBin.value * .25 }],
    backgroundColor: overBin.value > .5 ? '#FF3B30' : '#00000066',
  }));

  return <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
    <Reanimated.View pointerEvents="none" style={[s.guide, { left: box.left + box.width / 2 - .5, top: box.top, height: box.height }, guide]} />
    <GestureDetector gesture={gesture}>
      <Reanimated.View accessibilityHint={hint} accessibilityLabel={label} accessibilityRole="button" collapsable={false}
        onLayout={(event) => { const { width, height } = event.nativeEvent.layout; setSize((was) => was.width === width && was.height === height ? was : { width, height }); }}
        style={[s.placed, place]}>
        <View pointerEvents="none">{children}</View>
      </Reanimated.View>
    </GestureDetector>
    <Reanimated.View pointerEvents="none" style={[s.bin, { left: binX - BIN_SIZE / 2, top: binY - BIN_SIZE / 2 }, bin]}>
      <Ionicons color="#FFFFFF" name="trash-outline" size={24} />
    </Reanimated.View>
  </View>;
}

/**
 * The one gesture surface for everything placed on a draft (stickers and the poll). They must share it: a gesture
 * root covering the screen takes every touch for its own stickers, so separate roots left only the top one movable.
 */
export function StickerStage({ children }: { children: React.ReactNode }) {
  return <GestureHandlerRootView pointerEvents="box-none" style={StyleSheet.absoluteFill}>{children}</GestureHandlerRootView>;
}

/** The poll on the draft photo: drag, pinch, twist, bin; a tap opens it to edit. */
export function DraftPollLayer({ poll, box, onChange, onEdit, onRemove, onDragging }: {
  poll: MomentPollDraft; box: { top: number; left: number; width: number; height: number };
  onChange: (patch: Pick<MomentPollDraft, 'x' | 'y' | 'scale' | 'rotation'>) => void; onEdit: () => void; onRemove: () => void; onDragging: (dragging: boolean) => void;
}) {
  const { width: screenWidth } = useWindowDimensions();
  return <TransformLayer
    box={box} hint="Drag to move. Pinch to resize and twist to rotate with two fingers. Tap to edit." label={`Poll: ${poll.question}`} minScale={.3}
    onChange={onChange} onDragging={onDragging} onRemove={onRemove} onTap={onEdit}
    transform={{ x: poll.x, y: poll.y, scale: poll.scale ?? 1, rotation: poll.rotation ?? 0 }}
  >
    <PollSticker gradient={poll.gradient ?? false} options={poll.options} question={poll.question} style={poll.style} width={pollStickerWidth(screenWidth)} />
  </TransformLayer>;
}

// ---- In the feed ------------------------------------------------------------------------------------------

/** A published poll, placed on its moment exactly as the poster left it. `frame` is the media's box on the card. */
export function FeedPollLayer({ poll, frame, onVote, onOpenVoters }: {
  poll: MomentPoll; frame: { top: number; bottom: number }; onVote: (choice: number) => void; onOpenVoters: () => void;
}) {
  const { width: screenWidth } = useWindowDimensions();
  const width = pollStickerWidth(screenWidth);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const [height, setHeight] = useState(220);
  const cx = box ? poll.x * box.width : 0;
  const cy = box ? poll.y * box.height : 0;
  return <View onLayout={(event) => setBox({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })} pointerEvents="box-none" style={[s.feedLayer, frame]}>
    {box ? <View
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      style={{ position: 'absolute', left: cx - width / 2, top: cy - height / 2, transform: [{ rotate: `${poll.rotation ?? 0}rad` }, { scale: poll.scale ?? 1 }] }}
    >
      <PollSticker
        counts={poll.counts} gradient={poll.gradient ?? false} myVote={poll.my_vote} onOpenVoters={poll.mine ? onOpenVoters : undefined} onVote={poll.mine ? undefined : onVote}
        options={poll.options} question={poll.question} style={poll.style} total={poll.counts ? poll.total : undefined} width={width}
      />
    </View> : null}
  </View>;
}

/** Who voted for what, for the poster: each option with its voters underneath. */
export function PollVotersSheet({ poll, onClose }: { poll: MomentPoll | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const theme = themeOf(poll?.style);
  return <SmoothModal motion="sheet" onRequestClose={onClose} scrimColor={colors.scrim} statusBarTranslucent visible={Boolean(poll)}>
    <View style={s.sheetHost}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={StyleSheet.absoluteFill} />
      {poll ? <View accessibilityViewIsModal style={[s.sheet, { marginBottom: sheetGap(insets.bottom), maxHeight: screenHeight * .78 }]}>
        <SheetGrip style={s.sheetGrip} />
        <Text accessibilityRole="header" style={s.sheetTitle}>{poll.question}</Text>
        <Text style={s.sheetSub}>{poll.total} {poll.total === 1 ? 'vote' : 'votes'}</Text>
        <ScrollView contentContainerStyle={s.sheetList}>
          {poll.options.map((option, index) => {
            const voters = (poll.voters ?? []).filter((voter) => voter.choice === index);
            const count = poll.counts?.[index] ?? voters.length;
            return <View key={index} style={s.sheetGroup}>
              <View style={s.sheetGroupHead}>
                <Text numberOfLines={1} style={s.sheetOption}>{option}</Text>
                <Text style={[s.sheetCount, { color: theme.accent }]}>{count} {count === 1 ? 'vote' : 'votes'}</Text>
              </View>
              {voters.length ? voters.map((voter) => <View key={voter.id} style={s.sheetVoter}>
                <ProfileAvatar name={voter.name} round size={34} uri={voter.avatar_url} />
                <Text numberOfLines={1} style={s.sheetVoterName}>{voter.name}</Text>
              </View>) : <Text style={s.sheetNone}>No votes</Text>}
            </View>;
          })}
        </ScrollView>
      </View> : null}
    </View>
  </SmoothModal>;
}

const s = StyleSheet.create({
  card: { borderRadius: 18, paddingTop: 14, paddingHorizontal: 14, shadowColor: '#000', shadowOpacity: .22, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
  surface: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 18 },
  endSpace: { height: 8 },
  question: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 21, letterSpacing: -.2 },
  input: { padding: 0, margin: 0 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  metaText: { fontFamily: fonts.regular, fontSize: 12 },
  options: { marginTop: 8 },
  option: { paddingVertical: 9 },
  optionPressed: { opacity: .6 },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  editRow: { borderBottomWidth: StyleSheet.hairlineWidth },
  ring: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  ringFill: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  optionText: { flex: 1, fontFamily: fonts.regular, fontSize: 15, lineHeight: 20 },
  count: { fontFamily: fonts.medium, fontSize: 13, fontVariant: ['tabular-nums'] },
  addIcon: { width: 22, textAlign: 'center' },
  track: { height: 5, borderRadius: 3, marginTop: 7, marginLeft: 32, overflow: 'hidden' },
  trackFill: { height: 5, borderRadius: 3 },
  footer: { marginTop: 4, borderTopWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', minHeight: 42 },
  footerTap: { alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', minHeight: 42 },
  footerText: { fontFamily: fonts.semibold, fontSize: 14 },
  editor: { ...StyleSheet.absoluteFill, zIndex: 40, elevation: 40, backgroundColor: '#000000B3' },
  editorTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 },
  editorText: { minWidth: 72, height: 40, justifyContent: 'center' },
  editorTextLabel: { color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 15 },
  editorTitle: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 16 },
  done: { minWidth: 72, height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  doneOff: { opacity: .35 },
  doneText: { color: '#111B21', fontFamily: fonts.semibold, fontSize: 15 },
  editorCenter: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  swatches: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12 },
  swatchRing: { width: 42, height: 42, borderRadius: 21, padding: 3, borderWidth: 2, borderColor: '#00000000' },
  swatchRingOn: { borderColor: '#FFFFFF' },
  swatch: { flex: 1, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  swatchDot: { width: 14, height: 14, borderRadius: 7 },
  swatchDivider: { width: 1, height: 26, alignSelf: 'center', backgroundColor: '#FFFFFF40' },
  gradientToggle: { height: 42, borderRadius: 21, paddingLeft: 6, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 2, borderColor: '#FFFFFF40' },
  gradientToggleOn: { borderColor: '#FFFFFF', backgroundColor: '#FFFFFF1F' },
  gradientChip: { width: 26, height: 26, borderRadius: 13 },
  gradientText: { color: '#FFFFFFB3', fontFamily: fonts.semibold, fontSize: 13 },
  gradientTextOn: { color: '#FFFFFF' },
  placed: { position: 'absolute', left: 0, top: 0 },
  guide: { position: 'absolute', width: 1, backgroundColor: '#FFFFFFB3' },
  bin: { position: 'absolute', width: BIN_SIZE, height: BIN_SIZE, borderRadius: BIN_SIZE / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#FFFFFF66' },
  feedLayer: { position: 'absolute', left: 0, right: 0, zIndex: 6, elevation: 6 },
  sheetHost: FLOATING_HOST,
  sheet: { ...FLOATING_SHEET, paddingHorizontal: 22, paddingTop: 10, paddingBottom: 20, backgroundColor: colors.canvas },
  sheetGrip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 18 },
  sheetTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 20, letterSpacing: -.4 },
  sheetSub: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, marginTop: 4 },
  sheetList: { paddingTop: 16, paddingBottom: 6, gap: 18 },
  sheetGroup: { gap: 10 },
  sheetGroupHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sheetOption: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 15 },
  sheetCount: { fontFamily: fonts.semibold, fontSize: 13 },
  sheetVoter: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sheetVoterName: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 15 },
  sheetNone: { color: colors.faint, fontFamily: fonts.regular, fontSize: 13 },
});
