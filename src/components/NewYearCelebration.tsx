import { SmoothModal as Modal } from './SmoothModal';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, BackHandler, Easing, Keyboard, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Reanimated, { cancelAnimation, Easing as REasing, interpolate, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { getEventClock, eventNewYearMoment, type EventClock } from '../lib/eventClock';
import { useReducedMotion } from '../lib/motionPreferences';
import { withTimeout } from '../lib/network';
import { fonts } from '../theme';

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

export function NewYearScreen({ year, eventTitle, onClose }: { year: number; eventTitle: string; timeZone?: string; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => { const listener = AppState.addEventListener('change', (state) => setForeground(state === 'active')); return () => listener.remove(); }, []);
  useEffect(() => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); }, []);
  const stars = useMemo(() => Array.from({ length: 46 }, () => ({ x: Math.random() * width, y: Math.random() * height * .62, size: Math.random() < .15 ? 2.4 : 1.4, opacity: .18 + Math.random() * .45 })), [height, width]);
  const intro = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    intro.value = withDelay(380, withTiming(1, { duration: 1100, easing: REasing.bezier(.16, 1, .3, 1) }));
    return () => cancelAnimation(intro);
  }, [intro, reduced]);
  const title = useAnimatedStyle(() => ({ opacity: intro.value, transform: [{ translateY: (1 - intro.value) * 18 }] }));
  const footer = useAnimatedStyle(() => ({ opacity: interpolate(intro.value, [.5, 1], [0, 1], 'clamp') }));
  const digits = String(year).split('');

  return <View accessibilityViewIsModal style={styles.screen}>
    <StatusBar style="light" />
    <LinearGradient colors={['#03050C', '#070B1C', '#0E1530']} locations={[0, .55, 1]} style={StyleSheet.absoluteFill} />
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {stars.map((star, index) => <View key={index} style={{ position: 'absolute', left: star.x, top: star.y, width: star.size, height: star.size, borderRadius: star.size, backgroundColor: '#FFFFFF', opacity: star.opacity }} />)}
      {reduced ? null : Array.from({ length: SHELLS }, (_, index) => <Shell key={`${index}:${width}:${height}`} index={index} width={width} height={height} running={foreground} />)}
    </View>
    <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
      <View style={styles.top}>
        <Text style={styles.brand}>drink2</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close New Year celebration" hitSlop={14} onPress={onClose} style={({ pressed }) => [styles.close, pressed && styles.closePressed]}>
          <Ionicons name="close" size={20} color="#FFFFFF" />
        </Pressable>
      </View>
      <View pointerEvents="none" style={styles.message}>
        <Reanimated.Text accessibilityRole="header" style={[styles.title, title]}>Happy New Year</Reanimated.Text>
        <View accessible accessibilityLabel={String(year)} style={styles.yearRow}>
          {digits.map((digit, index) => <Digit key={index} digit={digit} delay={760 + index * 110} reduced={reduced} />)}
        </View>
      </View>
      <Reanimated.View style={[styles.bottom, footer]}>
        {eventTitle ? <Text numberOfLines={1} style={styles.event}>{eventTitle}</Text> : null}
        <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.cheers, pressed && styles.cheersPressed]}>
          <Text style={styles.cheersText}>Cheers</Text>
        </Pressable>
      </Reanimated.View>
    </SafeAreaView>
  </View>;
}

/** One digit of the year: drops in from above and settles on a soft spring. */
function Digit({ digit, delay, reduced }: { digit: string; delay: number; reduced: boolean }) {
  const p = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    p.value = withDelay(delay, withSpring(1, { damping: 13, stiffness: 120, mass: .8 }));
    return () => cancelAnimation(p);
  }, [delay, p, reduced]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, p.value * 1.6),
    transform: [{ translateY: (1 - p.value) * -46 }, { scale: .82 + .18 * p.value }],
  }));
  return <Reanimated.Text style={[styles.digit, style]}>{digit}</Reanimated.Text>;
}

