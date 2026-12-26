import AsyncStorage from '@react-native-async-storage/async-storage';
import { claimShowcase, finishShowcase, POPUP_SHOWCASE, showcaseTurn } from '../lib/devShowcase';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { BrandGlass } from './BootScreen';
import { getDialog } from '../lib/dialogs';
import { isAnyModalPresented } from '../lib/motionActivity';
import { useReducedMotion } from '../lib/motionPreferences';
import { getSessionUser } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';

const SEEN_KEY = 'drink2:welcome-seen:';
/** Home must be focused, in the foreground and free of any other sheet, popup or dialog for this long. */
const SETTLE_MS = 500;
const TICK_MS = 125;
/** Fallback in case the sheet's entry callback never arrives: the rows must still appear. */
const ENTERED_FALLBACK_MS = 900;

type Pointer = { icon: keyof typeof Ionicons.glyphMap; text: string };

// Every line here is true to the app (see lib/guideContent, lib/homeSwipe and lib/rank). Keep it that way.
const POINTERS: Pointer[] = [
  { icon: 'swap-horizontal-outline', text: 'Swipe Home for Mix and Moments' },
  { icon: 'calendar-outline', text: 'Host or join an event' },
  { icon: 'wine-outline', text: 'Order drinks straight to the bar' },
  { icon: 'trophy-outline', text: 'Rank up with every drink you pour' },
];

/** Forget that this account has seen the welcome sheet on this device, so it shows on the next Home visit. */
export async function resetWelcome(userId?: string) {
  const id = userId ?? (await getSessionUser()).data.user?.id;
  if (id) await AsyncStorage.removeItem(SEEN_KEY + id);
}

/** "Welcome to drink2!": a one-time slide-up sheet the first time an account reaches Home on this device. */
export function WelcomeSheet() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [visible, setVisible] = useState(false);
  const [entered, setEntered] = useState(false);
  const userId = useRef<string | null>(null);
  const decided = useRef(false);
  const toGuide = useRef(false);

  useFocusEffect(useCallback(() => {
    if (decided.current) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let clearFor = 0;
    const tick = () => {
      if (cancelled) return;
      const clear = navigation.isFocused() && AppState.currentState === 'active' && !isAnyModalPresented() && !getDialog() && (!POPUP_SHOWCASE || showcaseTurn('welcome'));
      clearFor = clear ? clearFor + TICK_MS : 0;
      if (clearFor >= SETTLE_MS) {
        decided.current = true;
        claimShowcase('welcome');
        setVisible(true);
        return;
      }
      timer = setTimeout(tick, TICK_MS);
    };
    void (async () => {
      const id = (await getSessionUser().catch(() => null))?.data.user?.id;
      if (cancelled || !id) return;
      // A storage failure counts as seen: never risk showing it on every launch.
      const seen = POPUP_SHOWCASE ? null : await AsyncStorage.getItem(SEEN_KEY + id).catch(() => 'error');
      if (cancelled) return;
      if (seen) { decided.current = true; return; }
      userId.current = id;
      timer = setTimeout(tick, TICK_MS);
    })();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [navigation]));

  useEffect(() => {
    if (!visible || entered) return;
    const timer = setTimeout(() => setEntered(true), ENTERED_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [entered, visible]);

  const openGuide = useCallback(() => {
    if (!toGuide.current) return;
    toGuide.current = false;
    navigation.navigate('Guide');
  }, [navigation]);

  // Button, backdrop, back button and swipe-down all land here.
  const close = (guide = false) => {
    if (!visible) return;
    setVisible(false);
    finishShowcase('welcome');
    if (userId.current) void AsyncStorage.setItem(SEEN_KEY + userId.current, String(Date.now())).catch(() => undefined);
    if (guide) {
      // Open the guide once the sheet is off screen (with a fallback if the dismiss callback never comes).
      toGuide.current = true;
      setTimeout(openGuide, 700);
    }
  };

  return <SmoothModal motion="sheet" scrimColor={colors.scrim} onRequestClose={() => close()} onEntered={() => setEntered(true)} onDismiss={openGuide} statusBarTranslucent visible={visible}>
    <View style={s.host}>
      <Pressable accessibilityLabel="Close" onPress={() => close()} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={[s.sheet, { maxHeight: Math.max(320, height - insets.top - 10 - sheetGap(insets.bottom)), marginBottom: sheetGap(insets.bottom) }]}>
        <SheetGrip style={s.grip} />
        <ScrollView bounces={false} showsVerticalScrollIndicator={false} style={s.scroll}>
          <BrandGlass size={34} />
          <Text accessibilityRole="header" style={s.title}>Welcome to drink2</Text>
          <Text style={s.subtitle}>A few things to get you started.</Text>
          <View style={s.list}>
            {POINTERS.map((pointer, index) => <Reanimated.View
              key={pointer.icon}
              entering={entered && !reduced ? FadeIn.duration(320).delay(index * 60) : undefined}
              style={[s.row, !entered && !reduced && s.waiting]}>
              <Ionicons name={pointer.icon} size={18} color={colors.muted} />
              <Text style={s.rowText}>{pointer.text}</Text>
            </Reanimated.View>)}
          </View>
        </ScrollView>
        <Pressable accessibilityRole="button" onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); close(); }} style={({ pressed }) => [s.button, pressed && s.buttonPressed]}>
          <Text style={s.buttonText}>Let’s go</Text>
        </Pressable>
        <Pressable accessibilityRole="link" hitSlop={6} onPress={() => close(true)} style={s.link}>
          <Text style={s.linkText}>Open the guide</Text>
        </Pressable>
      </View>
    </View>
  </SmoothModal>;
}

const s = StyleSheet.create({
  host: FLOATING_HOST,
  sheet: { ...FLOATING_SHEET, paddingHorizontal: 28, paddingTop: 10, paddingBottom: 18, backgroundColor: colors.canvas },
  grip: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 26 },
  scroll: { flexGrow: 0 },
  title: { color: colors.ink, fontFamily: fonts.bold, fontSize: 26, lineHeight: 32, letterSpacing: -.8, marginTop: 18 },
  subtitle: { color: colors.muted, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, marginTop: 4 },
  list: { marginTop: 28, gap: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  waiting: { opacity: 0 },
  rowText: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 },
  button: { height: 52, borderRadius: 999, marginTop: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  buttonPressed: { opacity: .86 },
  buttonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 15 },
  link: { alignSelf: 'center', paddingVertical: 12, paddingHorizontal: 16, marginTop: 4 },
  linkText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13 },
});
