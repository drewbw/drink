import { Children, cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Animated, Dimensions, Easing, Modal, Platform, StyleSheet, View, useWindowDimensions, type ModalProps, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { useReducedMotion } from '../lib/motionPreferences';
import { setMotionModalPresented } from '../lib/motionActivity';
import { nativeMotionAvailable } from '../lib/nativeMotion';
import { MotionWindow } from './ScreenMotion';
import { MODAL_ENTER, MODAL_ENTER_CURVE, MODAL_EXIT, ModalTransitionContext, POPUP_EXIT_CURVE, POPUP_SCALE, POPUP_TRANSLATE, REDUCED_FADE, SHEET_ENTER_CURVE, SHEET_EXIT_CURVE, SHEET_FIRST_FRAME_DELAY } from '../lib/modalTransition';

const NativeMotion = nativeMotionAvailable ? (require('./ModalMotionNative') as typeof import('./ModalMotionNative')).ModalMotionNative : null;
const NativeGrip = nativeMotionAvailable ? (require('./ModalMotionNative') as typeof import('./ModalMotionNative')).SheetGripNative : null;
const AuditStatus = typeof process !== 'undefined' && process.env.EXPO_PUBLIC_MOTION_AUDIT === '1' ? (require('./MotionAuditStatus') as typeof import('./MotionAuditStatus')).MotionAuditStatus : null;

type Props = ModalProps & {
  motion?: 'sheet' | 'popup' | 'screen'; scrimColor?: string; onEntered?: () => void;
  /** Sheets with onRequestClose follow a downward drag and close past a threshold. Pass false to opt out. */
  dragToDismiss?: boolean;
};
const Presence = createContext<{ visible: boolean; onDismiss: () => void } | null>(null);

/** A sheet's grip pill: on the native driver it stretches a little while the sheet is dragged; otherwise a plain View. */
export function SheetGrip({ style }: { style?: StyleProp<ViewStyle> }) {
  return NativeGrip ? <NativeGrip style={style} /> : <View style={style} />;
}

/** Conditional sheet callers can clear their selection immediately without cutting off the exit. */
export function ModalPresence({ children }: { children: ReactNode }) {
  const retained = useRef(children);
  const [finished, setFinished] = useState(false);
  if (children) retained.current = children;
  useEffect(() => { if (children) setFinished(false); }, [children]);
  if (!retained.current || (!children && finished)) return null;
  return <Presence.Provider value={{ visible: Boolean(children), onDismiss: () => { retained.current = null; setFinished(true); } }}>{retained.current}</Presence.Provider>;
}

/** Keep the surface mounted through its exit. The scrim never travels with the surface. */
export function SmoothModal({ visible = true, children, onDismiss, onShow, onEntered, motion = 'sheet', scrimColor, transparent = true, dragToDismiss = true, animationType: _animation, presentationStyle: _presentation, ...props }: Props) {
  const presence = useContext(Presence);
  visible = visible && (presence?.visible ?? true);
  const reduced = useReducedMotion();
  const { height } = useWindowDimensions();
  const popup = motion === 'popup';
  const distance = popup ? POPUP_TRANSLATE : Math.max(height, Dimensions?.get('screen').height ?? height);
  const openDuration = MODAL_ENTER[motion];
  const closeDuration = MODAL_EXIT[motion];
  const [presented, setPresented] = useState(visible);
  const [showToken, setShowToken] = useState(0);
  const [transitioning, setTransitioning] = useState(visible);
  const modalIdentity = useRef({}).current;
  const shown = useRef(false);
  const presenting = useRef(visible);
  const progress = useRef(new Animated.Value(0)).current;
  const scrim = useRef(new Animated.Value(0)).current;
  const content = useRef(children);
  const latest = useRef({ visible, onDismiss, onEntered }); latest.current = { visible, onDismiss, onEntered };
  const dismissed = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  if (visible) content.current = children;
  const finish = () => {
    if (latest.current.visible || dismissed.current) return;
    dismissed.current = true;
    latest.current.onDismiss?.();
    if (!presence?.visible) presence?.onDismiss();
  };
  const finishRef = useRef(finish); finishRef.current = finish;
  const completeEntry = useCallback(() => {
    if (!latest.current.visible) return;
    setTransitioning(false);
    latest.current.onEntered?.();
  }, []);
  const completeExit = useCallback(() => {
    if (latest.current.visible || !presenting.current) return;
    presenting.current = false;
    setTransitioning(false);
    shown.current = false;
    setShowToken(0);
    setPresented(false);
    if (Platform.OS !== 'ios') timer.current = setTimeout(() => finishRef.current(), 0);
  }, []);
  const enter = (firstFrame = false) => {
    dismissed.current = false;
    const delay = firstFrame && !popup && !reduced ? SHEET_FIRST_FRAME_DELAY : 0;
    Animated.parallel([
      Animated.timing(progress, { toValue: 1, duration: reduced ? REDUCED_FADE : openDuration, delay, easing: popup ? Easing.bezier(...MODAL_ENTER_CURVE) : Easing.bezier(...SHEET_ENTER_CURVE), useNativeDriver: true, isInteraction: false }),
      Animated.timing(scrim, { toValue: 1, duration: reduced ? REDUCED_FADE : MODAL_ENTER.scrim, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false }),
    ]).start(({ finished }) => { if (finished) completeEntry(); });
  };
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (visible || presenting.current) setTransitioning(true);
    if (NativeMotion) {
      if (visible) { presenting.current = true; dismissed.current = false; setPresented(true); }
      return;
    }
    if (visible) {
      presenting.current = true;
      setPresented(true);
      if (shown.current) enter();
      else { progress.setValue(0); scrim.setValue(0); }
      return;
    }
    if (!presenting.current) return;
    const exit = Animated.parallel([
      Animated.timing(progress, { toValue: 0, duration: reduced ? REDUCED_FADE : closeDuration, easing: popup ? Easing.bezier(...POPUP_EXIT_CURVE) : Easing.bezier(...SHEET_EXIT_CURVE), useNativeDriver: true, isInteraction: false }),
      Animated.timing(scrim, { toValue: 0, duration: reduced ? REDUCED_FADE : MODAL_EXIT.scrim, easing: Easing.inOut(Easing.cubic), useNativeDriver: true, isInteraction: false }),
    ]);
    exit.start(({ finished }) => {
      if (!finished || latest.current.visible) return;
      completeExit();
    });
    return () => exit.stop();
  }, [visible, reduced, progress, scrim, completeEntry, completeExit, closeDuration, openDuration, popup]);
  useEffect(() => () => { progress.stopAnimation(); scrim.stopAnimation(); if (timer.current) clearTimeout(timer.current); }, [progress, scrim]);
  useEffect(() => { setMotionModalPresented(modalIdentity, presented); return () => setMotionModalPresented(modalIdentity, false); }, [modalIdentity, presented]);
  const surfaceMotion = useMemo(() => ({
    opacity: popup || reduced ? progress : 1,
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 0 : distance, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [popup && !reduced ? POPUP_SCALE : 1, 1] }) },
    ],
  }), [distance, popup, progress, reduced]);

  // Existing callers own alignment and padding. Remove only their root scrim paint.
  const root = Children.toArray(content.current)[0];
  let background = scrimColor ?? 'transparent';
  let surface = content.current;
  if (transparent && motion !== 'screen' && isValidElement(root) && Children.count(content.current) === 1) {
    const element = root as ReactElement<ViewProps>;
    const style = StyleSheet.flatten(element.props.style);
    if (style?.backgroundColor) {
      background = scrimColor ?? String(style.backgroundColor);
      surface = cloneElement(element, { style: [element.props.style, { backgroundColor: 'transparent' }] });
    }
  }
  return <Modal {...props} hardwareAccelerated visible={presented} transparent={transparent} animationType="none" statusBarTranslucent navigationBarTranslucent onShow={(event) => { shown.current = true; if (latest.current.visible) { if (NativeMotion) setShowToken((token) => token + 1); else enter(true); } onShow?.(event); }} onDismiss={finish}>
    <ModalTransitionContext.Provider value={transitioning}><MotionWindow>
    {NativeMotion ? <NativeMotion visible={visible} showToken={showToken} reduced={reduced} distance={distance} popup={popup} screen={motion === 'screen'} dragToDismiss={dragToDismiss && motion === 'sheet' && Boolean(props.onRequestClose)} onDragDismiss={() => props.onRequestClose?.({} as never)} openDuration={openDuration} closeDuration={closeDuration} background={transparent ? background : 'transparent'} onEntered={completeEntry} onExited={completeExit}>{surface}</NativeMotion> : <View style={styles.fill} pointerEvents={visible ? 'auto' : 'none'} accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>
      {transparent ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: background, opacity: scrim }]} /> : null}
      <Animated.View style={[styles.fill, surfaceMotion]}>{surface}</Animated.View>
    </View>}
    {AuditStatus ? <AuditStatus nativeDriver={Boolean(NativeMotion)} reduced={reduced} /> : null}
    </MotionWindow></ModalTransitionContext.Provider>
  </Modal>;
}
const styles = StyleSheet.create({ fill: { flex: 1 } });
