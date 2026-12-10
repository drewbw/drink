import { useCallback, useRef } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Reanimated, { Easing, makeMutable, useAnimatedStyle, useDerivedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useUnseenMoments } from './HomeMomentsEntry';
import { PAGER, momentsOffset, myBarOffset } from '../lib/homeSwipe';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

export type NavPage = 'Mix' | 'Home' | 'Moments';
const PAGES: NavPage[] = ['Mix', 'Home', 'Moments'];
const POSITION: Record<NavPage, -1 | 0 | 1> = { Mix: -1, Home: 0, Moments: 1 };
const PAD = 3;
const KNOB = 34;
// Between two pages the knob's front edge runs ahead and its back edge follows (the curves below, which work in
// either direction), and it squeezes this many points thin at the midpoint.
const LEAD = .55;
const TRAIL = 1.7;
const SQUEEZE = 4;
/** The knob's edges, in segments from Mix, for a place 0–2. */
function edges(place: number, still: boolean) {
  'worklet';
  const page = Math.min(1, Math.floor(place));
  const t = place - page;
  if (still || t <= 0) return { start: place, end: place + 1, between: 0 };
  return { start: page + Math.pow(t, TRAIL), end: page + Math.pow(t, LEAD) + 1, between: Math.sin(Math.PI * t) };
}

/** iOS (and taps): where the knob is heading. -1 Mix, 0 Home, 1 Moments. Android follows the pages themselves. */
const target = makeMutable(0);
export function pointNavSlider(position: -1 | 0 | 1, animate = true) {
  target.value = animate ? withTiming(position, { duration: 220, easing: Easing.out(Easing.cubic) }) : position;
}

/** A page that has to be reached through Home (Mix → Moments): Home carries on to it as soon as it's showing. */
export const pendingPage: { page: NavPage | null } = { page: null };

/** Outline icons on the track; the knob's copy is filled, so the page you're on reads solid. */
function Icon({ page, color, filled }: { page: NavPage; color: string; filled: boolean }) {
  if (page === 'Mix') return <MaterialCommunityIcons name="glass-cocktail" size={19} color={color} />;
  if (page === 'Home') return <Ionicons name={filled ? 'home' : 'home-outline'} size={17} color={color} />;
  return <Ionicons name={filled ? 'aperture' : 'aperture-outline'} size={19} color={color} />;
}

/** One icon slot: it swells a touch as the knob arrives on it (both copies alike, so they stay in register). */
function Slot({ index, place, segment, children }: { index: number; place: SharedValue<number>; segment: number; children: React.ReactNode }) {
  const swell = useAnimatedStyle(() => ({ transform: [{ scale: 1 + .12 * Math.max(0, 1 - Math.abs(place.value - index)) }] }));
  return <Reanimated.View style={[s.segment, { width: segment }, swell]}>{children}</Reanimated.View>;
}

/**
 * Mix · Home · Moments, as three icons. A dark knob sits under the page you're on and slides as you go; on
 * Android it follows your finger mid-swipe, because it reads the same values that move the pages. Between pages it
 * moves like a drop of liquid: it stretches toward where it's going and squeezes thin, then settles round. The white
 * icons inside the knob are a second, filled copy clipped to it, so the colour wipes across as it slides, and the
 * icon it lands on swells a touch. Moving between pages is silent: no vibration.
 */
export function NavSlider({ page, onSelect }: { page: NavPage; onSelect: (page: NavPage) => void }) {
  const reduced = useReducedMotion();
  const unseen = useUnseenMoments();
  const select = useRef(onSelect);
  select.current = onSelect;
  const SEGMENT = useWindowDimensions().width < 380 ? 46 : 50;

  useFocusEffect(useCallback(() => {
    // Arrived on Home on the way somewhere else (Mix → Moments): the knob keeps going and so do we.
    const next = page === 'Home' && pendingPage.page && pendingPage.page !== 'Home' ? pendingPage.page : null;
    pendingPage.page = null;
    pointNavSlider(POSITION[next ?? page], !reduced);
    if (next) select.current(next);
  }, [page, reduced]));

  // Where the knob is, 0 (Mix) to 2 (Moments), and how far it is between two pages (0 at rest, 1 halfway).
  const place = useDerivedValue(() => Math.max(-1, Math.min(1, PAGER ? (1 - momentsOffset.value) - (1 - myBarOffset.value) : target.value)) + 1);
  const knob = useAnimatedStyle(() => {
    const { start, end, between } = edges(place.value, reduced);
    return { left: PAD + start * SEGMENT, width: (end - start) * SEGMENT, top: PAD + between * SQUEEZE / 2, height: KNOB - between * SQUEEZE };
  });
  const inverse = useAnimatedStyle(() => {
    const { start, between } = edges(place.value, reduced);
    return { transform: [{ translateX: -start * SEGMENT }, { translateY: -between * SQUEEZE / 2 }] };
  });
  const press = (next: NavPage) => {
    if (next === page) return;
    pointNavSlider(POSITION[next], !reduced);
    onSelect(next);
  };
  const segment = { width: SEGMENT }, row = { width: SEGMENT * 3 };
  const icons = (light: boolean) => PAGES.map((item, index) => <Slot key={item} index={index} place={place} segment={SEGMENT}><Icon page={item} color={light ? colors.inverse : colors.muted} filled={light} /></Slot>);

  return <View accessibilityRole="tablist" style={[s.track, { width: SEGMENT * 3 + PAD * 2 }]}>
    <View style={[s.row, row]}>{icons(false)}</View>
    <Reanimated.View pointerEvents="none" style={[s.knob, knob]}>
      <Reanimated.View style={[s.row, row, inverse]}>{icons(true)}</Reanimated.View>
    </Reanimated.View>
    <View style={[s.row, row, StyleSheet.absoluteFill, s.touch]}>
      {PAGES.map((item) => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: item === page }}
        accessibilityLabel={item === 'Moments' && unseen ? `Moments, ${unseen} unseen` : item} hitSlop={{ top: 6, bottom: 6 }} onPress={() => press(item)} style={[s.segment, segment]} />)}
    </View>
    {unseen > 0 ? <View pointerEvents="none" style={s.badge}><Text maxFontSizeMultiplier={1.4} style={s.badgeText}>{unseen > 99 ? '99+' : unseen}</Text></View> : null}
  </View>;
}

const s = StyleSheet.create({
  track: { height: KNOB + PAD * 2, padding: PAD, borderRadius: (KNOB + PAD * 2) / 2, backgroundColor: colors.surface },
  row: { flexDirection: 'row' },
  touch: { left: PAD, top: PAD },
  segment: { height: KNOB, alignItems: 'center', justifyContent: 'center' },
  knob: { position: 'absolute', borderRadius: KNOB / 2, overflow: 'hidden', backgroundColor: colors.ink },
  badge: { position: 'absolute', top: -5, right: -4, minWidth: 18, minHeight: 18, paddingHorizontal: 4, paddingVertical: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.ink, borderWidth: 2, borderColor: colors.canvas },
  badgeText: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 9.5, lineHeight: 13, fontVariant: ['tabular-nums'] },
});
