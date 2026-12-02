import { useCallback, useRef } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Reanimated, { Easing, makeMutable, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useUnseenMoments } from './HomeMomentsEntry';
import { PAGER, momentsOffset, myBarOffset } from '../lib/homeSwipe';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

export type NavPage = 'Mix' | 'Home' | 'Moments';
const PAGES: NavPage[] = ['Mix', 'Home', 'Moments'];
const POSITION: Record<NavPage, -1 | 0 | 1> = { Mix: -1, Home: 0, Moments: 1 };
const PAD = 3;

/** iOS (and taps): where the knob is heading. -1 Mix, 0 Home, 1 Moments. Android follows the pages themselves. */
const target = makeMutable(0);
export function pointNavSlider(position: -1 | 0 | 1, animate = true) {
  target.value = animate ? withTiming(position, { duration: 220, easing: Easing.out(Easing.cubic) }) : position;
}

/** A page that has to be reached through Home (Mix → Moments): Home carries on to it as soon as it's showing. */
export const pendingPage: { page: NavPage | null } = { page: null };

function Icon({ page, color }: { page: NavPage; color: string }) {
  if (page === 'Mix') return <MaterialCommunityIcons name="glass-cocktail" size={19} color={color} />;
  if (page === 'Home') return <Ionicons name="home-outline" size={18} color={color} />;
  return <Ionicons name="aperture-outline" size={19} color={color} />;
}

/**
 * Mix · Home · Moments, as three icons. A dark knob sits under the page you're on and slides as you go; on
 * Android it follows your finger mid-swipe, because it reads the same values that move the pages. The white icon
 * inside the knob is a second copy clipped to it, so the colour wipes across as the knob slides.
 */
export function NavSlider({ page, onSelect }: { page: NavPage; onSelect: (page: NavPage) => void }) {
  const reduced = useReducedMotion();
  const unseen = useUnseenMoments();
  const select = useRef(onSelect);
  select.current = onSelect;
  const SEGMENT = useWindowDimensions().width < 380 ? 44 : 48;

  useFocusEffect(useCallback(() => {
    // Arrived on Home on the way somewhere else (Mix → Moments): the knob keeps going and so do we.
    const next = page === 'Home' && pendingPage.page && pendingPage.page !== 'Home' ? pendingPage.page : null;
    pendingPage.page = null;
    pointNavSlider(POSITION[next ?? page], !reduced);
    if (next) select.current(next);
  }, [page, reduced]));

  const knob = useAnimatedStyle(() => {
    const position = PAGER ? (1 - momentsOffset.value) - (1 - myBarOffset.value) : target.value;
    return { transform: [{ translateX: (Math.max(-1, Math.min(1, position)) + 1) * SEGMENT }] };
  });
  const inverse = useAnimatedStyle(() => {
    const position = PAGER ? (1 - momentsOffset.value) - (1 - myBarOffset.value) : target.value;
    return { transform: [{ translateX: -(Math.max(-1, Math.min(1, position)) + 1) * SEGMENT }] };
  });
  const press = (next: NavPage) => {
    if (next === page) return;
    void Haptics.selectionAsync().catch(() => undefined);
    pointNavSlider(POSITION[next], !reduced);
    onSelect(next);
  };
  const segment = { width: SEGMENT }, row = { width: SEGMENT * 3 };
  const icons = (light: boolean) => PAGES.map((item) => <View key={item} style={[s.segment, segment]}><Icon page={item} color={light ? colors.inverse : colors.muted} /></View>);

  return <View accessibilityRole="tablist" style={[s.track, { width: SEGMENT * 3 + PAD * 2 }]}>
    <View style={[s.row, row]}>{icons(false)}</View>
    <Reanimated.View pointerEvents="none" style={[s.knob, segment, knob]}>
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
  track: { height: 38, padding: PAD, borderRadius: 19, backgroundColor: colors.surface },
  row: { flexDirection: 'row' },
  touch: { left: PAD, top: PAD },
  segment: { height: 32, alignItems: 'center', justifyContent: 'center' },
  knob: { position: 'absolute', left: PAD, top: PAD, height: 32, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.ink },
  badge: { position: 'absolute', top: -5, right: -4, minWidth: 18, minHeight: 18, paddingHorizontal: 4, paddingVertical: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.ink, borderWidth: 2, borderColor: colors.canvas },
  badgeText: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 9.5, lineHeight: 13, fontVariant: ['tabular-nums'] },
});
