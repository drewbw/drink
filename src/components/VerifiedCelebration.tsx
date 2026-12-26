import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Reanimated, { cancelAnimation, Easing, interpolate, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useReducedMotion } from '../lib/motionPreferences';
import { finishShowcase, openWhenClear, POPUP_SHOWCASE, useShowcaseTurn } from '../lib/devShowcase';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';
import { SpringPressable } from './Motion';
import { SmoothModal } from './SmoothModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isVerifiedMember } from './VerifiedBadge';
import { EliteDiamond } from './EliteStatus';

type Variant = 'verified' | 'elite';
const COPY: Record<Variant, { title: string; confetti: string[] }> = {
  verified: {
    title: 'You’re verified',
    // Brand blue first, with gold and ink accents so it reads as celebratory but still on-brand.
    confetti: ['#1673E6', '#5FA2F5', '#B9D7FF', '#E2B455', '#F3D88C', '#11110F', '#FF8FAB'],
  },
  elite: {
    title: 'You’re Elite',
    confetti: ['#11110F', '#3F5F86', '#9DB5D1', '#C6D6E8', '#6F706B', '#DCE7F2'],
  },
};

const BLUE = '#1673E6';
const EASE = Easing.bezier(.16, 1, .3, 1);
const BADGE_PATH = 'M8.67 3.96 Q12.00 0.30 15.33 3.96 Q20.27 3.73 20.04 8.67 Q23.70 12.00 20.04 15.33 Q20.27 20.27 15.33 20.04 Q12.00 23.70 8.67 20.04 Q3.73 20.27 3.96 15.33 Q0.30 12.00 3.96 8.67 Q3.73 3.73 8.67 3.96Z';
const storageKey = (userId: string) => `drink2:verified-celebrated:${userId}`;
// Home and Profile can both notice the badge at once; only the first one celebrates.
const claimed = new Set<string>();

/** Shows a one-time celebration the first time this member qualifies for the verified badge. */
export function VerifiedCelebration({ userId, events, friends, onViewProfile }: { userId: string | null | undefined; events: number | null; friends: number | null; onViewProfile?: () => void }) {
  const qualifies = Boolean(userId) && events !== null && friends !== null && isVerifiedMember(events, friends);
  return <Celebration variant="verified" userId={userId} qualifies={qualifies} onViewProfile={onViewProfile} />;
}

const eliteKey = (userId: string) => `drink2:elite-celebrated:${userId}`;
const eliteClaimed = new Set<string>();

/** Shows a one-time celebration the first time this member reaches Elite. */
export function EliteCelebration({ userId, elite, onViewProfile }: { userId: string | null | undefined; elite: boolean; onViewProfile?: () => void }) {
  return <Celebration variant="elite" userId={userId} qualifies={Boolean(userId) && elite} onViewProfile={onViewProfile} />;
}

function Celebration({ variant, userId, qualifies, onViewProfile }: { variant: Variant; userId: string | null | undefined; qualifies: boolean; onViewProfile?: () => void }) {
  const [open, setOpen] = useState(false);

  const turn = useShowcaseTurn(variant);
  useEffect(() => {
    // Dev showcase: celebrate on every reload, in turn, whether or not this account qualifies.
    if (!POPUP_SHOWCASE || !turn || !userId) return;
    return openWhenClear(variant, () => setOpen(true));
  }, [turn, userId, variant]);

  useEffect(() => {
    if (POPUP_SHOWCASE) return;
    const keyFor = variant === 'elite' ? eliteKey : storageKey;
    const claimedSet = variant === 'elite' ? eliteClaimed : claimed;
    if (!qualifies || !userId || claimedSet.has(userId)) return;
    let active = true;
    void AsyncStorage.getItem(keyFor(userId)).then((seen) => {
      if (!active || seen || claimedSet.has(userId)) return;
      claimedSet.add(userId);
      void AsyncStorage.setItem(keyFor(userId), new Date().toISOString()).catch(() => undefined);
      setOpen(true);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [qualifies, userId, variant]);

  const close = () => { setOpen(false); finishShowcase(variant); };
  const [sheetTop, setSheetTop] = useState<number | null>(null);
  return <SmoothModal motion="sheet" scrimColor={colors.scrim} onRequestClose={close} statusBarTranslucent visible={open}>
    <View style={styles.backdrop}>
      <Pressable accessibilityLabel="Close" onPress={close} style={StyleSheet.absoluteFill} />
      {open ? <View onLayout={(event) => setSheetTop(event.nativeEvent.layout.y)}><CelebrationCard variant={variant} onClose={close} onViewProfile={onViewProfile ? () => { close(); onViewProfile(); } : undefined} /></View> : null}
      {open && sheetTop !== null ? <Confetti colors={COPY[variant].confetti} originY={sheetTop + 98} /> : null}
    </View>
  </SmoothModal>;
}

function CelebrationCard({ variant, onClose, onViewProfile }: { variant: Variant; onClose: () => void; onViewProfile?: () => void }) {
  const copyText = COPY[variant];
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const roll = useSharedValue(reduced ? 0 : 1);
  const fade = useSharedValue(reduced ? 1 : 0);
  const copy = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    if (reduced) return;
    fade.value = withDelay(220, withTiming(1, { duration: 260, easing: EASE }));
    roll.value = withDelay(220, withSpring(0, { damping: 14, stiffness: 110, mass: .9 }));
    copy.value = withDelay(520, withTiming(1, { duration: 900, easing: EASE }));
    return () => { [roll, fade, copy].forEach(value => cancelAnimation(value)); };
  }, [copy, fade, reduced, roll]);

  const BADGE = 112;
  const travel = Math.PI * BADGE;
  const badge = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: [{ translateX: roll.value * travel * .55 }, { rotate: `${roll.value * 198}deg` }],
  }));
  const line = (offset: number) => useAnimatedStyle(() => {
    const p = interpolate(copy.value, [offset, Math.min(1, offset + .6)], [0, 1], 'clamp');
    return { opacity: p, transform: [{ translateY: (1 - p) * 12 }] };
  });
  const title = line(0);
  const actions = line(.16);

  return <View style={[styles.card, { marginBottom: sheetGap(insets.bottom) }]}>
    <View style={styles.grip} />
    <Reanimated.View style={[styles.badge, badge]}>
      {variant === 'elite' ? <EliteDiamond size={BADGE} /> : <Svg width={BADGE} height={BADGE} viewBox="0 0 24 24">
        <Path fill={BLUE} d={BADGE_PATH} />
        <Path d="m7.85 12 2.72 2.73 5.57-5.59" fill="none" stroke="#FFFFFF" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.7} />
      </Svg>}
    </Reanimated.View>
    <Reanimated.Text accessibilityRole="header" style={[styles.title, title]}>{copyText.title}</Reanimated.Text>
    <Reanimated.View style={[styles.actions, actions]}>
      <SpringPressable accessibilityRole="button" onPress={onClose} scaleTo={.97} containerStyle={styles.action} style={[styles.button, styles.buttonQuiet]}>
        <Text style={[styles.buttonText, styles.buttonQuietText]}>Close</Text>
      </SpringPressable>
      {onViewProfile ? <SpringPressable accessibilityRole="button" onPress={onViewProfile} scaleTo={.97} containerStyle={styles.action} style={styles.button}>
        <Text style={styles.buttonText}>See profile</Text>
      </SpringPressable> : null}
    </Reanimated.View>
  </View>;
}

