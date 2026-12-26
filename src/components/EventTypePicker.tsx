import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

import { SpringPressable } from './Motion';
import { useReducedMotion } from '../lib/motionPreferences';
import { CRASH_PAD_TAGLINE } from '../lib/crashPad';
import { CRASH_PAD, EVENT_TYPES, type EventType } from '../lib/events';
import { colors, fonts } from '../theme';

/** `base` is the resting card, `liquid` rises inside it when picked, `deep` marks the pick. */
type Tone = { base: string; liquid: string; deep: string };
/** The kinds on offer here; anything older falls back to Other. */
type Shown = 'party' | 'wedding' | 'meal' | 'other' | 'crash_pad';
const TONES: Record<Shown, Tone> = {
  party: { base: '#FFF8E6', liquid: '#FFE7A8', deep: '#A87412' },
  wedding: { base: '#FDF1F4', liquid: '#F9D3DE', deep: '#B9567A' },
  meal: { base: '#F1F7EC', liquid: '#D2E8C2', deep: '#54823C' },
  other: { base: '#F4F1FB', liquid: '#DDD3F5', deep: '#7560B0' },
  crash_pad: { base: '#EEF4FC', liquid: '#CADCF7', deep: '#4C70B0' },
};

const sparkle = (x: number, y: number, r: number) => `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`;

const ART: Record<Shown, ReactNode> = {
  // A mirror ball.
  party: <>
    <Path d="M40 4V20" stroke="#D9A441" strokeWidth={2.5} strokeLinecap="round" />
    <Rect x={35} y={16} width={10} height={7} rx={2.5} fill="#D9A441" />
    <Circle cx={40} cy={46} r={25} fill="#F7C65B" />
    <Path d="M40 21A25 25 0 0 0 40 71A36 36 0 0 1 40 21Z" fill="#FBDD94" />
    <G fill="none" stroke="#FFF8E6" strokeWidth={2}>
      <Ellipse cx={40} cy={46} rx={11} ry={25} />
      <Path d="M18.5 33.5Q40 40 61.5 33.5M15 46Q40 54 65 46M18.5 58.5Q40 67 61.5 58.5" />
    </G>
    <Path d={sparkle(67, 20, 8)} fill="#F29CB4" />
    <Path d={sparkle(12, 24, 6)} fill="#8FB6EA" />
    <Path d={sparkle(71, 66, 5)} fill="#E9AE3C" />
  </>,
  // Linked rings under a heart.
  wedding: <>
    <Circle cx={29} cy={51} r={17} fill="none" stroke="#E58DA8" strokeWidth={6} />
    <Circle cx={51} cy={51} r={17} fill="none" stroke="#F0B95E" strokeWidth={6} />
    <Path d="M40 38A17 17 0 0 1 45.6 47.5" fill="none" stroke="#E58DA8" strokeWidth={6} />
    <Path d="M40 27C31 21 29 16 31 12C33.200 8 38 8.500 40 12.500C42 8.500 46.800 8 49 12C51 16 49 21 40 27Z" fill="#E77898" />
    <Path d={sparkle(67, 25, 6)} fill="#F0B95E" />
    <Path d={sparkle(13, 24, 5)} fill="#EFA9BE" />
  </>,
  // A full bowl, still steaming.
  meal: <>
    <Path d="M32 22Q28 17 32 12T32 3M46 22Q42 17 46 12T46 3" fill="none" stroke="#B5D3A2" strokeWidth={3} strokeLinecap="round" />
    <Circle cx={28} cy={40} r={10} fill="#F08D73" />
    <Circle cx={54} cy={41} r={8} fill="#F08D73" />
    <Path d="M32 42C31 30 39 25 49 26C50 36 44 43 32 42Z" fill="#7DB262" />
    <Path d="M13 42C12 33 17 29 24 29C27 36 23 43 13 42Z" fill="#96C67D" />
    <Path d="M10 42H70C70 58 58 70 40 70S10 58 10 42Z" fill="#F6C566" />
    <Path d="M10 42H70Q70 46 69 49H11Q10 46 10 42Z" fill="#FBDD9B" />
    <Rect x={29} y={69} width={22} height={5} rx={2.5} fill="#E2AA45" />
  </>,
  // Whatever shape the night takes.
  other: <>
    <Circle cx={25} cy={28} r={15} fill="#F6A9BC" />
    <Rect x={42} y={13} width={27} height={27} rx={8} fill="#A892E0" transform="rotate(10 55 26)" />
    <Path d="M11 68A15 15 0 0 1 41 68Q41 70 39 70H13Q11 70 11 68Z" fill="#8FBDEB" />
    <Path d={sparkle(57, 57, 18)} fill="#F6C566" />
  </>,
  // Moon over a pillow-soft cloud.
  crash_pad: <>
    <Path d="M38 9A23 23 0 1 0 60 49A27 27 0 0 1 38 9Z" fill="#F7CD6E" />
    <Path d="M23 72A11 11 0 0 1 22 50A15 15 0 0 1 50 47A12.500 12.500 0 0 1 60 72Z" fill="#FFFFFF" />
    <Path d="M23 72A11 11 0 0 1 13 57Q19 66 32 66H70Q67 72 60 72Z" fill="#DCE8FA" />
    <Path d={sparkle(62, 17, 7)} fill="#8FB0E6" />
    <Path d={sparkle(74, 34, 4)} fill="#F2A9BC" />
  </>,
};

