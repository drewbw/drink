import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, { Easing, FadeIn, ZoomIn, interpolate, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors } from '../theme';

/** Long-press reactions on an event post: the post lifts, a bar of emoji springs out, and optional actions sit below. */
const QUICK_REACTIONS =['❤️', '👍', '👎', '😂', '😮', '😢'];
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
  });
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

const DESTRUCTIVE = '#D93A3A';

const x = StyleSheet.create({
  overlay: { zIndex: 50, elevation: 50 },
  unmeasured: { opacity: 0 },
  dim: { backgroundColor: '#11110F52' },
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
  actionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 18, paddingHorizontal: 16, height: 44 },
  actionText: { fontSize: 15.5, color: colors.ink },
  actionDestructive: { color: DESTRUCTIVE },
  actionLine: { height: StyleSheet.hairlineWidth, backgroundColor: '#D6D7DB' },
});
