import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

export type NativeSheetAction = { label: string; detail?: string; icon: keyof typeof Ionicons.glyphMap; destructive?: boolean; onPress: () => void };

export function NativeActionSheet({ visible, title, message, actions, onClose }: { visible: boolean; title: string; message?: string; actions: NativeSheetAction[]; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [presented, setPresented] = useState(visible);
  const lift = useRef(new Animated.Value(0)).current;
  const dim = useRef(new Animated.Value(0)).current;
  const pending = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closing = useRef(false);
  const sheetMotion = useMemo(() => ({ opacity: lift, transform: [{ translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [36, 0] }) }] }), [lift]);
  const content = useRef({ title, message, actions });
  if (visible) content.current = { title, message, actions };
  const finish = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const action = pending.current; pending.current = null; closing.current = false;
    action?.();
  };
  const finishRef = useRef(finish); finishRef.current = finish;
  useEffect(() => {
    lift.stopAnimation(); dim.stopAnimation();
    if (visible) {
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      closing.current = false;
      setPresented(true);
      const enter = Animated.parallel([
        Animated.timing(lift, { toValue: 1, duration: reduced ? 0 : 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(dim, { toValue: 1, duration: reduced ? 0 : 180, useNativeDriver: true }),
      ]);
      enter.start();
      return () => enter.stop();
    }
    if (!presented) return;
    const exit = Animated.parallel([
      Animated.timing(lift, { toValue: 0, duration: reduced ? 0 : 180, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(dim, { toValue: 0, duration: reduced ? 0 : 180, useNativeDriver: true }),
    ]);
    exit.start(({ finished }) => {
      if (!finished) return;
      setPresented(false);
      // The modal itself has no animation. iOS acknowledges dismissal via onDismiss;
      // Android is ready on the next turn after its visibility update is committed.
      if (Platform.OS !== 'ios') timer.current = setTimeout(() => finishRef.current(), 0);
    });
    return () => exit.stop();
  }, [dim, lift, reduced, visible]);
  useEffect(() => () => { lift.stopAnimation(); dim.stopAnimation(); if (timer.current) clearTimeout(timer.current); pending.current = null; }, [dim, lift]);
  const close = (action?: () => void) => {
    if (closing.current) return;
    closing.current = true; pending.current = action ?? null;
    onClose();
  };
  return <Modal visible={presented} transparent animationType="none" statusBarTranslucent onRequestClose={() => close()} onDismiss={finish}>
    <View style={styles.root}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, { opacity: dim }]} />
      <Pressable accessibilityLabel="Dismiss actions" accessibilityRole="button" onPress={() => close()} style={StyleSheet.absoluteFill} />
      <Animated.View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }, sheetMotion]}>
        <View accessible={false} style={styles.handle} />
        <View style={styles.header}><View style={styles.copy}><Text accessibilityRole="header" style={styles.title}>{content.current.title}</Text>{content.current.message ? <Text style={styles.message}>{content.current.message}</Text> : null}</View><Pressable accessibilityLabel="Close actions" accessibilityRole="button" hitSlop={10} onPress={() => close()} style={styles.close}><Ionicons name="close" size={19} color={colors.muted} /></Pressable></View>
        <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
          {content.current.actions.map((action, i) => <Pressable key={action.label} accessibilityRole="button" onPress={() => close(action.onPress)} style={({ pressed }) => [styles.action, i > 0 && styles.divider, pressed && styles.pressed]}>
            <View style={styles.icon}><Ionicons name={action.icon} size={20} color={action.destructive ? '#A44137' : colors.ink} /></View>
            <View style={styles.copy}><Text style={[styles.label, action.destructive && styles.destructive]}>{action.label}</Text>{action.detail ? <Text style={styles.detail}>{action.detail}</Text> : null}</View>
            <Ionicons name="chevron-forward" size={15} color={colors.faint} />
          </Pressable>)}
        </ScrollView>
      </Animated.View>
    </View>
  </Modal>;
}
const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' }, scrim: { backgroundColor: '#11110F3D' },
  sheet: { maxHeight: '80%', backgroundColor: colors.canvas, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 10 },
  handle: { width: 32, height: 4, borderRadius: 2, backgroundColor: colors.line, alignSelf: 'center', marginBottom: 20 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, marginBottom: 18 }, copy: { flex: 1 },
  title: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 22, letterSpacing: -.7 }, message: { fontFamily: fonts.regular, color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 6 },
  close: { width: 32, height: 32, backgroundColor: colors.surface, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  action: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 }, divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  icon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.surface },
  label: { fontFamily: fonts.medium, color: colors.ink, fontSize: 14 }, detail: { fontFamily: fonts.regular, color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 4 },
  destructive: { color: '#A44137' }, pressed: { opacity: .55 },
});
