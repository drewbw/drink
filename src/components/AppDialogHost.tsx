import { MotionSurface } from './MotionSurface';
import { POPUP_BACKDROP, POPUP_CARD, PopupButton, PopupClose, PopupMark, type PopupButtonKind, type PopupTone } from './PopupCard';
import { SmoothModal as Modal } from './SmoothModal';
import { useContext, useEffect, useRef, useState, useSyncExternalStore, type MutableRefObject } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { Ionicons } from '@expo/vector-icons';
import { dismissDialog, getDialog, subscribeDialogs, type AppDialog } from '../lib/dialogs';
import { PopupMotionContext } from '../lib/modalTransition';
import { colors, fonts } from '../theme';

export function AppDialogHost() {
  const current = useSyncExternalStore(subscribeDialogs, getDialog, getDialog);
  const [closing, setClosing] = useState<number | null>(null);
  const pending = useRef<(() => void) | null>(null);
  const closingRef = useRef<number | null>(null);
  const nudge = useRef<(() => void) | null>(null);
  const { fontScale } = useWindowDimensions();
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
  // The way out always comes last when stacked, and first (on the left) when two short buttons share a row.
  const choices = current.buttons.filter((button) => button.style !== 'cancel');
  const ways = current.buttons.filter((button) => button.style === 'cancel');
  const sideBySide = choices.length === 1 && ways.length === 1 && fontScale <= 1.2 && current.buttons.every((button) => (button.text ?? 'OK').length <= 14);
  const buttons = sideBySide ? [...ways, ...choices] : [...choices, ...ways];
  return <Modal motion="popup" transparent animationType="fade" statusBarTranslucent visible={closing !== current.id} onDismiss={finish} onRequestClose={cancel}>
    <View style={POPUP_BACKDROP}>
      <NudgeBridge target={nudge} />
      <Pressable accessibilityLabel="Dismiss notice" onPress={cancel} style={StyleSheet.absoluteFill} />
      <MotionSurface accessibilityViewIsModal accessibilityRole="alert" style={styles.dialog}>
        <PopupClose label="Close notice" onPress={() => { const button = current.buttons.find((item) => item.style === 'cancel') ?? (current.buttons.length === 1 && current.buttons[0].style !== 'destructive' ? current.buttons[0] : undefined); close(current, button?.onPress, true); }} />
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} showsVerticalScrollIndicator={false} style={styles.copy}>
          <PopupMark {...markFor(current)} />
          <Text accessibilityRole="header" style={styles.title}>{current.title}</Text>
          {current.message ? <Text style={styles.message}>{current.message}</Text> : null}
        </ScrollView>
        <View style={[styles.actions, sideBySide && styles.actionsRow]}>
          {buttons.map((button, index) => <PopupButton key={`${index}:${button.text}`} kind={kindOf(button, choices.length > 1)} label={button.text ?? 'OK'} onPress={() => close(current, button.onPress)} wrapStyle={sideBySide && styles.half} />)}
        </View>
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

/** One clear action is dark (or red). When there are several to choose between, they're all quiet, so none shouts. */
function kindOf(button: AppDialog['buttons'][number], several: boolean): PopupButtonKind {
  if (button.style === 'cancel') return 'quiet';
  if (button.style === 'destructive') return several ? 'quietDanger' : 'danger';
  return several ? 'quiet' : 'primary';
}

/** The tile says what kind of moment this is: something being removed, something that went wrong, or just drink2. */
function markFor({ title, buttons }: AppDialog): { icon?: keyof typeof Ionicons.glyphMap; tone?: PopupTone } {
  const risky = buttons.find((button) => button.style === 'destructive');
  if (risky) {
    const words = `${risky.text ?? ''} ${title}`;
    const icon = /delete|remove|clear|discard/i.test(words) ? 'trash-outline' : /leave|sign out|log out/i.test(words) ? 'exit-outline' : /block|report/i.test(words) ? 'flag-outline' : /\b(end|stop)\b/i.test(words) ? 'stop-circle-outline' : 'alert-circle-outline';
    return { icon, tone: 'danger' };
  }
  if (/^report\b/i.test(title)) return { icon: 'flag-outline', tone: 'warn' };
  if (/^(could|can)(n[’']t| ?not)\b|went wrong|failed|unavailable/i.test(title)) return { icon: 'alert-circle-outline', tone: 'warn' };
  return {};
}

const styles = StyleSheet.create({
  dialog: { ...POPUP_CARD, maxHeight: '80%' },
  copy: { flexGrow: 0, flexShrink: 1 },
  title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 22, lineHeight: 30, letterSpacing: -.7, textAlign: 'center', marginTop: 18 },
  message: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 21, textAlign: 'center', marginTop: 6, paddingHorizontal: 4 },
  actions: { gap: 8, marginTop: 24 },
  actionsRow: { flexDirection: 'row' },
  half: { flex: 1, minWidth: 0 },
});
