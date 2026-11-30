import AsyncStorage from '@react-native-async-storage/async-storage';
import { claimShowcase, finishShowcase, POPUP_SHOWCASE, showcaseTurn } from '../lib/devShowcase';
import { useCallback, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { getDialog } from '../lib/dialogs';
import { isAnyModalPresented } from '../lib/motionActivity';
import { getSessionUser } from '../lib/supabase';
import { colors, fonts } from '../theme';

// Bump the version to show a future announcement to everyone again.
const SEEN_KEY = 'drink2:premium-notice-v1:';
/**
 * Home must be focused, in the foreground and free of any other sheet, popup or dialog for this long. Longer than
 * the welcome sheet's and review prompt's settle, so those claim the screen first and this one queues behind them.
 */
const SETTLE_MS = 1500;
const TICK_MS = 125;

/** "Attention": a one-time slide-up announcement of the Premium plan, shown once per account on this device. */
export function PremiumNotice() {
  const navigation = useNavigation();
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

  return <SmoothModal motion="sheet" scrimColor={colors.scrim} onRequestClose={close} statusBarTranslucent visible={visible}>
    <View style={s.host}>
      <Pressable accessibilityLabel="Close" onPress={close} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 14) + 10 }]}>
        <SheetGrip style={s.grip} />
        <View style={s.badge}><Ionicons name="diamond-outline" size={24} color={colors.inverse} /></View>
        <Text accessibilityRole="header" style={s.title}>Introducing Platinum</Text>
        <Text style={s.body}>
          Keeping drink2 running costs more every month. To keep the app fast, reliable and improving, we’ve introduced Platinum for our newest top features.
        </Text>
        <Text style={s.thanks}>Thank you for being part of drink2.</Text>
        <Pressable accessibilityRole="button" onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); close(); }} style={({ pressed }) => [s.button, pressed && s.buttonPressed]}>
          <Text style={s.buttonText}>Close</Text>
        </Pressable>
      </View>
    </View>
  </SmoothModal>;
}

const s = StyleSheet.create({
  host: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 24, paddingTop: 10, backgroundColor: colors.canvas },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 22 },
  badge: { alignSelf: 'center', width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink, marginTop: 6 },
  title: { color: colors.ink, fontFamily: fonts.bold, fontSize: 27, lineHeight: 34, letterSpacing: -.9, textAlign: 'center', marginTop: 20 },
  body: { color: colors.muted, fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 12, paddingHorizontal: 6 },
  thanks: { color: colors.ink, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 14 },
  button: { height: 54, borderRadius: 999, marginTop: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink },
  buttonPressed: { opacity: .86 },
  buttonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 15 },
});
