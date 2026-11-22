import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { LIQUID } from '../lib/liquid';
import { MODAL_ENTER, MODAL_ENTER_CURVE, MODAL_EXIT, POPUP_EXIT_CURVE, POPUP_SCALE, REDUCED_FADE, SHEET_DISMISS_DISTANCE, SHEET_DISMISS_VELOCITY, SHEET_DRAG_SLOP, SHEET_ENTER_CURVE, SHEET_EXIT_CURVE, SHEET_FIRST_FRAME_DELAY, SHEET_LANDING_STRETCH } from '../lib/modalTransition';

const FrameProbe = typeof process !== 'undefined' && process.env.EXPO_PUBLIC_MOTION_AUDIT === '1' ? (require('./ModalFrameProbe') as typeof import('./ModalFrameProbe')).ModalFrameProbe : null;

/** Upward pulls resist harder and harder, like stretching a drop: a soft asymptote at about 28 px. */
const rubber = (pull: number) => 28 * (1 - Math.exp(-pull / 70));

/**
 * Compute each display frame on the UI thread, rather than playing a 60 Hz frame table.
 * Sheets and popups land on a spring; a sheet's overshoot becomes a small stretch anchored at the bottom edge,
 * so no gap ever opens under it. Sheets that can be closed also follow the finger down and rubber-band up.
 */
export function ModalMotionNative({ visible, showToken, reduced, distance, popup, screen = false, openDuration, closeDuration, background, dragToDismiss = false, onDragDismiss, onEntered, onExited, children }: {
  visible: boolean; showToken: number; reduced: boolean; distance: number; popup: boolean; screen?: boolean; openDuration: number; closeDuration: number; background: string;
  dragToDismiss?: boolean; onDragDismiss?: () => void;
  onEntered?: () => void; onExited: () => void; children: ReactNode;
}) {
  const progress = useSharedValue(0), scrim = useSharedValue(0), drag = useSharedValue(0);
  const generation = useRef(0);
  const openingToken = useRef(0);
  const springy = !reduced && !screen;
  useEffect(() => {
    const epoch = ++generation.current;
    if (!showToken) { openingToken.current = 0; if (!visible) onExited(); return; }
    const finish = () => { if (generation.current === epoch) onExited(); };
    const entered = () => { if (generation.current === epoch) onEntered?.(); };
    cancelAnimation(progress); cancelAnimation(scrim);
    if (visible) {
      const delay = openingToken.current !== showToken && !popup && !reduced ? SHEET_FIRST_FRAME_DELAY : 0;
      if (openingToken.current !== showToken) { cancelAnimation(drag); drag.value = 0; }
      openingToken.current = showToken;
      const done = (finished?: boolean) => { 'worklet'; if (finished) scheduleOnRN(entered); };
      const movement = springy
        ? withSpring(1, popup ? LIQUID.popup : LIQUID.sheet, done)
        : withTiming(1, { duration: reduced ? REDUCED_FADE : openDuration, easing: popup ? Easing.bezier(...MODAL_ENTER_CURVE) : Easing.bezier(...SHEET_ENTER_CURVE) }, done);
      const dimming = withTiming(1, { duration: reduced ? REDUCED_FADE : MODAL_ENTER.scrim, easing: Easing.out(Easing.cubic) });
      progress.value = delay ? withDelay(delay, movement) : movement;
      scrim.value = delay ? withDelay(delay, dimming) : dimming;
    } else {
      scrim.value = withTiming(0, { duration: reduced ? REDUCED_FADE : MODAL_EXIT.scrim, easing: Easing.inOut(Easing.cubic) });
      progress.value = withTiming(0, { duration: reduced ? REDUCED_FADE : closeDuration, easing: popup ? Easing.bezier(...POPUP_EXIT_CURVE) : Easing.bezier(...SHEET_EXIT_CURVE) }, (finished) => {
        if (finished) scheduleOnRN(finish);
      });
    }
    return () => { generation.current++; cancelAnimation(progress); cancelAnimation(scrim); };
  }, [visible, showToken, reduced, progress, scrim, drag, openDuration, closeDuration, popup, springy, onEntered, onExited]);

  // Drag-to-dismiss. Claims only clearly vertical, downward moves past the native scroll slop,
  // so lists inside a sheet keep scrolling and horizontal controls keep their swipes.
  const live = useRef({ enabled: false, visible, onDragDismiss });
  live.current = { enabled: dragToDismiss && !reduced && !popup && !screen, visible, onDragDismiss };
  const dragStart = useRef(0);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => live.current.enabled && live.current.visible && g.numberActiveTouches === 1 && g.dy > SHEET_DRAG_SLOP && g.dy > Math.abs(g.dx) * 1.6,
    onPanResponderGrant: () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
      cancelAnimation(drag);
      dragStart.current = drag.value;
    },
    onPanResponderMove: (_, g) => {
      const next = dragStart.current + g.dy;
      drag.value = next >= 0 ? next : -rubber(-next);
    },
    onPanResponderRelease: (_, g) => {
      const travelled = dragStart.current + g.dy;
      if (travelled > SHEET_DISMISS_DISTANCE || (g.vy > SHEET_DISMISS_VELOCITY && travelled > 24)) {
        live.current.onDragDismiss?.();
        // A caller may refuse to close (a blocking prompt). Spring back if the sheet is still up.
        settleTimer.current = setTimeout(() => { if (live.current.visible) drag.value = withSpring(0, LIQUID.snapBack); }, 180);
        return;
      }
      drag.value = withSpring(0, { ...LIQUID.snapBack, velocity: g.vy * 1000 });
    },
    onPanResponderTerminate: () => { drag.value = withSpring(0, LIQUID.snapBack); },
  }), [drag]);
  useEffect(() => () => { if (settleTimer.current) clearTimeout(settleTimer.current); cancelAnimation(drag); }, [drag]);

  const surface = useAnimatedStyle(() => {
    const p = progress.value;
    const settled = Math.min(1, p);
    const landing = springy && !popup ? Math.max(0, p - 1) * SHEET_LANDING_STRETCH : 0;
    const pulledUp = drag.value < 0 ? -drag.value / Math.max(1, distance) * .9 : 0;
    return {
      opacity: popup || reduced ? Math.max(0, settled) : 1,
      transform: [
        { translateY: (reduced ? 0 : distance * (1 - settled)) + Math.max(0, drag.value) },
        { scale: popup && !reduced ? POPUP_SCALE + (1 - POPUP_SCALE) * p : 1 },
        { scaleY: 1 + landing + pulledUp },
      ],
    };
  });
  const backdrop = useAnimatedStyle(() => {
    const pulled = drag.value > 0 ? Math.min(1, drag.value / Math.max(1, distance * .55)) : 0;
    return { opacity: scrim.value * (1 - pulled * .9) };
  });
  return <View style={styles.fill} pointerEvents={visible ? 'auto' : 'none'} accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>
    {FrameProbe ? <FrameProbe key={`${visible}:${showToken}`} progress={progress} phase={visible ? 'opening' : 'closing'} enabled={showToken > 0 && !reduced} /> : null}
    <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: background }, backdrop]} />
    <Reanimated.View style={[styles.fill, !popup && styles.bottomOrigin, surface]} {...pan.panHandlers}>{children}</Reanimated.View>
  </View>;
}
const styles = StyleSheet.create({ fill: { flex: 1 }, bottomOrigin: { transformOrigin: 'bottom' } });