// ── Fireworks ────────────────────────────────────────────────────────────────────────────────────
const SHELLS = 5;
const SHELL_MS = 2900;
const BURST_AT = .24; // share of a shell's life spent climbing
const SPARKS = 34;
const CORE = 12;
const DRAG = 2.4;
// Mostly champagne and warm white, with the odd coloured shell so it reads as a night sky, not a party pack.
const SHELL_COLORS = [
  ['#FFE6B0', '#F3C979', '#FFFFFF'],
  ['#FFFFFF', '#FFF2D6', '#F3C979'],
  ['#FFC2DA', '#FF8FB8', '#FFF0F5'],
  ['#BFE0FF', '#7DB4FF', '#FFFFFF'],
  ['#FFE6B0', '#FFB36B', '#FFF6E2'],
  ['#D9C8FF', '#B79BFF', '#FFFFFF'],
];

type ShellPlan = { x: number; y: number; launchX: number; radius: number; palette: string[]; glitter: boolean; tilt: number };

function planShell(width: number, height: number, index: number): ShellPlan {
  const x = width * (.16 + Math.random() * .68);
  return {
    x,
    y: height * (.1 + Math.random() * .3),
    launchX: x + (Math.random() - .5) * 40,
    radius: Math.min(width * .3, 140) * (.8 + Math.random() * .35),
    palette: SHELL_COLORS[(index + Math.floor(Math.random() * SHELL_COLORS.length)) % SHELL_COLORS.length],
    glitter: Math.random() < .45,
    tilt: Math.random() * Math.PI * 2,
  };
}

/**
 * One firework, relaunched for as long as it is mounted: a rocket climbs from below the screen, flashes, and
 * bursts into streaks that slow on air drag, droop under gravity, shrink to sparks and fade (some twinkling out).
 */
function Shell({ index, width, height, running }: { index: number; width: number; height: number; running: boolean }) {
  const t = useSharedValue(0);
  const [plan, setPlan] = useState(() => planShell(width, height, index));
  const [lap, setLap] = useState(0);
  const relaunch = useCallback(() => { setPlan(planShell(width, height, index)); setLap((value) => value + 1); }, [height, index, width]);
  useEffect(() => {
    if (!running) return;
    t.value = 0;
    const wait = lap === 0 ? 350 + index * 560 : 120 + Math.random() * 900;
    t.value = withDelay(wait, withTiming(1, { duration: SHELL_MS, easing: REasing.linear }, (finished) => { if (finished) scheduleOnRN(relaunch); }));
    return () => cancelAnimation(t);
  }, [index, lap, relaunch, running, t]);

  const rocket = useAnimatedStyle(() => {
    const q = Math.min(1, t.value / BURST_AT);
    const eased = 1 - (1 - q) * (1 - q);
    return {
      opacity: t.value <= 0 || t.value >= BURST_AT ? 0 : interpolate(q, [0, .1, .85, 1], [0, 1, 1, 0]),
      transform: [{ translateX: (plan.launchX - plan.x) * (1 - eased) }, { translateY: (height + 20 - plan.y) * (1 - eased) }],
    };
  });
  const flash = useAnimatedStyle(() => {
    const f = interpolate(t.value, [BURST_AT, BURST_AT + .02, BURST_AT + .14], [0, 1, 0], 'clamp');
    return { opacity: f * .5, transform: [{ scale: .4 + (1 - f) * .9 }] };
  });

  const sparks = useMemo(() => [
    ...Array.from({ length: SPARKS }, (_, part) => ({ angle: plan.tilt + part / SPARKS * Math.PI * 2 + (Math.random() - .5) * .08, speed: 1 + (Math.random() - .5) * .1, color: plan.palette[part % plan.palette.length], phase: Math.random() * 6.28, long: true })),
    ...Array.from({ length: CORE }, (_, part) => ({ angle: plan.tilt + part / CORE * Math.PI * 2 + .2, speed: .52, color: plan.palette[1], phase: Math.random() * 6.28, long: false })),
  ], [plan]);

  return <>
    <Reanimated.View style={[styles.rocket, { left: plan.x - 1.25, top: plan.y - 9, backgroundColor: plan.palette[0] }, rocket]} />
    <View style={{ position: 'absolute', left: plan.x, top: plan.y }}>
      <Reanimated.View style={[styles.flash, { backgroundColor: plan.palette[2] }, flash]} />
      {sparks.map((spark, part) => <Spark key={`${lap}:${part}`} t={t} spark={spark} radius={plan.radius} glitter={plan.glitter} />)}
    </View>
  </>;
}

