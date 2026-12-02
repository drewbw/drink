import { useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Reanimated, { cancelAnimation, Easing, useAnimatedReaction, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { MODAL_ENTER_CURVE, POPUP_ENTER, POPUP_EXIT, POPUP_NUDGE, POPUP_SPRING, POPUP_SQUASH, PopupMotionContext, REDUCED_FADE, SHEET_DISMISS_DISTANCE, SHEET_DISMISS_VELOCITY, SHEET_DRAG_SLOP, SHEET_ENTER_CURVE, SHEET_EXIT, SHEET_EXIT_CURVE, SHEET_FIRST_FRAME_DELAY, SHEET_FLING, SHEET_FLING_MAX_VELOCITY, SHEET_GRIP, SHEET_SETTLE, SHEET_SNAP_BACK, SHEET_SPRING, SheetMotionContext } from '../lib/modalTransition';

const FrameProbe = typeof process !== 'undefined' && process.env.EXPO_PUBLIC_MOTION_AUDIT === '1' ? (require('./ModalFrameProbe') as typeof import('./ModalFrameProbe')).ModalFrameProbe : null;

/**
 * Below this progress a closing surface counts as gone (sheet off screen, scrim and pop-up under ~2% of their
 * opacity), so the modal unmounts there instead of waiting out the curve's invisible tail: an Android modal window
 * swallows every touch while it is up.
 */
const GONE_AT = .03;

/** The settle swell: eases up from rest to `peak`, then springs back. Velocity-continuous at both ends. */
function settleSwell(peak: number) {
  'worklet';
  return withSequence(withTiming(peak, { duration: SHEET_SETTLE.rise, easing: Easing.inOut(Easing.quad) }), withSpring(0, SHEET_SETTLE.spring));
}

/**
 * Compute each display frame on the UI thread, rather than playing a 60 Hz frame table.
 * Sheets: one value (progress) drives the travel. The surface is translateY on a critically damped spring (so it
 * never lifts off the bottom edge), the scrim is that value linearly, and the liquid landing is a separate,
 * velocity-continuous swell anchored at the bottom edge. A drag writes progress from a UI-thread pan, so nothing waits
 * on JS mid-gesture. A dismissing release runs one spring off the bottom carrying the finger's speed; the close that
 * follows does not restart it.
 * Exits: touches stop reaching the content the moment the exit starts, and the modal unmounts on the frame it ends.
 * Pop-ups: opacity and backdrop are progress; scale and a small drift run on the same spring on the way in, and
 * the scale alone eases down on the way out.
 */
export function ModalMotionNative({ visible, showToken, reduced, distance, popup, screen = false, openDuration, closeDuration, background, dragToDismiss = false, onDragDismiss, onEntered, onExited, children }: {
  visible: boolean; showToken: number; reduced: boolean; distance: number; popup: boolean; screen?: boolean; openDuration: number; closeDuration: number; background: string;
  dragToDismiss?: boolean; onDragDismiss?: () => void;
  onEntered?: () => void; onExited: () => void; children: ReactNode;
}) {
  const progress = useSharedValue(0);
  const popScale = useSharedValue(1), popLift = useSharedValue(0), nudge = useSharedValue(0);
  const settle = useSharedValue(0), grip = useSharedValue(0);
  const generation = useRef(0);
  const openingToken = useRef(0);
  const springy = !reduced && !screen;
  const swells = springy && !popup;
  const pose = popup && !reduced;
  // A dismissing drag has already sent the sheet off on its own spring.
  const flinging = useRef(false);
  // Set on the UI thread for the duration of a close, so the close can end the frame the surface is gone.
  const closing = useSharedValue(false);
  // Which close the GONE_AT watch belongs to: a watch queued by a close that was reopened (or replaced) since is stale.
  const closingEpoch = useSharedValue(0);
  const entering = useRef(false);
  const enteredRef = useRef<() => void>(() => undefined);
  const exitRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    const epoch = ++generation.current;
    if (!showToken) { openingToken.current = 0; if (!visible) onExited(); return; }
    const finish = () => { if (generation.current === epoch) onExited(); };
    const entered = () => { if (generation.current === epoch) { entering.current = false; onEntered?.(); } };
    enteredRef.current = entered; exitRef.current = finish;
    if (visible) {
      flinging.current = false; closing.value = false;
      cancelAnimation(progress);
      const fresh = openingToken.current !== showToken;
      const delay = fresh && !popup && !reduced ? SHEET_FIRST_FRAME_DELAY : 0;
      openingToken.current = showToken;
      entering.current = true;
      if (pose) {
        // Reopened mid-exit: carry on from the current pose, so there is no jump.
        cancelAnimation(popScale); cancelAnimation(popLift);
        if (fresh) { popScale.value = POPUP_ENTER.scale; popLift.value = distance; }
        popScale.value = withSpring(1, POPUP_SPRING);
        popLift.value = withSpring(0, POPUP_SPRING);
      }
      const done = (finished?: boolean) => { 'worklet'; if (finished) scheduleOnRN(entered); };
      const movement = springy
        ? withSpring(1, popup ? POPUP_SPRING : SHEET_SPRING, done)
        : withTiming(1, { duration: reduced ? REDUCED_FADE : openDuration, easing: popup ? Easing.bezier(...MODAL_ENTER_CURVE) : Easing.bezier(...SHEET_ENTER_CURVE) }, done);
      progress.value = delay ? withDelay(delay, movement) : movement;
      if (swells) { cancelAnimation(settle); settle.value = withDelay(delay + SHEET_SETTLE.delay, settleSwell(1)); }
    } else {
      entering.current = false;
      // Still on its way off on the fling spring: let that spring finish (it calls exitRef) rather than restart it.
      if (flinging.current) { cancelAnimation(settle); settle.value = withTiming(0, { duration: 120 }); return () => { generation.current++; }; }
      cancelAnimation(progress);
      closingEpoch.value = epoch;
      closing.value = true;
      // The modal is unmounted from this callback, or from the GONE_AT watch below, whichever comes first.
      const gone = (finished?: boolean) => { 'worklet'; if (finished) scheduleOnRN(finish); };
      if (pose) {
        // Inhale, then shrink and fall away; the fade leads the scale by a hair.
        cancelAnimation(popScale); cancelAnimation(popLift);
        const { inhale, shrink, fade } = POPUP_EXIT;
        popScale.value = withSequence(
          withTiming(Math.max(popScale.value, inhale.scale), { duration: inhale.duration, easing: Easing.out(Easing.quad) }),
          withTiming(shrink.scale, { duration: shrink.duration, easing: Easing.bezier(...shrink.curve) }),
        );
        popLift.value = withDelay(inhale.duration, withTiming(POPUP_EXIT.drift, { duration: shrink.duration, easing: Easing.bezier(...shrink.curve) }));
        progress.value = withDelay(fade.delay, withTiming(0, { duration: fade.duration, easing: Easing.bezier(...fade.curve) }, gone));
      } else if (swells) {
        // A small lift, then a soft glide off the bottom; the scrim is the same value.
        cancelAnimation(settle);
        settle.value = withSequence(
          withTiming(Math.max(settle.value, SHEET_EXIT.lift.swell), { duration: SHEET_EXIT.lift.duration, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: SHEET_EXIT.relax, easing: Easing.inOut(Easing.quad) }),
        );
        progress.value = withDelay(SHEET_EXIT.delay, withTiming(0, { duration: SHEET_EXIT.glide.duration, easing: Easing.bezier(...SHEET_EXIT.glide.curve) }, gone));
      } else {
        if (!popup) { cancelAnimation(settle); settle.value = 0; }
        progress.value = withTiming(0, { duration: reduced ? REDUCED_FADE : closeDuration, easing: Easing.bezier(...SHEET_EXIT_CURVE) }, gone);
      }
    }
    return () => { generation.current++; if (!flinging.current) cancelAnimation(progress); };
  }, [visible, showToken, reduced, progress, closing, closingEpoch, popScale, popLift, settle, distance, openDuration, closeDuration, popup, pose, springy, swells, onEntered, onExited]);

  // Drag-to-dismiss (sheets). A UI-thread pan that claims only clearly downward moves past the native scroll slop;
  // a scroll view that starts scrolling first cancels it, so lists inside a sheet keep scrolling.
  const live = useRef({ visible, onDragDismiss });
  live.current = { visible, onDragDismiss };
  const accepting = useSharedValue(visible);
  useEffect(() => { accepting.value = visible; }, [accepting, visible]);
  const grabbedAt = useSharedValue(1);
  // JS-side ends of the gesture. They only touch refs and shared values, so the stale copies a worklet holds are fine.
  const handoff = useRef({
    dismiss: () => { flinging.current = true; live.current.onDragDismiss?.(); },
    flingEnded: (finished: boolean) => {
      if (!finished || !flinging.current) return;
      flinging.current = false;
      if (!live.current.visible) { exitRef.current(); return; }
      // The caller has had the whole fling to close and has not (a blocking prompt refused): bring the sheet straight
      // back rather than leave an invisible modal up.
      progress.value = withSpring(1, SHEET_SPRING);
      accepting.value = true;
    },
    gone: (epoch: number) => { if (epoch === generation.current) exitRef.current(); },
    // Grabbed during the entrance and let go: the entrance callback was cancelled, so report it from here.
    settled: () => { if (entering.current) enteredRef.current(); },
  }).current;
  const { dismiss, flingEnded, settled, gone: goneNow } = handoff;
  useAnimatedReaction(() => closing.value && progress.value <= GONE_AT, (now, was) => {
    if (now && !was) { closing.value = false; scheduleOnRN(goneNow, closingEpoch.value); }
  });
  const pan = usePanGesture({
    enabled: dragToDismiss && !reduced && !popup && !screen && visible,
    activeOffsetY: [-100000, SHEET_DRAG_SLOP],
    failOffsetX: [-SHEET_DRAG_SLOP, SHEET_DRAG_SLOP],
    maxPointers: 1,
    cancelsJSResponder: true,
    onActivate: () => {
      if (!accepting.value) return;
      cancelAnimation(progress);
      grabbedAt.value = progress.value;
      // The finger owns the sheet now: let a landing swell go quickly rather than snap.
      cancelAnimation(settle); settle.value = withTiming(0, { duration: 100 });
    },
    onUpdate: (event) => {
      if (!accepting.value) return;
      // 1:1 with the finger, never above the resting place.
      progress.value = Math.min(1, Math.max(0, grabbedAt.value - event.translationY / Math.max(1, distance)));
      grip.value = 1 - Math.exp(-((1 - progress.value) * distance) / 120);
    },
    onDeactivate: (event) => {
      grip.value = withSpring(0, SHEET_GRIP.spring);
      if (!accepting.value) return;
      const speed = event.canceled ? 0 : event.velocityY; // px/s, down is positive
      const pulled = (1 - progress.value) * distance;
      // Progress runs the other way to the finger: down is toward 0.
      const velocity = -speed / Math.max(1, distance);
      if (!event.canceled && (pulled > SHEET_DISMISS_DISTANCE || (speed / 1000 > SHEET_DISMISS_VELOCITY && pulled > 24))) {
        // No second grab of a sheet already on its way out.
        accepting.value = false;
        progress.value = withSpring(0, { ...SHEET_FLING, velocity: Math.max(-SHEET_FLING_MAX_VELOCITY, velocity) }, (finished) => { scheduleOnRN(flingEnded, Boolean(finished)); });
        scheduleOnRN(dismiss);
        return;
      }
      progress.value = withSpring(1, { ...SHEET_SNAP_BACK, velocity }, (finished) => { if (finished) scheduleOnRN(settled); });
      // Thrown back up: it lands with a swell scaled by the throw.
      const kick = Math.min(1, Math.max(0, -speed) / 2500);
      if (kick > .15) settle.value = withDelay(110, settleSwell(kick));
    },
  });

  const surface = useAnimatedStyle(() => {
    const shown = Math.min(1, Math.max(0, progress.value));
    if (popup) {
      if (reduced) return { opacity: shown, transform: [{ translateY: 0 }, { scaleX: 1 }, { scaleY: 1 }] };
      // Past 1 (the landing's overshoot) width leads height by a hair; below it the scale is uniform.
      const scale = popScale.value, over = scale - 1, push = 1 + POPUP_NUDGE.scale * nudge.value;
      return {
        opacity: shown,
        transform: [
          { translateY: popLift.value },
          { scaleX: (over > 0 ? 1 + over * (1 + POPUP_SQUASH) : scale) * push },
          { scaleY: (over > 0 ? 1 + over * (1 - POPUP_SQUASH) : scale) * push },
        ],
      };
    }
    return { opacity: reduced ? shown : 1, transform: [{ translateY: reduced ? 0 : distance * (1 - shown) }, { scaleY: 1 + SHEET_SETTLE.scale * settle.value }] };
  });
  // The scrim is the same value, linearly: it can never drift out of step with the surface.
  const backdrop = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, progress.value)) }));
  const popupMotion = useMemo(() => popup ? {
    nudge: () => {
      if (reduced) return;
      cancelAnimation(nudge);
      nudge.value = withSequence(
        withTiming(1, { duration: POPUP_NUDGE.push, easing: Easing.out(Easing.quad) }),
        withSpring(0, POPUP_NUDGE.spring),
      );
    },
  } : null, [popup, reduced, nudge]);
  return <GestureHandlerRootView style={styles.fill}>
    <View style={styles.fill} pointerEvents={visible ? 'auto' : 'none'} accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>
      {FrameProbe ? <FrameProbe key={`${visible}:${showToken}`} progress={progress} phase={visible ? 'opening' : 'closing'} enabled={showToken > 0 && !reduced} /> : null}
      <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: background }, backdrop]} />
      <GestureDetector gesture={pan}>
        <Reanimated.View collapsable={false} style={[styles.fill, !popup && styles.bottomOrigin, surface]}>
          <PopupMotionContext.Provider value={popupMotion}><SheetMotionContext.Provider value={popup || screen ? null : grip}>{children}</SheetMotionContext.Provider></PopupMotionContext.Provider>
        </Reanimated.View>
      </GestureDetector>
    </View>
  </GestureHandlerRootView>;
}

/** A sheet's grip pill (use through SheetGrip): stretches a little while the sheet is dragged. */
export function SheetGripNative({ style }: { style?: StyleProp<ViewStyle> }) {
  const shared = useContext(SheetMotionContext);
  const rest = useSharedValue(0);
  const pull = shared ?? rest;
  const stretch = useAnimatedStyle(() => ({ transform: [{ scaleX: 1 + SHEET_GRIP.stretch * pull.value }, { scaleY: 1 - SHEET_GRIP.thin * pull.value }] }));
  return <Reanimated.View style={[style, stretch]} />;
}
const styles = StyleSheet.create({ fill: { flex: 1 }, bottomOrigin: { transformOrigin: 'bottom' } });
