import { SmoothModal as Modal } from './SmoothModal';
import { WiggleIcon } from './Motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, BackHandler, Easing, Keyboard, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { getEventClock, eventNewYearMoment, type EventClock } from '../lib/eventClock';
import { useReducedMotion } from '../lib/motionPreferences';
import { withTimeout } from '../lib/network';
import { fonts } from '../theme';
import { ConfettiRain } from './ConfettiRain';

const NEW_YEAR_CONFETTI = ['#E9C993', '#FFE8AE', '#F581C5', '#91C9FF', '#FFFFFF', '#C1A0FF', '#FFBE67'];

type Celebration = EventClock & { year: number; storageKey: string };
const monotonic = () => globalThis.performance?.now() ?? Date.now();

export function NewYearCelebration({ userId, eventId, enabled, onVisibleChange }: { userId: string; eventId: string | null; enabled: boolean; onVisibleChange: (visible: boolean) => void }) {
  const [celebration, setCelebration] = useState<Celebration | null>(null);
  const dismissed = useRef(new Set<string>());
  const allow = useRef(enabled);
  allow.current = enabled;
  const close = useCallback(() => {
    if (!celebration) return;
    dismissed.current.add(celebration.storageKey);
    void AsyncStorage.setItem(celebration.storageKey, '1').catch(() => undefined);
    setCelebration(null);
  }, [celebration]);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let snapshot: { clock: EventClock; epoch: number; at: number } | null = null;
    let refreshing = false;
    let checking = false;
    let lastSync = -Infinity;
    setCelebration(null);
    if (!enabled) return;
    const check = async () => {
      clearTimeout(timer);
      if (!active || AppState.currentState !== 'active') return;
      let delay = 60_000;
      if (snapshot && allow.current && !checking) {
        checking = true;
        try {
          const now = snapshot.epoch + monotonic() - snapshot.at;
          const moment = eventNewYearMoment(snapshot.clock, now);
          delay = moment.nextCheckMs;
          if (moment.celebrate) {
            const storageKey = `drink2:new-year:${userId}:${snapshot.clock.event_id}:${moment.year}`;
            const seen = dismissed.current.has(storageKey) || await withTimeout(AsyncStorage.getItem(storageKey), 1000).catch(() => null) === '1';
            if (active && allow.current && !seen && !dismissed.current.has(storageKey)) {
              const clock = snapshot.clock;
              setCelebration((current) => current?.storageKey === storageKey ? current : { ...clock, year: moment.year, storageKey });
            }
          }
        } catch { /* A celebration must never prevent ordering. */ }
        finally { checking = false; }
      }
      if (active) timer = setTimeout(() => { if (monotonic() - lastSync > 5 * 60_000) void sync(); else void check(); }, delay);
    };
    const sync = async () => {
      if (!active || refreshing || AppState.currentState !== 'active') return;
      refreshing = true;
      const start = monotonic();
      try {
        const clock = await getEventClock(eventId);
        if (!active) return;
        const received = monotonic();
        snapshot = clock ? { clock, epoch: Date.parse(clock.server_time) + (received - start) / 2, at: received } : null;
        lastSync = received;
        if (!clock) setCelebration(null);
      } catch { /* Keep a previously synchronized clock working through a connection loss. */ }
      finally { refreshing = false; if (active) void check(); }
    };
    void sync();
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') void sync(); else clearTimeout(timer); });
    return () => { active = false; clearTimeout(timer); foreground.remove(); };
  }, [userId, eventId, enabled]);
  const visible = Boolean(celebration && enabled);
  useEffect(() => { if (visible) onVisibleChange(true); }, [onVisibleChange, visible]);
  useEffect(() => () => onVisibleChange(false), [onVisibleChange]);
  useEffect(() => {
    if (!visible) return;
    Keyboard.dismiss();
    const back = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => back.remove();
  }, [close, visible]);
  return <Modal motion="screen" visible={visible} onRequestClose={close} onDismiss={() => onVisibleChange(false)}>
    {celebration ? <NewYearScreen year={celebration.year} eventTitle={celebration.event_title} timeZone={celebration.time_zone} onClose={close} /> : null}
  </Modal>;
}

