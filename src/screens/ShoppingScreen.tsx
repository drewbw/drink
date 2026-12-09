import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Reanimated, { FadeIn, FadeInDown, FadeOut, FadeOutDown, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HeaderIcon, MyBarHeader, MY_BAR_GUTTER } from '../components/CocktailCards';
import { SpringPressable } from '../components/Motion';
import { useReducedMotion } from '../lib/motionPreferences';
import { setInMyBar, useMyBar } from '../lib/myBar';
import { bestNextBuys, shoppingList } from '../lib/cocktails';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Shopping'>;

type Ticked = { key: string; name: string; tint: string };

/**
 * What to pick up: everything your saved cocktails still need, then the bottles that unlock the most. Ticking
 * something adds it to your bar; anything ticked this visit stays in "Picked up" (and a short "Undo" bar appears),
 * so a slip of the thumb is one tap to put back.
 */
export function ShoppingScreen({ navigation }: Props) {
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { bar, saved } = useMyBar();
  const list = useMemo(() => shoppingList(bar, saved), [bar, saved]);
  const extras = useMemo(() => bestNextBuys(bar, 4).filter(({ item }) => !list.some((need) => need.key === item.key)), [bar, list]);
  const [ticked, setTicked] = useState<Ticked[]>([]);
  const [toast, setToast] = useState<Ticked | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  // Still in the bar (it could have been taken off elsewhere meanwhile).
  const picked = ticked.filter((item) => bar.has(item.key));
  const got = (item: Ticked) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setInMyBar([item.key], true);
    setTicked((list) => [item, ...list.filter((entry) => entry.key !== item.key)]);
    setToast(item);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 4500);
  };
  const undo = (item: Ticked) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setInMyBar([item.key], false);
    setTicked((list) => list.filter((entry) => entry.key !== item.key));
    setToast((current) => current?.key === item.key ? null : current);
  };
  const share = () => {
    const lines = [...list.map((item) => `• ${item.name}`), ...extras.map(({ item }) => `• ${item.name}`)];
    if (lines.length) void Share.share({ message: `drink2 shopping list\n${lines.join('\n')}` }).catch(() => undefined);
  };

  return <View style={s.screen}>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.content}>
      <MyBarHeader title="Shopping" subtitle={list.length ? 'For the cocktails you’ve saved. Tick things off as you get them.' : undefined}
        onBack={() => navigation.goBack()} right={list.length || extras.length ? <HeaderIcon name="share-outline" label="Share list" onPress={share} /> : undefined} />

      {list.length ? <View style={s.card}>
        {list.map((item, index) => <Reanimated.View key={item.key} exiting={reduced ? undefined : FadeOut.duration(180)} layout={reduced ? undefined : LinearTransition.duration(220)}
          style={[s.row, index > 0 && s.rowLine]}>
          <View style={[s.dot, { backgroundColor: item.tint }]} />
          <View style={s.copy}>
            <Text style={s.name}>{item.name}</Text>
            <Text style={s.for}>For {item.for.join(', ')}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Got ${item.name}, add it to your bar`} hitSlop={8} onPress={() => got(item)} style={({ pressed }) => [s.got, pressed && s.pressed]}>
            <Ionicons name="checkmark" size={14} color={colors.ink} /><Text style={s.gotText}>Got it</Text>
          </Pressable>
        </Reanimated.View>)}
      </View> : <View style={s.empty}>
        <View style={s.emptyIcon}><Ionicons name="bag-handle-outline" size={24} color={colors.ink} /></View>
        <Text style={s.emptyTitle}>{saved.size ? 'You’ve got it all' : 'Nothing on the list'}</Text>
        <Text style={s.emptyBody}>{saved.size ? 'Your bar has everything your saved cocktails need.' : 'Save cocktails you want to try, and whatever they need lands here.'}</Text>
        {!saved.size ? <SpringPressable accessibilityRole="button" onPress={() => navigation.navigate('Recipes')} style={s.browse}><Text style={s.browseText}>Browse recipes</Text></SpringPressable> : null}
      </View>}

      {extras.length ? <>
        <Text style={s.section}>Worth adding</Text>
        <View style={s.card}>
          {extras.map(({ item, unlocks }, index) => <View key={item.key} style={[s.row, index > 0 && s.rowLine]}>
            <View style={[s.dot, { backgroundColor: item.tint }]} />
            <View style={s.copy}><Text style={s.name}>{item.name}</Text><Text style={s.for}>Unlocks {unlocks} more {unlocks === 1 ? 'cocktail' : 'cocktails'}</Text></View>
            <Pressable accessibilityRole="button" accessibilityLabel={`Got ${item.name}, add it to your bar`} hitSlop={8} onPress={() => got(item)} style={({ pressed }) => [s.got, pressed && s.pressed]}>
              <Ionicons name="checkmark" size={14} color={colors.ink} /><Text style={s.gotText}>Got it</Text>
            </Pressable>
          </View>)}
        </View>
      </> : null}

      {/* Picked up this visit: one tap puts it back on the list. */}
      {picked.length ? <Reanimated.View entering={reduced ? undefined : FadeIn.duration(200)} layout={reduced ? undefined : LinearTransition.duration(220)}>
        <Text style={s.section}>Picked up</Text>
        <View style={s.card}>
          {picked.map((item, index) => <Reanimated.View key={item.key} entering={reduced ? undefined : FadeIn.duration(200)} exiting={reduced ? undefined : FadeOut.duration(160)}
            layout={reduced ? undefined : LinearTransition.duration(220)} style={[s.row, index > 0 && s.rowLine]}>
            <View style={s.tick}><Ionicons name="checkmark" size={13} color={colors.inverse} /></View>
            <View style={s.copy}><Text style={[s.name, s.nameDone]}>{item.name}</Text><Text style={s.for}>In your bar</Text></View>
            <Pressable accessibilityRole="button" accessibilityLabel={`Undo: put ${item.name} back on the list`} hitSlop={8} onPress={() => undo(item)} style={({ pressed }) => [s.got, pressed && s.pressed]}>
              <Ionicons name="arrow-undo" size={14} color={colors.ink} /><Text style={s.gotText}>Undo</Text>
            </Pressable>
          </Reanimated.View>)}
        </View>
      </Reanimated.View> : null}
    </ScrollView>

    {toast ? <Reanimated.View key={toast.key} entering={reduced ? undefined : FadeInDown.duration(220)} exiting={reduced ? undefined : FadeOutDown.duration(180)}
      accessibilityLiveRegion="polite" style={[s.toast, { bottom: insets.bottom + 16 }]}>
      <Text numberOfLines={2} style={s.toastText}>{toast.name} is in your bar</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Undo, put ${toast.name} back on the list`} hitSlop={10} onPress={() => undo(toast)} style={s.toastUndo}>
        <Text style={s.toastUndoText}>Undo</Text>
      </Pressable>
    </Reanimated.View> : null}
  </View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingBottom: 110 },
  card: { marginHorizontal: MY_BAR_GUTTER, marginTop: 18, paddingHorizontal: 16, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingVertical: 10 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: StyleSheet.hairlineWidth, borderColor: '#0000001A' },
  copy: { flex: 1, minWidth: 0 },
  name: { color: colors.ink, fontFamily: fonts.bold, fontSize: 15 },
  for: { marginTop: 2, color: colors.muted, fontFamily: fonts.medium, fontSize: 12.5 },
  got: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.surface },
  gotText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  section: { marginTop: 28, paddingHorizontal: MY_BAR_GUTTER, color: colors.ink, fontFamily: fonts.bold, fontSize: 21, letterSpacing: -.6 },
  empty: { alignItems: 'center', gap: 8, paddingHorizontal: 40, paddingTop: 56 },
  emptyIcon: { width: 56, height: 56, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, marginBottom: 6 },
  emptyTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 18 },
  emptyBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 20, textAlign: 'center' },
  browse: { marginTop: 14, minHeight: 44, paddingHorizontal: 22, paddingVertical: 10, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  browseText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  pressed: { opacity: .6 },
  tick: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  nameDone: { color: colors.muted, textDecorationLine: 'line-through' },
  toast: { position: 'absolute', left: MY_BAR_GUTTER, right: MY_BAR_GUTTER, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingLeft: 18, paddingRight: 8, paddingVertical: 8,
    borderRadius: 27, backgroundColor: colors.ink, shadowColor: '#000', shadowOpacity: .18, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  toastText: { flex: 1, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19 },
  toastUndo: { minHeight: 38, paddingHorizontal: 16, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF1F' },
  toastUndoText: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 14 },
});