const styles = StyleSheet.create({
  backdrop: FLOATING_HOST,
  card: { ...FLOATING_SHEET, overflow: 'hidden', paddingHorizontal: 22, paddingTop: 10, paddingBottom: 22, backgroundColor: colors.canvas },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 24 },
  badge: { alignSelf: 'center', width: 112, height: 112, marginTop: 8 },
  title: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 28, lineHeight: 36, letterSpacing: -.6, textAlign: 'center', marginTop: 24 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 24 },
  action: { flex: 1 },
  button: { height: 56, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  buttonQuiet: { backgroundColor: colors.surface },
  buttonQuietText: { color: colors.ink },
  buttonText: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 15.5, lineHeight: 21 },
  piece: { position: 'absolute' },
});
const PIECES = 46;
const DURATION = 2600;

/** Strip confetti that bursts up from behind the badge, then tumbles and drifts down. */
export function Confetti({ originY: badgeY, colors: palette }: { originY: number; colors: string[] }) {
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const t = useSharedValue(0);
  const [pieces] = useState(() => Array.from({ length: PIECES }, (_, index) => {
    const angle = -Math.PI / 2 + (Math.random() - .5) * Math.PI * 1.15;
    const speed = 520 + Math.random() * 520;
    return {
      vx: Math.cos(angle) * speed * .85,
      vy: Math.sin(angle) * speed,
      spin: (Math.random() - .5) * 1440,
      flip: 2 + Math.random() * 5,
      sway: 10 + Math.random() * 22,
      w: 5 + Math.random() * 5,
      h: 9 + Math.random() * 8,
      round: Math.random() < .22,
      color: palette[index % palette.length],
      delay: Math.random() * .08,
    };
  }));
  useEffect(() => {
    if (reduced) return;
    t.value = withDelay(380, withTiming(1, { duration: DURATION, easing: Easing.linear }));
    return () => cancelAnimation(t);
  }, [reduced, t]);
  if (reduced) return null;
  // Origin: roughly where the badge sits on the card.
  const originX = width / 2;
  const originY = badgeY;
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    {pieces.map((piece, index) => <ConfettiPiece key={index} piece={piece} t={t} originX={originX} originY={originY} />)}
  </View>;
}

type Piece = { vx: number; vy: number; spin: number; flip: number; sway: number; w: number; h: number; round: boolean; color: string; delay: number };

function ConfettiPiece({ piece, t, originX, originY }: { piece: Piece; t: SharedValue<number>; originX: number; originY: number }) {
  const style = useAnimatedStyle(() => {
    const local = Math.max(0, t.value - piece.delay) / (1 - piece.delay);
    const s = local * DURATION / 1000; // seconds
    // Air drag eases the burst; gravity then takes over for a soft, floaty fall.
    const drag = (1 - Math.exp(-3.2 * s)) / 3.2;
    const x = piece.vx * drag + Math.sin(s * piece.flip) * piece.sway;
    const y = piece.vy * drag + 260 * s * s;
    return {
      opacity: local <= 0 ? 0 : interpolate(local, [0, .04, .7, 1], [0, 1, 1, 0]),
      transform: [
        { translateX: originX + x - piece.w / 2 },
        { translateY: originY + y - piece.h / 2 },
        { rotate: `${piece.spin * s}deg` },
        { scaleY: piece.round ? 1 : Math.cos(s * piece.flip * 2.2) },
      ],
    };
  });
  return <Reanimated.View style={[styles.piece, { width: piece.w, height: piece.round ? piece.w : piece.h, borderRadius: piece.round ? piece.w / 2 : 1.5, backgroundColor: piece.color }, style]} />;
}
