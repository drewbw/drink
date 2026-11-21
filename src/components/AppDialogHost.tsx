import { MotionSurface } from './MotionSurface';
import { SmoothModal as Modal } from './SmoothModal';
import { useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { dismissDialog, getDialog, subscribeDialogs, type AppDialog } from '../lib/dialogs';
import { colors, fonts } from '../theme';

export function AppDialogHost() {
  const current = useSyncExternalStore(subscribeDialogs, getDialog, getDialog);
  const [closing, setClosing] = useState<number | null>(null);
  const pending = useRef<(() => void) | null>(null);
  const closingRef = useRef<number | null>(null);
  const finish = () => { const callback = pending.current; pending.current = null; callback?.(); };
  const close = (dialog: AppDialog, action?: AppDialog['buttons'][number]['onPress'], cancelled = false) => {
    if (closingRef.current === dialog.id) return;
    closingRef.current = dialog.id; setClosing(dialog.id);
    pending.current = () => {
      dismissDialog(dialog.id); closingRef.current = null; setClosing(null);
      if (cancelled) dialog.options?.onDismiss?.();
      action?.();
    };
    // SmoothModal calls onDismiss after the surface has finished exiting on both platforms.

  };
  if (!current) return null;
  const cancel = () => {
    if (current.options?.cancelable === false) return;
    const button = current.buttons.find((item) => item.style === 'cancel');
    close(current, button?.onPress, true);
  };
  return <Modal motion="popup" transparent animationType="fade" statusBarTranslucent visible={closing !== current.id} onDismiss={finish} onRequestClose={cancel}>
    <View style={styles.backdrop}>
      <Pressable accessibilityLabel="Dismiss notice" onPress={cancel} style={StyleSheet.absoluteFill} />
      <MotionSurface accessibilityViewIsModal accessibilityRole="alert" style={styles.dialog}>
        <View style={styles.brand}><Text style={styles.wordmark}>drink2</Text><Pressable accessibilityRole="button" accessibilityLabel="Close notice" hitSlop={12} onPress={() => { const button = current.buttons.find((item) => item.style === 'cancel') ?? (current.buttons.length === 1 && current.buttons[0].style !== 'destructive' ? current.buttons[0] : undefined); close(current, button?.onPress, true); }} style={styles.close}><Ionicons name="close" size={12} color={colors.inverse} /></Pressable></View>
        <ScrollView bounces={false} style={styles.copy}><Text accessibilityRole="header" style={styles.title}>{current.title}</Text>{current.message ? <Text style={styles.message}>{current.message}</Text> : null}</ScrollView>
        <View style={styles.actions}>{current.buttons.map((button, index) => <Pressable key={`${index}:${button.text}`} accessibilityRole="button" onPress={() => close(current, button.onPress)} style={({ pressed }) => [styles.button, button.style === 'cancel' && styles.cancel, button.style === 'destructive' && styles.destructive, pressed && styles.pressed]}><Text style={[styles.buttonText, button.style === 'cancel' && styles.cancelText]}>{button.text ?? 'OK'}</Text></Pressable>)}</View>
      </MotionSurface>
    </View>
  </Modal>;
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