export function NewYearScreen({ year, eventTitle, timeZone, onClose }: { year: number; eventTitle: string; timeZone: string; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => { const listener = AppState.addEventListener('change', (state) => setForeground(state === 'active')); return () => listener.remove(); }, []);
  return <View accessibilityViewIsModal style={styles.screen}>
    <StatusBar style="light" />
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({ length: 6 }, (_, index) => <Firework key={`${index}:${width}:${height}`} index={index} width={width} height={height} reduced={reduced} running={foreground} />)}
    </View>
    <ConfettiRain width={width} height={height} reduced={reduced} palette={NEW_YEAR_CONFETTI} delay={200} />
    <SafeAreaView edges={['top','bottom']} style={styles.safe}>
      <View style={styles.top}><Text style={styles.brand}>drink2</Text><Pressable accessibilityRole="button" accessibilityLabel="Close New Year celebration" hitSlop={14} onPress={onClose} style={styles.close}><WiggleIcon name="close" size={18} color="#FFFFFF" /></Pressable></View>
      <View pointerEvents="none" style={styles.message}>
        <Text style={styles.kicker}>HERE’S TO ANOTHER ONE</Text><Text style={styles.title}>Happy{ '\n' }New Year.</Text><Text style={styles.year}>{year}</Text>
        <View style={styles.rule} /><Text style={styles.caption}>Good people. Great memories.{ '\n' }A fresh beginning.</Text>
      </View>
      <View style={styles.bottom}><Text style={styles.event}>{eventTitle}</Text><Text style={styles.zone}>{timeZone.replace(/_/g, ' ')}</Text></View>
    </SafeAreaView>
  </View>;
}
export function Firework({ index, width, height, reduced, running, palette }: { index: number; width: number; height: number; reduced: boolean; running: boolean; palette?: string[] }) {
  const progress = useRef(new Animated.Value(0)).current;
  const particles = useMemo(() => Array.from({ length: 18 }, (_, part) => {
    const angle = part / 18 * Math.PI * 2;
    const distance = Math.min(width * .36, 155) * (part % 3 === 0 ? .7 : 1);
    return {
      opacity: progress.interpolate({ inputRange: [0, .09, .18, .65, 1], outputRange: [0, 0, 1, 1, 0] }),
      transform: [{ translateX: progress.interpolate({ inputRange: [0, .1, 1], outputRange: [0, 0, Math.cos(angle) * distance] }) }, { translateY: progress.interpolate({ inputRange: [0, .1, 1], outputRange: [0, 0, Math.sin(angle) * distance + 30] }) }, { rotate: `${part * 20}deg` }],
    };
  }), [progress, width]);
  useEffect(() => {
    progress.stopAnimation();
    progress.setValue(reduced ? .6 : 0);
    if (reduced || !running) return;
    // Restarted by hand after every burst: Animated.loop can stall after its first lap on the native driver.
    let alive = true;
    let current: Animated.CompositeAnimation | undefined;
    const burst = (first: boolean) => {
      if (!alive) return;
      progress.setValue(0);
      current = Animated.sequence([Animated.delay(first ? index * 260 : 300 + (index % 3) * 140), Animated.timing(progress, { toValue: 1, duration: 1800, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false })]);
      current.start(({ finished }) => { if (finished) burst(false); });
    };
    burst(true);
    return () => { alive = false; current?.stop(); };
  }, [index, progress, reduced, running]);
  const colors = palette ?? ['#FFBE67','#F581C5','#91C9FF','#FFE8AE','#C1A0FF','#FF886F'];
  return <View style={{ position: 'absolute', left: width * [.22,.78,.5,.14,.84,.5][index], top: height * [.17,.25,.09,.68,.76,.9][index] }}>
    {particles.map((style, part) => <Animated.View key={part} style={[{ position: 'absolute', width: part % 3 ? 3 : 2, height: part % 3 ? 5 : 11, borderRadius: 3, backgroundColor: colors[(index + part % 2) % colors.length] }, style]} />)}
  </View>;
}
const styles = StyleSheet.create({
  screen: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000, backgroundColor: '#090C18' }, safe: { flex: 1 },
  top: { minHeight: 68, paddingHorizontal: 27, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, brand: { fontFamily: fonts.bold, fontSize: 23, letterSpacing: -1.5, color: '#F5F1E7' }, close: { width: 31, height: 31, borderRadius: 16, backgroundColor: '#FFFFFF12', alignItems: 'center', justifyContent: 'center' },
  message: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24, paddingBottom: 35 }, kicker: { color: '#B9B7C7', fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 2.3, marginBottom: 21 }, title: { color: '#FFF8E9', fontFamily: fonts.medium, textAlign: 'center', fontSize: 52, lineHeight: 72, letterSpacing: -2.8 }, year: { color: '#E9C993', fontFamily: fonts.regular, fontSize: 57, letterSpacing: -3, marginTop: 13, fontVariant: ['tabular-nums'] }, rule: { backgroundColor: '#FFFFFF26', width: 33, height: 1, marginTop: 29, marginBottom: 19 }, caption: { color: '#B9B7C7', fontFamily: fonts.regular, fontSize: 11, lineHeight: 19, textAlign: 'center' }, bottom: { paddingHorizontal: 30, paddingBottom: 23, alignItems: 'center', gap: 5 }, event: { color: '#D9D7E1', fontFamily: fonts.medium, fontSize: 11 }, zone: { color: '#89899B', fontFamily: fonts.regular, fontSize: 9 },
});
