import { MotionSurface } from './MotionSurface';
import { SmoothModal as Modal } from './SmoothModal';
import { useContext, useEffect, useRef, useState, useSyncExternalStore, type MutableRefObject } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Reanimated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { dismissDialog, getDialog, subscribeDialogs, type AppDialog } from '../lib/dialogs';
import { POPUP_PRESS, PopupMotionContext } from '../lib/modalTransition';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

export function AppDialogHost() {
  const current = useSyncExternalStore(subscribeDialogs, getDialog, getDialog);
  const [closing, setClosing] = useState<number | null>(null);
  const pending = useRef<(() => void) | null>(null);
  const closingRef = useRef<number | null>(null);
  const nudge = useRef<(() => void) | null>(null);
  const finish = () => { const callback = pending.current; pending.current = null; callback?.(); };
  const close = (dialog: AppDialog, action?: AppDialog['buttons'][number]['onPress'], cancelled = false) => {
    if (closingRef.current === dialog.id) return;
    closingRef.current = dialog.id; setClosing(dialog.id);
    // Only the queue waits for the exit: SmoothModal calls onDismiss once the surface has finished leaving, so a
    // dialog the action opens still appears after this one has gone.
    pending.current = () => { dismissDialog(dialog.id); closingRef.current = null; setClosing(null); };
    // The choice itself runs now, alongside the exit, so a confirm never lags behind the animation.
    if (cancelled) dialog.options?.onDismiss?.();
    action?.();
  };
  if (!current) return null;
  const cancel = () => {
    // A dialog that must be answered gives a gentle nudge instead of ignoring the tap (or back press).
    if (current.options?.cancelable === false) { nudge.current?.(); return; }
    const button = current.buttons.find((item) => item.style === 'cancel');
    close(current, button?.onPress, true);
  };
  return <Modal motion="popup" transparent animationType="fade" statusBarTranslucent visible={closing !== current.id} onDismiss={finish} onRequestClose={cancel}>
    <View style={styles.backdrop}>
      <NudgeBridge target={nudge} />
      <Pressable accessibilityLabel="Dismiss notice" onPress={cancel} style={StyleSheet.absoluteFill} />
      <MotionSurface accessibilityViewIsModal accessibilityRole="alert" style={styles.dialog}>
        <View style={styles.brand}><Text style={styles.wordmark}>drink2</Text><Pressable accessibilityRole="button" accessibilityLabel="Close notice" hitSlop={12} onPress={() => { const button = current.buttons.find((item) => item.style === 'cancel') ?? (current.buttons.length === 1 && current.buttons[0].style !== 'destructive' ? current.buttons[0] : undefined); close(current, button?.onPress, true); }} style={styles.close}><Ionicons name="close" size={12} color={colors.inverse} /></Pressable></View>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} style={styles.copy}><Text accessibilityRole="header" style={styles.title}>{current.title}</Text>{current.message ? <Text style={styles.message}>{current.message}</Text> : null}</ScrollView>
        <View style={styles.actions}>{current.buttons.map((button, index) => <DialogButton key={`${index}:${button.text}`} button={button} onPress={() => close(current, button.onPress)} />)}</View>
      </MotionSurface>
    </View>
  </Modal>;
}
/** Hands the open pop-up's nudge (native motion only) to the host, which sits outside the modal's motion layer. */
function NudgeBridge({ target }: { target: MutableRefObject<(() => void) | null> }) {
  const motion = useContext(PopupMotionContext);
  useEffect(() => { target.current = motion?.nudge ?? null; return () => { target.current = null; }; }, [motion, target]);
  return null;
}

/** A dialog action: squeezes softly to POPUP_PRESS.scale while held and springs back on release (UI thread). */
function DialogButton({ button, onPress }: { button: AppDialog['buttons'][number]; onPress: () => void }) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const squeeze = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <Reanimated.View style={squeeze}>
    <Pressable accessibilityRole="button" onPress={onPress}
      onPressIn={() => { if (!reduced) scale.value = withSpring(POPUP_PRESS.scale, POPUP_PRESS.spring); }}
      onPressOut={() => { scale.value = reduced ? 1 : withSpring(1, POPUP_PRESS.spring); }}
      style={({ pressed }) => [styles.button, button.style === 'cancel' && styles.cancel, button.style === 'destructive' && styles.destructive, pressed && styles.pressed]}>
      <Text style={[styles.buttonText, button.style === 'cancel' && styles.cancelText]}>{button.text ?? 'OK'}</Text>
    </Pressable>
  </Reanimated.View>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 26, backgroundColor: '#11110F66' },
  dialog: { width: '100%', maxWidth: 420, maxHeight: '80%', alignSelf: 'center', backgroundColor: colors.canvas, borderRadius: 24, padding: 18 },
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  wordmark: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 10, letterSpacing: -.5 }, close: { height: 22, width: 22, borderRadius: 11, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  copy: { flexGrow: 0, flexShrink: 1 }, title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 23, lineHeight: 32, letterSpacing: -.8 },
  message: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 21, marginTop: 10 },
  actions: { gap: 8, marginTop: 18 }, button: { minHeight: 48, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink, paddingHorizontal: 16, paddingVertical: 12 },
  buttonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 }, cancel: { backgroundColor: colors.surface }, cancelText: { color: colors.ink }, destructive: { backgroundColor: '#A44137' }, pressed: { opacity: .65 },
});
