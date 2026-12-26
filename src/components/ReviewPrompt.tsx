import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, { Easing, FadeInDown } from 'react-native-reanimated';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { getDialog } from '../lib/dialogs';
import { isAnyModalPresented } from '../lib/motionActivity';
import { useReducedMotion } from '../lib/motionPreferences';
import { getSessionUser } from '../lib/supabase';
import { finishShowcase, openWhenClear, POPUP_SHOWCASE, useShowcaseTurn } from '../lib/devShowcase';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';

/** Per device: how many times the prompt was closed without reviewing, and whether the review button was used. */
const STATE_KEY = 'drink2:review-prompt';
/** The welcome sheet's per-account "seen" key: the review prompt never shares a launch with the first welcome. */
const WELCOME_KEY = 'drink2:welcome-seen:';
const MAX_CLOSES = 2;
const PLAY_APP = 'market://details?id=com.drink2.mobile';
const PLAY_WEB = 'https://play.google.com/store/apps/details?id=com.drink2.mobile';
/** Longer than the welcome sheet's settle, so the welcome always wins a launch they could share. */
const SETTLE_MS = 1200;
const TICK_MS = 125;
const STAR = '#FFB800';

type ReviewState = { closes: number; reviewed: boolean };
/** Once per app launch (a cold start), however many times Home is revisited. */
let decidedThisLaunch = false;

async function readState(): Promise<ReviewState | null> {
  try {
    const raw = await AsyncStorage.getItem(STATE_KEY);
    if (!raw) return { closes: 0, reviewed: false };
    const parsed = JSON.parse(raw) as Partial<ReviewState>;
    return { closes: Number(parsed.closes) || 0, reviewed: parsed.reviewed === true };
  } catch { return null; } // unreadable storage: stay quiet rather than risk nagging forever
}
const writeState = (state: ReviewState) => AsyncStorage.setItem(STATE_KEY, JSON.stringify(state)).catch(() => undefined);

/**
 * "Enjoying drink2?": asks for a Play Store review each time the app is opened, until the person has either left
 * a review (tapped the button) or closed it twice. Waits for Home to be focused and clear of any other sheet or
 * dialog, and never appears on the launch that shows the first-time welcome.
 */
export function ReviewPrompt() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [visible, setVisible] = useState(false);
  const [entered, setEntered] = useState(false);
  const state = useRef<ReviewState>({ closes: 0, reviewed: false });
  const settled = useRef(false);

  // Dev showcase: shown on every reload, in turn, on any platform and whatever was answered before.
  const turn = useShowcaseTurn('review');
  useFocusEffect(useCallback(() => {
    if (!POPUP_SHOWCASE || !turn) return;
    return openWhenClear('review', () => { settled.current = false; setEntered(false); setVisible(true); });
  }, [turn]));

  useFocusEffect(useCallback(() => {
    if (decidedThisLaunch || POPUP_SHOWCASE) return;
    // drink2 is reviewed on Google Play; there is no App Store listing to send iPhone users to yet.
    if (Platform.OS !== 'android') { decidedThisLaunch = true; return; }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let clearFor = 0;
    const tick = () => {
      if (cancelled) return;
      const clear = navigation.isFocused() && AppState.currentState === 'active' && !isAnyModalPresented() && !getDialog();
      clearFor = clear ? clearFor + TICK_MS : 0;
      if (clearFor >= SETTLE_MS) { decidedThisLaunch = true; setVisible(true); return; }
      timer = setTimeout(tick, TICK_MS);
    };
    void (async () => {
      const [saved, user] = await Promise.all([readState(), getSessionUser().catch(() => null)]);
      const id = user?.data.user?.id;
      if (cancelled || !id) return;
      if (!saved || saved.reviewed || saved.closes >= MAX_CLOSES) { decidedThisLaunch = true; return; }
      // Someone who already tapped "Rate us" on the old rating card isn't asked again.
      if (await AsyncStorage.getItem('drink2:play-rating-clicked').catch(() => null) === '1') { decidedThisLaunch = true; return; }
      if (cancelled) return;
      // First launch on this device for this account: the welcome sheet has the floor.
      const welcomed = await AsyncStorage.getItem(WELCOME_KEY + id).catch(() => null);
      if (cancelled) return;
      if (!welcomed) { decidedThisLaunch = true; return; }
      state.current = saved;
      timer = setTimeout(tick, TICK_MS);
    })();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [navigation]));

  // "Not now", the backdrop, back and swipe-down all count as a close.
  const close = () => {
    if (!visible || settled.current) return;
    settled.current = true;
    setVisible(false);
    if (POPUP_SHOWCASE) { finishShowcase('review'); return; }
    void writeState({ ...state.current, closes: state.current.closes + 1 });
  };
  const review = () => {
    if (!visible || settled.current) return;
    settled.current = true;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    setVisible(false);
    if (POPUP_SHOWCASE) { finishShowcase('review'); return; }
    void writeState({ ...state.current, reviewed: true });
    // Open the store once the sheet has started away; the Play app first, the web listing if it's missing.
    setTimeout(() => { void Linking.openURL(PLAY_APP).catch(() => Linking.openURL(PLAY_WEB)).catch(() => undefined); }, 260);
  };

  const stagger = entered && !reduced;
  return <SmoothModal motion="sheet" scrimColor={colors.scrim} onRequestClose={close} onEntered={() => setEntered(true)} statusBarTranslucent visible={visible}>
    <View style={s.host}>
      <Pressable accessibilityLabel="Close" onPress={close} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={[s.sheet, { marginBottom: sheetGap(insets.bottom) }]}>
        <SheetGrip style={s.grip} />
        <View accessibilityLabel="Five stars" accessible style={s.stars}>
          {[0, 1, 2, 3, 4].map((index) => <Reanimated.View key={`${index}-${stagger ? 'in' : 'wait'}`}
            entering={stagger ? FadeInDown.duration(420).delay(index * 60).easing(Easing.out(Easing.back(2.2))).withInitialValues({ opacity: 0, transform: [{ translateY: 14 }] }) : undefined}
            style={!entered && !reduced ? s.waiting : undefined}>
            <Ionicons color={STAR} name="star" size={38} />
          </Reanimated.View>)}
        </View>
        <Text accessibilityRole="header" style={s.title}>Enjoying drink2?</Text>
        <Text style={s.body}>A quick review on Google Play helps more people find their night.</Text>
        <Pressable accessibilityRole="button" onPress={review} style={({ pressed }) => [s.button, pressed && s.pressed]}>
          <Text style={s.buttonText}>Leave a review</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={close} style={({ pressed }) => [s.secondary, pressed && s.pressed]}>
          <Text style={s.secondaryText}>Not now</Text>
        </Pressable>
      </View>
    </View>
  </SmoothModal>;
}

const s = StyleSheet.create({
  host: FLOATING_HOST,
  sheet: { ...FLOATING_SHEET, paddingHorizontal: 24, paddingTop: 10, paddingBottom: 18, backgroundColor: colors.canvas },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 22 },
  stars: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  waiting: { opacity: 0 },
  title: { color: colors.ink, fontFamily: fonts.bold, fontSize: 27, lineHeight: 34, letterSpacing: -.9, textAlign: 'center', marginTop: 18 },
  body: { color: colors.muted, fontFamily: fonts.regular, fontSize: 16, lineHeight: 23, textAlign: 'center', marginTop: 8, paddingHorizontal: 8 },
  button: { height: 56, borderRadius: 999, marginTop: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  buttonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 16 },
  secondary: { height: 52, borderRadius: 999, marginTop: 8, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16 },
  pressed: { opacity: .82 },
});
