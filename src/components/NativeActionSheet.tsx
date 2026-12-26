import { MotionSurface } from './MotionSurface';
import { SmoothModal as Modal } from './SmoothModal';
import { useEffect, useRef } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';

export type NativeSheetAction = { label: string; detail?: string; icon: keyof typeof Ionicons.glyphMap; destructive?: boolean; onPress: () => void };

export function NativeActionSheet({ visible, title, message, actions, onClose }: { visible: boolean; title: string; message?: string; actions: NativeSheetAction[]; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const pending = useRef<(() => void) | null>(null);
  const closing = useRef(false);
  const content = useRef({ title, message, actions });
  if (visible) content.current = { title, message, actions };
  const finish = () => {
    const action = pending.current; pending.current = null; closing.current = false;
    action?.();
  };
  useEffect(() => { if (visible) { closing.current = false; pending.current = null; } }, [visible]);
  const close = (action?: () => void) => {
    if (closing.current) return;
    closing.current = true; pending.current = action ?? null;
    onClose();
  };
  return <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={() => close()} onDismiss={finish}>
    <View style={[styles.root, styles.scrim]}>
      <Pressable accessibilityLabel="Dismiss actions" accessibilityRole="button" onPress={() => close()} style={StyleSheet.absoluteFill} />
      <MotionSurface accessibilityViewIsModal style={[styles.sheet, { marginBottom: sheetGap(insets.bottom) }]}>
        <View accessible={false} style={styles.handle} />
        <View style={styles.header}><View style={styles.copy}><Text accessibilityRole="header" style={styles.title}>{content.current.title}</Text>{content.current.message ? <Text style={styles.message}>{content.current.message}</Text> : null}</View><Pressable accessibilityLabel="Close actions" accessibilityRole="button" hitSlop={10} onPress={() => close()} style={styles.close}><Ionicons name="close" size={19} color={colors.muted} /></Pressable></View>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} showsVerticalScrollIndicator={false}>
          {content.current.actions.map((action, i) => <Pressable key={action.label} accessibilityRole="button" onPress={() => close(action.onPress)} style={({ pressed }) => [styles.action, i > 0 && styles.divider, pressed && styles.pressed]}>
            <View style={styles.icon}><Ionicons name={action.icon} size={20} color={action.destructive ? '#A44137' : colors.ink} /></View>
            <View style={styles.copy}><Text style={[styles.label, action.destructive && styles.destructive]}>{action.label}</Text>{action.detail ? <Text style={styles.detail}>{action.detail}</Text> : null}</View>
            <Ionicons name="chevron-forward" size={15} color={colors.faint} />
          </Pressable>)}
        </ScrollView>
      </MotionSurface>
    </View>
  </Modal>;
}
const styles = StyleSheet.create({
  root: FLOATING_HOST, scrim: { backgroundColor: '#11110F3D' },
  sheet: { ...FLOATING_SHEET, maxHeight: '80%', backgroundColor: colors.canvas, paddingHorizontal: 24, paddingTop: 10, paddingBottom: 14 },
  handle: { width: 32, height: 4, borderRadius: 2, backgroundColor: colors.line, alignSelf: 'center', marginBottom: 20 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, marginBottom: 18 }, copy: { flex: 1 },
  title: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 22, letterSpacing: -.7 }, message: { fontFamily: fonts.regular, color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 6 },
  close: { width: 32, height: 32, backgroundColor: colors.surface, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  action: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 }, divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  icon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.surface },
  label: { fontFamily: fonts.medium, color: colors.ink, fontSize: 14 }, detail: { fontFamily: fonts.regular, color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 4 },
  destructive: { color: '#A44137' }, pressed: { opacity: .55 },
});
