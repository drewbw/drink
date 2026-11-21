import { useEffect, useRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { MODAL_ENTER, MODAL_ENTER_CURVE, MODAL_EXIT, POPUP_EXIT_CURVE, POPUP_SCALE, SHEET_ENTER_CURVE, SHEET_EXIT_CURVE, SHEET_FIRST_FRAME_DELAY } from '../lib/modalTransition';

const FrameProbe = typeof process !== 'undefined' && process.env.EXPO_PUBLIC_MOTION_AUDIT === '1' ? (require('./ModalFrameProbe') as typeof import('./ModalFrameProbe')).ModalFrameProbe : null;

/** Compute each display frame on the UI thread, rather than playing a 60 Hz frame table. */
export function ModalMotionNative({ visible, showToken, reduced, distance, popup, openDuration, closeDuration, background, onEntered, onExited, children }: {
  visible: boolean; showToken: number; reduced: boolean; distance: number; popup: boolean; openDuration: number; closeDuration: number; background: string;
  onEntered?: () => void; onExited: () => void; children: ReactNode;
}) {
  const progress = useSharedValue(0), scrim = useSharedValue(0);
  const generation = useRef(0);
  const openingToken = useRef(0);
  useEffect(() => {
    const epoch = ++generation.current;
    if (!showToken) { openingToken.current = 0; if (!visible) onExited(); return; }
    const finish = () => { if (generation.current === epoch) onExited(); };
    const entered = () => { if (generation.current === epoch) onEntered?.(); };
    cancelAnimation(progress); cancelAnimation(scrim);
    if (visible) {
      const delay = openingToken.current !== showToken && !popup && !reduced ? SHEET_FIRST_FRAME_DELAY : 0;
      openingToken.current = showToken;
      const movement = withTiming(1, { duration: reduced ? 0 : openDuration, easing: popup ? Easing.bezier(...MODAL_ENTER_CURVE) : Easing.bezier(...SHEET_ENTER_CURVE) }, (finished) => {
        if (finished) scheduleOnRN(entered);
      });
      const dimming = withTiming(1, { duration: reduced ? 0 : MODAL_ENTER.scrim, easing: Easing.out(Easing.cubic) });
      progress.value = delay ? withDelay(delay, movement) : movement;
      scrim.value = delay ? withDelay(delay, dimming) : dimming;
    } else {
      scrim.value = withTiming(0, { duration: reduced ? 0 : MODAL_EXIT.scrim, easing: Easing.inOut(Easing.cubic) });
      progress.value = withTiming(0, { duration: reduced ? 0 : closeDuration, easing: popup ? Easing.bezier(...POPUP_EXIT_CURVE) : Easing.bezier(...SHEET_EXIT_CURVE) }, (finished) => {
        if (finished) scheduleOnRN(finish);
      });
    }
    return () => { generation.current++; cancelAnimation(progress); cancelAnimation(scrim); };
  }, [visible, showToken, reduced, progress, scrim, openDuration, closeDuration, popup, onEntered, onExited]);
  const surface = useAnimatedStyle(() => ({
    opacity: popup ? progress.value : 1,
    transform: [
      { translateY: reduced ? 0 : distance * (1 - progress.value) },
      { scale: popup && !reduced ? POPUP_SCALE + (1 - POPUP_SCALE) * progress.value : 1 },
    ],
  }));
  const backdrop = useAnimatedStyle(() => ({ opacity: scrim.value }));
  return <View style={styles.fill} pointerEvents={visible ? 'auto' : 'none'} accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>
    {FrameProbe ? <FrameProbe key={`${visible}:${showToken}`} progress={progress} phase={visible ? 'opening' : 'closing'} enabled={showToken > 0 && !reduced} /> : null}
    <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: background }, backdrop]} />
    <Reanimated.View style={[styles.fill, surface]}>{children}</Reanimated.View>
  </View>;
}
const styles = StyleSheet.create({ fill: { flex: 1 } });