function Spark({ t, spark, radius, glitter }: { t: SharedValue<number>; spark: { angle: number; speed: number; color: string; phase: number; long: boolean }; radius: number; glitter: boolean }) {
  const velocity = radius * DRAG * spark.speed;
  const cos = Math.cos(spark.angle);
  const sin = Math.sin(spark.angle);
  const style = useAnimatedStyle(() => {
    if (t.value < BURST_AT) return { opacity: 0 };
    const life = (t.value - BURST_AT) / (1 - BURST_AT);
    const s = life * SHELL_MS * (1 - BURST_AT) / 1000;
    const travel = velocity * (1 - Math.exp(-DRAG * s)) / DRAG;
    const fall = 34 * s * s;
    const fade = life < .55 ? 1 : Math.max(0, 1 - (life - .55) / .45);
    const twinkle = glitter && life > .4 ? .35 + .65 * Math.abs(Math.sin(s * 22 + spark.phase)) : 1;
    // Streaks while fast, sparks once they've slowed.
    const stretch = interpolate(life, [0, .3, 1], [1, .45, .2], 'clamp');
    return {
      opacity: fade * twinkle * interpolate(life, [0, .03], [0, 1], 'clamp'),
      transform: [
        { translateX: cos * travel },
        { translateY: sin * travel + fall },
        { rotate: `${spark.angle}rad` },
        { scaleX: stretch },
        { scale: interpolate(life, [0, 1], [1, .55]) },
      ],
    };
  });
  return <Reanimated.View style={[spark.long ? styles.spark : styles.core, { backgroundColor: spark.color }, style]} />;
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
  screen: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000, backgroundColor: '#03050C' },
  safe: { flex: 1 },
  top: { minHeight: 64, paddingHorizontal: 24, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { fontFamily: fonts.extraBold, fontSize: 22, color: '#FFFFFF' },
  close: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF14', alignItems: 'center', justifyContent: 'center' },
  closePressed: { backgroundColor: '#FFFFFF26' },
  message: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 },
  title: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 40, lineHeight: 48, textAlign: 'center', alignSelf: 'stretch' },
  yearRow: { flexDirection: 'row', marginTop: 4 },
  digit: { color: '#F3C979', fontFamily: fonts.extraBold, fontSize: 112, lineHeight: 128, fontVariant: ['tabular-nums'], paddingHorizontal: 1 },
  bottom: { paddingHorizontal: 22, paddingBottom: 14, alignItems: 'center', gap: 18 },
  event: { color: '#C9C8D6', fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, textAlign: 'center', alignSelf: 'stretch' },
  cheers: { alignSelf: 'stretch', height: 56, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  cheersPressed: { opacity: .88 },
  cheersText: { color: '#0B0B0D', fontFamily: fonts.bold, fontSize: 15.5, lineHeight: 21 },
  rocket: { position: 'absolute', width: 2.5, height: 18, borderRadius: 2 },
  flash: { position: 'absolute', left: -40, top: -40, width: 80, height: 80, borderRadius: 40 },
  spark: { position: 'absolute', left: -7, top: -1.25, width: 14, height: 2.5, borderRadius: 2 },
  core: { position: 'absolute', left: -2, top: -2, width: 4, height: 4, borderRadius: 2 },
});
