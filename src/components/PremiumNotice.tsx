import AsyncStorage from '@react-native-async-storage/async-storage';
import { claimShowcase, finishShowcase, POPUP_SHOWCASE, showcaseTurn } from '../lib/devShowcase';
import { useCallback, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { SpringPressable } from './Motion';
import { PlatinumBadgeReveal } from './PlatinumBadge';
import type { RootStackParamList } from '../navigation/types';
import { getDialog } from '../lib/dialogs';
import { isAnyModalPresented } from '../lib/motionActivity';
import { getSessionUser } from '../lib/supabase';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';
import { useMarketEnabled } from '../lib/marketSwitch';
import { screenTimeMs, trackScreenTime } from '../lib/screenTime';

// Bump the version to show a future announcement to everyone again.
const SEEN_KEY = 'drink2:premium-notice-v1:';
/**
 * Home must be focused, in the foreground and free of any other sheet, popup or dialog for this long. Longer than
 * the welcome sheet's and review prompt's settle, so those claim the screen first and this one queues behind them.
 */
const SETTLE_MS = 1500;
const TICK_MS = 125;
/** New accounts settle in first: the notice waits for this much time in the app (foreground only, any screen). */
const SCREEN_TIME_MS = 10 * 60_000;

/** "Attention": a one-time slide-up announcement of the Premium plan, shown once per account on this device after 10 minutes in the app. */
export function PremiumNotice() {
  const marketOn = useMarketEnabled();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);
  const userId = useRef<string | null>(null);
  const decided = useRef(false);

  useFocusEffect(useCallback(() => {
    if (decided.current) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let clearFor = 0;
    const tick = () => {
      if (cancelled) return;
      const id = userId.current;
      const waitMs = POPUP_SHOWCASE || !id ? 0 : SCREEN_TIME_MS - screenTimeMs(id);
      if (waitMs > 0) {
        clearFor = 0;
        timer = setTimeout(tick, Math.min(waitMs + TICK_MS, 30_000));
        return;
      }
      const clear = navigation.isFocused() && AppState.currentState === 'active' && !isAnyModalPresented() && !getDialog() && (!POPUP_SHOWCASE || showcaseTurn('premium'));
      clearFor = clear ? clearFor + TICK_MS : 0;
      if (clearFor >= SETTLE_MS) {
        decided.current = true;
        claimShowcase('premium');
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
      await trackScreenTime(id);
      if (cancelled) return;
      userId.current = id;
      timer = setTimeout(tick, TICK_MS);
    })();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [navigation]));

  // Button, backdrop, back button and swipe-down all land here, and every one of them counts as seen.
  const close = () => {
    if (!visible) return;
    setVisible(false);
    finishShowcase('premium');
    if (userId.current) void AsyncStorage.setItem(SEEN_KEY + userId.current, String(Date.now())).catch(() => undefined);
  };

  const seePlatinum = () => {
    close();
    navigation.navigate('Platinum');
  };

  return <SmoothModal motion="sheet" scrimColor={colors.scrim} onRequestClose={close} statusBarTranslucent visible={visible}>
    <View style={s.host}>
      <Pressable accessibilityLabel="Close" onPress={close} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={[s.sheet, { marginBottom: sheetGap(insets.bottom) }]}>
        <SheetGrip style={s.grip} />

        {/* Mounted with the sheet so the diamond's light catches the crown each time it opens. */}
        <View style={s.diamond}>{visible ? <PlatinumBadgeReveal delay={260} size={52} /> : null}</View>

        <Text accessibilityRole="header" style={s.title}>Introducing Platinum</Text>

        <View style={s.features}>
          {FEATURES.filter((feature) => marketOn || feature.title !== 'Price market').map((feature) => <View key={feature.title} style={s.feature}>
            <Ionicons color={colors.ink} name={feature.icon} size={22} />
            <Text style={s.featureTitle}>{feature.title}</Text>
          </View>)}
        </View>

        <View style={s.actions}>
          <SpringPressable accessibilityRole="button" onPress={close} scaleTo={.97} containerStyle={s.action} style={[s.button, s.buttonQuiet]}>
            <Text style={[s.buttonText, s.buttonQuietText]}>Close</Text>
          </SpringPressable>
          <SpringPressable accessibilityRole="button" onPress={seePlatinum} scaleTo={.97} containerStyle={s.action} style={s.button}>
            <Text style={s.buttonText}>See Platinum</Text>
          </SpringPressable>
        </View>
      </View>
    </View>
  </SmoothModal>;
}

// What Platinum unlocks today; keep in step with the perks on the Platinum page.
const FEATURES: { icon: keyof typeof Ionicons.glyphMap; title: string }[] = [
  { icon: 'mic-outline', title: 'Voice to drink' },
  { icon: 'trending-up-outline', title: 'Price market' },
  { icon: 'scan-outline', title: 'AI bar scan' },
  { icon: 'podium-outline', title: 'Global leaderboard' },
];

const s = StyleSheet.create({
  host: FLOATING_HOST,
  sheet: { ...FLOATING_SHEET, paddingHorizontal: 22, paddingTop: 10, paddingBottom: 22, backgroundColor: colors.canvas },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 24 },
  diamond: { alignSelf: 'center', width: 52, height: 52 },
  title: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 28, lineHeight: 36, letterSpacing: -.6, textAlign: 'center', marginTop: 20 },
  features: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 26 },
  feature: { flexBasis: '47%', flexGrow: 1, minHeight: 104, borderRadius: 20, padding: 16, gap: 14, justifyContent: 'space-between', backgroundColor: colors.surface },
  featureTitle: { color: colors.ink, fontFamily: fonts.bold, fontSize: 15, lineHeight: 21 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 24 },
  action: { flex: 1 },
  button: { height: 56, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  buttonQuiet: { backgroundColor: colors.surface },
  buttonQuietText: { color: colors.ink },
  buttonText: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 15.5, lineHeight: 21 },
});