const shown = (type: EventType): Shown => type in TONES ? type as Shown : 'other';

/** The kind of night as a small pastel tile. */
export function EventTypeArt({ type, size }: { type: EventType; size: number }) {
  const kind = shown(type), art = Math.round(size * .7);
  return <View style={{ width: size, height: size, borderRadius: size * .32, backgroundColor: TONES[kind].base, alignItems: 'center', justifyContent: 'center' }}><Svg height={art} viewBox="0 0 80 80" width={art}>{ART[kind]}</Svg></View>;
}

const RISE = 170;

function TypeCard({ type, label, caption, selected, onPress }: { type: EventType; label: string; caption?: string; selected: boolean; onPress: () => void }) {
  const tone = TONES[shown(type)];
  const reduced = useReducedMotion();
  const fill = useRef(new Animated.Value(selected ? 1 : 0)).current;
  const pop = useRef(new Animated.Value(selected ? 1 : 0)).current;
  useEffect(() => {
    const toValue = selected ? 1 : 0;
    if (reduced) { fill.setValue(toValue); pop.setValue(toValue); return; }
    const motion = Animated.parallel([
      Animated.spring(fill, { toValue, damping: selected ? 12 : 20, stiffness: 90, mass: 1, useNativeDriver: true, isInteraction: false }),
      Animated.spring(pop, { toValue, damping: selected ? 9 : 18, stiffness: 190, mass: .7, useNativeDriver: true, isInteraction: false }),
    ]);
    motion.start();
    return () => motion.stop();
  }, [fill, pop, reduced, selected]);
  const motion = useMemo(() => ({
    // The surface slides sideways as it rises, so the crest rolls through the card and settles.
    liquid: { transform: [
      { translateY: fill.interpolate({ inputRange: [0, 1], outputRange: [RISE, 0] }) },
      { translateX: fill.interpolate({ inputRange: [0, 1], outputRange: [-70, 0] }) },
    ] },
    art: { transform: [
      { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) },
      { rotate: pop.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-7deg'] }) },
      { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [1, 1.1] }) },
    ] },
    tick: { opacity: pop.interpolate({ inputRange: [0, .4], outputRange: [0, 1], extrapolate: 'clamp' }), transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [.3, 1] }) }] },
  }), [fill, pop]);

  return <SpringPressable accessibilityLabel={caption ? `${label}. ${caption}` : label} accessibilityRole="radio" accessibilityState={{ selected }} containerStyle={caption ? styles.wideWrap : styles.cardWrap} haptic={false} onPress={onPress} scaleTo={.95} style={[styles.card, caption ? styles.wide : null, { backgroundColor: tone.base }]}>
    <Animated.View pointerEvents="none" style={[styles.liquid, caption ? styles.wideLiquid : null, motion.liquid]}>
      <Svg height="100%" preserveAspectRatio="none" viewBox="0 0 400 100" width="100%"><Path d="M0 7Q50 -5 100 7T200 7T300 7T400 7V100H0Z" fill={tone.liquid} /></Svg>
    </Animated.View>
    <Animated.View pointerEvents="none" style={[styles.art, caption ? styles.wideArt : null, motion.art]}><Svg height={78} viewBox="0 0 80 80" width={78}>{ART[shown(type)]}</Svg></Animated.View>
    <View style={caption ? styles.wideCopy : styles.copy}>
      <Text style={styles.label}>{label}</Text>
      {caption ? <Text style={styles.caption}>{caption}</Text> : null}
    </View>
    <Animated.View pointerEvents="none" style={[styles.tick, { backgroundColor: tone.deep }, motion.tick]}><Ionicons color={colors.inverse} name="checkmark" size={14} /></Animated.View>
  </SpringPressable>;
}

/** Soft illustrated cards, one color per kind of night. Tapping the picked card clears it. */
export function EventTypePicker({ value, onChange }: { value: EventType | null; onChange: (value: EventType | null) => void }) {
  return <View accessibilityLabel="Event type" accessibilityRole="radiogroup" style={styles.grid}>
    {EVENT_TYPES.map((type) => <TypeCard caption={type.value === CRASH_PAD ? `${CRASH_PAD_TAGLINE}: Wi-Fi, beds, house notes` : undefined} key={type.value} label={type.label} onPress={() => onChange(value === type.value ? null : type.value)} selected={value === type.value} type={type.value} />)}
  </View>;
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  cardWrap: { width: '48.5%' }, wideWrap: { width: '100%' },
  card: { minHeight: 126, borderRadius: 24, padding: 16, overflow: 'hidden' },
  wide: { minHeight: 112, justifyContent: 'center' },
  liquid: { position: 'absolute', left: '-50%', width: '200%', top: '44%', bottom: -40 },
  // High enough that the crest clears the text instead of running through it.
  wideLiquid: { top: '10%' },
  art: { position: 'absolute', right: 10, bottom: 8 }, wideArt: { right: 38, bottom: 16 },
  copy: { paddingRight: 24 }, wideCopy: { paddingRight: 116 },
  label: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, letterSpacing: -.2 },
  caption: { color: '#50524E', fontFamily: fonts.regular, fontSize: 11, lineHeight: 16, marginTop: 4 },
  tick: { position: 'absolute', right: 12, top: 12, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
