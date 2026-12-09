import { MotionSurface } from './MotionSurface';
import { SmoothModal as Modal } from './SmoothModal';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { openPlayStore } from '../lib/playUpdates';
import { useServiceNoticesPaused } from '../lib/serviceNoticePause';
import { colors, fonts } from '../theme';
import { errorText } from '../lib/errors';
import { WiggleIcon } from './Motion';

const CLICKED = 'drink2:play-rating-clicked';
const WEEK = 7 * 24 * 60 * 60 * 1000;
export function RateAppPrompt({ userId, enabled, onVisibleChange }: { userId: string; enabled: boolean; onVisibleChange: (visible: boolean) => void }) {
  const [eligible, setEligible] = useState(false);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const paused = useServiceNoticesPaused();
  const lock = useRef(false);
  const callback = useRef(onVisibleChange); callback.current = onVisibleChange;
  const key = `drink2:play-rating-later:${userId}`;
  useEffect(() => {
    let active = true;
    if (Platform.OS !== 'android') return;
    void AsyncStorage.multiGet([CLICKED, key]).then((rows) => {
      if (active) setEligible(rows[0][1] !== '1' && Number(rows[1][1] ?? 0) <= Date.now());
    }).catch(() => undefined);
    const listener = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => { active = false; listener.remove(); callback.current(false); };
  }, [key]);
  const show = visible && enabled && foreground && !paused;
  useEffect(() => { callback.current(show); }, [show]);
  useEffect(() => {
    if (!eligible || !enabled || !foreground || paused) return;
    const timer = setTimeout(() => setVisible(true), 30_000);
    return () => clearTimeout(timer);
  }, [eligible, enabled, foreground, paused]);
  const act = async (rate: boolean) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      if (rate) { await openPlayStore(true); await AsyncStorage.setItem(CLICKED, '1'); }
      else await AsyncStorage.setItem(key, String(Date.now() + WEEK));
      setVisible(false); setEligible(false);
    } catch (cause) { setError(errorText(cause)); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Modal motion="popup" transparent statusBarTranslucent animationType="fade" visible={show} onRequestClose={() => void act(false)}><View style={styles.backdrop}><MotionSurface accessibilityViewIsModal style={styles.card}><WiggleIcon name="star-outline" size={30} color={colors.ink} /><Text accessibilityRole="header" style={styles.title}>Enjoying drink2?</Text><Text style={styles.body}>Leave us a rating on Google Play.</Text>{error ? <Text accessibilityRole="alert" style={styles.body}>{error}</Text> : null}<Pressable accessibilityRole="button" disabled={busy} onPress={() => void act(true)} style={styles.action}>{busy ? <ActivityIndicator color={colors.inverse} /> : <Text style={styles.actionText}>Rate us on Google Play</Text>}</Pressable><Pressable accessibilityRole="button" disabled={busy} onPress={() => void act(false)} style={styles.later}><Text style={styles.body}>Maybe later</Text></Pressable></MotionSurface></View></Modal>;
}
const styles = StyleSheet.create({ backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 26, backgroundColor: colors.scrim }, card: { width: '100%', maxWidth: 400, padding: 18, borderRadius: 24, backgroundColor: colors.canvas, alignItems: 'center' }, title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 25, letterSpacing: -.8, marginTop: 18 }, body: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 19, marginTop: 8, textAlign: 'center' }, action: { width: '100%', minHeight: 54, borderRadius: 17, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 24 }, actionText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 }, later: { minHeight: 44, justifyContent: 'center' } });
