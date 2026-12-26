import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SmoothModal } from './SmoothModal';
import { MotionSurface } from './MotionSurface';
import { POPUP_BACKDROP, POPUP_CARD, PopupButton, PopupMark } from './PopupCard';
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
    <View style={POPUP_BACKDROP}>
      <MotionSurface accessibilityViewIsModal style={styles.card}>
        <Animated.View style={[styles.header, fade(0)]}>
          <PopupMark />
          <Text accessibilityRole="header" style={styles.title} numberOfLines={3}>{title || (critical ? 'Update required' : 'New update')}</Text>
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
          <PopupButton accessibilityLabel="Update now" busy={busy} label={error ? 'Try again' : 'Update now'} onPress={onUpdate} />
          {critical ? <Text style={styles.required}>This version of drink2 is no longer supported.</Text>
            : <PopupButton disabled={busy} kind="quiet" label="Later" onPress={later} />}
        </Animated.View>
      </MotionSurface>
    </View>
  </SmoothModal>;
}

const styles = StyleSheet.create({
  card: { ...POPUP_CARD, maxHeight: '86%' },
  header: { alignItems: 'center' },
  title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 22, lineHeight: 30, letterSpacing: -.7, textAlign: 'center', marginTop: 18 },
  label: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 21, textAlign: 'center', marginTop: 4, marginBottom: 14 },
  list: { flexGrow: 0, flexShrink: 1 },
  listContent: { paddingBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 8 },
  bullet: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.ink, marginTop: 8 },
  note: { flex: 1, color: colors.ink, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20 },
  actions: { gap: 8, marginTop: 20 },
  error: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, textAlign: 'center', marginBottom: 2 },
  required: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, textAlign: 'center', paddingTop: 6 },
});
