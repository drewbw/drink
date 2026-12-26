import { useCallback, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Reanimated, { Easing, makeMutable, useAnimatedStyle, useDerivedValue, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { useUnseenMoments } from './HomeMomentsEntry';
import { PAGER, momentsOffset, myBarOffset } from '../lib/homeSwipe';
import { LIQUID } from '../lib/liquid';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

export type NavPage = 'Mix' | 'Home' | 'Moments';
const PAGES: NavPage[] = ['Mix', 'Home', 'Moments'];
const POSITION: Record<NavPage, -1 | 0 | 1> = { Mix: -1, Home: 0, Moments: 1 };
const HEIGHT = 42;
/** Every slot's contents are laid out this wide and centred on the slot, so only transforms change as it moves. */
const CELL = 96;
/** The line under the open page. */
const LINE = 16;
// Between two pages the line's front edge runs ahead and its back edge follows (the curves below, which work in
// either direction), so it stretches out and gathers itself up again.
const LEAD = .55;
const TRAIL = 1.7;

/** Where the three slots start and end with each page open: the open page's slot fits its word, the others share the rest. */
type Rest = { start: number[]; end: number[] };
function restingSlots(words: number[], total: number): Rest[] {
  return words.map((word, open) => {
    const widths = words.map((_, index) => index === open ? word : (total - word) / 2);
    const end = widths.map((_, index) => widths.slice(0, index + 1).reduce((sum, width) => sum + width, 0));
    return { start: end.map((edge, index) => edge - widths[index]), end };
  });
}
/** The middle of one slot for a place 0–2. */
function centre(place: number, index: number, rest: Rest[]) {
  'worklet';
  const page = Math.min(1, Math.floor(place));
  const t = place - page;
  const at = (rest[page].start[index] + rest[page].end[index]) / 2, next = (rest[page + 1].start[index] + rest[page + 1].end[index]) / 2;
  return at + (next - at) * t;
}
/** The line's edges for a place 0 (Mix) to 2 (Moments): centred under the open page. */
function lineEdges(place: number, still: boolean, rest: Rest[]) {
  'worklet';
  const page = Math.min(1, Math.floor(place));
  const t = place - page;
  const from = (rest[page].start[page] + rest[page].end[page]) / 2, to = (rest[page + 1].start[page + 1] + rest[page + 1].end[page + 1]) / 2;
  const back = still ? t : Math.pow(t, TRAIL), front = still ? t : Math.pow(t, LEAD);
  return { start: from + (to - from) * back - LINE / 2, end: from + (to - from) * front + LINE / 2 };
}

/** iOS (and taps): where the slider is heading. -1 Mix, 0 Home, 1 Moments. Android follows the pages themselves. */
const target = makeMutable(0);
export function pointNavSlider(position: -1 | 0 | 1, animate = true) {
  target.value = animate ? withTiming(position, { duration: 220, easing: Easing.out(Easing.cubic) }) : position;
}

/** A page that has to be reached through Home (Mix → Moments): Home carries on to it as soon as it's showing. */
export const pendingPage: { page: NavPage | null } = { page: null };

/** One hand for all three: the same fine line, round ends and optical size. */
const ICONS: Record<NavPage, React.ReactNode> = {
  Mix: <Path d="M4.200 4.250H19.800L12 12.900ZM7.300 7.700H16.700M12 12.900V20M8.200 20.250H15.800" />,
  Home: <Path d="M3.750 10.900 11 4.700Q12 3.850 13 4.700L20.250 10.900V17.750Q20.250 20.250 17.750 20.250H6.250Q3.750 20.250 3.750 17.750ZM9.500 16.200H14.500" />,
  Moments: <><Circle cx={12} cy={12} r={8.750} /><Path d="M14.020 8.500 19.040 17.200M9.980 8.500H20.030M7.960 12 12.980 3.300M9.980 15.500 4.960 6.800M14.020 15.500H3.970M16.040 12 11.020 20.700" /></>,
};
function Icon({ page, color }: { page: NavPage; color: string }) {
  return <Svg accessible={false} fill="none" height={20} stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.6} viewBox="0 0 24 24" width={20}>{ICONS[page]}</Svg>;
}

type SlotProps = { page: NavPage; index: number; place: SharedValue<number>; rest: Rest[]; down: SharedValue<number>; still: boolean; fontSize: number; unseen: number };

/** One page: its icon, which becomes its name as the page arrives. It dips under the finger and springs back. */
function Slot({ page, index, place, rest, down, still, fontSize, unseen }: SlotProps) {
  const move = useAnimatedStyle(() => ({ transform: [{ translateX: centre(place.value, index, rest) - CELL / 2 }] }));
  const dip = useAnimatedStyle(() => {
    const pressed = down.value === index && !still;
    return { transform: [{ scale: withSpring(pressed ? .86 : 1, pressed ? LIQUID.pressIn : LIQUID.pressOut) }] };
  });
  // The icon is gone before the name is readable, so the two never sit on top of each other.
  const icon = useAnimatedStyle(() => {
    const gone = Math.min(1, Math.max(0, (1 - Math.abs(place.value - index) - .3) / .3));
    return { opacity: 1 - gone, transform: [{ scale: 1 - .3 * gone }] };
  });
  const word = useAnimatedStyle(() => {
    const here = Math.min(1, Math.max(0, (1 - Math.abs(place.value - index) - .5) / .4));
    return { opacity: here, transform: [{ scale: .88 + .12 * here }] };
  });
  const count = unseen > 0 ? <Text allowFontScaling={false} style={s.count}>{unseen > 99 ? '99+' : unseen}</Text> : null;
  return <Reanimated.View style={[s.cell, move]}><Reanimated.View style={[s.cell, dip]}>
    <Reanimated.View style={icon}><Icon page={page} color={INACTIVE} />{count ? <View style={s.iconCount}>{count}</View> : null}</Reanimated.View>
    <Reanimated.View style={[StyleSheet.absoluteFill, s.word, word]}><View><Text allowFontScaling={false} numberOfLines={1} style={[s.wordText, { fontSize }]}>{page}</Text>{count ? <View style={s.wordCount}>{count}</View> : null}</View></Reanimated.View>
  </Reanimated.View></Reanimated.View>;
}

/**
 * Mix · Home · Moments, set straight into the header: no box around it. The page you're on is its name in ink with a
 * short line under it; the other two are icons. As you go, the icon turns into the name and the line slides across,
 * stretching toward where it's going; on Android it all follows your finger mid-swipe, because it reads the same
 * values that move the pages. The whole thing never changes size, so nothing around it moves. Moving between pages
 * is silent: no vibration.
 */
export function NavSlider({ page, onSelect }: { page: NavPage; onSelect: (page: NavPage) => void }) {
  const reduced = useReducedMotion();
  const unseen = useUnseenMoments();
  const select = useRef(onSelect);
  select.current = onSelect;
  // The wordmark and the header icons need their room either side on a small phone.
  const small = useWindowDimensions().width < 390;
  const total = small ? 138 : 156;
  const rest = useMemo(() => restingSlots(small ? [50, 60, 76] : [56, 68, 84], total), [small, total]);
  const down = useSharedValue(-1);

  useFocusEffect(useCallback(() => {
    // Arrived on Home on the way somewhere else (Mix → Moments): the line keeps going and so do we.
    const next = page === 'Home' && pendingPage.page && pendingPage.page !== 'Home' ? pendingPage.page : null;
    pendingPage.page = null;
    pointNavSlider(POSITION[next ?? page], !reduced);
    if (next) select.current(next);
  }, [page, reduced]));

  // Which page is showing, 0 (Mix) to 2 (Moments), and everything in between.
  const place = useDerivedValue(() => Math.max(-1, Math.min(1, PAGER ? (1 - momentsOffset.value) - (1 - myBarOffset.value) : target.value)) + 1);
  const line = useAnimatedStyle(() => {
    const { start, end } = lineEdges(place.value, reduced, rest);
    return { left: start, width: end - start };
  });
  const press = (next: NavPage) => {
    if (next === page) return;
    pointNavSlider(POSITION[next], !reduced);
    onSelect(next);
  };
  const open = rest[PAGES.indexOf(page)];

  return <View accessibilityRole="tablist" style={[s.track, { width: total }]}>
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={StyleSheet.absoluteFill}>
      {PAGES.map((item, index) => <Slot key={item} down={down} fontSize={small ? 14 : 15} index={index} page={item} place={place} rest={rest} still={reduced} unseen={item === 'Moments' ? unseen : 0} />)}
      <Reanimated.View style={[s.line, line]} />
    </View>
    {PAGES.map((item, index) => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: item === page }}
      accessibilityLabel={item === 'Moments' && unseen ? `Moments, ${unseen} unseen` : item} hitSlop={{ top: 6, bottom: 6 }}
      onPressIn={() => { down.value = index; }} onPressOut={() => { down.value = -1; }} onPress={() => press(item)}
      style={[s.touch, { left: open.start[index], width: open.end[index] - open.start[index] }]} />)}
  </View>;
}

const INACTIVE = '#8A8A8A';
const s = StyleSheet.create({
  track: { height: HEIGHT },
  cell: { position: 'absolute', left: 0, top: 0, width: CELL, height: HEIGHT, alignItems: 'center', justifyContent: 'center' },
  word: { alignItems: 'center', justifyContent: 'center' },
  wordText: { color: colors.ink, fontFamily: fonts.semibold, letterSpacing: -.3 },
  line: { position: 'absolute', bottom: 3, height: 2, borderRadius: 1, backgroundColor: colors.ink },
  touch: { position: 'absolute', top: 0, height: HEIGHT },
  // Unseen moments: a small raised number beside the icon or the name.
  iconCount: { position: 'absolute', left: '100%', top: -5, marginLeft: 1 },
  wordCount: { position: 'absolute', left: '100%', top: -2, marginLeft: 2 },
  count: { color: colors.ink, fontFamily: fonts.bold, fontSize: 9, lineHeight: 12, fontVariant: ['tabular-nums'] },
});
