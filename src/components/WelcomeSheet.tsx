import AsyncStorage from '@react-native-async-storage/async-storage';
import { claimShowcase, finishShowcase, POPUP_SHOWCASE, showcaseTurn } from '../lib/devShowcase';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, { Easing, FadeInDown } from 'react-native-reanimated';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { Confetti } from './VerifiedCelebration';
import { BrandGlass } from './BootScreen';
import { getDialog } from '../lib/dialogs';
import { isAnyModalPresented } from '../lib/motionActivity';
import { useReducedMotion } from '../lib/motionPreferences';
import { getSessionUser } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

const SEEN_KEY = 'drink2:welcome-seen:';
// The same rainbow burst as the Stayover thank-you.
const CONFETTI = ['#FF4D4D', '#FF9F1C', '#FFD60A', '#34C759', '#1673E6', '#5856D6', '#AF52DE', '#FF6FB5'];
/** Home must be focused, in the foreground and free of any other sheet, popup or dialog for this long. */
const SETTLE_MS = 500;
const TICK_MS = 125;
/** Fallback in case the sheet's entry callback never arrives: the rows must still appear. */
const ENTERED_FALLBACK_MS = 900;

/** Development only: the sheet shows once per Metro session (every reload) even when it has been seen. */
let devShownThisSession = false;

type Pointer = { icon: keyof typeof Ionicons.glyphMap; title: string; detail: string };

// Every line here is true to the app (see lib/guideContent, lib/homeSwipe and lib/rank). Keep it that way.
const POINTERS: Pointer[] = [
  { icon: 'swap-horizontal-outline', title: 'Swipe for Messages and Moments', detail: 'On Home, swipe right for Messages and left for Moments.' },
  { icon: 'calendar-outline', title: 'Create or join an event', detail: 'Host a party or a Stayover, or join with a code, QR or link.' },
  { icon: 'wine-outline', title: 'Order from the bar', detail: 'Request a drink from your phone. The bar makes it from a live queue.' },
  { icon: 'trophy-outline', title: 'Rank up as you pour', detail: 'Every drink you serve counts, from Rookie all the way to Elite.' },
  { icon: 'information-circle-outline', title: 'The guide has the rest', detail: 'Tap the info button on your profile any time.' },
];

/** Forget that this account has seen the welcome sheet on this device, so it shows on the next Home visit. */
export async function resetWelcome(userId?: string) {
  const id = userId ?? (await getSessionUser()).data.user?.id;
  devShownThisSession = false;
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
  const [sheetTop, setSheetTop] = useState<number | null>(null);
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
        if (__DEV__) devShownThisSession = true;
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
      const seen = __DEV__ && !devShownThisSession ? null : await AsyncStorage.getItem(SEEN_KEY + id).catch(() => 'error');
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

  const stagger = entered && !reduced;
  return <SmoothModal motion="sheet" scrimColor={colors.scrim} onRequestClose={() => close()} onEntered={() => setEntered(true)} onDismiss={openGuide} statusBarTranslucent visible={visible}>
    <View style={s.host}>
      <Pressable accessibilityLabel="Close" onPress={() => close()} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal onLayout={(event) => setSheetTop(event.nativeEvent.layout.y)} style={[s.sheet, { maxHeight: Math.max(320, height - insets.top - 10), paddingBottom: Math.max(insets.bottom, 14) + 10 }]}>
        <SheetGrip style={s.grip} />
        <ScrollView bounces={false} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={s.scroll}>
          <View style={s.badge}><BrandGlass size={46} /></View>
          <Text accessibilityRole="header" style={s.title}>Welcome to drink2!</Text>
          <View style={s.list}>
            {POINTERS.map((pointer, index) => <Reanimated.View
              key={`${pointer.icon}-${stagger ? 'in' : 'wait'}`}
              entering={stagger ? FadeInDown.duration(380).delay(index * 50).easing(Easing.out(Easing.cubic)).withInitialValues({ opacity: 0, transform: [{ translateY: 10 }] }) : undefined}
              style={[s.row, !entered && !reduced && s.waiting]}>
              <View style={s.rowIcon}>{pointer.icon === 'wine-outline' ? <BrandGlass size={17} /> : <Ionicons name={pointer.icon} size={18} color={colors.ink} />}</View>
              <View style={s.rowCopy}>
                <Text style={s.rowTitle}>{pointer.title}</Text>
                <Text style={s.rowDetail}>{pointer.detail}</Text>
              </View>
            </Reanimated.View>)}
          </View>
        </ScrollView>
        <Pressable accessibilityRole="button" onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); close(); }} style={({ pressed }) => [s.button, pressed && s.buttonPressed]}>
          <Text style={s.buttonText}>Let’s go</Text>
        </Pressable>
        <Pressable accessibilityRole="link" hitSlop={6} onPress={() => close(true)} style={s.link}>
          <Text style={s.linkText}>Open the full guide</Text>
        </Pressable>
      </View>
      {visible && entered && sheetTop !== null ? <Confetti colors={CONFETTI} originY={sheetTop + 52} /> : null}
    </View>
  </SmoothModal>;
}

const s = StyleSheet.create({
  host: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 22, paddingTop: 10, backgroundColor: colors.canvas },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 18 },
  scroll: { flexGrow: 0 },
  badge: { alignSelf: 'center', marginTop: 8 },
  title: { color: colors.ink, fontFamily: fonts.bold, fontSize: 27, lineHeight: 34, letterSpacing: -.9, textAlign: 'center', marginTop: 14 },
  list: { marginTop: 26, gap: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  waiting: { opacity: 0 },
  rowIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  rowCopy: { flex: 1 },
  rowTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 14, lineHeight: 19 },
  rowDetail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, marginTop: 1 },
  button: { height: 54, borderRadius: 999, marginTop: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  buttonPressed: { opacity: .86 },
  buttonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 15 },
  link: { alignSelf: 'center', paddingVertical: 12, paddingHorizontal: 16, marginTop: 2 },
  linkText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13 },
});
