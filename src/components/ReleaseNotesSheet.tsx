import { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SmoothModal } from './SmoothModal';
import { MotionSurface } from './MotionSurface';
import { BrandGlass } from './BootScreen';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

const MAX_ROWS = 12;
const STAGGER = 55;

type Props = {
  visible: boolean;
  title?: string;
  notes: string[];
  critical: boolean;
  busy: boolean;
  error: boolean;
  onUpdate: () => void;
  onLater: () => void;
};

/** "New update" pop-up: the published "What's new" lines for the latest store build, nothing else. */
export function ReleaseNotesSheet({ visible, title, notes, critical, busy, error, onUpdate, onLater }: Props) {
  const reduced = useReducedMotion();
  // Header, label, each note and the actions fade up one after another once the pop-up has opened.
  const rows = useRef(Array.from({ length: MAX_ROWS + 3 }, () => new Animated.Value(0))).current;
  const started = useRef(false);
  const lines = notes.slice(0, MAX_ROWS);
  const count = lines.length + 3;
  const reveal = () => {
    if (started.current) return;
    started.current = true;
    if (reduced) { rows.forEach((row) => row.setValue(1)); return; }
    Animated.stagger(STAGGER, rows.slice(0, count).map((row) => Animated.timing(row, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false }))).start();
  };
  useEffect(() => {
    if (!visible) return;
    started.current = false;
    rows.forEach((row) => row.setValue(0));
    // Fallback in case the modal's entered callback is skipped (e.g. an interrupted transition).
    const fallback = setTimeout(reveal, 650);
    return () => clearTimeout(fallback);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const fade = (index: number) => ({
    opacity: rows[index],
    transform: [{ translateY: rows[index].interpolate({ inputRange: [0, 1], outputRange: [reduced ? 0 : 6, 0] }) }],
  });
  const later = () => { if (!critical && !busy) onLater(); };
  return <SmoothModal motion="popup" transparent statusBarTranslucent visible={visible} onEntered={reveal} onRequestClose={later}>
    <View style={styles.backdrop}>
      <MotionSurface accessibilityViewIsModal style={styles.card}>
        <Animated.View style={[styles.header, fade(0)]}>
          <View style={styles.mark}><BrandGlass size={22} color={colors.ink} /></View>
          <Text accessibilityRole="header" style={styles.title} numberOfLines={2}>{title || (critical ? 'Update required' : 'New update')}</Text>
        </Animated.View>
        <Animated.Text style={[styles.label, fade(1)]}>{"What's new"}</Animated.Text>
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent} bounces={false} showsVerticalScrollIndicator={false}>
          {lines.map((note, index) => <Animated.View key={`${index}-${note}`} style={[styles.row, fade(index + 2)]}>
            <View style={styles.bullet} />
            <Text style={styles.note}>{note}</Text>
          </Animated.View>)}
        </ScrollView>
        <Animated.View style={[styles.actions, fade(lines.length + 2)]}>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{`Could not open ${Platform.OS === 'ios' ? 'the App Store' : 'Google Play'}. Check your connection and try again.`}</Text> : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Update now" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={onUpdate} style={({ pressed }) => [styles.update, pressed && styles.pressed]}>
            {busy ? <ActivityIndicator color={colors.inverse} /> : <Text style={styles.updateText}>{error ? 'Try again' : 'Update now'}</Text>}
          </Pressable>
          {critical ? <Text style={styles.required}>This version of drink2 is no longer supported.</Text>
            : <Pressable accessibilityRole="button" accessibilityLabel="Later" disabled={busy} onPress={later} hitSlop={6} style={({ pressed }) => [styles.later, pressed && styles.laterPressed]}>
              <Text style={styles.laterText}>Later</Text>
            </Pressable>}
        </Animated.View>
      </MotionSurface>
    </View>
  </SmoothModal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.scrim },
  card: { width: '100%', maxWidth: 400, maxHeight: '86%', paddingHorizontal: 22, paddingTop: 24, paddingBottom: 12, borderRadius: 26, backgroundColor: colors.canvas },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  mark: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 22, letterSpacing: -0.6 },
  label: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 0.9, textTransform: 'uppercase', marginTop: 22, marginBottom: 6 },
  list: { flexGrow: 0, flexShrink: 1 },
  listContent: { paddingBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 8 },
  bullet: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.faint, marginTop: 8 },
  note: { flex: 1, color: colors.ink, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20 },
  actions: { marginTop: 18 },
  error: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, textAlign: 'center', marginBottom: 10 },
  update: { width: '100%', minHeight: 54, borderRadius: 27, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.86 },
  updateText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  later: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginTop: 2, borderRadius: 23 },
  laterPressed: { backgroundColor: colors.surface },
  laterText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 12 },
  required: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, textAlign: 'center', paddingVertical: 14 },
});
